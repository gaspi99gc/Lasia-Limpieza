'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import RegistrarFaltantes from '@/components/RegistrarFaltantes';
import { totalesPorServicio } from '@/lib/faltantes';
import { formatArgentinaDate, formatArgentinaDateTime, getArgentinaDateStamp, parseAppDate } from '@/lib/datetime';
import { notify } from '@/lib/toast';
import { downloadWorkbook } from '@/lib/xlsx-download';

// Faltantes: lo que el proveedor no entregó, para descontarlo de la factura de
// cada servicio. Pestaña Registrar (se anota por pedido) e Informe (por servicio).
// También se puede anotar en el detalle de cada pedido, casilla "Faltó".

function correrDias(fecha, dias) {
    const d = parseAppDate(fecha);
    d.setUTCDate(d.getUTCDate() + dias);
    return getArgentinaDateStamp(d);
}

function rangoRapido(modo) {
    const hoy = getArgentinaDateStamp();
    if (modo === 'hoy') return { desde: hoy, hasta: hoy };
    if (modo === 'semana') return { desde: correrDias(hoy, -6), hasta: hoy };
    return { desde: correrDias(hoy, -29), hasta: hoy };
}

const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;
const cant = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });
const fmtYMD = (ymd) => ymd.split('-').reverse().join('/');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

const PESTANAS = [
    { id: 'registrar', label: 'Registrar' },
    { id: 'informe', label: 'Informe por servicio' },
];

export default function FaltantesView() {
    const inicial = rangoRapido('mes');
    const [pestana, setPestana] = useState('registrar');
    const [desde, setDesde] = useState(inicial.desde);
    const [hasta, setHasta] = useState(inicial.hasta);

    const aplicarRango = (modo) => {
        const r = rangoRapido(modo);
        setDesde(r.desde);
        setHasta(r.hasta);
    };

    const rangoValido = desde && hasta && desde <= hasta;

    return (
        <div className="purchases-panel-wide">
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="purchases-header falt-header">
                    <div className="purchases-header-text">
                        <h1>Faltantes</h1>
                        <p>Lo que el proveedor no entregó, para descontarlo de la factura de cada servicio.</p>
                    </div>
                </div>

                <div className="agenda-tabs falt-tabs" role="tablist">
                    {PESTANAS.map((p) => (
                        <button
                            key={p.id}
                            type="button"
                            role="tab"
                            aria-selected={pestana === p.id}
                            onClick={() => setPestana(p.id)}
                        >
                            {p.label}
                        </button>
                    ))}
                </div>

                <div className="card purchases-filters-card">
                    <div className="purchases-date-range">
                        <div className="form-group" style={{ marginBottom: 0 }}>
                            <label>Fecha de carga del pedido</label>
                            <div className="purchases-date-range-row">
                                <div className="purchases-date-range-inputs">
                                    <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} aria-label="Desde" />
                                    <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} aria-label="Hasta" />
                                </div>
                                <div className="purchases-quick-filters">
                                    <button type="button" className="btn btn-secondary" onClick={() => aplicarRango('hoy')}>Hoy</button>
                                    <button type="button" className="btn btn-secondary" onClick={() => aplicarRango('semana')}>Ultimos 7 dias</button>
                                    <button type="button" className="btn btn-secondary" onClick={() => aplicarRango('mes')}>Ultimos 30 dias</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {!rangoValido ? (
                    <div className="falt-vacio falt-vacio-error">
                        {desde && hasta ? 'La fecha "desde" no puede ser posterior a "hasta".' : 'Elegí las dos fechas.'}
                    </div>
                ) : pestana === 'registrar' ? (
                    <RegistrarFaltantes desde={desde} hasta={hasta} />
                ) : (
                    <InformeFaltantes desde={desde} hasta={hasta} />
                )}
            </div>
        </div>
    );
}

