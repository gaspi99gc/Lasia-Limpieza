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

// Busca en todo lo que se ve de la fila, también en los servicios.
export function buscarClientes(clientes, q) {
    return (clientes || []).filter((c) => matchesSearch(q, [
        ...CAMPOS.map((k) => c[k] || ''),
        ...(c.servicios || []).map((s) => s.name || ''),
    ]));
}
