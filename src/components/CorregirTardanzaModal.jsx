'use client';

import { useState } from 'react';
import BotonesTiempo from './BotonesTiempo';
import { notify } from '@/lib/toast';

// Corregir una tardanza: solo el tiempo y la nota. Si se cargó a la persona o
// el día equivocados, se borra y se carga de nuevo.
const etiqueta = { display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.4rem' };

export default function CorregirTardanzaModal({ tardanza, onClose, onGuardada }) {
    const [minutos, setMinutos] = useState(tardanza.minutos);
    const [nota, setNota] = useState(tardanza.nota || '');
    const [guardando, setGuardando] = useState(false);

    const hayCambios = minutos !== tardanza.minutos || nota.trim() !== (tardanza.nota || '');

    const guardar = async () => {
        setGuardando(true);
        try {
            const res = await fetch(`/api/operativo/tardanzas?id=${tardanza.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ minutos, nota }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { notify.error(json.error || 'No se pudo guardar la corrección.'); return; }
            notify.success(json.sinCambios ? 'No había nada que cambiar.' : 'Tardanza corregida.');
            onGuardada?.();
            onClose();
        } catch {
            notify.error('Error de red al guardar.');
        } finally {
            setGuardando(false);
        }
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '520px' }}>
                <h2 style={{ marginBottom: '0.25rem' }}>Corregir tardanza</h2>
                <p style={{ margin: '0 0 1.25rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                    <strong>{tardanza.nombre}</strong>{tardanza.servicio ? ` · ${tardanza.servicio}` : ''}
                </p>

                <label style={etiqueta}>¿Cuánto tarde?</label>
                <BotonesTiempo value={minutos} onChange={setMinutos} />

                <div style={{ marginTop: '1.1rem' }}>
                    <label style={etiqueta}>Nota</label>
                    <textarea value={nota} onChange={e => setNota(e.target.value)} rows={2} style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit' }} />
                </div>

                <p style={{ margin: '1rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    La corrección queda registrada con tu nombre y se ve en la lista.
                </p>

                <div className="config-modal-actions" style={{ marginTop: '1.25rem' }}>
                    <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>
                    <button type="button" className="btn btn-primary" onClick={guardar} disabled={guardando || !hayCambios}
                        style={hayCambios ? undefined : { opacity: 0.5, cursor: 'not-allowed' }}
                    >
                        {guardando ? 'Guardando…' : 'Guardar corrección'}
                    </button>
                </div>
            </div>
        </div>
    );
}
