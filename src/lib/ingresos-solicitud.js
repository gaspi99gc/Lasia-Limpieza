// "Ingresos del mes" de la Solicitud de Personal (2026-11-30): quién entró a
// cada servicio y si ya tiene legajo en la app. Lógica pura, sin imports con
// '@/': la usan la API, la pantalla y `npm test`.
import { JORNADA_PDF, horario, fechaDMA } from './solicitud-personal.js';
import { bandejaDe } from './bandejas-solicitud.js';

// ---------------------------------------------------------------------------
// El día (YYYY-MM-DD) en Argentina de un timestamp. Argentina es UTC-3 todo el
// año. Los timestamps de la base sin zona son UTC.
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
export function diaArgentina(ts) {
    if (!ts) return null;
    const s = String(ts).trim();
    if (YMD_RE.test(s)) return s;
    const conZona = /(Z|[+-]\d{2}:?\d{2})$/i.test(s) ? s : `${s}Z`;
    const t = Date.parse(conZona);
    if (Number.isNaN(t)) return null;
    return new Date(t - 3 * 3600000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Cruce con los legajos. El DNI sale de la columna dni o, si no está, del CUIL
// (los 8 del medio). Sin ceros adelante, para que '04012345' y '4012345' sean
// el mismo.
const soloDigitos = (v) => String(v ?? '').replace(/\D/g, '');
function dniDeLegajo(e) {
    const d = soloDigitos(e.dni);
    if (d) return d.replace(/^0+/, '');
    const c = soloDigitos(e.cuil);
    return c.length === 11 ? c.slice(2, 10).replace(/^0+/, '') : '';
}

// Se arma una vez por lista. Si un DNI tiene más de un legajo (se fue y volvió a
// entrar), gana el activo.
export function indiceLegajos(empleados) {
    const porId = new Map();
    const porDni = new Map();
    for (const e of empleados || []) {
        porId.set(Number(e.id), e);
        const dni = dniDeLegajo(e);
        if (!dni) continue;
        const previo = porDni.get(dni);
        if (!previo || (previo.estado_empleado !== 'Activo' && e.estado_empleado === 'Activo')) porDni.set(dni, e);
    }
    return { porId, porDni };
}

// { estado: 'activo' | 'baja' | 'falta', id?, legajo? }. Un legajo enganchado a
// mano (employee_id) manda sobre el DNI.
export function legajoDe(persona, indice) {
    const e = (persona?.employee_id && indice.porId.get(Number(persona.employee_id)))
        || indice.porDni.get(soloDigitos(persona?.dni).replace(/^0+/, ''));
    if (!e) return { estado: 'falta' };
    return { estado: e.estado_empleado === 'Baja' ? 'baja' : 'activo', id: e.id, legajo: e.legajo };
}

export const ESTADO_LEGAJO = { activo: 'Ya tiene legajo', baja: 'Baja', falta: 'Falta el alta' };

// ---------------------------------------------------------------------------
// El mes de Ingresos va del 26 al 25, como el resto de RRHH (licencias,
// suspensiones; pedido del usuario, 2026-12-01). Se llama por el mes en que
// termina: '2026-12' es del 26/11 al 25/12. Fechas 'YYYY-MM-DD'.
export function periodoDe(dia) {
    const mes = dia.slice(0, 7);
    return Number(dia.slice(8, 10)) >= 26 ? moverMes(mes, 1) : mes;
}
export function rangoPeriodo(mes) {
    return { desde: `${moverMes(mes, -1)}-26`, hasta: `${mes}-25` };
}

// Una fila por persona que entra en el período (ver periodoDe), por el día que
// entra al servicio. Las cubiertas de antes del 2026-11-30 no tienen ese día:
// cuentan por el día que se marcaron cubiertas.
const DIA_MS = 86400000;
export function ingresosDelMes(solicitudes, mes) {
    const filas = [];
    for (const s of solicitudes || []) {
        if (s.estado !== 'cubierta' || !Array.isArray(s.personas_tomadas)) continue;
        const pedida = diaArgentina(s.created_at);
        const cubierta = diaArgentina(s.cubierta_at);
        const demora = pedida && cubierta ? Math.max(0, Math.round((Date.parse(cubierta) - Date.parse(pedida)) / DIA_MS)) : null;
        s.personas_tomadas.forEach((p, i) => {
            const dia = p.fecha_ingreso || cubierta;
            if (!dia || periodoDe(dia) !== mes) return;
            filas.push({
                key: `${s.id}-${i}`,
                dia,
                nombre: p.nombre,
                dni: p.dni || '',
                legajo: p.legajo_info || { estado: 'falta' },
                pedida,
                cubierta,
                demora,
                solicitud: s,
            });
        });
    }
    // Lo más nuevo arriba y los viejos van quedando abajo (pedido del usuario,
    // 2026-12-01); el mismo día, por nombre.
    return filas.sort((a, b) => b.dia.localeCompare(a.dia) || String(a.nombre).localeCompare(String(b.nombre)));
}

// ---------------------------------------------------------------------------
// Alta de Personal (2026-12-01): las personas que tomó RRHH y todavía no tienen
// legajo, para elegirlas al dar el alta. Solo las que entran de 60 días para
// acá: las más viejas sin alta no se juntan en el recuadro.
const VENTANA_DIAS = 60;
export function ingresosSinAlta(solicitudes, hoy) {
    const desde = new Date(Date.parse(hoy) - VENTANA_DIAS * DIA_MS).toISOString().slice(0, 10);
    const filas = [];
    for (const s of solicitudes || []) {
        if (s.estado !== 'cubierta' || !Array.isArray(s.personas_tomadas)) continue;
        const cubierta = diaArgentina(s.cubierta_at);
        s.personas_tomadas.forEach((p, i) => {
            if ((p.legajo_info?.estado || 'falta') !== 'falta') return;
            const dia = p.fecha_ingreso || cubierta;
            if (!dia || dia < desde) return;
            filas.push({
                key: `${s.id}-${i}`,
                solicitud_id: s.id,
                idx: i,
                nombre: p.nombre,
                dia,
                service_id: s.service_id,
                service_name: s.service_name || '',
            });
        });
    }
    return filas.sort((a, b) => a.dia.localeCompare(b.dia) || String(a.nombre).localeCompare(String(b.nombre)));
}

// La primera palabra es el apellido y el resto el nombre, igual que la carga
// por Excel. Un apellido doble se corrige a mano en el formulario.
export function partirNombre(completo) {
    const partes = String(completo ?? '').replace(/\s+/g, ' ').trim().toUpperCase().split(' ').filter(Boolean);
    return { apellido: partes[0] || '', nombre: partes.slice(1).join(' ') };
}

// ---------------------------------------------------------------------------
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export function moverMes(mes, delta) {
    const [a, m] = mes.split('-').map(Number);
    const total = a * 12 + (m - 1) + delta;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}
export function nombreMes(mes) {
    const [a, m] = mes.split('-').map(Number);
    return `${MESES[m - 1]} ${a}`;
}

// ---------------------------------------------------------------------------
// Excel: lo mismo que la pantalla. nombres: { principal, segunda }, para la
// columna "Para" (a qué bandeja de RRHH fue la solicitud, 2026-12-01).
export function filasExcelIngresos(filas, nombres = {}) {
    return (filas || []).map((f) => {
        const s = f.solicitud;
        return {
            Entra: fechaDMA(f.dia),
            Persona: f.nombre,
            DNI: f.dni,
            Servicio: s.service_name || '',
            Para: nombres[bandejaDe(s)] || '',
            Vacaciones: s.por_vacaciones ? 'Sí' : 'No',
            Jornada: [JORNADA_PDF[s.tipo_jornada], horario(s.hora_desde, s.hora_hasta)].filter(Boolean).join(' · '),
            Pedida: f.pedida ? fechaDMA(f.pedida) : '',
            Cubierta: f.cubierta ? fechaDMA(f.cubierta) : '',
            Legajo: f.legajo.legajo ?? '',
            'Estado del legajo': ESTADO_LEGAJO[f.legajo.estado],
        };
    });
}
