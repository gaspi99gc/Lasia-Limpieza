import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { hoyArgentina, nombreOperario } from '@/lib/trabajos';
import { armarNovedades, mesPorDefecto, rangoMes } from '@/lib/novedades';

// Novedades mensuales: lo que se hizo fuera del abono en un mes, para que
// Direccion lo facture. Por ahora, las horas de los trabajos programados (las
// confirma Operaciones al dia siguiente). Despues se suma lo de Compras.
//
// GET ?mes=YYYY-MM (por defecto, el mes anterior, pero nunca antes de
// diciembre de 2026, cuando arranco). Mes calendario, segun la fecha del
// trabajo. Solo lectura.

export async function GET(request) {
    const denied = await denyUnlessRole(request, ['admin', 'direccion']);
    if (denied) return denied;

    try {
        const hoy = hoyArgentina();
        const mes = new URL(request.url).searchParams.get('mes') || mesPorDefecto(hoy);
        const rango = rangoMes(mes);
        if (!rango) return Response.json({ error: 'Mes inválido.' }, { status: 400 });

        const { data, error } = await supabase
            .from('trabajos_programados')
            .select(`id, titulo, fecha, hora_inicio, hora_fin, estado, operarios_necesarios, confirmado_por, confirmado_at, service_id,
                services:service_id (name),
                trabajos_operarios (employees:employee_id (id, nombre, apellido, legajo))`)
            .is('anulado_at', null)
            .gte('fecha', rango.desde)
            .lte('fecha', rango.hasta)
            .order('fecha', { ascending: true });
        if (error) throw error;

        const trabajos = (data || []).map((t) => ({
            id: t.id,
            titulo: t.titulo,
            fecha: t.fecha,
            hora_inicio: t.hora_inicio,
            hora_fin: t.hora_fin,
            estado: t.estado,
            operarios_necesarios: t.operarios_necesarios,
            confirmado_por: t.confirmado_por,
            confirmado_at: t.confirmado_at,
            service_id: t.service_id,
            servicio_nombre: t.services?.name || null,
            operarios: (t.trabajos_operarios || [])
                .map((o) => nombreOperario(o.employees))
                .filter(Boolean)
                .sort((a, b) => a.localeCompare(b, 'es')),
        }));

        return Response.json({ mes, ...armarNovedades(trabajos, hoy) });
    } catch (error) {
        console.error('Error armando novedades mensuales:', error);
        return Response.json({ error: 'No se pudieron cargar las novedades.' }, { status: 500 });
    }
}
