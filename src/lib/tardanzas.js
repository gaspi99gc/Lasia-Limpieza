// Tardanzas de operarios (2026-12-14): una por persona y día, en minutos de a
// 15. Lógica pura, sin imports con '@/': la usan la API, las pantallas y
// `npm test`. Ver docs/superpowers/specs/2026-12-14-tardanzas-design.md

// Primer día que se carga (inicio del período 26/11–25/12). Nada antes: ni la
// carga, ni la importación de la planilla, ni las flechas de las pantallas.
export const INICIO_TARDANZAS = '2026-11-26';
export const PRIMER_PERIODO = '2026-12';
export const MAX_MINUTOS = 240;
export const BLOQUES_RAPIDOS = [15, 30, 45, 60];
export const BLOQUES_OTRO = Array.from({ length: (MAX_MINUTOS - 60) / 15 }, (_, i) => 75 + i * 15);

export const ROLES_ESCRITURA_TARDANZAS = ['operaciones', 'admin'];
export const ROLES_LECTURA_TARDANZAS = ['operaciones', 'admin', 'jefe_operativo', 'rrhh', 'direccion'];

// La hoja TARDES sola pesa ~400 KB. Vercel corta las subidas en ~4,5 MB antes
// de llegar a la ruta, asi que el limite se mira tambien en el navegador.
export const MAX_BYTES_PLANILLA = 4 * 1024 * 1024;
export const MENSAJE_ARCHIVO_GRANDE = 'El archivo es demasiado grande. Parece el PRESENTISMO completo: '
    + 'abrilo, hacé clic derecho en la pestaña TARDES → Mover o copiar → '
    + 'Nuevo libro, y guardá esa hoja sola. Queda en menos de 1 MB.';

// Minutos → reloj: 15 → '0:15', 90 → '1:30', 3150 → '52:30'. Nunca 0,25.
export function fmtTiempo(minutos) {
    const m = Math.max(0, Math.round(Number(minutos) || 0));
    return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

export function minutosValidos(m) {
    return Number.isInteger(m) && m >= 15 && m <= MAX_MINUTOS && m % 15 === 0;
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
function fechaValida(f) {
    if (typeof f !== 'string' || !YMD_RE.test(f)) return false;
    const d = new Date(`${f}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f;
}

// Mensaje de error o null. hoy: 'YYYY-MM-DD' en Argentina.
export function validarTardanza({ fecha, minutos }, hoy) {
    if (!fechaValida(fecha)) return 'Fecha inválida.';
    if (fecha < INICIO_TARDANZAS) return 'Las tardanzas se cargan desde el 26/11/2026.';
    if (fecha > hoy) return 'No se puede cargar una tardanza a futuro.';
    if (!minutosValidos(minutos)) return 'El tiempo va de a 15 minutos, hasta 4 horas.';
    return null;
}

// Una fila por persona: veces, tiempo total y sus días. Orden: más veces,
// después más tiempo, después nombre.
export function resumenPorPersona(tardanzas) {
    const porPersona = new Map();
    for (const t of tardanzas || []) {
        let p = porPersona.get(t.employee_id);
        if (!p) {
            p = { employee_id: t.employee_id, nombre: t.nombre, legajo: t.legajo, cuil: t.cuil, veces: 0, minutos: 0, dias: [] };
            porPersona.set(t.employee_id, p);
        }
        p.veces += 1;
        p.minutos += Number(t.minutos) || 0;
        p.dias.push({ id: t.id, fecha: t.fecha, minutos: t.minutos, origen: t.origen, nota: t.nota });
    }
    const lista = [...porPersona.values()];
    for (const p of lista) p.dias.sort((a, b) => a.fecha.localeCompare(b.fecha));
    return lista.sort((a, b) => b.veces - a.veces || b.minutos - a.minutos
        || String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
}

// Para la tarjeta del legajo. Faltas por día (dos turnos el mismo día = un día
// de falta); las de días con licencia van aparte.
export function resumenAsistencia(faltas, tardanzas) {
    const dias = new Set();
    const diasLicencia = new Set();
    let faltasHoras = 0;
    for (const f of faltas || []) {
        if (f.licencia) { diasLicencia.add(f.fecha); continue; }
        dias.add(f.fecha);
        faltasHoras += Number(f.horas) || 0;
    }
    const lista = tardanzas || [];
    return {
        faltasDias: dias.size,
        faltasHoras,
        licenciaDias: diasLicencia.size,
        tardanzas: lista.length,
        tardanzasMinutos: lista.reduce((s, t) => s + (Number(t.minutos) || 0), 0),
    };
}

// Libro de Excel con dos hojas. El tiempo va como hora de Excel (fracción de
// día con formato [h]:mm): se lee 0:15 y los totales suman en el propio Excel.
// Recibe el módulo xlsx; no descarga (eso lo hace downloadWorkbook).
const FORMATO_HORA = '[h]:mm';
const ORIGEN = { app: 'App', planilla: 'Planilla' };
const fechaDMA = (f) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
const numOVacio = (v) => (v === null || v === undefined || v === '' ? '' : (Number.isFinite(Number(v)) ? Number(v) : v));

function hojaConHoras(XLSX, filas, columnaHora, anchos) {
    const ws = XLSX.utils.aoa_to_sheet(filas);
    for (let r = 1; r < filas.length; r++) {
        const celda = ws[XLSX.utils.encode_cell({ r, c: columnaHora })];
        if (celda && celda.t === 'n') celda.z = FORMATO_HORA;
    }
    ws['!cols'] = anchos.map((wch) => ({ wch }));
    return ws;
}

export function armarLibroTardanzas(XLSX, resumen) {
    const filasResumen = [['Persona', 'Legajo', 'CUIL', 'Veces', 'Tiempo total']];
    const filasDetalle = [['Fecha', 'Persona', 'Legajo', 'Tiempo', 'Origen', 'Nota']];
    for (const p of resumen || []) {
        filasResumen.push([p.nombre || '', numOVacio(p.legajo), p.cuil || '', p.veces, p.minutos / 1440]);
        for (const d of p.dias) {
            filasDetalle.push([fechaDMA(d.fecha), p.nombre || '', numOVacio(p.legajo), (Number(d.minutos) || 0) / 1440,
                ORIGEN[d.origen] || d.origen || '', d.nota || '']);
        }
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, hojaConHoras(XLSX, filasResumen, 4, [34, 10, 16, 8, 13]), 'Resumen');
    XLSX.utils.book_append_sheet(wb, hojaConHoras(XLSX, filasDetalle, 3, [12, 34, 10, 9, 10, 40]), 'Detalle');
    return wb;
}

// Nombres que comparten dos o más personas de la lista: en el buscador se les
// suma el legajo para poder elegir a la correcta.
export function nombresDuplicados(personas) {
    const cuenta = new Map();
    for (const p of personas || []) cuenta.set(p.nombre, (cuenta.get(p.nombre) || 0) + 1);
    return new Set([...cuenta].filter(([, n]) => n >= 2).map(([n]) => n));
}
