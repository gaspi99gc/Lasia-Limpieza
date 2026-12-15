'use client';

import { BLOQUES_OTRO, BLOQUES_RAPIDOS, fmtTiempo } from '@/lib/tardanzas';

// El tiempo de una tardanza: de a 15 minutos, con botones grandes. Los cuatro
// de siempre cubren casi todo (98 % de la planilla); "Otro" abre de 1:15 a
// 4:00. Nunca un número libre ni decimales: siempre como reloj.
export default function BotonesTiempo({ value, onChange }) {
    const esOtro = value != null && BLOQUES_OTRO.includes(value);
    const boton = (activo) => ({
        minWidth: '4.6rem',
        padding: '0.75rem 0.9rem',
        fontSize: '1.15rem',
        fontWeight: 800,
        fontVariantNumeric: 'tabular-nums',
        letterSpacing: '0.01em',
        borderRadius: '10px',
        cursor: 'pointer',
        border: activo ? '2px solid var(--color-primary)' : '1px solid var(--border-color)',
        background: activo ? 'var(--color-primary-light)' : 'var(--color-surface)',
        color: 'var(--text-main)',
    });

    return (
        <div>
            <div role="group" aria-label="Tiempo tarde" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {BLOQUES_RAPIDOS.map(m => (
                    <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)} style={boton(value === m)}>
                        {fmtTiempo(m)}
                    </button>
                ))}
                <button
                    type="button"
                    aria-pressed={esOtro}
                    onClick={() => onChange(esOtro ? value : BLOQUES_OTRO[0])}
                    style={{ ...boton(esOtro), fontSize: '1rem', fontWeight: 700 }}
                >
                    Otro
                </button>
            </div>
            {esOtro && (
                <select
                    value={value}
                    onChange={e => onChange(Number(e.target.value))}
                    aria-label="Otro tiempo"
                    style={{ marginTop: '0.6rem', width: 'auto', minWidth: '9rem', fontVariantNumeric: 'tabular-nums' }}
                >
                    {BLOQUES_OTRO.map(m => <option key={m} value={m}>{fmtTiempo(m)}</option>)}
                </select>
            )}
        </div>
    );
}
