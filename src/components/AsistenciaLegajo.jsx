'use client';

import { useEffect, useState } from 'react';
import { etiquetaPeriodo, moverMes, periodoDe, rangoPeriodo } from '@/lib/periodo-liquidacion';
import { fmtTiempo, PRIMER_PERIODO, resumenAsistencia } from '@/lib/tardanzas';

// Faltas y tardanzas de la persona en el período de liquidación (26 al 25),
// dentro del legajo. Es lo que se mira para el presentismo: el cero también es
// un dato, así que se muestra igual. Solo lectura. Si el rol no puede ver
// faltas o tardanzas (o falla), la tarjeta no aparece.

const todayAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const fmtHoras = (h) => String(Math.round(Number(h) * 100) / 100).replace('.', ',');

export default function AsistenciaLegajo({ empleadoId }) {
    const enCurso = periodoDe(todayAR());
    const [mes, setMes] = useState(enCurso);
    const [datos, setDatos] = useState(null);
    const [oculta, setOculta] = useState(false);

    useEffect(() => {
        if (!empleadoId) return;
        let vivo = true;
        const { desde, hasta } = rangoPeriodo(mes);
        const q = `desde=${desde}&hasta=${hasta}&employee_id=${empleadoId}&historial=0`;
        Promise.all([
            fetch(`/api/operativo/faltas?${q}`, { credentials: 'include' }),
            fetch(`/api/operativo/tardanzas?${q}`, { credentials: 'include' }),
        ])
            .then(async ([rf, rt]) => {
                if (!rf.ok || !rt.ok) throw new Error('sin acceso');
                const [faltas, tardanzas] = await Promise.all([rf.json(), rt.json()]);
                if (vivo) setDatos({ mes, ...resumenAsistencia(faltas, tardanzas) });
            })
            .catch(() => { if (vivo) setOculta(true); });
        return () => { vivo = false; };
    }, [empleadoId, mes]);

    if (oculta || !datos) return null;

    const cargando = datos.mes !== mes;
    const enCero = !datos.faltasDias && !datos.tardanzas && !datos.licenciaDias;
    const flecha = (delta, titulo, deshabilitada) => (
        <button
            type="button"
            onClick={() => setMes(m => moverMes(m, delta))}
            disabled={deshabilitada}
            title={titulo}
            aria-label={titulo}
            style={{
                border: 'none', background: 'none', padding: '0.1rem 0.35rem', font: 'inherit', fontSize: '0.95rem',
                cursor: deshabilitada ? 'default' : 'pointer', color: deshabilitada ? 'var(--border-color)' : 'var(--color-primary)',
            }}
        >
            {delta < 0 ? '←' : '→'}
        </button>
    );
    const fila = { display: 'flex', gap: '0.75rem', alignItems: 'baseline', fontSize: '0.92rem', padding: '0.15rem 0' };
    const rotulo = { width: '5.5rem', flexShrink: 0, color: 'var(--text-muted)' };

    return (
        <div className="card" style={{ padding: '1rem 1.25rem', marginTop: '1.5rem', opacity: cargando ? 0.6 : 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', marginRight: '0.4rem' }}>
                    Asistencia
                </span>
                {flecha(-1, 'Período anterior', mes <= PRIMER_PERIODO)}
                <span style={{ fontSize: '0.85rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{etiquetaPeriodo(mes)}</span>
                {flecha(1, 'Período siguiente', mes >= enCurso)}
            </div>

            {enCero ? (
                <div style={{ fontSize: '0.92rem', color: 'var(--text-muted)' }}>Sin faltas ni tardanzas en el período.</div>
            ) : (
                <>
                    <div style={fila}>
                        <span style={rotulo}>Faltas</span>
                        {datos.faltasDias ? (
                            <span>
                                <strong>{datos.faltasDias} {datos.faltasDias === 1 ? 'día' : 'días'}</strong>
                                {datos.faltasHoras > 0 && <span style={{ color: 'var(--text-muted)' }}> ({fmtHoras(datos.faltasHoras)} hs)</span>}
                            </span>
                        ) : <span style={{ color: 'var(--text-muted)' }}>Ninguna</span>}
                    </div>
                    <div style={fila}>
                        <span style={rotulo}>Tardanzas</span>
                        {datos.tardanzas ? (
                            <span>
                                <strong>{datos.tardanzas}</strong>
                                <span style={{ color: 'var(--text-muted)' }}> ({fmtTiempo(datos.tardanzasMinutos)} en total)</span>
                            </span>
                        ) : <span style={{ color: 'var(--text-muted)' }}>Ninguna</span>}
                    </div>
                    {datos.licenciaDias > 0 && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.3rem' }}>
                            + {datos.licenciaDias} {datos.licenciaDias === 1 ? 'día' : 'días'} de falta con licencia (aparte)
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
