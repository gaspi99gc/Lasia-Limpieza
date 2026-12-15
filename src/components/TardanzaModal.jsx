'use client';

import { useEffect, useMemo, useState } from 'react';
import SearchableSelect from './SearchableSelect';
import BotonesTiempo from './BotonesTiempo';
import { describirLicencia } from '@/lib/licencias-tipos';
import { fmtTiempo, nombresDuplicados } from '@/lib/tardanzas';
import { notify } from '@/lib/toast';

// Registrar una tardanza: buscar a la persona y tocar un botón de tiempo. Da
// igual a qué servicio o turno llegó tarde: solo cuenta la persona y el día.

const fmtFecha = (ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const etiqueta = { display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.4rem' };
const aviso = { marginTop: '0.9rem', padding: '0.7rem 0.9rem', borderRadius: '8px', background: 'var(--op-lic-bg)', color: 'var(--op-lic-text)', fontSize: '0.88rem', fontWeight: 600 };

// yaCargados: employee_id con una tardanza vigente ese día.
export default function TardanzaModal({ fecha, yaCargados, onClose, onGuardada }) {
    const [activos, setActivos] = useState([]);
    const [licencias, setLicencias] = useState(() => new Map());
    const [personaId, setPersonaId] = useState('');
    const [minutos, setMinutos] = useState(null);
    const [nota, setNota] = useState('');
    const [guardando, setGuardando] = useState(false);

    useEffect(() => {
        fetch('/api/operativo/faltas?activos=1', { credentials: 'include' })
            .then(r => (r.ok ? r.json() : []))
            .then(d => setActivos(Array.isArray(d) ? d : []))
            .catch(() => {});
    }, []);

    // Quien está de licencia ese día no puede tener tardanza (el servidor lo
    // frena igual); acá se avisa antes de intentar.
    useEffect(() => {
        fetch(`/api/licenses?period_from=${fecha}&period_to=${fecha}`, { credentials: 'include' })
            .then(r => (r.ok ? r.json() : []))
            .then(d => setLicencias(new Map((Array.isArray(d) ? d : [])
                .filter(l => l.employee_id && l.start_date && l.end_date)
                .map(l => [l.employee_id, { tipo: l.type, desde: l.start_date, hasta: l.end_date }]))))
            .catch(() => {});
    }, [fecha]);

    // Dos activos con el mismo nombre: se les suma el legajo para no elegir
    // a ciegas (es justo el caso que la importación manda a cargar a mano).
    const duplicados = useMemo(() => nombresDuplicados(activos), [activos]);
    const opciones = useMemo(() => activos
        .map(e => ({
            value: String(e.id),
            label: `${e.nombre}${duplicados.has(e.nombre) && e.legajo ? ` (legajo ${e.legajo})` : ''} — ${e.servicio || 'sin servicio'}`
                + (licencias.has(e.id) ? ' · de licencia' : '')
                + (yaCargados?.has(e.id) ? ' · ya cargada' : ''),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, 'es')), [activos, duplicados, licencias, yaCargados]);

    const persona = activos.find(e => String(e.id) === personaId) || null;
    const deLicencia = persona ? licencias.get(persona.id) || null : null;
    const yaCargada = !!persona && !!yaCargados?.has(persona.id);
    const listo = !!persona && !deLicencia && !yaCargada && minutos != null;

    const guardar = async () => {
        if (!listo) return;
        setGuardando(true);
        try {
            const res = await fetch('/api/operativo/tardanzas', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ fecha, employee_id: persona.id, minutos, nota }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { notify.error(json.error || 'No se pudo registrar la tardanza.'); return; }
            notify.success(`Tardanza registrada: ${persona.nombre}, ${fmtTiempo(minutos)}.`);
            onGuardada?.(json);
            onClose();
        } catch {
            notify.error('Error de red al registrar la tardanza.');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '540px' }}>
                <h2 style={{ marginBottom: '0.25rem' }}>Registrar tardanza</h2>
                <p style={{ margin: '0 0 1.25rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                    Del <strong>{fmtFecha(fecha)}</strong>
                </p>

                <label style={etiqueta}>¿Quién llegó tarde?</label>
                <SearchableSelect
                    options={opciones}
                    value={personaId}
                    onChange={setPersonaId}
                    placeholder="Buscá por nombre…"
                    searchPlaceholder="Escribí las primeras letras…"
                />

                {deLicencia && (
                    <div style={aviso}>
                        Tiene licencia por {describirLicencia(deLicencia)} cargada en RRHH: ese día no puede tener tardanza.
                    </div>
                )}
                {!deLicencia && yaCargada && (
                    <div style={aviso}>
                        Ya tiene una tardanza cargada ese día. Si llegó más tarde de lo anotado, corregí la que está en la lista.
                    </div>
                )}

                <label style={{ ...etiqueta, marginTop: '1.2rem' }}>¿Cuánto tarde?</label>
                <BotonesTiempo value={minutos} onChange={setMinutos} />

                <details style={{ marginTop: '1.1rem' }}>
                    <summary style={{ cursor: 'pointer', fontSize: '0.85rem', color: 'var(--text-muted)' }}>Agregar una nota</summary>
                    <textarea
                        value={nota}
                        onChange={e => setNota(e.target.value)}
                        rows={2}
                        placeholder="Lo que haya dicho, o cualquier detalle…"
                        style={{ marginTop: '0.6rem', width: '100%', resize: 'vertical', fontFamily: 'inherit' }}
                    />
                </details>

                <div className="config-modal-actions" style={{ marginTop: '1.5rem' }}>
                    <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>
                    <button type="button" className="btn btn-primary" onClick={guardar} disabled={guardando || !listo}
                        style={listo ? undefined : { opacity: 0.5, cursor: 'not-allowed' }}
                    >
                        {guardando ? 'Guardando…' : minutos != null ? `Registrar ${fmtTiempo(minutos)}` : 'Registrar tardanza'}
                    </button>
                </div>
            </div>
        </div>
    );
}
