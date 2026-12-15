// Lectura de la hoja TARDES de la planilla PRESENTISMO (2026-12-14). Columnas:
// fecha, nombre, tiempo. El tiempo viene en horas decimales (0,25 = 15 min) o,
// si la planilla pasa a anotarlo como hora, "0:15". Lógica pura, sin imports
// con '@/': la usan la API de importación y `npm test`.
import { buildEmployeeMatcher, normText, nombreParaMatch } from './operativo-import.js';
import { INICIO_TARDANZAS, minutosValidos } from './tardanzas.js';

// Horas decimales (0.25, '0,5') o reloj ('0:15', '1:30', '0:15:00') →
// minutos. null si no da un tiempo válido (de a 15, hasta 4 horas).
export function minutosDePlanilla(valor) {
    const txt = String(valor ?? '').trim();
    if (!txt) return null;
    let minutos;
    const reloj = txt.match(/^(\d{1,2}):(\d{2})(?::00)?$/);
    if (reloj) {
        minutos = Number(reloj[1]) * 60 + Number(reloj[2]);
    } else {
        const horas = Number(txt.replace(',', '.'));
        if (!Number.isFinite(horas)) return null;
        minutos = Math.round(horas * 60);
    }
    return minutosValidos(minutos) ? minutos : null;
}

