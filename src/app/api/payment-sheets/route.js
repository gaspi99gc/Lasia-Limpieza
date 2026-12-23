import { supabase } from '@/lib/db';
import { TIPOS_PLANILLA, resumenPlanilla, validarPlanilla } from '@/lib/planillas-pago';

export async function GET(req) {
    try {
        const { searchParams } = new URL(req.url);
        const tipo = searchParams.get('tipo');

        let query = supabase
            .from('payment_sheets')
            .select('id, tipo, nombre, fecha, created_at, payment_sheet_lines(monto)')
            .order('fecha', { ascending: false })
            .order('created_at', { ascending: false });

        if (tipo && TIPOS_PLANILLA.includes(tipo)) query = query.eq('tipo', tipo);

        const { data, error } = await query;
        if (error) throw error;

        const rows = (data || []).map(s => {
            const lines = Array.isArray(s.payment_sheet_lines) ? s.payment_sheet_lines : [];
            return {
                id: s.id,
                tipo: s.tipo,
                nombre: s.nombre,
                fecha: s.fecha,
                created_at: s.created_at,
                cantidad_operarios: lines.length,
                total: lines.reduce((acc, l) => acc + Number(l.monto || 0), 0),
            };
        });

        return Response.json(rows);
    } catch (error) {
        console.error('Error fetching payment_sheets:', error);
        return Response.json({ error: 'Failed to fetch payment sheets' }, { status: 500 });
    }
}

// Entra entera o no entra nada: lo hace una sola funcion en la base
// (migrations/20261223_guardar_planilla_pago.sql).
export async function POST(req) {
    try {
        const { planilla, error: invalida } = validarPlanilla(await req.json().catch(() => null));
        if (invalida) return Response.json({ error: invalida }, { status: 400 });

        const { data: id, error } = await supabase.rpc('guardar_planilla_pago', {
            p_id: null,
            p_tipo: planilla.tipo,
            p_nombre: planilla.nombre,
            p_fecha: planilla.fecha,
            p_lineas: planilla.lineas,
        });
        if (error) throw error;

        return Response.json(resumenPlanilla(id, planilla), { status: 201 });
    } catch (error) {
        console.error('Error creating payment_sheet:', error);
        return Response.json({ error: 'No se pudo crear la planilla. Fijate si aparece en la lista antes de cargarla de nuevo.' }, { status: 500 });
    }
}
