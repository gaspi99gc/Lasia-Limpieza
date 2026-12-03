'use client';

import { useEffect, useMemo, useState } from 'react';
import { normalizeText } from '@/lib/search';

// Para buscar operarios hacen falta 3 letras, como en los buscadores de
// servicios. Antes la ventana traia el legajo entero (mas de mil personas) cada
// vez que se abria y tardaba; ahora se busca en la base mientras se escribe.
const MIN_LETRAS_BUSQUEDA = 3;

/**
 * El buscador de operarios de Coordinar y de Confirmar: el campo y la lista de
 * resultados. El servidor manda primero a los del servicio del trabajo.
 *
 * - elegidos: [{ id, nombre }] ya elegidos, para no ofrecerlos de nuevo.
 * - onAgregar(fila): la fila del servidor ({ id, nombre, apellido, legajo, ... }).
 * - lleno: oculta el campo (coordinar, con el cupo completo).
 * - activosAl: 'YYYY-MM-DD'. Confirmar un trabajo que ya paso: tambien trae a
 *   quien tuvo la baja ese dia o despues (si fue, se anota).
 */
export default function BuscadorOperarios({ serviceId, elegidos, onAgregar, disabled = false, lleno = false, autoFocus = false, activosAl = null }) {
    const [busqueda, setBusqueda] = useState('');
    // La ultima respuesta, con la busqueda que la pidio: si no coincide con lo
    // que hay escrito ahora, todavia se esta buscando.
    const [respuesta, setRespuesta] = useState({ q: '', filas: [], error: '' });

    const consulta = busqueda.trim();
    const alcanza = normalizeText(consulta).replace(/[^a-z0-9]/g, '').length >= MIN_LETRAS_BUSQUEDA;
    const buscando = alcanza && respuesta.q !== consulta;

    useEffect(() => {
        if (!alcanza) return;
        const ctrl = new AbortController();
        // Se espera a que se deje de escribir un momento: no una consulta por letra.
        const espera = setTimeout(() => {
            const fecha = activosAl ? `&fecha=${encodeURIComponent(String(activosAl).slice(0, 10))}` : '';
            fetch(`/api/trabajos-programados/operarios?q=${encodeURIComponent(consulta)}&service_id=${serviceId || ''}${fecha}`, {
                credentials: 'include',
                signal: ctrl.signal,
            })
                .then(async (r) => {
                    const j = await r.json();
                    if (!r.ok) throw new Error(j.error || 'No se pudo buscar.');
                    return j;
                })
                .then((j) => setRespuesta({ q: consulta, filas: Array.isArray(j) ? j : [], error: '' }))
                .catch((e) => {
                    if (e.name !== 'AbortError') setRespuesta({ q: consulta, filas: [], error: e.message || 'Error de red.' });
                });
        }, 250);
        return () => { clearTimeout(espera); ctrl.abort(); };
    }, [consulta, alcanza, serviceId, activosAl]);

    const idsElegidos = useMemo(() => new Set(elegidos.map((e) => e.id)), [elegidos]);

    // Aca solo se sacan los que ya estan elegidos.
    const resultados = useMemo(
        () => (alcanza && respuesta.q === consulta ? respuesta.filas.filter((e) => !idsElegidos.has(e.id)) : []),
        [alcanza, respuesta, consulta, idsElegidos]
    );

    if (lleno) return null;

    const agregar = (e) => {
        onAgregar(e);
        setBusqueda('');
    };

    return (
        <>
            <input
                type="search"
                className="card"
                style={{ margin: '0.9rem 0 0', fontWeight: 'normal', width: '100%' }}
                placeholder="Buscar operario: 3 letras del nombre, apellido o legajo"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                disabled={disabled}
                autoFocus={autoFocus}
            />
            {alcanza && (
                <div style={{ maxHeight: '240px', overflowY: 'auto', marginTop: '0.4rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)' }}>
                    {buscando ? (
                        <div style={{ padding: '0.75rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>Buscando…</div>
                    ) : respuesta.error ? (
                        <div style={{ padding: '0.75rem', color: 'var(--error)', fontSize: '0.85rem' }}>{respuesta.error}</div>
                    ) : resultados.length === 0 ? (
                        <div style={{ padding: '0.75rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                            Nadie con ese nombre o legajo entre los operarios activos.
                        </div>
                    ) : resultados.map((e) => (
                        <button
                            key={e.id}
                            type="button"
                            onClick={() => agregar(e)}
                            disabled={disabled}
                            style={{
                                display: 'flex', width: '100%', justifyContent: 'space-between', gap: '0.6rem', textAlign: 'left',
                                padding: '0.6rem 0.8rem', border: 'none', borderBottom: '1px solid var(--border-color)',
                                background: 'transparent', color: 'var(--text-main)', cursor: 'pointer', fontSize: '0.88rem', font: 'inherit',
                            }}
                        >
                            <span>
                                {[e.apellido, e.nombre].filter(Boolean).join(', ')}
                                {e.legajo && <span style={{ color: 'var(--text-muted)' }}> · leg. {e.legajo}</span>}
                            </span>
                            <span style={{ color: e.servicio_id === serviceId ? 'var(--tono-verde)' : 'var(--text-muted)', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                                {e.servicio_id === serviceId ? 'de este servicio' : (e.servicio_nombre || '')}
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </>
    );
}
