'use client';

import { useRef, useState } from 'react';
import { notify } from '@/lib/toast';
import { fmtTiempo, MAX_BYTES_PLANILLA, MENSAJE_ARCHIVO_GRANDE } from '@/lib/tardanzas';

// Importar la hoja TARDES del PRESENTISMO (solo desde el 26/11/2026). Dos
// pasos, como faltas: se elige el archivo, se muestra qué va a pasar y recién
// ahí se confirma. Lo que ya está en la app no se duplica.

const fmtDM = (ymd) => (ymd ? `${Number(ymd.slice(8, 10))}/${Number(ymd.slice(5, 7))}` : '');
const numero = (n, color) => ({ fontSize: '1.7rem', fontWeight: 800, lineHeight: 1, color, fontVariantNumeric: 'tabular-nums' });
const chico = { fontSize: '0.8rem', color: 'var(--text-muted)' };
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// Una fila de la planilla tal como hay que cargarla a mano: día, nombre y tiempo.
const Fila = ({ r, extra }) => (
    <li>{fmtDM(r.fecha)} · {r.nombre} · <strong>{fmtTiempo(r.minutos)}</strong>{extra ? ` · ${extra}` : ''}</li>
);

function Lista({ titulo, children, color }) {
    return (
        <details style={{ marginBottom: '0.6rem', fontSize: '0.83rem', color: color || 'var(--text-muted)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{titulo}</summary>
            <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem', maxHeight: '180px', overflowY: 'auto' }}>{children}</ul>
        </details>
    );
}

export default function ImportarTardanzasPlanilla({ onImportado, onCerrar }) {
    const fileRef = useRef(null);
    const [archivo, setArchivo] = useState(null);
    const [previo, setPrevio] = useState(null);
    const [trabajando, setTrabajando] = useState(false);

    const limpiar = () => {
        setArchivo(null);
        setPrevio(null);
        if (fileRef.current) fileRef.current.value = '';
    };

    const enviar = async (file, confirmar) => {
        setTrabajando(true);
        try {
            const fd = new FormData();
            fd.append('file', file);
            if (confirmar) fd.append('confirmar', '1');
            const res = await fetch('/api/operativo/tardanzas/import', { method: 'POST', body: fd, credentials: 'include' });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { notify.error(json.error || 'No se pudo leer el archivo.'); return null; }
            return json;
        } catch {
            notify.error('Error de red al importar.');
            return null;
        } finally {
            setTrabajando(false);
        }
    };

    const elegirArchivo = async (file) => {
        if (!file) return;
        if (file.size > MAX_BYTES_PLANILLA) {
            notify.error(MENSAJE_ARCHIVO_GRANDE);
            limpiar();
            return;
        }
        setArchivo(file);
        setPrevio(null);
        const json = await enviar(file, false);
        if (json) setPrevio(json);
        else limpiar();
    };

    const confirmar = async () => {
        if (!archivo) return;
        const json = await enviar(archivo, true);
        if (!json) return;
        notify.success(json.creadas > 0
            ? `${json.creadas} ${json.creadas === 1 ? 'tardanza importada' : 'tardanzas importadas'}.`
            : 'No había nada nuevo para importar.');
        limpiar();
        onImportado?.();
        onCerrar?.();
    };

    const p = previo;
    return (
        <div className="card" style={{ padding: '1.25rem', marginBottom: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>Importar la hoja TARDES</h3>
                <button
                    onClick={() => { limpiar(); onCerrar?.(); }}
                    style={{ marginLeft: 'auto', border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '1.2rem', lineHeight: 1 }}
                    title="Cerrar"
                    aria-label="Cerrar"
                >
                    ✕
                </button>
            </div>

            <ol style={{ margin: '0 0 1rem', paddingLeft: '1.2rem', color: 'var(--text-muted)', fontSize: '0.87rem', lineHeight: 1.7 }}>
                <li>Abrí el PRESENTISMO y andá a la pestaña <strong>TARDES</strong>.</li>
                <li>Clic derecho en la pestaña → <strong>Mover o copiar</strong> → <strong>(nuevo libro)</strong> → Aceptar.</li>
                <li>Guardalo con cualquier nombre y subilo acá. Solo se traen las tardanzas desde el 26/11/2026, y lo que ya está cargado no se duplica.</li>
            </ol>

            <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={e => elegirArchivo(e.target.files?.[0])} />

            {!p && (
                <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={trabajando}>
                    {trabajando ? 'Leyendo el archivo…' : 'Elegir archivo'}
                </button>
            )}

            {p && (
                <div>
                    <p style={{ margin: '0 0 0.85rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                        <strong style={{ color: 'var(--text-main)' }}>{p.archivo}</strong> · hoja {p.hoja}
                    </p>

                    <div style={{ display: 'flex', gap: '1.6rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                        <div>
                            <div style={numero(p.aCargar ? 'var(--color-primary)' : 'var(--text-muted)')}>{p.aCargar}</div>
                            <div style={chico}>{p.aCargar === 1 ? 'tardanza nueva' : 'tardanzas nuevas'}{p.aCargar > 0 ? ` · ${fmtTiempo(p.minutos)}` : ''}</div>
                        </div>
                        <div>
                            <div style={numero('var(--text-muted)')}>{p.yaImportadas}</div>
                            <div style={chico}>ya importadas</div>
                        </div>
                        {p.yaApp > 0 && (
                            <div>
                                <div style={numero('var(--text-muted)')}>{p.yaApp}</div>
                                <div style={chico}>ya cargadas por Operaciones</div>
                            </div>
                        )}
                        {p.anuladas > 0 && (
                            <div>
                                <div style={numero('var(--text-muted)')}>{p.anuladas}</div>
                                <div style={chico}>anuladas en la app (no se vuelven a cargar)</div>
                            </div>
                        )}
                    </div>

                    {(p.anteriores > 0 || p.futuras > 0 || p.repetidas > 0) && (
                        <ul style={{ margin: '0 0 0.9rem', paddingLeft: '1.1rem', fontSize: '0.83rem', color: 'var(--text-muted)' }}>
                            {p.anteriores > 0 && <li>{p.anteriores} {p.anteriores === 1 ? 'fila anterior' : 'filas anteriores'} al 26/11: no se importan.</li>}
                            {p.futuras > 0 && <li>{p.futuras} {p.futuras === 1 ? 'fila con fecha' : 'filas con fecha'} a futuro: no se importan.</li>}
                            {p.repetidas > 0 && <li>{p.repetidas} {p.repetidas === 1 ? 'repetida' : 'repetidas'} (misma persona, mismo día): se toma una.</li>}
                        </ul>
                    )}

                    {p.aCargar > 0 && (
                        <ul style={{ margin: '0 0 0.9rem', paddingLeft: '1.1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            {p.muestra.map((r, i) => (
                                <li key={i}>{fmtDM(r.fecha)} · {r.nombre} · <strong style={{ color: 'var(--text-main)' }}>{fmtTiempo(r.minutos)}</strong></li>
                            ))}
                            {p.aCargar > p.muestra.length && (
                                <li style={{ listStyle: 'none', marginLeft: '-1.1rem' }}>…y {p.aCargar - p.muestra.length} más</li>
                            )}
                        </ul>
                    )}

                    {p.conLicencia?.length > 0 && (
                        <Lista titulo={`${plural(p.conLicencia.length, 'cae', 'caen')} en un día con licencia (se ${p.conLicencia.length === 1 ? 'importa' : 'importan'} igual)`}>
                            {p.conLicencia.map((r, i) => <Fila key={i} r={r} extra={`licencia por ${r.licencia}`} />)}
                        </Lista>
                    )}
                    {p.sinLegajo.length > 0 && (
                        <Lista titulo={`Sin legajo: ${plural(p.sinLegajo.length, 'fila', 'filas')} con un nombre que no coincide con nadie (no se ${p.sinLegajo.length === 1 ? 'importa' : 'importan'})`} color="#B45309">
                            {p.sinLegajo.map((r, i) => <Fila key={i} r={r} />)}
                        </Lista>
                    )}
                    {p.nombreRepetido.length > 0 && (
                        <Lista titulo={`Nombre repetido en el legajo: ${plural(p.nombreRepetido.length, 'fila', 'filas')} para cargar a mano`} color="#B45309">
                            {p.nombreRepetido.map((r, i) => <Fila key={i} r={r} />)}
                        </Lista>
                    )}
                    {p.deBaja?.length > 0 && (
                        <Lista titulo={`Dados de baja: ${plural(p.deBaja.length, 'fila', 'filas')} de un día en que esa persona ya no estaba (no se ${p.deBaja.length === 1 ? 'importa' : 'importan'})`} color="#B45309">
                            {p.deBaja.map((r, i) => <Fila key={i} r={r} extra={`baja el ${fmtDM(r.fecha_baja)}`} />)}
                        </Lista>
                    )}
                    {p.paraRevisar.length > 0 && (
                        <Lista titulo={`Para revisar: ${plural(p.paraRevisar.length, 'fila', 'filas')} con la fecha o el tiempo mal anotados (no se ${p.paraRevisar.length === 1 ? 'importa' : 'importan'})`} color="#B45309">
                            {p.paraRevisar.map((r, i) => (
                                <li key={i}>
                                    {r.fecha ? fmtDM(r.fecha) : `fecha “${r.fechaTexto || 'vacía'}”`} · {r.nombre} · anotado “{r.valor || 'vacío'}”
                                </li>
                            ))}
                        </Lista>
                    )}

                    <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.4rem' }}>
                        <button className="btn btn-primary" onClick={confirmar} disabled={trabajando || p.aCargar === 0}>
                            {trabajando ? 'Importando…' : p.aCargar > 0 ? `Importar ${p.aCargar}` : 'No hay nada nuevo'}
                        </button>
                        <button className="btn btn-secondary" onClick={limpiar} disabled={trabajando}>Elegir otro archivo</button>
                    </div>
                </div>
            )}
        </div>
    );
}
