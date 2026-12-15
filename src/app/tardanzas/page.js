'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import MainLayout from '@/components/MainLayout';
import TardanzaModal from '@/components/TardanzaModal';
import CorregirTardanzaModal from '@/components/CorregirTardanzaModal';
import { getSessionUser } from '@/lib/session';
import { notify } from '@/lib/toast';
import { fmtTiempo, INICIO_TARDANZAS, ROLES_ESCRITURA_TARDANZAS } from '@/lib/tardanzas';

// Tardanzas del día (2026-12-14). Mismo esqueleto que Faltas: registrar que
// alguien llegó tarde y ver quiénes. Sirven para el presentismo de la
// liquidación. Cargan operaciones (y el admin); los demás roles miran.

const todayAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const addDaysStr = (ymd, n) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
};
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fmtLargo = (ymd) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return `${DIAS[dt.getUTCDay()]} ${d} de ${MESES[m - 1]}`;
};
const fmtCuando = (ts) => new Date(ts).toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
});

const CAMPO_LABEL = { minutos: 'el tiempo', nota: 'la nota' };
const fraseCambio = (h) => {
    const valor = (v) => (v === null || v === '' ? 'vacío' : v);
    return `${h.usuario || 'Alguien'} cambió ${CAMPO_LABEL[h.campo] || h.campo} de “${valor(h.valor_anterior)}” a “${valor(h.valor_nuevo)}” · ${fmtCuando(h.created_at)}`;
};

const pastilla = {
    background: 'var(--op-on-bg)', color: 'var(--op-on-text)', fontSize: '0.72rem', fontWeight: 700,
    borderRadius: '999px', padding: '0.12rem 0.55rem', whiteSpace: 'nowrap',
};

