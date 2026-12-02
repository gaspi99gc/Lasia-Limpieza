// Clientes (2026-12-02): el Excel de contactos de Compras pasado a la app.
// Una fila por cliente, con las mismas columnas del Excel y texto libre, para
// que se siga manejando igual. Cada cliente tiene sus servicios
// (services.client_id). Lógica pura, sin imports con '@/': la usan la API,
// la pantalla y `npm test`.
import { matchesSearch } from './search.js';

export const CAMPOS = ['nombre', 'contacto', 'contacto_2', 'mails', 'direccion', 'cuit'];

// Solo los campos de la tabla, recortados; lo vacío queda null. El nombre es
// lo único obligatorio.
export function limpiarCliente(body) {
    const datos = {};
    for (const c of CAMPOS) {
        const v = typeof body?.[c] === 'string' ? body[c].trim() : '';
        datos[c] = v || null;
    }
    if (!datos.nombre) return { error: 'El nombre del cliente es obligatorio.' };
    return { datos };
}

// Ids de servicios: enteros positivos, sin repetir.
export function limpiarIds(arr) {
    if (!Array.isArray(arr)) return [];
    const ids = arr.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    return [...new Set(ids)];
}

// El texto tal cual lo cargaron, partido para mostrar los mails como links:
// "tere: a@b.com (retenciones)" -> texto, mail, texto. No se pierde nada de lo
// escrito alrededor.
const MAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
export function partesConMails(texto) {
    const s = String(texto ?? '');
    const partes = [];
    let desde = 0;
    for (const m of s.matchAll(MAIL_RE)) {
        if (m.index > desde) partes.push({ texto: s.slice(desde, m.index) });
        partes.push({ mail: m[0] });
        desde = m.index + m[0].length;
    }
    if (desde < s.length) partes.push({ texto: s.slice(desde) });
    return partes;
}

// Los mails de a uno por renglón, para que se lean enteros (2026-12-02). Se
// corta en ";" y en los saltos de línea, y si en un mismo pedazo quedan dos
// mails seguidos también se separan. Lo escrito al lado de un mail
// ("(produccion)") queda en su renglón; los separadores y las comillas que
// quedan sueltas en los bordes al copiar del Excel se van.
const BORDE_INICIO = /^[\s,;/'"´`]+/;
const BORDE_FIN = /[\s,;/'"´`]+$/;
function limpiarLinea(partes) {
    const out = partes.map((p) => ({ ...p }));
    if (out.length && out[0].texto != null) out[0].texto = out[0].texto.replace(BORDE_INICIO, '');
    const ultima = out[out.length - 1];
    if (ultima && ultima.texto != null) ultima.texto = ultima.texto.replace(BORDE_FIN, '');
    return out.filter((p) => p.mail || p.texto);
}
export function lineasDeMails(texto) {
    const lineas = [];
    for (const pedazo of String(texto ?? '').split(/[;\n]+/)) {
        let linea = [];
        const cerrar = () => { const l = limpiarLinea(linea); if (l.length) lineas.push(l); };
        for (const p of partesConMails(pedazo)) {
            if (p.mail && linea.some((x) => x.mail)) { cerrar(); linea = []; }
            linea.push(p);
        }
        cerrar();
    }
    return lineas;
}

// Busca en todo lo que se ve de la fila, también en los servicios.
export function buscarClientes(clientes, q) {
    return (clientes || []).filter((c) => matchesSearch(q, [
        ...CAMPOS.map((k) => c[k] || ''),
        ...(c.servicios || []).map((s) => s.name || ''),
    ]));
}
