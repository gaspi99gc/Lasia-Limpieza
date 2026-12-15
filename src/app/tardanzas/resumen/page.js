'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import MainLayout from '@/components/MainLayout';
import ImportarTardanzasPlanilla from '@/components/ImportarTardanzasPlanilla';
import { getSessionUser } from '@/lib/session';
import { notify } from '@/lib/toast';
import { downloadWorkbook } from '@/lib/xlsx-download';
import { etiquetaPeriodo, moverMes, periodoDe, rangoPeriodo } from '@/lib/periodo-liquidacion';
import {
    armarLibroTardanzas, fmtTiempo, PRIMER_PERIODO, resumenPorPersona, ROLES_ESCRITURA_TARDANZAS,
} from '@/lib/tardanzas';

// Tardanzas por persona en el período de liquidación (26 al 25). Es lo que se
// mira para el presentismo: cuántas veces llegó tarde cada uno y cuánto tiempo
// en total. Solo vigentes.

const todayAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const fmtDia = (ymd) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return `${DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
};

// Persona | Legajo | Veces | Tiempo | ▸. En el celular el legajo pasa abajo
// del nombre para que la persona no quede cortada.
const ESTILOS = `
.tz-fila { display: grid; grid-template-columns: minmax(0, 1fr) 5.5rem 4.5rem 6rem 1.5rem; align-items: center; gap: 0.6rem; padding: 0.75rem 1.25rem; }
.tz-num { text-align: right; font-variant-numeric: tabular-nums; }
.tz-legajo-abajo { display: none; }
@media (max-width: 600px) {
  .tz-fila { grid-template-columns: minmax(0, 1fr) 3.2rem 4.2rem 1.2rem; padding: 0.75rem 0.9rem; gap: 0.45rem; }
  .tz-col-legajo { display: none; }
  .tz-legajo-abajo { display: block; }
}
`;

export default function ResumenTardanzasPage() {
    const [role, setRole] = useState(null);
    const enCurso = periodoDe(todayAR());
    const [mes, setMes] = useState(enCurso);
    const [tardanzas, setTardanzas] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [abiertos, setAbiertos] = useState(() => new Set());
    const [importando, setImportando] = useState(false);

    useEffect(() => { setRole(getSessionUser()?.role || null); }, []);
    const puedeImportar = ROLES_ESCRITURA_TARDANZAS.includes(role);

    const cargar = useCallback(async (m) => {
        setLoading(true);
        setError('');
        try {
            const { desde, hasta } = rangoPeriodo(m);
            const res = await fetch(`/api/operativo/tardanzas?desde=${desde}&hasta=${hasta}&historial=0`, { credentials: 'include' });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { setError(json.error || 'No se pudieron cargar las tardanzas.'); setTardanzas([]); return; }
            setTardanzas(Array.isArray(json) ? json : []);
        } catch {
            setError('Error de red. Probá recargar la página.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { cargar(mes); setAbiertos(new Set()); }, [mes, cargar]);

    const resumen = useMemo(() => resumenPorPersona(tardanzas), [tardanzas]);
    const totalMinutos = resumen.reduce((s, p) => s + p.minutos, 0);
    const etiqueta = etiquetaPeriodo(mes);

    const alternar = (id) => setAbiertos(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });

    const bajarExcel = async () => {
        try {
            const XLSX = await import('xlsx');
            downloadWorkbook(XLSX, armarLibroTardanzas(XLSX, resumen), `Tardanzas ${etiqueta.replaceAll('/', '-')}.xlsx`);
        } catch {
            notify.error('No se pudo armar el Excel.');
        }
    };

    const flecha = (delta, titulo, deshabilitada) => (
        <button
            className="btn btn-secondary"
            onClick={() => setMes(m => moverMes(m, delta))}
            title={titulo}
            aria-label={titulo}
            disabled={deshabilitada}
            style={{ padding: '0.45rem 0.8rem', fontSize: '1rem', lineHeight: 1, opacity: deshabilitada ? 0.35 : 1, cursor: deshabilitada ? 'default' : 'pointer' }}
        >
            {delta < 0 ? '←' : '→'}
        </button>
    );

    return (
        <MainLayout>
            <style>{ESTILOS}</style>
            <div style={{ maxWidth: '860px', margin: '0 auto' }}>
                <p style={{ margin: '0 0 0.6rem' }}>
                    <Link href="/tardanzas" style={{ fontSize: '0.85rem', color: 'var(--color-primary)' }}>← Tardanzas del día</Link>
                </p>
                <header style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
                    {flecha(-1, 'Período anterior', mes <= PRIMER_PERIODO)}
                    <div style={{ flex: 1, minWidth: '180px' }}>
                        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Período {etiqueta}</h1>
                        <p style={{ margin: '0.15rem 0 0', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                            {mes === enCurso ? 'Período en curso' : (
                                <button
                                    onClick={() => setMes(enCurso)}
                                    style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: 'var(--color-primary)', font: 'inherit', textDecoration: 'underline' }}
                                >
                                    Volver al período en curso
                                </button>
                            )}
                        </p>
                    </div>
                    {flecha(1, 'Período siguiente', mes >= enCurso)}
                    <button className="btn btn-secondary" onClick={bajarExcel} disabled={loading || !resumen.length}>⬇ Excel</button>
                    {puedeImportar && (
                        <button className="btn btn-secondary" onClick={() => setImportando(true)} disabled={importando}>⤒ Importar planilla</button>
                    )}
                </header>

                {importando && (
                    <ImportarTardanzasPlanilla onImportado={() => cargar(mes)} onCerrar={() => setImportando(false)} />
                )}

                {error && (
                    <div className="card" style={{ padding: '1.25rem', color: 'var(--error)', marginBottom: '1rem' }}>{error}</div>
                )}

                {loading ? (
                    <div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>Cargando…</div>
                ) : !resumen.length && !error ? (
                    <div className="card" style={{ padding: '3.5rem 2rem', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.05rem', fontWeight: 600 }}>No hay tardanzas en este período</div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem', marginTop: '0.3rem' }}>
                            Del {etiqueta} no quedó ninguna tardanza cargada.
                        </div>
                    </div>
                ) : resumen.length > 0 && (
                    <>
                        <div className="card" style={{ padding: 0 }}>
                            <div className="tz-fila" style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: '1px solid var(--border-color)', paddingTop: '0.6rem', paddingBottom: '0.6rem' }}>
                                <span>Persona</span>
                                <span className="tz-num tz-col-legajo">Legajo</span>
                                <span className="tz-num">Veces</span>
                                <span className="tz-num">Tiempo</span>
                                <span />
                            </div>
                            {resumen.map((p, i) => {
                                const abierto = abiertos.has(p.employee_id);
                                return (
                                    <div key={p.employee_id} style={{ borderBottom: i < resumen.length - 1 ? '1px solid var(--border-color)' : 'none' }}>
                                        <button
                                            type="button"
                                            className="tz-fila"
                                            onClick={() => alternar(p.employee_id)}
                                            aria-expanded={abierto}
                                            style={{ width: '100%', border: 'none', background: abierto ? 'var(--color-primary-light)' : 'transparent', cursor: 'pointer', font: 'inherit', color: 'var(--text-main)', textAlign: 'left' }}
                                        >
                                            <span style={{ minWidth: 0 }}>
                                                <span style={{ display: 'block', fontWeight: 700 }}>{p.nombre}</span>
                                                {p.legajo != null && (
                                                    <span className="tz-legajo-abajo" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Legajo {p.legajo}</span>
                                                )}
                                            </span>
                                            <span className="tz-num tz-col-legajo" style={{ color: 'var(--text-muted)' }}>{p.legajo ?? '—'}</span>
                                            <span className="tz-num" style={{ fontWeight: 700 }}>{p.veces}</span>
                                            <span className="tz-num" style={{ fontWeight: 800 }}>{fmtTiempo(p.minutos)}</span>
                                            <span aria-hidden="true" style={{ color: 'var(--text-muted)', textAlign: 'center', transform: abierto ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}>▸</span>
                                        </button>
                                        {abierto && (
                                            <ul style={{ listStyle: 'none', margin: 0, padding: '0.2rem 1.25rem 0.8rem', fontSize: '0.85rem' }}>
                                                {p.dias.map(d => (
                                                    <li key={d.id} style={{ display: 'flex', gap: '0.7rem', alignItems: 'baseline', flexWrap: 'wrap', padding: '0.25rem 0' }}>
                                                        <span style={{ color: 'var(--text-muted)', minWidth: '5.5rem' }}>{fmtDia(d.fecha)}</span>
                                                        <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtTiempo(d.minutos)}</strong>
                                                        {d.origen === 'planilla' && (
                                                            <span style={{ background: 'var(--op-on-bg)', color: 'var(--op-on-text)', fontSize: '0.7rem', fontWeight: 700, borderRadius: '999px', padding: '0.08rem 0.5rem' }}>planilla</span>
                                                        )}
                                                        {d.nota && <span style={{ fontStyle: 'italic', color: 'var(--text-muted)' }}>“{d.nota}”</span>}
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <p style={{ margin: '0.7rem 0.25rem 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            {resumen.length} {resumen.length === 1 ? 'persona' : 'personas'} · {tardanzas.length} {tardanzas.length === 1 ? 'tardanza' : 'tardanzas'} · <strong style={{ color: 'var(--text-main)' }}>{fmtTiempo(totalMinutos)}</strong> en total
                        </p>
                    </>
                )}
            </div>
        </MainLayout>
    );
}
