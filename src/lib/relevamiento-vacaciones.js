// Relevamiento de vacaciones (pedido del usuario, 2026-12-15): buscar a
// cualquiera por nombre y ver en qué está, sin saltar entre "Para aprobar" y
// "Aprobadas". Una entrada por persona con una etiqueta de estado y, debajo,
// cada pedido con su quincena y su estado.
//
// Lógica pura, sin React, para poder probarla con node --test.

import {
    describirPeriodo, fmtFecha, nombreCobro, cobroSegunSalida, salidaDelCobro,
} from './quincenas-vacaciones.js';

/** La etiqueta de cada persona. `tono` es el color del chip en la pantalla. */
export const ESTADOS_RELEVAMIENTO = {
    pendiente: { label: 'Esperando aprobación', tono: 'ambar' },
    aprobada: { label: 'Aprobada', tono: 'verde' },
    rechazada: { label: 'Rechazada', tono: 'rojo' },
    no_pidio: { label: 'No pidió todavía', tono: 'gris' },
};

/** Cómo se nombra el estado de cada pedido (no de la persona). */
export const TEXTO_ESTADO_PEDIDO = {
    pendiente: 'sin aprobar',
    aprobado: 'aprobado',
    rechazado: 'rechazado',
};

// El ajuste corrige un saldo: no es algo que la persona pidió.
const esPedido = (m) => !m.anulado_at && (m.tipo === 'tomado' || m.tipo === 'pagado');
const vigente = (m) => !m.anulado_at && m.estado !== 'rechazado';

/**
 * Cómo se lee un pedido en la lista.
 * @param m el movimiento
 * @param movimientosDeLaPersona los demás de esa persona: con ellos un cobro
 *   "al salir de vacaciones" encuentra la salida con la que va.
 * @returns {{ titulo: string, detalles: string[], estado: 'pendiente'|'aprobado'|'rechazado' }}
 */
export function describirPedido(m, movimientosDeLaPersona) {
    const detalles = [];
    let titulo;

    if (m.tipo === 'pagado') {
        const n = Number(m.cantidad) || 0;
        titulo = `Cobra ${n} ${n === 1 ? 'día' : 'días'}`;
        // "se pagan en la quincena": la quincena sola se leía como una fecha
        // de vacaciones pendiente (2026-12-15, un cobro en la misma quincena
        // que la 2ª opción ya descartada).
        const sePagan = n === 1 ? 'se paga' : 'se pagan';
        if (m.fecha_cobro) {
            detalles.push(`${sePagan} en la quincena ${nombreCobro(m.fecha_cobro)}`);
        } else {
            const salida = salidaDelCobro(m, (movimientosDeLaPersona || []).filter(vigente));
            const segun = cobroSegunSalida(salida);
            detalles.push(`${sePagan} al salir de vacaciones${segun ? `: ${segun}` : ''}`);
        }
        if (m.pago_at) detalles.push('ya pagado');
    } else if (m.tipo === 'tomado' && m.fecha_desde) {
        titulo = describirPeriodo(m.fecha_desde, m.cantidad);
        // Si el título ya son las fechas (no encaja en una quincena), no se repiten.
        const fechas = `${fmtFecha(m.fecha_desde)} al ${fmtFecha(m.fecha_hasta)}`;
        if (titulo !== fechas) detalles.push(fechas);
        if (m.estado === 'pendiente' && m.fecha_desde_opcion2) {
            detalles.push(`2ª opción: ${describirPeriodo(m.fecha_desde_opcion2, m.cantidad)}`);
        }
        if (m.fecha_desde_original) {
            const como = m.fecha_desde === m.fecha_desde_opcion2 ? 'salió en su 2ª opción' : 'le dieron otra fecha';
            detalles.push(`${como} · había pedido ${describirPeriodo(m.fecha_desde_original, m.cantidad)}`);
        }
    } else {
        titulo = `${m.cantidad} días`;
    }

    if (m.estado === 'rechazado' && m.resuelto_nota) detalles.push(`motivo: ${m.resuelto_nota}`);
    return { titulo, detalles, estado: m.estado };
}

// Orden dentro de una persona: lo que se toma por fecha, después lo que se
// cobra, y lo rechazado al final (sigue a la vista, pero no es lo que vale).
const rango = (m) => (m.estado === 'rechazado' ? 2 : m.tipo === 'pagado' ? 1 : 0);
const porOrden = (a, b) => rango(a) - rango(b)
    || String(a.fecha_desde || a.fecha_cobro || '9999').localeCompare(String(b.fecha_desde || b.fecha_cobro || '9999'))
    || a.id - b.id;

