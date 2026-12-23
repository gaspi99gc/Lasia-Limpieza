// Faltantes de los pedidos de insumos: lo que el proveedor no entregó.
// Compras anota cuánto faltó de cada insumo, saca el informe por servicio y
// con eso gestiona el descuento en la factura de cada servicio. El KPI de gasto resta lo que
// faltó, porque no se paga (decisión del 2026-12-23).
//
// Sin imports: lo usan las rutas de la API y los tests.

/**
 * Valida la cantidad que faltó de un insumo.
 * Vacío, 0 o nada = llegó todo (se borra el faltante). Acepta coma decimal.
 * @returns {{ ok: true, valor: number|null } | { ok: false, error: string }}
 */
export function validarFaltante(valor, cantidad) {
    if (valor == null) return { ok: true, valor: null };
    const texto = String(valor).trim().replace(',', '.');
    if (texto === '') return { ok: true, valor: null };
    const n = Number(texto);
    if (!Number.isFinite(n) || n < 0) {
        return { ok: false, error: 'La cantidad que faltó tiene que ser un número.' };
    }
    if (n === 0) return { ok: true, valor: null };
    if (n > Number(cantidad)) {
        return { ok: false, error: `No puede faltar más de lo pedido (${cantidad}).` };
    }
    return { ok: true, valor: n };
}

/** Lo que llegó de verdad: lo pedido menos lo que faltó, nunca negativo. */
export function cantidadRecibida(item) {
    const cantidad = Number(item?.cantidad) || 0;
    const falto = Number(item?.cantidad_faltante) || 0;
    return Math.max(0, cantidad - falto);
}

/** Cantidad de faltantes y monto por servicio, en orden alfabético. */
export function totalesPorServicio(filas) {
    const acc = new Map();
    for (const f of filas) {
        const t = acc.get(f.servicio) || { servicio: f.servicio, faltantes: 0, monto: 0 };
        t.faltantes += 1;
        t.monto += Number(f.monto) || 0;
        acc.set(f.servicio, t);
    }
    return [...acc.values()].sort((a, b) => a.servicio.localeCompare(b.servicio, 'es'));
}

/**
 * Primera hoja del Excel, para que Compras lo pase a limpio: cada servicio
 * con su encabezado, sus insumos, el subtotal y una fila en blanco; al final
 * el total. 'fecha' formatea la fecha del pedido.
 */
export function hojaExcelPorServicio(filas, fecha = (f) => f || '') {
    const porServicio = new Map();
    for (const f of filas) {
        if (!porServicio.has(f.servicio)) porServicio.set(f.servicio, []);
        porServicio.get(f.servicio).push(f);
    }
    const vacias = ['', '', '', '', '', '', ''];
    const hoja = [];
    let total = 0;
    for (const t of totalesPorServicio(filas)) {
        hoja.push([t.servicio]);
        hoja.push(['Pedido', 'Fecha', 'Insumo', 'Unidad', 'Proveedor', 'Cantidad pedida', 'Faltó', 'Precio unitario', 'Monto']);
        for (const f of porServicio.get(t.servicio)) {
            hoja.push([f.request_id, fecha(f.fecha), f.insumo, f.unidad, f.proveedor, f.pedido, f.falto, f.precio || '', f.monto]);
        }
        hoja.push([...vacias, 'Subtotal', t.monto]);
        hoja.push([]);
        total += t.monto;
    }
    hoja.push([...vacias, 'TOTAL', total]);
    return hoja;
}

/** Insumos de un pedido con faltante anotado (los eliminados no cuentan). */
export function contarFaltantes(items) {
    return (items || []).filter((it) => !it.eliminado && Number(it.cantidad_faltante) > 0).length;
}

const normalizar = (texto) => String(texto || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/**
 * Pedidos de la pestaña Registrar: solo los ya enviados al proveedor (o
 * cerrados), porque antes no hay entrega. La búsqueda encuentra el número de
 * pedido por cómo empieza (con o sin #) o cualquier parte del servicio, sin
 * mayúsculas ni tildes. Respeta el orden en que llegan.
 */
export function pedidosParaRegistrar(pedidos, busqueda) {
    const enviados = (pedidos || []).filter((p) => p.status && p.status !== 'pendiente');
    const q = normalizar(busqueda).replace(/^#/, '');
    if (!q) return enviados;
    const esNumero = /^\d+$/.test(q);
    return enviados.filter((p) =>
        (esNumero && String(p.id).startsWith(q))
        || normalizar(p.service_name).includes(q));
}

/**
 * Días enteros de hora argentina (UTC-3) en UTC: [start, end), con 'desde' y
 * 'hasta' (YYYY-MM-DD) incluidos. El mismo criterio que los remitos.
 */
export function rangoArgentinaUTC(desde, hasta) {
    const [fy, fm, fd] = desde.split('-').map(Number);
    const [ty, tm, td] = hasta.split('-').map(Number);
    return {
        start: new Date(Date.UTC(fy, fm - 1, fd, 3)).toISOString(),
        end: new Date(Date.UTC(ty, tm - 1, td + 1, 3)).toISOString(),
    };
}
