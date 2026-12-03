'use client';

import { useEffect, useState } from 'react';
import MainLayout from '@/components/MainLayout';
import { notify } from '@/lib/toast';
import { downloadWorkbook } from '@/lib/xlsx-download';
import { fmtDuracion, hoyArgentina } from '@/lib/trabajos';
import { MES_INICIO, filasExcel, mesPorDefecto } from '@/lib/novedades';

// Novedades mensuales: lo que se hizo fuera del abono, por servicio, para
// facturarlo. Lo mira el director a principio de mes, por eso abre en el mes
// anterior. Se lee como un borrador de factura: cada servicio con sus horas a
// la derecha, y lo que nadie confirmo aparte, sin sumar.
//
// Por ahora, las horas de los trabajos programados que confirmo Operaciones.
// Despues se suma una seccion de Compras (insumos con monto).

const fmtMesAR = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const nombreMes = (mes) => {
    const [a, m] = String(mes).split('-').map(Number);
    return a && m ? fmtMesAR.format(new Date(Date.UTC(a, m - 1, 15))) : '';
};

const fmtDiaSemana = new Intl.DateTimeFormat('es-AR', { weekday: 'short', timeZone: 'UTC' });
const diaSemana = (ymd) => {
    const [a, m, d] = String(ymd).split('-').map(Number);
    return fmtDiaSemana.format(new Date(Date.UTC(a, m - 1, d, 12))).replace('.', '');
};
const diaMes = (ymd) => `${String(ymd).slice(8, 10)}/${String(ymd).slice(5, 7)}`;

const fmtConfirmadoAR = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' });

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// "Ana, Pedro y 3 más": la lista completa va en el title y en el Excel.
const resumirNombres = (xs, max = 3) => (xs.length <= max ? xs.join(', ') : `${xs.slice(0, max).join(', ')} y ${xs.length - max} más`);

function FilaTrabajo({ f }) {
    return (
        <div className="nov-fila" data-sin-confirmar={!f.confirmado}>
            <div className="nov-fila__fecha">
                <strong>{diaMes(f.fecha)}</strong>
                <span>{diaSemana(f.fecha)}</span>
            </div>
            <div className="nov-fila__trabajo">
                <div className="nov-fila__titulo">
                    {!f.confirmado && <span className="nov-fila__servicio">{f.servicio} · </span>}
                    {f.titulo}
                </div>
                <div className="nov-fila__detalle">
                    {f.horario || 'Sin horario'} · {plural(f.cantidad, 'operario', 'operarios')}
                    {f.operarios.length > 0 && (
                        <span title={f.operarios.join('\n')}>: {resumirNombres(f.operarios)}</span>
                    )}
                    {!f.confirmado && f.operarios.length === 0 && <span> (los que hacían falta, nadie anotado)</span>}
                </div>
                {f.confirmado && f.confirmado_at && (
                    <div className="nov-fila__confirmado">
                        Confirmado el {fmtConfirmadoAR.format(new Date(f.confirmado_at))}{f.confirmado_por && ` por ${f.confirmado_por}`}
                    </div>
                )}
            </div>
            <div className="nov-fila__horas" aria-label="Horas por operario">{fmtDuracion(f.minutosPorOperario) || '—'}</div>
            <div className="nov-fila__horas nov-fila__horas--total" aria-label="Horas totales">{fmtDuracion(f.minutosTotales) || '—'}</div>
        </div>
    );
}

function Columnas() {
    return (
        <div className="nov-columnas" aria-hidden="true">
            <span>Por operario</span>
            <span>Total</span>
        </div>
    );
}

