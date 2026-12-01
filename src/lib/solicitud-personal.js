// Lógica pura de la Solicitud de Personal (mejoras aprobadas el 2026-11-26).
// Sin imports con '@/': la usan la API, la pantalla, el PDF y `npm test`.
import { textoPersonas } from './sexo-solicitud.js';

// ---------------------------------------------------------------------------
// Dirección del servicio. Las guardadas vienen del geocodificador, largas y
// repetidas: 'Calle Quevedo 3365, Buenos Aires, Ciudad Autónoma de Buenos
// Aires, C1417, Ciudad Autónoma de Buenos Aires' -> 'Calle Quevedo 3365, CABA'.
export function direccionCorta(d) {
    const partes = String(d || '').split(',').map((x) => x.trim()).filter(Boolean)
        .filter((x) => !/^[A-Z]\d{4}[A-Z]{0,3}$/.test(x))
        .map((x) => (/^Ciudad Aut[oó]noma de Buenos Aires$/i.test(x) ? 'CABA' : x));
    const unicas = partes.filter((x, i) => partes.indexOf(x) === i);
    return (unicas.includes('CABA') ? unicas.filter((x) => x !== 'Buenos Aires') : unicas).join(', ');
}

// ---------------------------------------------------------------------------
// Días de la semana: guardados como 'lun,mar,mie'. El orden es el real.
export const DIAS = [
    { k: 'lun', c: 'L', n: 'Lunes' },
    { k: 'mar', c: 'M', n: 'Martes' },
    { k: 'mie', c: 'M', n: 'Miércoles' },
    { k: 'jue', c: 'J', n: 'Jueves' },
    { k: 'vie', c: 'V', n: 'Viernes' },
    { k: 'sab', c: 'S', n: 'Sábado' },
    { k: 'dom', c: 'D', n: 'Domingo' },
];
const SEMANA = ['lun', 'mar', 'mie', 'jue', 'vie'];

