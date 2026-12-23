import { supabase } from '@/lib/db';
import { resumenPlanilla, validarPlanilla } from '@/lib/planillas-pago';

export async function GET(_req, { params }) {
    try {
        const { id } = await params;

        const { data: sheet, error } = await supabase
            .from('payment_sheets')
            .select('id, tipo, nombre, fecha, created_at')
            .eq('id', id)
            .single();

        if (error || !sheet) {
            return Response.json({ error: 'Planilla no encontrada' }, { status: 404 });
        }

        const { data: lines } = await supabase
            .from('payment_sheet_lines')
            .select('id, operario, monto')
            .eq('sheet_id', id)
            .order('id', { ascending: true });

        const cleanedLines = (lines || []).map(l => ({
            id: l.id,
            operario: l.operario,
            monto: Number(l.monto || 0),
        }));

        return Response.json({
            ...sheet,
            lines: cleanedLines,
            total: cleanedLines.reduce((acc, l) => acc + l.monto, 0),
        });
    } catch (error) {
        console.error('Error fetching payment_sheet detail:', error);
        return Response.json({ error: String(error?.message || error) }, { status: 500 });
    }
}

// Entra entera o no entra nada: lo hace una sola funcion en la base
// (migrations/20261223_guardar_planilla_pago.sql).
export async function PUT(req, { params }) {
    try {
        const { id } = await params;
        const { planilla, error: invalida } = validarPlanilla(await req.json().catch(() => null));
        if (invalida) return Response.json({ error: invalida }, { status: 400 });

        const { data: guardada, error } = await supabase.rpc('guardar_planilla_pago', {
            p_id: Number(id),
            p_tipo: planilla.tipo,
            p_nombre: planilla.nombre,
            p_fecha: planilla.fecha,
            p_lineas: planilla.lineas,
        });
        if (error) throw error;
        if (!guardada) return Response.json({ error: 'Planilla no encontrada' }, { status: 404 });

        return Response.json(resumenPlanilla(guardada, planilla));
    } catch (error) {
        console.error('Error updating payment_sheet:', error);
        return Response.json({ error: 'No se pudo guardar la planilla. Abrila de nuevo para ver cómo quedó antes de reintentar.' }, { status: 500 });
    }
}

export async function DELETE(_req, { params }) {
    try {
        const { id } = await params;
        // Las lineas se borran solas por ON DELETE CASCADE.
        const { error } = await supabase
            .from('payment_sheets')
            .delete()
            .eq('id', id);

        if (error) throw error;
        return Response.json({ success: true });
    } catch (error) {
        console.error('Error deleting payment_sheet:', error);
        return Response.json({ error: 'Failed to delete payment sheet' }, { status: 500 });
    }
}