// Mismo criterio que parseFecha de la importación de faltas: fecha real
// (2026-12-01), número de serie de Excel (46352, lo normal al guardar la hoja
// sola) o "3-Dec" sin año (se asume el año del archivo).
const MES = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function desdeSerialExcel(n) {
    const d = new Date(Math.round((n - 25569) * 86400 * 1000)); // 25569 = 1970-01-01 en serie Excel
    if (Number.isNaN(d.getTime())) return null;
    const anio = d.getUTCFullYear();
    if (anio < 2020 || anio > 2100) return null; // no era una fecha
    return `${anio}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function parseFechaPlanilla(valor, anio) {
    const txt = String(valor ?? '').trim();
    if (!txt) return null;
    const iso = txt.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    if (/^\d{5}$/.test(txt)) return desdeSerialExcel(Number(txt));
    const m = txt.match(/^(\d{1,2})-([A-Za-z]{3})/);
    if (!m) return null;
    const mes = MES[m[2].toLowerCase()];
    return mes ? `${anio}-${String(mes).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}` : null;
}

// El PRESENTISMO muestra la fecha como "3-Dec" (formato d-mmm), sin año, y
// la hoja arranca en 2025: con el año del archivo, el 3/12/2025 pasaba por
// 3/12/2026. Por eso, si la celda guarda una fecha de verdad (un número de
// serie), se usa ese número, que sí trae el año. El resto de la fila sigue
// saliendo del texto (el tiempo se lee como se ve: 0,25).
// formateadas y crudas: la misma hoja leída con raw: false y con raw: true.
export function conFechaReal(formateadas, crudas) {
    return (formateadas || []).map((fila, i) => {
        const serie = crudas?.[i]?.[0];
        if (typeof serie !== 'number' || !Number.isFinite(serie)) return fila;
        return [String(Math.floor(serie)), ...fila.slice(1)];
    });
}

// filas: [fecha, nombre, tiempo] sin la fila de encabezados. Solo entra lo
// que va del 26/11/2026 a hoy. Los tiempos raros (7,5; 22,5…) no se importan:
// quedan para revisar. Misma persona y día dos veces: se toma la primera.
export function leerFilasTardes(filas, { anio, hoy }) {
    const registros = [];
    const paraRevisar = [];
    const vistas = new Set();
    let anteriores = 0;
    let futuras = 0;
    let repetidas = 0;
    for (const fila of filas || []) {
        const fecha = parseFechaPlanilla(fila?.[0], anio);
        const nombre = String(fila?.[1] ?? '').trim();
        if (!nombre) continue;
        if (!fecha) {
            // Con nombre y algo anotado pero la fecha no se entiende: que se
            // vea, en vez de perderse sin aviso.
            const fechaTexto = String(fila?.[0] ?? '').trim();
            const valor = String(fila?.[2] ?? '').trim();
            if (fechaTexto || valor) paraRevisar.push({ fecha: null, fechaTexto, nombre, valor });
            continue;
        }
        if (fecha < INICIO_TARDANZAS) { anteriores++; continue; }
        if (fecha > hoy) { futuras++; continue; }
        const minutos = minutosDePlanilla(fila?.[2]);
        if (minutos === null) {
            paraRevisar.push({ fecha, nombre, valor: String(fila?.[2] ?? '').trim() });
            continue;
        }
        const clave = `${fecha}|${normText(nombreParaMatch(nombre))}`;
        if (vistas.has(clave)) { repetidas++; continue; }
        vistas.add(clave);
        registros.push({ fecha, nombre, minutos });
    }
    return { registros, anteriores, futuras, repetidas, paraRevisar };
}

// Nombres (normalizados, en los dos órdenes) que comparten 2 o más activos.
// El matcher de la importación se quedaría con el primero: esos no se
// importan, se cargan a mano.
export function nombresRepetidos(employees) {
    const cuenta = new Map();
    for (const e of employees || []) {
        if (e.estado_empleado !== 'Activo') continue;
        const claves = new Set([normText(`${e.apellido} ${e.nombre}`), normText(`${e.nombre} ${e.apellido}`)]);
        for (const c of claves) if (c) cuenta.set(c, (cuenta.get(c) || 0) + 1);
    }
    return new Set([...cuenta].filter(([, n]) => n >= 2).map(([c]) => c));
}

// Cada fila a una persona del legajo. Si dos activos se llaman igual, el
// matcher se quedaría con el primero: esa fila no se importa, se carga a mano.
// Si la persona ya estaba dada de baja ese día, tampoco (mismo criterio que la
// carga a mano). Dos formas de escribir el mismo nombre el mismo día: una sola.
export function asignarLegajos(registros, employees) {
    const match = buildEmployeeMatcher(employees || []);
    const repetidos = nombresRepetidos(employees);
    const asignados = [];
    const sinLegajo = [];
    const nombreRepetido = [];
    const deBaja = [];
    const vistas = new Set();
    let repetidas = 0;
    for (const r of registros || []) {
        if (repetidos.has(normText(nombreParaMatch(r.nombre)))) { nombreRepetido.push(r); continue; }
        const e = match(r.nombre);
        if (!e) { sinLegajo.push(r); continue; }
        const baja = e.fecha_baja ? String(e.fecha_baja).slice(0, 10) : null;
        if (baja && baja < r.fecha) { deBaja.push({ ...r, fecha_baja: baja }); continue; }
        const clave = `${r.fecha}|${e.id}`;
        if (vistas.has(clave)) { repetidas++; continue; }
        vistas.add(clave);
        asignados.push({ ...r, employee_id: e.id });
    }
    return { asignados, sinLegajo, nombreRepetido, deBaja, repetidas };
}

// Las filas que caen en un día con licencia. Se importan igual (el total
// tiene que dar como en la planilla), pero el previo las muestra.
// licencias: Map(employee_id -> [{ tipo, desde, hasta }]).
export function enDiasDeLicencia(registros, licencias) {
    const out = [];
    for (const r of registros || []) {
        const l = (licencias?.get(Number(r.employee_id)) || []).find(x => x.desde <= r.fecha && x.hasta >= r.fecha);
        if (l) out.push({ ...r, licencia: l.tipo });
    }
    return out;
}

// Contra lo que ya hay en la base (vigentes y anuladas) para esa persona y
// día: la de la app siempre gana, lo ya importado no se duplica y lo anulado
// en la app no vuelve.
export function clasificarContraBase(registros, existentes) {
    const porClave = new Map();
    for (const x of existentes || []) {
        const clave = `${x.fecha}|${Number(x.employee_id)}`;
        const prev = porClave.get(clave) || { app: false, planilla: false, anulada: false };
        if (x.anulada_at) prev.anulada = true;
        else if (x.origen === 'planilla') prev.planilla = true;
        else prev.app = true;
        porClave.set(clave, prev);
    }
    const nuevas = [];
    let yaApp = 0;
    let yaImportadas = 0;
    let anuladas = 0;
    for (const r of registros || []) {
        const e = porClave.get(`${r.fecha}|${Number(r.employee_id)}`);
        if (e?.app) yaApp++;
        else if (e?.planilla) yaImportadas++;
        else if (e?.anulada) anuladas++;
        else nuevas.push(r);
    }
    return { nuevas, yaApp, yaImportadas, anuladas };
}
