// Novedades mensuales: lo que se hizo fuera del abono en el mes, para que
// Direccion lo facture. Por ahora, las horas de los trabajos programados que
// confirmo Operaciones; despues se suma lo de Compras (insumos con monto).
//
// Funciones puras: las usan la API y la pantalla. Imports relativos (no '@/')
// para que los tests de node las puedan cargar.
import { INICIO_CONFIRMAR, anteriorAlInicio, estaConfirmado, fmtFecha, fmtHorario, horasDecimal, minutosTrabajo } from './trabajos.js';

const MES_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

// '2026-12-02' -> '2026-11'. Se factura a principio de mes: la pantalla abre
// en el mes anterior.
export function mesAnterior(hoy) {
    const [a, m] = String(hoy).slice(0, 7).split('-').map(Number);
    return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
}

// Novedades arranca en diciembre de 2026 (ver INICIO_CONFIRMAR): la pantalla
// abre en el mes anterior, pero nunca en uno de antes.
export const MES_INICIO = INICIO_CONFIRMAR.slice(0, 7);

export function mesPorDefecto(hoy) {
    const m = mesAnterior(hoy);
    return m < MES_INICIO ? MES_INICIO : m;
}

// '2026-11' -> { desde: '2026-11-01', hasta: '2026-11-30' }. Mes calendario.
export function rangoMes(mes) {
    const x = MES_RE.exec(String(mes ?? ''));
    if (!x) return null;
    const [a, m] = [Number(x[1]), Number(x[2])];
    const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
    return { desde: `${x[1]}-${x[2]}-01`, hasta: `${x[1]}-${x[2]}-${String(ultimo).padStart(2, '0')}` };
}

const hhmm = (h) => (h ? String(h).slice(0, 5) : '');

// Un trabajo como fila de la pantalla y del Excel. Los confirmados cuentan a
// los que fueron; los sin confirmar, a los anotados o, si no hay nadie, a los
// que hacian falta (las horas "previstas").
function aFila(t, confirmado) {
    const cantidad = confirmado ? t.operarios.length : (t.operarios.length || t.operarios_necesarios || 0);
    const minutosPorOperario = minutosTrabajo(t.hora_inicio, t.hora_fin);
    return {
        id: t.id,
        fecha: t.fecha,
        titulo: t.titulo,
        servicio: t.servicio_nombre || 'Sin servicio',
        horario: fmtHorario(t.hora_inicio, t.hora_fin),
        desde: hhmm(t.hora_inicio),
        hasta: hhmm(t.hora_fin),
        operarios: t.operarios,
        cantidad,
        minutosPorOperario,
        minutosTotales: minutosPorOperario === null ? null : minutosPorOperario * cantidad,
        confirmado_por: t.confirmado_por || null,
        confirmado_at: t.confirmado_at || null,
        confirmado,
    };
}

const porFechaYHora = (a, b) => a.fecha.localeCompare(b.fecha) || a.desde.localeCompare(b.desde) || a.id - b.id;

/**
 * Arma el mes. trabajos: los del mes (por fecha), no anulados, con
 * operarios = nombres de los asignados.
 *
 * - Confirmados (estaConfirmado: 'hecho' con horario completo): agrupados por
 *   servicio, que se ordenan por nombre; los trabajos, por fecha. Suman en el
 *   total.
 * - Sin confirmar: los demas de fecha anterior a hoy, incluidos los "hecho"
 *   viejos sin hora de fin. Aparte y sin sumar: el director no tiene que ver
 *   horas de algo que no se sabe si se hizo, pero tampoco perderlo de vista.
 * - Cancelados y los de hoy en adelante sin confirmar no aparecen.
 * - Los de antes de diciembre de 2026 tampoco: quedaron como estaban.
 */
export function armarNovedades(trabajos, hoy) {
    const servicios = new Map();
    const sinConfirmar = [];
    let totalMinutos = 0;

    for (const t of trabajos || []) {
        if (anteriorAlInicio(t)) continue;
        if (estaConfirmado(t)) {
            const f = aFila(t, true);
            const s = servicios.get(t.service_id) || { service_id: t.service_id, nombre: f.servicio, minutos: 0, trabajos: [] };
            s.trabajos.push(f);
            s.minutos += f.minutosTotales || 0;
            totalMinutos += f.minutosTotales || 0;
            servicios.set(t.service_id, s);
        } else if (t.estado !== 'cancelado' && String(t.fecha) < hoy) {
            sinConfirmar.push(aFila(t, false));
        }
    }

    const lista = [...servicios.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    for (const s of lista) s.trabajos.sort(porFechaYHora);
    sinConfirmar.sort(porFechaYHora);
    return { totalMinutos, servicios: lista, sinConfirmar };
}

// Fecha y hora de la base (UTC) -> el dia en Argentina, como '02/12/2026'.
const diaAR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
const fmtDiaAR = (iso) => (iso ? fmtFecha(diaAR.format(new Date(iso))) : '');

/**
 * Las filas del Excel, una por trabajo: primero los confirmados (por
 * servicio), despues los sin confirmar. Horas en decimal (5,5) para poder
 * sumarlas.
 */
export function filasExcel(n) {
    const fila = (f) => ({
        Servicio: f.servicio,
        Fecha: fmtFecha(f.fecha),
        Trabajo: f.titulo,
        Desde: f.desde,
        Hasta: f.hasta,
        Operarios: f.cantidad,
        Nombres: f.operarios.join(', '),
        'Horas por operario': horasDecimal(f.minutosPorOperario),
        'Horas totales': horasDecimal(f.minutosTotales),
        Estado: f.confirmado ? 'Confirmado' : 'Sin confirmar',
        'Confirmado por': f.confirmado_por || '',
        'Confirmado el': fmtDiaAR(f.confirmado_at),
    });
    return [
        ...n.servicios.flatMap((s) => s.trabajos.map(fila)),
        ...n.sinConfirmar.map(fila),
    ];
}
