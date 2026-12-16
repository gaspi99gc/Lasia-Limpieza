'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { matchesSearch } from '@/lib/search';
import { notify } from '@/lib/toast';
import { downloadWorkbook } from '@/lib/xlsx-download';
import {
    ESTADOS_RELEVAMIENTO, TEXTO_ESTADO_PEDIDO, armarRelevamiento, hojasRelevamiento,
} from '@/lib/relevamiento-vacaciones';

// Relevamiento (pedido del usuario, 2026-12-15): todos los activos en una sola
// lista, para buscar a cualquiera por nombre y ver en qué está, sin saltar
// entre "Para aprobar" y "Aprobadas". Una fila por persona: la etiqueta dice
// la situación y debajo va cada pedido con su quincena.

// Los mismos colores que las marcas de Aprobadas.
const TONOS = {
    ambar: ['#B45309', 'rgba(180,83,9,0.14)'],
    verde: ['#15803D', 'rgba(21,128,61,0.13)'],
    rojo: ['#DC2626', 'rgba(220,38,38,0.13)'],
    gris: ['var(--text-muted)', 'var(--color-muted-surface)'],
};

// Cómo se nombra el estado de cada pedido (no de la persona).
const ESTADO_PEDIDO = {
    pendiente: { texto: TEXTO_ESTADO_PEDIDO.pendiente, color: TONOS.ambar[0] },
    aprobado: { texto: TEXTO_ESTADO_PEDIDO.aprobado, color: TONOS.verde[0] },
    rechazado: { texto: TEXTO_ESTADO_PEDIDO.rechazado, color: TONOS.rojo[0] },
};

// El Excel lleva a todos, aunque haya algo escrito en el buscador.
async function exportarExcel(personas, periodo) {
    if (!personas.length) { notify.error('No hay nadie para exportar.'); return; }
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    for (const h of hojasRelevamiento(personas)) {
        // Con `header`, una hoja sin nadie igual sale con sus columnas.
        const ws = XLSX.utils.json_to_sheet(h.filas, { header: h.columnas });
        ws['!cols'] = h.anchos.map(w => ({ wch: w }));
        XLSX.utils.book_append_sheet(wb, ws, h.nombre);
    }
    // La fecha en el nombre: es una foto del día, y la de mañana va a ser otra.
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
    downloadWorkbook(XLSX, wb, `Relevamiento_vacaciones_${periodo}_${hoy}.xlsx`);
}

