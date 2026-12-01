// Datos del servicio para el detalle de la Solicitud de Personal: la dirección
// (corta) y el supervisor según el operativo, la misma fuente que usan los
// Trabajos programados (ver supervisores-servicio.js).
//
// Si el apodo del Excel no coincide con nadie de la app (NESTOR no tiene
// usuario), se muestra el apodo tal cual: mejor eso que nada.
import { supervisoresPorServicio } from './supervisores-servicio.js';
import { direccionCorta, conEmpleado } from './solicitud-personal.js';
import { indiceLegajos, legajoDe } from './ingresos-solicitud.js';

/**
 * @param db         cliente de Supabase (service role)
 * @param serviceIds ids de los servicios de la lista
 * @returns Map<service_id, { address: string, supervisor: string|null }>
 */
export async function datosServicios(db, serviceIds) {
    const ids = [...new Set((serviceIds || []).map(Number).filter(Boolean))];
    if (!ids.length) return new Map();

    const [servicios, resueltos, puestos] = await Promise.all([
        db.from('services').select('id, address').in('id', ids),
        supervisoresPorServicio(db, ids),
        db.from('operativo_puestos').select('service_id, supervisor_nombre')
            .eq('activo', true).in('service_id', ids).not('supervisor_nombre', 'is', null),
    ]);
    if (servicios.error) throw servicios.error;
    if (puestos.error) throw puestos.error;

    const crudo = new Map();
    for (const p of puestos.data || []) {
        const t = String(p.supervisor_nombre || '').trim();
        if (t && !crudo.has(p.service_id)) crudo.set(p.service_id, t);
    }

    const out = new Map();
    for (const s of servicios.data || []) {
        const nombres = (resueltos.get(s.id) || []).map((x) => x.nombre).filter(Boolean);
        out.set(s.id, {
            address: direccionCorta(s.address),
            supervisor: nombres.length ? nombres.join(' y ') : (crudo.get(s.id) || null),
        });
    }
    return out;
}

/**
 * Le suma a cada persona de las cubiertas su legajo (legajo_info): si ya tiene
 * alta, si se fue o si falta el alta. Para la pestaña "Ingresos del mes".
 * Trae los legajos de a 1000 (la API corta ahí).
 */
export async function conLegajos(db, rows) {
    const hay = (rows || []).some((r) => r.estado === 'cubierta' && Array.isArray(r.personas_tomadas) && r.personas_tomadas.length);
    if (!hay) return rows;
    let empleados = [];
    for (let desde = 0; ; desde += 1000) {
        const { data, error } = await db.from('employees')
            .select('id, legajo, dni, cuil, estado_empleado')
            .order('id').range(desde, desde + 999);
        if (error) throw error;
        empleados = empleados.concat(data || []);
        if (!data || data.length < 1000) break;
    }
    const indice = indiceLegajos(empleados);
    return rows.map((r) => (r.estado === 'cubierta' && Array.isArray(r.personas_tomadas)
        ? { ...r, personas_tomadas: r.personas_tomadas.map((p) => ({ ...p, legajo_info: legajoDe(p, indice) })) }
        : r));
}

/**
 * Al dar el alta de alguien que tomó RRHH (Alta de Personal, 2026-12-01): deja
 * el legajo nuevo enganchado a esa persona de la solicitud, así "Ingresos del
 * mes" la muestra con su legajo aunque se haya cargado sin DNI.
 * @returns { ok: true } | { error: string }
 */
export async function engancharIngreso(db, solicitudId, idx, employeeId) {
    const { data, error } = await db.from('staff_requests')
        .select('estado, personas_tomadas').eq('id', solicitudId).maybeSingle();
    if (error) throw error;
    if (!data || data.estado !== 'cubierta') return { error: 'La solicitud ya no está cubierta.' };
    const r = conEmpleado(data.personas_tomadas, idx, employeeId);
    if (r.error) return r;
    const { error: errUpd } = await db.from('staff_requests')
        .update({ personas_tomadas: r.personas }).eq('id', solicitudId);
    if (errUpd) throw errUpd;
    return { ok: true };
}
