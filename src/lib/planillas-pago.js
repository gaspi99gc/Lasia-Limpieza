// Planillas de pago (/pagos): reglas del import del Excel.

// La fila del pie con la suma de todo no es un operario. Cada planilla la
// titula distinto: "TOTAL", "SUMA" o, en la de adicionales, "MONTO A PAGAR"
// (repite el titulo de la columna). Si entra como operario, el total se suma
// a si mismo y la planilla da el doble. El \b deja pasar apellidos como
// MONTOYA o SUMARAN.
export function esFilaTotal(operario) {
    return /^(total|totales|suma|sumatoria|monto|importe)\b/i.test(String(operario ?? '').trim());
}
