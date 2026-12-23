// Planillas de pago (/pagos): reglas del import del Excel.

// La fila del pie con la suma de todo no es un operario. Cada planilla la
// titula distinto: "TOTAL", "SUMA" o, en la de adicionales, "MONTO A PAGAR"
// (repite el titulo de la columna). Si entra como operario, el total se suma
// a si mismo y la planilla da el doble. El \b deja pasar apellidos como
// MONTOYA o SUMARAN.
export function esFilaTotal(operario) {
    return /^(total|totales|suma|sumatoria|monto|importe)\b/i.test(String(operario ?? '').trim());
}

export const TIPOS_PLANILLA = ['adicional', 'horas_extras', 'liquidacion_final', 'adelanto'];
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

const textoLimpio = (v) => (typeof v === 'string' ? v.trim() : '');

// Lo que manda la pantalla al crear o editar una planilla. Devuelve
// { planilla } lista para guardar o { error } con el mensaje para el usuario.
//
// Sin operarios no se acepta: editar reemplaza todas las líneas, así que un
// pedido sin ellas dejaba la planilla vacía.
export function validarPlanilla(body) {
    const { tipo, nombre, fecha, lines } = body || {};
    if (!TIPOS_PLANILLA.includes(tipo)) return { error: 'Tipo de pago inválido' };
    if (!textoLimpio(nombre)) return { error: 'El nombre de la planilla es obligatorio' };
    if (!FECHA_RE.test(fecha || '')) return { error: 'La fecha es obligatoria (formato YYYY-MM-DD)' };
    const lineas = (Array.isArray(lines) ? lines : [])
        .map((l) => ({ operario: textoLimpio(l?.operario), monto: Number(l?.monto) }))
        .filter((l) => l.operario && Number.isFinite(l.monto) && l.monto >= 0);
    if (!lineas.length) return { error: 'La planilla no tiene ningún operario con un monto válido' };
    return { planilla: { tipo, nombre: textoLimpio(nombre), fecha, lineas } };
}

// Un adelanto suelto que se suma a una planilla que ya existe.
export function validarLinea(body) {
    const operario = textoLimpio(body?.operario);
    const monto = Number(body?.monto);
    if (!operario) return { error: 'Falta el operario' };
    if (!Number.isFinite(monto) || monto <= 0) return { error: 'El monto tiene que ser mayor a cero' };
    return { linea: { operario, monto } };
}

// Lo que devuelve la API despues de guardar.
export function resumenPlanilla(id, { tipo, nombre, fecha, lineas }) {
    return {
        id, tipo, nombre, fecha,
        cantidad_operarios: lineas.length,
        total: lineas.reduce((acc, l) => acc + l.monto, 0),
    };
}
