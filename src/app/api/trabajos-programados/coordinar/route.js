import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { ESTADO_LABEL, MAX_OPERARIOS } from '@/lib/trabajos';
import { ROLES_ESCRITURA, quienEs, reemplazarOperarios, registrarHistorial } from '@/lib/trabajos-server';

// Coordinar un trabajo = decir que operarios van.
//
// POST { id, operarios: [employee_id, ...], coordinado: true|false }
//
// `operarios` es la lista completa de los que van (no un delta): lo que no
// esta, se quita. `coordinado` es como tiene que quedar el trabajo:
//   - true:  coordinado. Hace falta al menos uno, pero pueden ser menos de los
//            necesarios (decidido el 2026-10-05: lo deciden ellas).
//
// Nunca mas de los necesarios: si hacen falta 3, se eligen 3 como mucho, para
// no mandar gente de mas (decidido el 2026-10-06).
//   - false: sigue (o vuelve a) sin coordinar. Sirve para ir anotando los que
//            ya confirmaron mientras se busca al resto; los avisos siguen.
//
// Cada operario que entra o sale, y el cambio de estado, quedan en el historial.

export async function POST(request) {
    const denied = await denyUnlessRole(request, ROLES_ESCRITURA);
    if (denied) return denied;

    try {
        const body = await request.json();
        const id = Number(body?.id);
        if (!Number.isFinite(id)) return Response.json({ error: 'Falta el id del trabajo.' }, { status: 400 });

        if (!Array.isArray(body?.operarios)) {
            return Response.json({ error: 'Falta la lista de operarios.' }, { status: 400 });
        }
        const elegidos = [...new Set(body.operarios.map(Number))];
        if (elegidos.some((e) => !Number.isInteger(e) || e <= 0)) {
            return Response.json({ error: 'Operario inválido.' }, { status: 400 });
        }
        if (elegidos.length > MAX_OPERARIOS) {
            return Response.json({ error: `No pueden ser más de ${MAX_OPERARIOS} operarios.` }, { status: 400 });
        }

        const coordinado = body?.coordinado === true;
        if (coordinado && !elegidos.length) {
            return Response.json({ error: 'Elegí al menos un operario para darlo por coordinado.' }, { status: 400 });
        }

        const { data: trabajo, error: errTrabajo } = await supabase
            .from('trabajos_programados')
            .select('id, estado, operarios_necesarios')
            .eq('id', id)
            .is('anulado_at', null)
            .maybeSingle();
        if (errTrabajo) throw errTrabajo;
        if (!trabajo) return Response.json({ error: 'El trabajo no existe o fue anulado.' }, { status: 404 });
        if (trabajo.estado === 'hecho' || trabajo.estado === 'cancelado') {
            return Response.json({ error: `El trabajo ya está ${ESTADO_LABEL[trabajo.estado].toLowerCase()}.` }, { status: 400 });
        }
        const necesarios = trabajo.operarios_necesarios;
        if (elegidos.length > necesarios) {
            return Response.json(
                { error: `Este trabajo necesita ${necesarios} ${necesarios === 1 ? 'operario' : 'operarios'}: no se puede asignar a más.` },
                { status: 400 }
            );
        }

        // Agrega y quita en trabajos_operarios (y valida a los que entran).
        const quien = await quienEs(request);
        const operarios = await reemplazarOperarios(id, elegidos, quien);
        if (operarios.error) return Response.json({ error: operarios.error }, { status: 400 });

        // Se toca el trabajo si cambio algo: el estado, y siempre quien lo
        // actualizo por ultima vez (la pantalla refresca el historial con eso).
        const estadoNuevo = coordinado ? 'coordinado' : 'pendiente';
        const cambiaEstado = estadoNuevo !== trabajo.estado;
        if (cambiaEstado || operarios.asientos.length) {
            const ahora = new Date().toISOString();
            const { error } = await supabase
                .from('trabajos_programados')
                .update({
                    ...(cambiaEstado ? {
                        estado: estadoNuevo,
                        coordinado_por: coordinado ? quien : null,
                        coordinado_at: coordinado ? ahora : null,
                    } : {}),
                    actualizado_por: quien,
                    updated_at: ahora,
                })
                .eq('id', id)
                .is('anulado_at', null);
            if (error) throw error;
        }

        await registrarHistorial([
            ...operarios.asientos,
            ...(cambiaEstado
                ? [{ trabajo_id: id, campo: 'estado', valor_anterior: ESTADO_LABEL[trabajo.estado], valor_nuevo: ESTADO_LABEL[estadoNuevo] }]
                : []),
        ], quien);

        return Response.json({ ok: true, estado: estadoNuevo, operarios: elegidos.length });
    } catch (error) {
        console.error('Error coordinando trabajo programado:', error);
        return Response.json(
            { error: `No se pudo guardar: ${error.message || 'error desconocido'}` },
            { status: 500 }
        );
    }
}
