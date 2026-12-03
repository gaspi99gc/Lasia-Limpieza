import { supabase } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/authCookie';
import { getSupervisorScope } from '@/lib/apiAuth';
import { esTrabajoDelSupervisor, supervisoresPorServicio } from '@/lib/supervisores-servicio';
import { fmtFecha, nombreOperario, operarioDisponible } from '@/lib/trabajos';

// Lo que comparten las rutas de trabajos programados del lado del servidor.

export const ROLES_LECTURA = ['admin', 'operaciones', 'rrhh', 'jefe_operativo', 'supervisor'];
// Coordinan las de Operaciones (decidido el 2026-10-05): el supervisor recibe
// los avisos para estar al tanto, pero no carga ni coordina. Desde el
// 2026-11-24 la jefa operativa tambien carga y edita (pedido del usuario).
export const ROLES_ESCRITURA = ['admin', 'operaciones', 'jefe_operativo'];

// Quien hace la accion. Sale de la sesion, nunca del cliente: es un dato de
// auditoria. La cookie solo trae el id, asi que el nombre se busca en
// app_users. Antes se leia un nombre que la cookie no tiene y todo quedaba
// firmado como "operaciones", sin saber cual de las dos fue.
export async function quienEs(request) {
    const session = await getSessionFromRequest(request);
    let quien = session?.role || 'desconocido';
    if (session?.appUserId) {
        const { data: u } = await supabase
            .from('app_users')
            .select('name, surname, username')
            .eq('id', session.appUserId)
            .maybeSingle();
        if (u) quien = [u.name, u.surname].filter(Boolean).join(' ').trim() || u.username || quien;
    }
    return quien;
}

/**
 * Que trabajos ve quien pide. Los supervisores, solo los suyos: los de sus
 * servicios segun el operativo y los que les asignaron a mano (ver
 * esTrabajoDelSupervisor). Los demas roles ven todo: devuelve null.
 *
 * @param serviceIds los servicios de los trabajos a filtrar (para leer el
 *                   operativo solo de esos)
 * @returns null | (t: { service_id, supervisor_id }) => boolean
 */
export async function filtroDelSupervisor(request, serviceIds) {
    const { session, supervisorId } = await getSupervisorScope(request);
    if (session?.role !== 'supervisor') return null;
    if (!supervisorId) return () => false;
    // Si el operativo no se puede leer, ve solo lo asignado a mano.
    let porServicio = new Map();
    try {
        porServicio = await supervisoresPorServicio(supabase, serviceIds);
    } catch (e) {
        console.error('No se pudo leer el operativo para filtrar los trabajos del supervisor:', e?.message || e);
    }
    return (t) => esTrabajoDelSupervisor(t, supervisorId, porServicio);
}

/**
 * Deja en trabajos_operarios exactamente a `elegidos` (la lista completa, no
 * un delta): agrega a los que faltan y quita a los que sobran. Lo usan
 * coordinar y confirmar.
 *
 * A los que entran se les exige existir y estar activos: no se asigna a
 * alguien dado de baja. Al confirmar un trabajo que ya paso se pasa
 * `fechaTrabajo`: entonces tambien entra quien tuvo la baja ese dia o despues,
 * porque si fue (ver operarioDisponible). Los que ya estaban no se tocan
 * aunque despues les hayan dado la baja: sacarlos es decision de Operaciones.
 *
 * No escribe el historial: devuelve los asientos (operario_agregado /
 * operario_quitado) para que la ruta los sume a los suyos. { error } si alguno
 * de los que entran no sirve; en ese caso no se cambio nada.
 */
export async function reemplazarOperarios(trabajoId, elegidos, quien, { fechaTrabajo = null } = {}) {
    const { data: actuales, error: errActuales } = await supabase
        .from('trabajos_operarios')
        .select('employee_id')
        .eq('trabajo_id', trabajoId);
    if (errActuales) throw errActuales;

    const tenia = new Set((actuales || []).map((o) => Number(o.employee_id)));
    const agregar = elegidos.filter((e) => !tenia.has(e));
    const quitar = [...tenia].filter((e) => !elegidos.includes(e));

    // Los nombres de todos los que entran o salen, para el historial.
    const tocados = [...agregar, ...quitar];
    const { data: emps, error: errEmps } = tocados.length
        ? await supabase.from('employees').select('id, nombre, apellido, legajo, fecha_baja').in('id', tocados)
        : { data: [], error: null };
    if (errEmps) throw errEmps;
    const porId = new Map((emps || []).map((e) => [Number(e.id), e]));

    for (const e of agregar) {
        const emp = porId.get(e);
        if (!emp) return { error: 'Uno de los operarios no existe en el legajo.' };
        if (!operarioDisponible(emp, fechaTrabajo)) {
            return {
                error: fechaTrabajo
                    ? `${nombreOperario(emp)} ya estaba dado de baja el ${fmtFecha(fechaTrabajo)}.`
                    : `${nombreOperario(emp)} está dado de baja.`,
            };
        }
    }

    if (agregar.length) {
        const { error } = await supabase
            .from('trabajos_operarios')
            .upsert(
                agregar.map((e) => ({ trabajo_id: trabajoId, employee_id: e, asignado_por: quien })),
                { onConflict: 'trabajo_id,employee_id', ignoreDuplicates: true }
            );
        if (error) throw error;
    }
    if (quitar.length) {
        const { error } = await supabase
            .from('trabajos_operarios')
            .delete()
            .eq('trabajo_id', trabajoId)
            .in('employee_id', quitar);
        if (error) throw error;
    }

    return {
        asientos: [
            ...agregar.map((e) => ({ trabajo_id: trabajoId, campo: 'operario_agregado', valor_nuevo: nombreOperario(porId.get(e)) })),
            ...quitar.map((e) => ({ trabajo_id: trabajoId, campo: 'operario_quitado', valor_anterior: nombreOperario(porId.get(e) || { id: e }) })),
        ],
    };
}

/**
 * Asienta cambios en trabajos_historial. Si falla se registra en el log y la
 * accion sigue, igual que en faltas: no se le hace perder el cambio a quien lo
 * estaba guardando porque no se pudo escribir el rastro.
 *
 * @param {Array<{trabajo_id, campo, valor_anterior?, valor_nuevo?}>} asientos
 */
export async function registrarHistorial(asientos, usuario) {
    const filas = (asientos || []).map((a) => ({
        trabajo_id: a.trabajo_id,
        campo: a.campo,
        valor_anterior: a.valor_anterior ?? null,
        valor_nuevo: a.valor_nuevo ?? null,
        usuario,
    }));
    if (!filas.length) return;
    const { error } = await supabase.from('trabajos_historial').insert(filas);
    if (error) console.error('No se pudo guardar el historial del trabajo', filas[0].trabajo_id, error.message);
}