function estadoDe(pedidos) {
    const vigentes = pedidos.filter(vigente);
    if (vigentes.some(m => m.estado === 'pendiente')) return 'pendiente';
    if (vigentes.length) return 'aprobada';
    if (pedidos.length) return 'rechazada';
    return 'no_pidio';
}

/**
 * Una entrada por persona (las filas de /api/vacaciones), en orden alfabético,
 * con `estado` (clave de ESTADOS_RELEVAMIENTO) y `pedidos` (cada movimiento con
 * su titulo, detalles y estado).
 * @param filas las filas de /api/vacaciones
 * @param movimientos /api/vacaciones/movimientos?anulados=1 del período
 */
export function armarRelevamiento(filas, movimientos) {
    const porPersona = new Map();
    for (const m of movimientos || []) {
        if (!esPedido(m)) continue;
        if (!porPersona.has(m.employee_id)) porPersona.set(m.employee_id, []);
        porPersona.get(m.employee_id).push(m);
    }
    return [...(filas || [])]
        .sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'))
        .map(f => {
            const suyos = (porPersona.get(f.employee_id) || []).sort(porOrden);
            return {
                ...f,
                estado: estadoDe(suyos),
                pedidos: suyos.map(m => ({ ...m, ...describirPedido(m, suyos) })),
            };
        });
}

// --- Excel (pedido del usuario, 2026-12-16) ---
//
// Una hoja por situación. "Pendientes" son los que todavía no pidieron nada;
// "Solicitadas", lo que espera a la jefa. Las rechazadas van aparte para que
// nadie quede afuera del archivo. Todas del más antiguo al más nuevo (el
// usuario lo pidió primero para Pendientes y al otro día para el resto).

const HOJAS = [
    { nombre: 'Pendientes', estado: 'no_pidio' },
    { nombre: 'Aprobadas', estado: 'aprobada' },
    { nombre: 'Solicitadas', estado: 'pendiente' },
    { nombre: 'Rechazadas', estado: 'rechazada' },
];

const COLUMNAS = [
    ['Legajo', 9], ['Operario', 34], ['Fecha de ingreso', 15], ['Antigüedad', 11],
    ['Corresponden', 13], ['Le quedan', 10], ['Servicio', 32],
];
const COLUMNA_PEDIDOS = ['Pedidos', 90];

const fechaExcel = (ymd) => (ymd ? fmtFecha(ymd) : '');

// Los pedidos de una persona en una sola celda. El estado de cada uno va
// adelante solo si no son todos iguales, igual que en la pantalla.
function textoPedidos(pedidos) {
    const mezclados = new Set(pedidos.map(m => m.estado)).size > 1;
    return pedidos.map(m => {
        const estado = mezclados ? `${TEXTO_ESTADO_PEDIDO[m.estado] || m.estado}: ` : '';
        return estado + [m.titulo, ...m.detalles].join(' · ');
    }).join(' | ');
}

// Más antigüedad primero; a igual fecha de ingreso, por nombre.
const porAntiguedad = (a, b) => String(a.fecha_ingreso || '9999').localeCompare(String(b.fecha_ingreso || '9999'))
    || String(a.nombre).localeCompare(String(b.nombre), 'es');

/**
 * Las hojas del Excel del relevamiento, sin depender de la librería de Excel.
 * @param personas lo que devuelve armarRelevamiento
 * @returns {{ nombre: string, columnas: string[], anchos: number[], filas: object[] }[]}
 */
export function hojasRelevamiento(personas) {
    return HOJAS.map(({ nombre, estado }) => {
        const conPedidos = estado !== 'no_pidio';
        const cols = conPedidos ? [...COLUMNAS, COLUMNA_PEDIDOS] : COLUMNAS;
        const lista = (personas || []).filter(p => p.estado === estado).sort(porAntiguedad);
        return {
            nombre,
            columnas: cols.map(c => c[0]),
            anchos: cols.map(c => c[1]),
            filas: lista.map(p => ({
                Legajo: p.legajo || '',
                Operario: p.nombre,
                'Fecha de ingreso': fechaExcel(p.fecha_ingreso),
                Antigüedad: p.anios ?? '',
                Corresponden: p.dias ?? '',
                'Le quedan': p.saldo ?? '',
                Servicio: p.servicio || '',
                ...(conPedidos ? { Pedidos: textoPedidos(p.pedidos) } : {}),
            })),
        };
    });
}