export default function VacacionesRelevamiento({ filas, periodo, sinFecha = 0 }) {
    const [movimientos, setMovimientos] = useState(null);
    const [error, setError] = useState('');
    const [busqueda, setBusqueda] = useState('');

    // anulados=1 trae también lo rechazado (lo anulado se descarta al armar).
    const cargar = useCallback(async () => {
        try {
            const res = await fetch(`/api/vacaciones/movimientos?periodo=${periodo}&anulados=1`, { credentials: 'include' });
            const json = await res.json().catch(() => null);
            if (!res.ok || !Array.isArray(json)) { setError(json?.error || 'No se pudieron traer las vacaciones.'); return; }
            setError('');
            setMovimientos(json);
        } catch {
            setError('Error de red.');
        }
    }, [periodo]);

    // Se vuelve a pedir al volver a la pestaña del navegador: la jefa puede
    // haber aprobado algo mientras tanto.
    useEffect(() => {
        // El estado cambia recién con la respuesta del fetch, no en el render.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        cargar();
        const alVolver = () => { if (document.visibilityState === 'visible') cargar(); };
        document.addEventListener('visibilitychange', alVolver);
        return () => document.removeEventListener('visibilitychange', alVolver);
    }, [cargar]);

    const personas = useMemo(
        () => (movimientos ? armarRelevamiento(filas, movimientos) : []),
        [filas, movimientos]
    );

    const visibles = useMemo(() => {
        const q = busqueda.trim();
        return q ? personas.filter(p => matchesSearch(q, [p.nombre, p.legajo, p.servicio])) : personas;
    }, [personas, busqueda]);

    if (error) return <div className="card" style={{ padding: '1.25rem', color: 'var(--error)' }}>{error}</div>;
    if (!movimientos) return <div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>Cargando…</div>;

    return (
        <>
            <div className="card" style={{ padding: '0.85rem 1.1rem', marginBottom: '1rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                    type="search"
                    value={busqueda}
                    onChange={e => setBusqueda(e.target.value)}
                    placeholder="Buscar por nombre, legajo o servicio…"
                    aria-label="Buscar persona"
                    autoFocus
                    style={{ flex: 1, minWidth: '240px', padding: '0.45rem 0.6rem', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--color-surface)', color: 'var(--text-main)' }}
                />
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                    {busqueda.trim()
                        ? `${visibles.length} de ${personas.length}`
                        : `${personas.length} personas`}
                </span>
                <button className="btn btn-secondary" style={{ fontSize: '0.85rem' }} onClick={() => exportarExcel(personas, periodo)}>
                    Excel
                </button>
            </div>

            <div className="card relev-lista">
                <div className="relev-encabezado" aria-hidden="true">
                    <span>Operario</span>
                    <span>Situación</span>
                    <span style={{ textAlign: 'right' }}>Le quedan</span>
                </div>
                {visibles.map(p => {
                    const est = ESTADOS_RELEVAMIENTO[p.estado];
                    const [color, fondo] = TONOS[est.tono];
                    // El estado de cada pedido solo hace falta si no son todos
                    // iguales: si no, repite la etiqueta de la persona.
                    const mezclados = new Set(p.pedidos.map(m => m.estado)).size > 1;
                    return (
                        <Link key={p.employee_id} href={`/vacaciones/${p.employee_id}`} className="relev-fila" title="Ver el detalle">
                            <div className="relev-persona">
                                <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{p.nombre}</div>
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                                    {p.legajo && <>leg {p.legajo} · </>}
                                    {p.servicio || 'sin servicio'}
                                </div>
                            </div>

                            <div className="relev-situacion">
                                <span style={{
                                    display: 'inline-block', fontSize: '0.75rem', fontWeight: 700, padding: '0.12rem 0.55rem',
                                    borderRadius: '999px', color, background: fondo,
                                }}>
                                    {est.label}
                                </span>
                                {p.pedidos.length > 0 && (
                                    <ul className="relev-pedidos">
                                        {p.pedidos.map(m => {
                                            const e = ESTADO_PEDIDO[m.estado] || { texto: m.estado, color: 'var(--text-muted)' };
                                            const rechazado = m.estado === 'rechazado';
                                            return (
                                                <li key={m.id} className={mezclados ? 'con-estado' : undefined}>
                                                    {mezclados && <span className="relev-estado-pedido" style={{ color: e.color }}>{e.texto}</span>}
                                                    <span>
                                                        <strong style={{ fontWeight: 600, ...(rechazado ? { textDecoration: 'line-through', color: 'var(--text-muted)' } : {}) }}>
                                                            {m.titulo}
                                                        </strong>
                                                        {m.detalles.map((d, i) => (
                                                            <span key={i} style={{ color: d.startsWith('motivo:') ? TONOS.rojo[0] : 'var(--text-muted)' }}>
                                                                {' · '}{d}
                                                            </span>
                                                        ))}
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>

                            <div className="relev-quedan">
                                <span style={{
                                    fontWeight: 800, fontSize: '1.05rem', fontVariantNumeric: 'tabular-nums',
                                    color: p.saldo < 0 ? 'var(--error)' : p.saldo === 0 ? 'var(--text-muted)' : '#15803D',
                                }}>
                                    {p.saldo}
                                </span>
                                <span className="relev-quedan-label">le quedan</span>
                            </div>
                        </Link>
                    );
                })}
                {!visibles.length && (
                    <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        Nadie coincide con “{busqueda.trim()}”. Probá con el apellido o el legajo.
                    </div>
                )}
            </div>

            {sinFecha > 0 && (
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '1rem' }}>
                    Quedan afuera {sinFecha} sin fecha de ingreso cargada.
                </p>
            )}
        </>
    );
}