// El resumen en palabras de lo marcado ("Lunes a viernes", "Todos los días").
export function resumenDias(dias) {
    const d = Array.isArray(dias) ? dias : String(dias || '').split(',').filter(Boolean);
    if (!d.length) return '';
    const set = new Set(d);
    const enOrden = DIAS.filter((x) => set.has(x.k));
    if (enOrden.length === 7) return 'Todos los días';
    if (enOrden.length === 6 && !set.has('dom')) return 'Lunes a sábado';
    if (enOrden.length === 5 && SEMANA.every((k) => set.has(k))) return 'Lunes a viernes';
    if (enOrden.length === 2 && set.has('sab') && set.has('dom')) return 'Fines de semana';
    if (enOrden.length === 1) return enOrden[0].n;
    const nombres = enOrden.map((x) => x.n);
    return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Quién entra al puesto al marcar Cubierta: el nombre y el día que entra al
// servicio, uno por persona pedida (2026-11-30). La que toma personal no carga
// el DNI: el enganche con el legajo se hace después. Si viene un DNI (las
// cubiertas de antes lo tenían) se guarda solo con números.
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
export function limpiarPersonas(lista, cantidad) {
    const pedidas = Math.max(1, Math.floor(Number(cantidad)) || 1);
    const filas = Array.isArray(lista) ? lista : [];
    if (filas.length < pedidas) return { error: `Faltan personas: se pidieron ${pedidas}.` };
    const personas = [];
    for (const p of filas.slice(0, pedidas)) {
        const nombre = String(p?.nombre ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
        const fecha = String(p?.fecha_ingreso ?? '').trim();
        if (!nombre || !YMD_RE.test(fecha)) return { error: 'Completá el nombre y el día que entra de cada persona.' };
        const persona = { nombre, fecha_ingreso: fecha };
        const dni = String(p?.dni ?? '').replace(/\D/g, '');
        if (dni) {
            if (dni.length < 7 || dni.length > 8) return { error: 'El DNI tiene que tener 7 u 8 números.' };
            persona.dni = dni;
        }
        // El legajo enganchado al dar el alta (2026-12-01). El selector de
        // estado manda la fila entera: sin esto, editar una cubierta lo borraba.
        const empId = Number(p?.employee_id);
        if (Number.isInteger(empId) && empId > 0) persona.employee_id = empId;
        personas.push(persona);
    }
    return { personas };
}

// Al editar una cubierta, la pantalla manda la lista de personas que tenía
// cargada. Si se abrió antes del alta, no trae el enganche: se conserva el que
// ya está guardado, si en ese lugar sigue la misma persona.
export function conservarEnganches(nuevas, guardadas) {
    const antes = Array.isArray(guardadas) ? guardadas : [];
    return nuevas.map((p, i) => {
        const g = antes[i];
        return !p.employee_id && g?.employee_id && g.nombre === p.nombre ? { ...p, employee_id: g.employee_id } : p;
    });
}

// Engancha a una persona de la solicitud con el legajo que se le dio de alta.
// Nunca pisa otro enganche.
export function conEmpleado(personas, idx, employeeId) {
    const p = Array.isArray(personas) ? personas[idx] : undefined;
    if (!p) return { error: 'Esa persona ya no está en la solicitud.' };
    if (p.employee_id && Number(p.employee_id) !== Number(employeeId)) {
        return { error: 'Esa persona ya está enganchada a otro legajo.' };
    }
    if (Number(p.employee_id) === Number(employeeId)) return { personas };
    return { personas: personas.map((q, i) => (i === idx ? { ...q, employee_id: Number(employeeId) } : q)) };
}

// El día que entra viene propuesto: la fecha para la que se pidió, si está
// cerca de hoy (dos meses para cada lado). Si está lejos es un error de tipeo
// (2027 por 2026) y conviene proponer hoy.
const DIA_MS = 86400000;
export function fechaPorDefecto(fechaNecesaria, hoy) {
    if (!YMD_RE.test(String(fechaNecesaria || ''))) return hoy;
    const dif = Math.abs(Date.parse(fechaNecesaria) - Date.parse(hoy)) / DIA_MS;
    return dif <= 60 ? fechaNecesaria : hoy;
}

// Las cubiertas se ordenan por cuándo se cerraron, la última arriba (pedido del
// usuario, 2026-12-01: es lo que buscan, no cuándo se pidieron). Las viejas sin
// fecha de cierre van al final, por fecha de pedido. No toca la lista original.
export function porCierre(solicitudes) {
    const t = (v) => (v ? Date.parse(v) || 0 : 0);
    return [...(solicitudes || [])].sort((a, b) =>
        t(b.cubierta_at) - t(a.cubierta_at) || t(b.created_at) - t(a.created_at));
}

// El grupo une las solicitudes de un mismo pedido ("Guardar y cargar otra
// igual"), para que el tablero de rotación las cuente una vez.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function limpiarGrupo(v) {
    return typeof v === 'string' && UUID_RE.test(v.trim()) ? v.trim().toLowerCase() : null;
}

// ---------------------------------------------------------------------------
// PDF simple: una fila por solicitud, cuatro columnas.
export const JORNADA_PDF = { completa: 'Completa', media: 'Media jornada', turno: 'Turno' };
const hhmm = (t) => (t ? String(t).slice(0, 5) : null);
export function horario(desde, hasta) {
    const d = hhmm(desde), h = hhmm(hasta);
    if (d && h) return `${d} a ${h}`;
    if (d) return `desde ${d}`;
    if (h) return `hasta ${h}`;
    return '';
}
export const fechaDMA = (ymd) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');

export function filasPdf(solicitudes) {
    return (solicitudes || []).map((s) => {
        const servicio = [
            s.service_name || '—',
            s.service_name_2 ? `+ ${s.service_name_2}` : null,
            s.urgencia === 'urgente' ? 'Urgente' : null,
            s.por_vacaciones ? 'Vacaciones' : null,
        ].filter(Boolean).join('\n');
        const pedido = [
            `${textoPersonas(s.cantidad, s.sexo)} · ${JORNADA_PDF[s.tipo_jornada] || '—'}`,
            horario(s.hora_desde, s.hora_hasta),
            resumenDias(s.dias),
        ].filter(Boolean).join('\n');
        const entraron = (Array.isArray(s.personas_tomadas) ? s.personas_tomadas : [])
            .map((p) => [
                `Entra: ${p.nombre}`,
                p.fecha_ingreso ? `el ${fechaDMA(p.fecha_ingreso)}` : null,
                p.dni ? `DNI ${p.dni}` : null,
            ].filter(Boolean).join(' · '));
        const comentarios = [...entraron, s.motivo, s.notas].filter(Boolean).join('\n') || '—';
        return [servicio, pedido, fechaDMA(s.fecha_necesaria), comentarios];
    });
}

const QUE_SE_BAJA = {
    todos: 'abiertas',
    pendiente: 'pendientes',
    en_proceso: 'con entrevista agendada',
    cubierta: 'cubiertas',
};
// vacaciones: se baja desde la pestaña Vacaciones. de: el nombre de la segunda
// bandeja de RRHH, cuando se baja desde su pestaña (2026-12-01).
export function tituloPdf(filtro, hoy, vacaciones = false, de = '') {
    const para = vacaciones ? ' para cubrir vacaciones' : '';
    const quien = de ? ` de ${de}` : '';
    return `Solicitudes de personal${quien} ${QUE_SE_BAJA[filtro] || QUE_SE_BAJA.todos}${para} al ${hoy}`;
}
