// Faltantes de los pedidos de insumos: lo que el proveedor no entregó.
// Compras anota cuánto faltó de cada insumo, saca el informe por proveedor y
// con eso gestiona el descuento en la factura. El KPI de gasto resta lo que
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

/** Cantidad de faltantes y monto por proveedor, el de más monto primero. */
export function totalesPorProveedor(filas) {
    const acc = new Map();
    for (const f of filas) {
        const t = acc.get(f.proveedor) || { proveedor: f.proveedor, faltantes: 0, monto: 0 };
        t.faltantes += 1;
        t.monto += Number(f.monto) || 0;
        acc.set(f.proveedor, t);
    }
    return [...acc.values()].sort((a, b) => b.monto - a.monto);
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