export default function NovedadesPage() {
    const [mes, setMes] = useState(() => mesPorDefecto(hoyArgentina()));
    const [datos, setDatos] = useState(null);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let vivo = true;
        setCargando(true);
        setError('');
        fetch(`/api/novedades?mes=${encodeURIComponent(mes)}`, { credentials: 'include' })
            .then(async (r) => {
                const j = await r.json();
                if (!r.ok) throw new Error(j.error || 'No se pudieron cargar las novedades.');
                return j;
            })
            .then((j) => { if (vivo) setDatos(j); })
            .catch((e) => { if (vivo) { setDatos(null); setError(e.message || 'Error de red.'); } })
            .finally(() => { if (vivo) setCargando(false); });
        return () => { vivo = false; };
    }, [mes]);

    const bajarExcel = async () => {
        if (!datos) return;
        const filas = filasExcel(datos);
        if (!filas.length) { notify.info('No hay nada para bajar en este mes.'); return; }
        const XLSX = await import('xlsx');
        const ws = XLSX.utils.json_to_sheet(filas);
        ws['!cols'] = [{ width: 28 }, { width: 11 }, { width: 24 }, { width: 7 }, { width: 7 }, { width: 10 },
            { width: 50 }, { width: 10 }, { width: 10 }, { width: 13 }, { width: 22 }, { width: 13 }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Horas');
        downloadWorkbook(XLSX, wb, `Novedades ${datos.mes}.xlsx`);
    };

    const servicios = datos?.servicios || [];
    const sinConfirmar = datos?.sinConfirmar || [];
    const vacio = !cargando && !error && datos && !servicios.length && !sinConfirmar.length;

    return (
        <MainLayout>
            <div className="config-view agenda novedades">
                <header className="page-header" style={{ marginBottom: '1.25rem', alignItems: 'center' }}>
                    <h1 style={{ margin: 0, flex: '1 1 0', minWidth: 'min-content' }}>Novedades mensuales</h1>
                    <div className="nov-controles">
                        <label className="nov-mes">
                            <span>Mes</span>
                            <input type="month" className="card" value={mes} min={MES_INICIO}
                                onChange={(e) => { if (e.target.value) setMes(e.target.value); }} />
                        </label>
                        <button className="btn btn-secondary" onClick={bajarExcel} disabled={cargando || !datos || vacio}>
                            Bajar Excel
                        </button>
                    </div>
                </header>

                {cargando ? (
                    <div className="agenda-vacia">Cargando…</div>
                ) : error ? (
                    <div className="agenda-vacia" style={{ color: 'var(--error)' }}>{error}</div>
                ) : vacio ? (
                    <div className="agenda-vacia">
                        <strong>No hay novedades en {nombreMes(mes)}</strong>
                        Los trabajos programados aparecen acá cuando Operaciones los confirma.
                    </div>
                ) : (
                    <>
                        <p className="nov-resumen">
                            <strong>{fmtDuracion(datos.totalMinutos) || '0 h'}</strong> confirmadas en{' '}
                            {plural(servicios.length, 'servicio', 'servicios')} durante {nombreMes(datos.mes)}
                            {sinConfirmar.length > 0 && (
                                <span className="nov-resumen__falta"> · {plural(sinConfirmar.length, 'trabajo', 'trabajos')} sin confirmar</span>
                            )}
                        </p>

                        {servicios.map((s) => (
                            <section key={s.service_id} className="nov-servicio">
                                <header className="nov-servicio__cabeza">
                                    <h2>{s.nombre}</h2>
                                    <span className="nov-servicio__total">{fmtDuracion(s.minutos)}</span>
                                </header>
                                <Columnas />
                                {s.trabajos.map((f) => <FilaTrabajo key={f.id} f={f} />)}
                            </section>
                        ))}

                        {sinConfirmar.length > 0 && (
                            <section className="nov-servicio nov-servicio--sin-confirmar">
                                <header className="nov-servicio__cabeza">
                                    <h2>Sin confirmar <small>{sinConfirmar.length}</small></h2>
                                    <span className="nov-servicio__nota">No suman arriba: son las horas previstas</span>
                                </header>
                                <Columnas />
                                {sinConfirmar.map((f) => <FilaTrabajo key={f.id} f={f} />)}
                            </section>
                        )}
                    </>
                )}
            </div>
        </MainLayout>
    );
}
