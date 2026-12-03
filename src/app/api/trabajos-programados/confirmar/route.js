import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { ESTADO_LABEL, fmtHora, hoyArgentina, validarConfirmacion } from '@/lib/trabajos';
import { ROLES_ESCRITURA, quienEs, reemplazarOperarios, registrarHistorial } from '@/lib/trabajos-server';

// Confirmar un trabajo = decir que salio como estaba previsto, o como salio.
// Es lo que despues factura Direccion en Novedades mensuales.
//
// POST { id }                                       -> "Si, salio asi"
// POST { id, hora_inicio, hora_fin, operarios }     -> "Corregir" y confirmar
//
// `operarios` es la lista completa de los que fueron (no un delta). Puede ser
// mas de los que hacian falta: en ese caso sube operarios_necesarios. Se
// confirma desde el dia del trabajo en adelante, y uno ya confirmado se puede
// volver a confirmar para corregirlo. Deshacer la confirmacion es volverlo a
// 'pendiente' por PATCH.

export async function POST(request) {
    const denied = await denyUnlessRole(request, ROLES_ESCRITURA);
    if (denied) return denied;

    try {
        const body = await request.json();
        const id = Number(body?.id);
        if (!Number.isFinite(id)) return Response.json({ error: 'Falta el id del trabajo.' }, { status: 400 });

        const { data: t, error: errT } = await supabase
            .from('trabajos_programados')
            .select('id, fecha, estado, hora_inicio, hora_fin, operarios_necesarios, operarios:trabajos_operarios (employee_id)')
            .eq('id', id)
            .is('anulado_at', null)
            .maybeSingle();
        if (errT) throw errT;
        if (!t) return Response.json({ error: 'El trabajo no existe o fue anulado.' }, { status: 404 });

        const v = validarConfirmacion({
            trabajo: { ...t, operarios: (t.operarios || []).map((o) => Number(o.employee_id)) },
            hoy: hoyArgentina(),
            hora_inicio: body.hora_inicio,
            hora_fin: body.hora_fin,
            operarios: body.operarios,
        });
        if (v.error) return Response.json({ error: v.error }, { status: 400 });

        const quien = await quienEs(request);

        // Primero los operarios: si alguno no sirve (dado de baja), no se
        // confirma nada.
        let asientosOperarios = [];
        if (body.operarios !== undefined) {
            // Con la fecha del trabajo: quien tuvo la baja ese dia o despues, fue.
            const r = await reemplazarOperarios(id, v.operarios, quien, { fechaTrabajo: t.fecha });
            if (r.error) return Response.json({ error: r.error }, { status: 400 });
            asientosOperarios = r.asientos;
        }

        const ahora = new Date().toISOString();
        const { error } = await supabase
            .from('trabajos_programados')
            .update({
                ...v.cambios,
                estado: 'hecho',
                confirmado_por: quien,
                confirmado_at: ahora,
                actualizado_por: quien,
                updated_at: ahora,
            })
            .eq('id', id)
            .is('anulado_at', null);
        if (error) throw error;

        const hora = (x) => fmtHora(x) || 'Sin hora';
        await registrarHistorial([
            ...asientosOperarios,
            ...['hora_inicio', 'hora_fin']
                .filter((k) => k in v.cambios)
                .map((k) => ({ trabajo_id: id, campo: k, valor_anterior: hora(t[k]), valor_nuevo: hora(v.cambios[k]) })),
            ...('operarios_necesarios' in v.cambios
                ? [{
                    trabajo_id: id,
                    campo: 'operarios_necesarios',
                    valor_anterior: String(t.operarios_necesarios),
                    valor_nuevo: String(v.cambios.operarios_necesarios),
                }]
                : []),
            ...(t.estado !== 'hecho'
                ? [{ trabajo_id: id, campo: 'estado', valor_anterior: ESTADO_LABEL[t.estado], valor_nuevo: ESTADO_LABEL.hecho }]
                : []),
        ], quien);

        return Response.json({ ok: true });
    } catch (error) {
        console.error('Error confirmando trabajo programado:', error);
        return Response.json(
            { error: `No se pudo guardar: ${error.message || 'error desconocido'}` },
            { status: 500 }
        );
    }
}
