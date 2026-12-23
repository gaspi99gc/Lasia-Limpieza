import { supabase } from '@/lib/db';
import { validarLinea } from '@/lib/planillas-pago';

// Suma UNA linea a una planilla (el adelanto suelto) sin tocar las demas. Antes
// la pantalla leia la planilla y la reescribia entera: con dos cargas a la vez
// se perdian o se duplicaban lineas.
export async function POST(req, { params }) {
    try {
        const { id } = await params;
        const { linea, error: invalida } = validarLinea(await req.json().catch(() => null));
        if (invalida) return Response.json({ error: invalida }, { status: 400 });

        const { data, error } = await supabase
            .from('payment_sheet_lines')
            .insert({ sheet_id: Number(id), operario: linea.operario, monto: linea.monto })
            .select('id, operario, monto')
            .single();

        // 23503: la planilla no existe (la borraron mientras tanto).
        if (error?.code === '23503') return Response.json({ error: 'Planilla no encontrada' }, { status: 404 });
        if (error) throw error;

        return Response.json({ ...data, monto: Number(data.monto) }, { status: 201 });
    } catch (error) {
        console.error('Error adding payment_sheet line:', error);
        return Response.json({ error: 'No se pudo agregar el adelanto.' }, { status: 500 });
    }
}
