// Lo que comparten la pantalla de trabajos programados, su API y el cron de
// avisos. Funciones puras: corren igual en el navegador y en el servidor.

// Cuantos dias antes de la fecha se avisa. Como el cron solo mira trabajos sin
// coordinar, el segundo aviso sale unicamente si nadie coordino despues del
// primero.
export const AVISOS_DIAS_ANTES = [7, 2];

// La vispera (sprint 5): el dia anterior, a los trabajos YA COORDINADOS, se les
// avisa quienes van. Se guarda en trabajos_avisos como el aviso de 1 dia
// antes, asi que AVISOS_DIAS_ANTES no puede incluir el 1: se pisarian.
export const VISPERA_DIAS_ANTES = 1;

// Un aviso que no llego a nadie (tipicamente: nadie tiene las notificaciones
// activadas) se reintenta en las corridas siguientes, hasta este total.
export const MAX_INTENTOS_AVISO = 3;

// El aviso para confirmar (novedades mensuales) sale el dia DESPUES del
// trabajo, a Operaciones. Se guarda en trabajos_avisos con dias_antes = -1.
export const CONFIRMAR_DIAS_ANTES = -1;

// 'HH:MM' de 00:00 a 23:59, como lo manda un <input type="time">.
export const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// 'hecho' en la base; en pantalla, "Confirmado": un trabajo se da por hecho
// cuando Operaciones confirma al dia siguiente como salio.
export const ESTADO_LABEL = {
    pendiente: 'Sin coordinar',
    coordinado: 'Coordinado',
    hecho: 'Confirmado',
    cancelado: 'Cancelado',
};

// La fecha de hoy en Argentina, como 'YYYY-MM-DD'. No usar
// new Date().toISOString(): eso es UTC, y despues de las 21 ya es mañana.
export const hoyArgentina = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

// Las fechas se operan en UTC a mediodia, para que ni el huso horario ni un
// cambio de horario corran el resultado un dia.
const aUTC = (ymd) => {
    const [a, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
    return Date.UTC(a, m - 1, d, 12);
};
export const sumarDias = (ymd, n) => new Date(aUTC(ymd) + n * 86400000).toISOString().slice(0, 10);
export const diasEntre = (desde, hasta) => Math.round((aUTC(hasta) - aUTC(desde)) / 86400000);

// 'YYYY-MM-DD' -> '15/10/2026'. Se parte el string y no se usa Date: en
// Argentina new Date('2026-10-15') cae un dia antes.
export function fmtFecha(ymd) {
    if (!ymd) return '';
    const [a, m, d] = String(ymd).slice(0, 10).split('-');
    return a && m && d ? `${d}/${m}/${a}` : '';
}

// '08:30:00' (como lo devuelve la base) o '08:30' -> '8:30 h'. Vacio si el
// trabajo no tiene hora: los cargados antes de que se pidiera.
export function fmtHora(hora) {
    if (!hora) return '';
    const [h, m] = String(hora).split(':');
    return h && m ? `${Number(h)}:${m} h` : '';
}

// Minutos de 'HH:MM' o 'HH:MM:SS'. null si no se puede leer.
function aMinutos(hora) {
    if (!hora) return null;
    const [h, m] = String(hora).split(':').map(Number);
    return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null;
}

// Cuanto dura un trabajo, en minutos. Si la hora de fin es menor o igual que
// la de inicio, termina al dia siguiente: de 22 a 2 h son 4 horas, y de 8 a
// 8 h, 24. null si falta alguna de las dos (trabajos viejos sin hora de fin).
export function minutosTrabajo(horaInicio, horaFin) {
    const ini = aMinutos(horaInicio);
    const fin = aMinutos(horaFin);
    if (ini === null || fin === null) return null;
    return fin > ini ? fin - ini : fin + 1440 - ini;
}

// 240 -> '4 h'; 330 -> '5 h 30 min'; 45 -> '45 min'.
export function fmtDuracion(minutos) {
    if (minutos === null || minutos === undefined) return '';
    const h = Math.floor(minutos / 60);
    const m = minutos % 60;
    if (!h) return `${m} min`;
    return m ? `${h} h ${m} min` : `${h} h`;
}

// 330 -> 5.5. Para el Excel, donde las horas se tienen que poder sumar.
export function horasDecimal(minutos) {
    if (minutos === null || minutos === undefined) return null;
    return Math.round((minutos / 60) * 100) / 100;
}

// '13:00' -> '13'; '08:30' -> '8:30'. Sin la 'h': la pone fmtHorario.
function horaCorta(hora) {
    const [h, m] = String(hora).split(':');
    return m === '00' ? String(Number(h)) : `${Number(h)}:${m}`;
}

// '13 a 17 h', '8:30 a 13 h'. Sin hora de fin (trabajos viejos): '13 a ? h'.
export function fmtHorario(horaInicio, horaFin) {
    if (!horaInicio) return '';
    return `${horaCorta(horaInicio)} a ${horaFin ? horaCorta(horaFin) : '?'} h`;
}

// Un trabajo se confirma desde su dia en adelante, nunca antes. Uno ya
// confirmado se puede volver a confirmar (corregir); uno cancelado, no.
export function puedeConfirmar(t, hoy) {
    return ['pendiente', 'coordinado', 'hecho'].includes(t?.estado)
        && Boolean(t?.fecha) && String(t.fecha).slice(0, 10) <= hoy;
}

// El aviso del dia siguiente a Operaciones.
export function textoAvisoConfirmar({ titulo, servicio, hora_inicio, hora_fin, asignados }) {
    const gente = !asignados ? 'sin operarios anotados'
        : asignados === 1 ? '1 operario' : `${asignados} operarios`;
    return {
        titulo: `¿Salió como estaba previsto? ${titulo}`,
        cuerpo: `${servicio} · ayer ${fmtHorario(hora_inicio, hora_fin)} · ${gente}`,
    };
}

// "Pérez, Juan (leg. 123)": asi se muestra un operario en la pantalla y asi
// queda escrito en el historial.
export function nombreOperario(e) {
    if (!e) return '';
    const nombre = [e.apellido, e.nombre].filter(Boolean).join(', ') || `Empleado ${e.id}`;
    return e.legajo ? `${nombre} (leg. ${e.legajo})` : nombre;
}