function InformeFaltantes({ desde, hasta }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [servicioFiltro, setServicioFiltro] = useState('');

    useEffect(() => {
        let vigente = true;
        (async () => {
            setLoading(true);
            setError('');
            try {
                const q = new URLSearchParams({ date_from: desde, date_to: hasta });
                const res = await fetch(`/api/supply-requests/faltantes?${q}`);
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || 'No se pudo cargar el informe.');
                if (vigente) setData(json);
            } catch (e) {
                if (vigente) { setError(e.message); setData(null); }
            } finally {
                if (vigente) setLoading(false);
            }
        })();
        return () => { vigente = false; };
    }, [desde, hasta]);

    const todas = useMemo(() => data?.filas || [], [data]);
    const servicios = useMemo(() => totalesPorServicio(todas).map((t) => t.servicio), [todas]);
    // Si el servicio elegido no tiene faltantes en las fechas nuevas, se muestran todos.
    const servicioActivo = servicios.includes(servicioFiltro) ? servicioFiltro : '';
    const filas = useMemo(
        () => (servicioActivo ? todas.filter((f) => f.servicio === servicioActivo) : todas),
        [todas, servicioActivo],
    );
    const grupos = useMemo(() => {
        const porServicio = new Map();
        for (const f of filas) {
            if (!porServicio.has(f.servicio)) porServicio.set(f.servicio, []);
            porServicio.get(f.servicio).push(f);
        }
        return totalesPorServicio(filas).map((t) => ({ ...t, filas: porServicio.get(t.servicio) }));
    }, [filas]);
    const total = useMemo(() => filas.reduce((s, f) => s + f.monto, 0), [filas]);
    const sinPrecio = useMemo(() => filas.filter((f) => !f.precio).length, [filas]);

    const bajarExcel = async () => {
        if (!filas.length) { notify.error('No hay faltantes para exportar.'); return; }
        const XLSX = await import('xlsx');

        const resumen = [['Servicio', 'Insumos con faltante', 'Monto']];
        for (const g of grupos) resumen.push([g.servicio, g.faltantes, g.monto]);
        resumen.push(['TOTAL', filas.length, total]);
        const wsResumen = XLSX.utils.aoa_to_sheet(resumen);
        wsResumen['!cols'] = [{ wch: 40 }, { wch: 20 }, { wch: 14 }];

        const detalle = [['Servicio', 'Pedido', 'Fecha', 'Insumo', 'Unidad', 'Proveedor', 'Cantidad pedida', 'Faltó', 'Precio unitario', 'Monto', 'Anotado por', 'Anotado el']];
        for (const g of grupos) {
            for (const f of g.filas) {
                detalle.push([
                    f.servicio, f.request_id, f.fecha ? formatArgentinaDate(f.fecha) : '', f.insumo, f.unidad, f.proveedor,
                    f.pedido, f.falto, f.precio || '', f.monto, f.anotado_por || '', f.anotado_at ? formatArgentinaDateTime(f.anotado_at) : '',
                ]);
            }
            detalle.push([`Subtotal ${g.servicio}`, '', '', '', '', '', '', '', '', g.monto, '', '']);
        }
        detalle.push(['TOTAL', '', '', '', '', '', '', '', '', total, '', '']);
        const wsDetalle = XLSX.utils.aoa_to_sheet(detalle);
        wsDetalle['!cols'] = [{ wch: 34 }, { wch: 8 }, { wch: 11 }, { wch: 32 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 20 }, { wch: 18 }];

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, wsResumen, 'Por servicio');
        XLSX.utils.book_append_sheet(wb, wsDetalle, 'Detalle');
        const serv = servicioActivo ? `_${servicioActivo.replace(/[^\w-]+/g, '_').slice(0, 40)}` : '';
        downloadWorkbook(XLSX, wb, `Faltantes${serv}_${desde}_a_${hasta}.xlsx`);
    };

    if (loading) return <div className="falt-vacio">Cargando faltantes...</div>;
    if (error) return <div className="falt-vacio falt-vacio-error">{error}</div>;
    if (todas.length === 0) {
        return (
            <div className="falt-vacio">
                <strong>No hay faltantes anotados del {fmtYMD(desde)} al {fmtYMD(hasta)}.</strong>
                Se anotan en la pestaña Registrar.
            </div>
        );
    }

    return (
        <>
            <div className="falt-barra">
                <div className="form-group falt-servicio">
                    <label htmlFor="falt-servicio">Servicio</label>
                    <select id="falt-servicio" value={servicioActivo} onChange={(e) => setServicioFiltro(e.target.value)}>
                        <option value="">Todos los servicios ({servicios.length})</option>
                        {servicios.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                </div>
                <button type="button" className="btn btn-primary falt-excel" onClick={bajarExcel}>Excel</button>
            </div>

            <div className="falt-total">
                <span className="falt-total-label">Total a descontar</span>
                <span className="falt-total-monto">{pesos(total)}</span>
                <span className="falt-total-detalle">
                    {servicioActivo ? servicioActivo : plural(grupos.length, 'servicio', 'servicios')} · {plural(filas.length, 'insumo con faltante', 'insumos con faltante')}
                </span>
            </div>
            <p className="falt-nota">
                Montos con el precio actual del catálogo, de referencia: el que vale es el de la factura.
                {sinPrecio > 0 && ` ${plural(sinPrecio, 'insumo sin precio cargado (cuenta $ 0)', 'insumos sin precio cargado (cuentan $ 0)')}.`}
            </p>

            <div className="table-container purchases-table-wrap">
                <table className="table mobile-cards-table falt-tabla">
                    <thead>
                        <tr>
                            <th>Pedido</th>
                            <th>Fecha</th>
                            <th>Insumo</th>
                            <th>Proveedor</th>
                            <th style={{ textAlign: 'right' }}>Pedido</th>
                            <th style={{ textAlign: 'right' }}>Faltó</th>
                            <th style={{ textAlign: 'right' }}>$ unit.</th>
                            <th style={{ textAlign: 'right' }}>$ total</th>
                        </tr>
                    </thead>
                    <tbody>
                        {grupos.map((g) => (
                            <Fragment key={g.servicio}>
                                <tr className="falt-grupo">
                                    <td colSpan="7">
                                        {g.servicio}
                                        <span className="falt-grupo-cuenta">{plural(g.faltantes, 'insumo', 'insumos')}</span>
                                    </td>
                                    <td className="falt-grupo-monto">{pesos(g.monto)}</td>
                                </tr>
                                {g.filas.map((f, i) => (
                                    <tr key={`${f.request_id}-${f.insumo}-${i}`}>
                                        <td data-label="Pedido"><strong>#{f.request_id}</strong></td>
                                        <td data-label="Fecha" style={{ whiteSpace: 'nowrap' }}>{f.fecha ? formatArgentinaDate(f.fecha) : ''}</td>
                                        <td data-label="Insumo">
                                            {f.insumo}
                                            {f.unidad && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{f.unidad}</div>}
                                        </td>
                                        <td data-label="Proveedor">{f.proveedor}</td>
                                        <td data-label="Pedido" style={{ textAlign: 'right' }}>{cant(f.pedido)}</td>
                                        <td data-label="Faltó" style={{ textAlign: 'right', fontWeight: 700, color: 'var(--falto-fg)' }}>{cant(f.falto)}</td>
                                        <td data-label="$ unit." style={{ textAlign: 'right', whiteSpace: 'nowrap', color: f.precio ? 'inherit' : 'var(--text-muted)' }}>{f.precio ? pesos(f.precio) : 'sin precio'}</td>
                                        <td data-label="$ total" style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 600 }}>{pesos(f.monto)}</td>
                                    </tr>
                                ))}
                            </Fragment>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr className="falt-pie">
                            <td colSpan="7" style={{ textAlign: 'right', fontWeight: 700 }}>Total</td>
                            <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--falto-fg)', whiteSpace: 'nowrap' }}>{pesos(total)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </>
    );
}