export default function TardanzasPage() {
    const [role, setRole] = useState(null);
    const [fecha, setFecha] = useState(todayAR);
    const [tardanzas, setTardanzas] = useState([]);
    const [anuladas, setAnuladas] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [showModal, setShowModal] = useState(false);
    const [editando, setEditando] = useState(null);

    useEffect(() => { setRole(getSessionUser()?.role || null); }, []);

    const puedeCargar = ROLES_ESCRITURA_TARDANZAS.includes(role);
    const hoy = todayAR();
    const esHoy = fecha === hoy;

    const cargar = useCallback(async (f) => {
        setLoading(true);
        setError('');
        try {
            const [res, resAn] = await Promise.all([
                fetch(`/api/operativo/tardanzas?desde=${f}&hasta=${f}`, { credentials: 'include' }),
                fetch(`/api/operativo/tardanzas?desde=${f}&hasta=${f}&anuladas=1&historial=0`, { credentials: 'include' }),
            ]);
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { setError(json.error || 'No se pudieron cargar las tardanzas.'); setTardanzas([]); return; }
            setTardanzas(Array.isArray(json) ? json : []);
            const an = resAn.ok ? await resAn.json().catch(() => []) : [];
            setAnuladas(Array.isArray(an) ? an : []);
        } catch {
            setError('Error de red. Probá recargar la página.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { cargar(fecha); }, [fecha, cargar]);

    const totalMinutos = useMemo(() => tardanzas.reduce((s, t) => s + (t.minutos || 0), 0), [tardanzas]);
    const yaCargados = useMemo(() => new Set(tardanzas.map(t => t.employee_id)), [tardanzas]);

    const borrar = async (id) => {
        if (!confirm('¿Borrar esta tardanza?\n\nSale de la lista, pero queda registrada como anulada.')) return;
        const res = await fetch(`/api/operativo/tardanzas?id=${id}`, { method: 'DELETE', credentials: 'include' });
        if (!res.ok) { notify.error('No se pudo borrar la tardanza.'); return; }
        cargar(fecha);
    };

    const flecha = (dias, titulo, deshabilitada) => (
        <button
            className="btn btn-secondary"
            onClick={() => setFecha(f => addDaysStr(f, dias))}
            title={titulo}
            aria-label={titulo}
            disabled={deshabilitada}
            style={{ padding: '0.45rem 0.8rem', fontSize: '1rem', lineHeight: 1, opacity: deshabilitada ? 0.35 : 1, cursor: deshabilitada ? 'default' : 'pointer' }}
        >
            {dias < 0 ? '←' : '→'}
        </button>
    );

    const cargadores = [...new Set(tardanzas.filter(t => t.origen !== 'planilla').map(t => t.registrado_por).filter(Boolean))];
    const dePlanilla = tardanzas.filter(t => t.origen === 'planilla').length;
    const pie = [
        cargadores.length ? `Cargadas por ${cargadores.join(', ')}` : '',
        dePlanilla ? `${dePlanilla} ${dePlanilla === 1 ? 'importada' : 'importadas'} de la planilla` : '',
    ].filter(Boolean).join(' · ');

    return (
        <MainLayout>
            <style>{`
                .tz-acciones { display: flex; gap: 0.6rem; }
                .tz-registrar { padding: 0.7rem 1.4rem; font-size: 1rem; font-weight: 700; }
                @media (max-width: 600px) {
                    .tz-acciones { flex-basis: 100%; }
                    .tz-acciones > * { justify-content: center; white-space: nowrap; }
                    .tz-registrar { flex: 1; padding: 0.7rem 0.6rem; }
                }
                @media (max-width: 360px) {
                    .tz-acciones > * { white-space: normal; }
                }
            `}</style>
            <div style={{ maxWidth: '860px', margin: '0 auto' }}>
                <header style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
                    {flecha(-1, 'Día anterior', fecha <= INICIO_TARDANZAS)}
                    <div style={{ flex: 1, minWidth: '200px' }}>
                        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>{fmtLargo(fecha)}</h1>
                        <p style={{ margin: '0.15rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                            {esHoy ? 'Hoy' : (
                                <button
                                    onClick={() => setFecha(todayAR())}
                                    style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'var(--color-primary)', font: 'inherit', textDecoration: 'underline' }}
                                >
                                    Volver a hoy
                                </button>
                            )}
                        </p>
                    </div>
                    {flecha(1, 'Día siguiente', fecha >= hoy)}
                    <div className="tz-acciones">
                        <Link href="/tardanzas/resumen" className="btn btn-secondary">📊 Resumen</Link>
                        {puedeCargar && (
                            <button
                                className="btn btn-primary tz-registrar"
                                onClick={() => setShowModal(true)}
                                disabled={loading}
                            >
                                ⏱ Registrar tardanza
                            </button>
                        )}
                    </div>
                </header>

                {error && (
                    <div className="card" style={{ padding: '1.25rem', color: 'var(--error)', marginBottom: '1rem' }}>{error}</div>
                )}

                {!loading && tardanzas.length > 0 && (
                    <div className="card" style={{ padding: '1rem 1.25rem', marginBottom: '1rem', display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
                        <div>
                            <div style={{ fontSize: '1.7rem', fontWeight: 800, lineHeight: 1 }}>{tardanzas.length}</div>
                            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{tardanzas.length === 1 ? 'persona llegó tarde' : 'personas llegaron tarde'}</div>
                        </div>
                        <div>
                            <div style={{ fontSize: '1.7rem', fontWeight: 800, lineHeight: 1, color: '#B45309', fontVariantNumeric: 'tabular-nums' }}>{fmtTiempo(totalMinutos)}</div>
                            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>en total</div>
                        </div>
                    </div>
                )}

                {loading ? (
                    <div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>Cargando…</div>
                ) : tardanzas.length === 0 && !error ? (
                    <div className="card" style={{ padding: '3.5rem 2rem', textAlign: 'center' }}>
                        <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>✅</div>
                        <div style={{ fontSize: '1.05rem', fontWeight: 600 }}>No se registraron tardanzas</div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginTop: '0.3rem' }}>
                            Ese día no quedó ninguna tardanza cargada.
                        </div>
                    </div>
                ) : tardanzas.length > 0 && (
                    <div className="card" style={{ padding: 0 }}>
                        {tardanzas.map((t, i) => (
                            <div
                                key={t.id}
                                style={{
                                    display: 'flex', alignItems: 'center', gap: '0.6rem 0.8rem', flexWrap: 'wrap',
                                    padding: '0.9rem 1.25rem',
                                    borderBottom: i < tardanzas.length - 1 ? '1px solid var(--border-color)' : 'none',
                                }}
                            >
                                <div style={{ flex: '1 1 0', minWidth: 0 }}>
                                    <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                                        {t.nombre}
                                        {t.origen === 'planilla' && (
                                            <span style={{ ...pastilla, marginLeft: '0.45rem', verticalAlign: '0.1em' }} title={t.registrado_por || 'Importada de la planilla'}>planilla</span>
                                        )}
                                    </div>
                                    {t.servicio && (
                                        <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            {t.servicio}
                                        </div>
                                    )}
                                    {t.nota && (
                                        <div style={{ fontSize: '0.82rem', fontStyle: 'italic', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                                            “{t.nota}”
                                        </div>
                                    )}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', flexShrink: 0 }}>
                                <span style={{ fontWeight: 800, fontSize: '1.05rem', minWidth: '3.2rem', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                    {fmtTiempo(t.minutos)}
                                </span>
                                {puedeCargar && (
                                    <>
                                        <button
                                            onClick={() => setEditando(t)}
                                            title="Corregir esta tardanza"
                                            aria-label="Corregir esta tardanza"
                                            style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--color-primary)', fontSize: '1rem', padding: '0.2rem 0.4rem' }}
                                        >
                                            ✎
                                        </button>
                                        <button
                                            onClick={() => borrar(t.id)}
                                            title="Borrar esta tardanza"
                                            aria-label="Borrar esta tardanza"
                                            style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--error)', fontSize: '1.05rem', padding: '0.2rem 0.4rem' }}
                                        >
                                            ✕
                                        </button>
                                    </>
                                )}
                                </div>

                                {/* El historial lo ven todos: que se vea es lo que
                                    desalienta el retoque silencioso. */}
                                {t.historial?.length > 0 && (
                                    <details style={{ flexBasis: '100%', marginTop: '0.35rem' }}>
                                        <summary style={{ cursor: 'pointer', fontSize: '0.76rem', color: '#B45309', fontWeight: 600 }}>
                                            ✎ Editada {t.historial.length === 1 ? 'una vez' : `${t.historial.length} veces`}
                                        </summary>
                                        <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.1rem', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                            {t.historial.map(h => <li key={h.id}>{fraseCambio(h)}</li>)}
                                        </ul>
                                    </details>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                {pie && (
                    <p style={{ margin: '0.7rem 0.25rem 0', fontSize: '0.76rem', color: 'var(--text-muted)' }}>{pie}</p>
                )}

                {anuladas.length > 0 && (
                    <details style={{ margin: '0.5rem 0.25rem 0' }}>
                        <summary style={{ cursor: 'pointer', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                            {anuladas.length} {anuladas.length === 1 ? 'anulada' : 'anuladas'}
                        </summary>
                        <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                            {anuladas.map(a => (
                                <li key={a.id} style={{ marginBottom: '0.15rem' }}>
                                    <span style={{ textDecoration: 'line-through' }}>{a.nombre} · {fmtTiempo(a.minutos)}</span>
                                    {' — anulada por '}{a.anulada_por || 'alguien'}
                                    {a.anulada_at && ` el ${fmtCuando(a.anulada_at)}`}
                                </li>
                            ))}
                        </ul>
                    </details>
                )}

                {showModal && (
                    <TardanzaModal
                        fecha={fecha}
                        yaCargados={yaCargados}
                        onClose={() => setShowModal(false)}
                        onGuardada={() => cargar(fecha)}
                    />
                )}
                {editando && (
                    <CorregirTardanzaModal
                        tardanza={editando}
                        onClose={() => setEditando(null)}
                        onGuardada={() => cargar(fecha)}
                    />
                )}
            </div>
        </MainLayout>
    );
}
