'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatArgentinaDate, formatArgentinaDateTime, getArgentinaDateStamp, parseAppDate } from '@/lib/datetime';
import { notify } from '@/lib/toast';
import { downloadWorkbook } from '@/lib/xlsx-download';

// Informe de faltantes: lo que el proveedor no entregó, para descontarlo de la
// factura. Compras lo anota en el detalle de cada pedido (casilla "Faltó").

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

export default function FaltantesView() {
    const inicial = rangoRapido('mes');
    const [desde, setDesde] = useState(inicial.desde);
    const [hasta, setHasta] = useState(inicial.hasta);
    const [proveedorId, setProveedorId] = useState('');
    const [proveedores, setProveedores] = useState([]);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        fetch('/api/providers')
            .then((r) => (r.ok ? r.json() : []))
            .then((d) => setProveedores(Array.isArray(d) ? d : []))
            .catch(() => setProveedores([]));
    }, []);

    useEffect(() => {
        if (!desde || !hasta) return;
        if (desde > hasta) { setError('La fecha "desde" no puede ser posterior a "hasta".'); setData(null); setLoading(false); return; }
        let vigente = true;
        (async () => {
            setLoading(true);
            setError('');
            try {
                const q = new URLSearchParams({ date_from: desde, date_to: hasta });
                if (proveedorId) q.set('provider_id', proveedorId);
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
    }, [desde, hasta, proveedorId]);

    const filas = useMemo(() => data?.filas || [], [data]);
    const totales = data?.totales || [];
    const total = useMemo(() => filas.reduce((s, f) => s + f.monto, 0), [filas]);
    const sinPrecio = useMemo(() => filas.filter((f) => !f.precio).length, [filas]);
    const nombreProveedor = proveedores.find((p) => String(p.id) === String(proveedorId))?.name;

    const aplicarRango = (modo) => {
        const r = rangoRapido(modo);
        setDesde(r.desde);
        setHasta(r.hasta);
    };

    const bajarExcel = async () => {
        if (!filas.length) { notify.error('No hay faltantes para exportar.'); return; }
        const XLSX = await import('xlsx');
        const rows = filas.map((f) => ({
            Pedido: f.request_id,
            Fecha: f.fecha ? formatArgentinaDate(f.fecha) : '',
            Servicio: f.servicio,
            Insumo: f.insumo,
            Unidad: f.unidad,
            Proveedor: f.proveedor,
            Pedido_cantidad: f.pedido,
            Falto: f.falto,
            'Precio unitario': f.precio || '',
            Monto: f.monto,
            'Anotado por': f.anotado_por || '',
            'Anotado el': f.anotado_at ? formatArgentinaDateTime(f.anotado_at) : '',
        }));
        rows.push({ Pedido: '', Fecha: '', Servicio: '', Insumo: 'TOTAL', Unidad: '', Proveedor: '', Pedido_cantidad: '', Falto: '', 'Precio unitario': '', Monto: total, 'Anotado por': '', 'Anotado el': '' });
        const ws = XLSX.utils.json_to_sheet(rows);
        XLSX.utils.sheet_add_aoa(ws, [['Pedido', 'Fecha', 'Servicio', 'Insumo', 'Unidad', 'Proveedor', 'Cantidad pedida', 'Faltó', 'Precio unitario', 'Monto', 'Anotado por', 'Anotado el']], { origin: 'A1' });
        ws['!cols'] = [{ wch: 8 }, { wch: 11 }, { wch: 28 }, { wch: 32 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 20 }, { wch: 18 }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Faltantes');
        const prov = nombreProveedor ? `_${nombreProveedor}` : '';
        downloadWorkbook(XLSX, wb, `Faltantes${prov}_${desde}_a_${hasta}.xlsx`);
    };

    return (
        <div className="purchases-panel-wide">
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="purchases-header">
                    <div className="purchases-header-text">
                        <h1>Faltantes</h1>
                        <p>Lo que el proveedor no entregó, para descontarlo de la factura. Se anota en el detalle de cada pedido, en la casilla «Faltó».</p>
                    </div>
                    <div className="purchases-header-actions">
                        <button type="button" className="btn btn-primary" onClick={bajarExcel} disabled={loading || !filas.length}>
                            Excel
                        </button>
                    </div>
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
                    <div className="employee-form-grid purchases-filters-grid">
                        <div className="form-group">
                            <label>Proveedor</label>
                            <select value={proveedorId} onChange={(e) => setProveedorId(e.target.value)}>
                                <option value="">Todos los proveedores</option>
                                {proveedores.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </select>
                        </div>
                    </div>
                </div>

                {loading ? (
                    <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>Cargando faltantes...</div>
                ) : error ? (
                    <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--error)', fontWeight: 600 }}>{error}</div>
                ) : filas.length === 0 ? (
                    <div style={{ padding: '3rem 1.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        <div style={{ fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.35rem' }}>
                            No hay faltantes anotados del {fmtYMD(desde)} al {fmtYMD(hasta)}{nombreProveedor ? ` para ${nombreProveedor}` : ''}.
                        </div>
                        Se anotan desde Pedidos de Insumos: Ver detalle → casilla «Faltó».
                    </div>
                ) : (
                    <>
                        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', padding: '1rem 1.25rem 0' }}>
                            {totales.map((t) => (
                                <div key={t.proveedor} style={{ flex: '1 1 180px', border: '1px solid var(--border-color)', borderRadius: '10px', padding: '0.8rem 1rem', background: 'var(--color-surface)' }}>
                                    <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{t.proveedor}</div>
                                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--falto-fg)', marginTop: '0.15rem' }}>{pesos(t.monto)}</div>
                                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t.faltantes} insumo{t.faltantes !== 1 ? 's' : ''} con faltante</div>
                                </div>
                            ))}
                            {totales.length > 1 && (
                                <div style={{ flex: '1 1 180px', border: '1px solid var(--falto-border)', borderRadius: '10px', padding: '0.8rem 1rem', background: 'var(--falto-bg)' }}>
                                    <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--falto-fg)' }}>Total</div>
                                    <div style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--falto-fg)', marginTop: '0.15rem' }}>{pesos(total)}</div>
                                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{filas.length} insumos con faltante</div>
                                </div>
                            )}
                        </div>
                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0.6rem 1.25rem 0' }}>
                            Montos con el precio actual del catálogo, de referencia: el que vale es el de la factura.
                            {sinPrecio > 0 && ` ${sinPrecio} insumo${sinPrecio !== 1 ? 's' : ''} sin precio cargado (cuenta${sinPrecio !== 1 ? 'n' : ''} $ 0).`}
                        </p>

                        <div className="table-container purchases-table-wrap">
                            <table className="table mobile-cards-table">
                                <thead>
                                    <tr>
                                        <th>Pedido</th>
                                        <th>Fecha</th>
                                        <th>Servicio</th>
                                        <th>Insumo</th>
                                        <th>Proveedor</th>
                                        <th style={{ textAlign: 'right' }}>Pedido</th>
                                        <th style={{ textAlign: 'right' }}>Faltó</th>
                                        <th style={{ textAlign: 'right' }}>$ unit.</th>
                                        <th style={{ textAlign: 'right' }}>$ total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filas.map((f, i) => (
                                        <tr key={`${f.request_id}-${f.insumo}-${i}`}>
                                            <td data-label="Pedido"><strong>#{f.request_id}</strong></td>
                                            <td data-label="Fecha" style={{ whiteSpace: 'nowrap' }}>{f.fecha ? formatArgentinaDate(f.fecha) : ''}</td>
                                            <td data-label="Servicio">{f.servicio}</td>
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
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td colSpan="8" style={{ textAlign: 'right', fontWeight: 700 }}>Total</td>
                                        <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--falto-fg)', whiteSpace: 'nowrap' }}>{pesos(total)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
