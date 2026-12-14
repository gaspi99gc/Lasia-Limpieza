// Período de liquidación de RRHH: del 26 al 25 (licencias, suspensiones,
// ingresos, tardanzas; pedido del usuario, 2026-12-01). Se llama por el mes en
// que termina: '2026-12' es del 26/11 al 25/12. Fechas 'YYYY-MM-DD'.

export function moverMes(mes, delta) {
    const [a, m] = mes.split('-').map(Number);
    const total = a * 12 + (m - 1) + delta;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export function periodoDe(dia) {
    const mes = dia.slice(0, 7);
    return Number(dia.slice(8, 10)) >= 26 ? moverMes(mes, 1) : mes;
}

export function rangoPeriodo(mes) {
    return { desde: `${moverMes(mes, -1)}-26`, hasta: `${mes}-25` };
}

// '2026-12' → '26/11 al 25/12'
export function etiquetaPeriodo(mes) {
    const { desde, hasta } = rangoPeriodo(mes);
    const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    return `${dm(desde)} al ${dm(hasta)}`;
}
