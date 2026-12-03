'use client';

import { useEffect, useState } from 'react';
import { notify } from '@/lib/toast';
import { estaConfirmado, fmtDuracion, fmtHorario, minutosTrabajo, nombreOperario } from '@/lib/trabajos';
import BuscadorOperarios from './BuscadorOperarios';

// Confirmar = decir, desde el dia del trabajo, que salio como estaba previsto.
// Es lo que despues factura Direccion en Novedades mensuales, asi que tiene que
// costar un toque: si salio asi, "Si, salio asi" y listo. Si no, "Corregir"
// deja cambiar el horario y quienes fueron (pueden ser mas de los que hacian
// falta: se registra lo que paso).
//
// Abre directo en "Corregir" cuando no se puede confirmar de un toque: falta la
// hora de fin (trabajos viejos), no hay operarios anotados, o ya estaba
// confirmado y se abrio para corregirlo.

const fmtDiaSemana = new Intl.DateTimeFormat('es-AR', { weekday: 'short', timeZone: 'UTC' });

// '2026-11-30' -> 'dom 30/11'. Se arma a mediodia UTC para que el huso no lo corra.
function diaCorto(ymd) {
    const [a, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
    if (!a || !m || !d) return '';
    const dia = fmtDiaSemana.format(new Date(Date.UTC(a, m - 1, d, 12))).replace('.', '');
    return `${dia} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

const gente = (n) => (n === 1 ? '1 operario' : `${n} operarios`);

export default function ConfirmarModal({ trabajo, onClose, onGuardado }) {
    // Un "hecho" viejo sin hora de fin no cuenta como confirmado: se confirma
    // de nuevo completando la hora.
    const yaConfirmado = estaConfirmado(trabajo);
    const sinHoraFin = !trabajo.hora_fin;
    const sinOperarios = !(trabajo.operarios || []).length;
    const [corrigiendo, setCorrigiendo] = useState(yaConfirmado || sinHoraFin || sinOperarios || !trabajo.hora_inicio);

    const [ini, setIni] = useState(trabajo.hora_inicio ? String(trabajo.hora_inicio).slice(0, 5) : '');
    const [fin, setFin] = useState(trabajo.hora_fin ? String(trabajo.hora_fin).slice(0, 5) : '');
    const [elegidos, setElegidos] = useState(() => (trabajo.operarios || []).map((o) => ({ id: o.id, nombre: o.nombre })));
    const [guardando, setGuardando] = useState(false);

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape' && !guardando) onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, guardando]);

    // Lo previsto (vista de un toque) o lo que se esta corrigiendo.
    const minutos = corrigiendo ? minutosTrabajo(ini, fin) : minutosTrabajo(trabajo.hora_inicio, trabajo.hora_fin);
    const cuantos = corrigiendo ? elegidos.length : (trabajo.operarios || []).length;
    const total = minutos === null ? null : minutos * cuantos;

    const error = !corrigiendo ? null
        : !ini ? 'Poné a qué hora empezó.'
            : !fin ? 'Poné a qué hora terminó.'
                : !elegidos.length ? 'Elegí quiénes fueron.'
                    : null;

    const enviar = async (cuerpo) => {
        setGuardando(true);
        try {
            const res = await fetch('/api/trabajos-programados/confirmar', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ id: trabajo.id, ...cuerpo }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.error || 'No se pudo confirmar.');
            notify.success(yaConfirmado ? 'Corrección guardada.' : 'Trabajo confirmado.');
            onGuardado();
        } catch (e) {
            notify.error(e.message || 'Error de red.');
        } finally {
            setGuardando(false);
        }
    };

    const guardarCorreccion = () => {
        if (error) { notify.error(error); return; }
        enviar({ hora_inicio: ini, hora_fin: fin, operarios: elegidos.map((e) => e.id) });
    };

    const agregar = (e) => setElegidos((prev) => [...prev, { id: e.id, nombre: nombreOperario(e) }]);
    const quitar = (id) => setElegidos((prev) => prev.filter((e) => e.id !== id));

    const inputCard = { margin: 0, fontWeight: 'normal', width: '100%' };
    const labelEstilo = { display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600, margin: 0, flex: '1 1 130px' };

    // Por que abrio en "Corregir" sin que nadie lo pidiera.
    const motivo = yaConfirmado ? null
        : sinHoraFin ? 'Falta la hora de fin: completala para confirmarlo.'
            : sinOperarios ? 'No hay operarios anotados: elegí quiénes fueron.'
                : null;

    const fueronDeMas = corrigiendo && elegidos.length > trabajo.operarios_necesarios;

    return (
        <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !guardando) onClose(); }}>
            <div className="modal-content agenda" onMouseDown={(e) => e.stopPropagation()} style={{ maxWidth: '560px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
                    <div style={{ minWidth: 0 }}>
                        <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
                            {!corrigiendo ? '¿Salió como estaba previsto?' : yaConfirmado ? 'Corregir' : 'Corregir y confirmar'}
                        </h2>
                        <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.2rem', overflowWrap: 'anywhere' }}>
                            {trabajo.titulo} · {trabajo.servicio_nombre || 'Sin servicio'} · {diaCorto(trabajo.fecha)}
                        </div>
                    </div>
                    <button className="btn btn-secondary" onClick={onClose} disabled={guardando} style={{ padding: '0.3rem 0.6rem' }} aria-label="Cerrar">✕</button>
                </div>

                {!corrigiendo ? (
                    <div className="confirmar-resumen">
                        <div style={{ minWidth: 0 }}>
                            <div className="confirmar-resumen__horario">{fmtHorario(trabajo.hora_inicio, trabajo.hora_fin)}</div>
                            <div className="confirmar-resumen__gente">
                                {gente(cuantos)}: {trabajo.operarios.map((o) => o.nombre).join(', ')}
                            </div>
                        </div>
                        <div className="confirmar-resumen__total">
                            <strong>{fmtDuracion(total)}</strong>
                            <span>en total</span>
                        </div>
                    </div>
                ) : (
                    <>
                        {motivo && <p className="confirmar-motivo">{motivo}</p>}

                        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1.1rem' }}>
                            <label style={labelEstilo}>
                                Empezó a las
                                <input type="time" className="card" style={inputCard} value={ini} onChange={(e) => setIni(e.target.value)} disabled={guardando} />
                            </label>
                            <label style={labelEstilo}>
                                Terminó a las
                                <input type="time" className="card" style={inputCard} value={fin} onChange={(e) => setFin(e.target.value)} disabled={guardando} />
                            </label>
                        </div>
                        {ini && fin && fin <= ini && (
                            <p style={{ margin: '0.35rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>Terminó al día siguiente.</p>
                        )}

                        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', margin: '1.1rem 0 0.5rem' }}>
                            <span style={{ fontSize: '0.92rem', fontWeight: 700 }}>Quiénes fueron</span>
                            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                                {elegidos.length} · hacían falta {trabajo.operarios_necesarios}
                            </span>
                        </div>
                        {elegidos.length > 0 && (
                            <div className="cupos">
                                {elegidos.map((e) => (
                                    <div key={e.id} className="cupo" data-lleno="true">
                                        <span className="cupo__nombre" title={e.nombre}>{e.nombre}</span>
                                        <button type="button" className="cupo__quitar" onClick={() => quitar(e.id)} disabled={guardando} aria-label={`Quitar a ${e.nombre}`}>✕</button>
                                    </div>
                                ))}
                            </div>
                        )}
                        <BuscadorOperarios serviceId={trabajo.service_id} elegidos={elegidos} onAgregar={agregar} disabled={guardando}
                            activosAl={trabajo.fecha} />

                        {total !== null && elegidos.length > 0 && (
                            <div className="confirmar-cuenta">
                                {fmtDuracion(minutos)} × {gente(elegidos.length)} = <strong>{fmtDuracion(total)}</strong>
                                {fueronDeMas && <span> · fueron más de los que hacían falta, queda registrado así</span>}
                            </div>
                        )}
                    </>
                )}

                <div className="config-modal-actions" style={{ marginTop: '1.3rem', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    {!corrigiendo ? (
                        <>
                            <button className="btn btn-secondary" onClick={() => setCorrigiendo(true)} disabled={guardando}>Corregir</button>
                            <button className="btn btn-primary" onClick={() => enviar({})} disabled={guardando} autoFocus>
                                {guardando ? 'Confirmando…' : '✓ Sí, salió así'}
                            </button>
                        </>
                    ) : (
                        <>
                            {error && <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginRight: 'auto' }}>{error}</span>}
                            <button className="btn btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
                            <button className="btn btn-primary" onClick={guardarCorreccion} disabled={guardando || !!error}>
                                {guardando ? 'Guardando…' : yaConfirmado ? 'Guardar corrección' : '✓ Guardar y confirmar'}
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
