'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import MainLayout from '@/components/MainLayout';
import VacacionesCarga from '@/components/VacacionesCarga';
import VacacionesAprobar from '@/components/VacacionesAprobar';
import VacacionesAprobadas from '@/components/VacacionesAprobadas';
import VacacionesRelevamiento from '@/components/VacacionesRelevamiento';
import { periodoVigente } from '@/lib/quincenas-vacaciones';
import { downloadWorkbook } from '@/lib/xlsx-download';
import { hojaCobran } from '@/lib/vacaciones-excel';
import { matchesSearch } from '@/lib/search';
import { getSessionUser } from '@/lib/session';
import { notify } from '@/lib/toast';

// Días de vacaciones por antigüedad.
//
// Arranca mostrando los de 21 y 28 días, que son los que hay que planificar: son
// 64 personas sobre 334, y son las ausencias largas que hay que cubrir sí o sí.
// El resto está a un clic, para que el total cierre.
//
// La antigüedad se cuenta al 31 de diciembre y no al día de hoy: así lo fija la
// ley y evita que el número cambie solo según cuándo se abra la pantalla.

const fmtFecha = (ymd) => {
    if (!ymd) return '—';
    const [a, m, d] = String(ymd).slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
};

const COLOR_TRAMO = { 35: '#7C3AED', 28: '#B45309', 21: '#0369A1', 14: '#4B5563', 0: '#9CA3AF' };

// Los tres grupos en que se parte el plantel. No es solo un corte por número de
// días: cada uno es un problema distinto. Las largas hay que cubrirlas sí o sí,
// las de 14 son el grueso, y las proporcionales son gente que entró hace poco y
// se calcula con otra regla (art. 153).
//
// `filtra` es la única definición de cada grupo: la usan la tabla y las
// tarjetas. Tenerla en un solo lugar evita que el número de arriba diga una cosa
// y la lista de abajo muestre otra.
const GRUPOS = [
    {
        id: 'largas', titulo: '21 y 28 días', color: '#0369A1',
        filtra: f => !f.proporcional && f.dias >= 21,
    },
    {
        id: 'cortas', titulo: '14 días', color: '#4B5563',
        filtra: f => !f.proporcional && f.dias < 21,
    },
    {
        // No es "menos de 1 año": quien entró a mitad de año y trabajó la mitad
        // de los días hábiles ya cobra los 14 completos (art. 151). Acá caen
        // solo los que ingresaron después de julio, más o menos.
        id: 'proporcionales', titulo: 'Proporcionales', color: '#9333EA',
        filtra: f => f.proporcional,
    },
];

// A quién le falta pedir días, dentro del grupo elegido. Pedido del usuario
// (2026-11-13): "quiero saber quiénes son los que aún no solicitaron las
// vacaciones". Son dos casos distintos y se cuentan por separado: el que no
// pidió nada y el que pidió una parte y todavía le quedan días. "Pidió" es tener
// algo cargado, aunque espere aprobación; lo rechazado no cuenta.
const PEDIDOS = [
    { id: 'no_pidieron', filtra: f => f.saldo > 0 && f.usados === 0, uno: 'no pidió vacaciones', varios: 'no pidieron vacaciones' },
    { id: 'una_parte', filtra: f => f.saldo > 0 && f.usados !== 0, uno: 'pidió solo una parte', varios: 'pidieron solo una parte' },
];

// Quién puede cargar movimientos. El mismo corte que hace el servidor: dirección
// consulta el saldo pero no lo modifica.
const ROLES_CARGA = ['admin', 'rrhh'];
// Quién aprueba lo que carga RRHH. Mismo corte que el PATCH del servidor.
const ROLES_APROBACION = ['admin', 'jefe_operativo'];

// Quién ve la lista de aprobadas: RRHH para avisar y liquidar, la jefa para
// ver la cobertura.
const ROLES_APROBADAS = ['admin', 'rrhh', 'jefe_operativo'];

const TABS = ['saldos', 'cargar', 'aprobar', 'aprobadas', 'relevamiento'];

export default function VacacionesPage() {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const router = useRouter();
    const searchParams = useSearchParams();
    // El período que corre, no el año calendario: en enero se siguen tomando
    // las vacaciones del año anterior.
    const anio = periodoVigente();
    const [busqueda, setBusqueda] = useState('');
    const [role, setRole] = useState(null);
    useEffect(() => { setRole(getSessionUser()?.role || null); }, []);
    const puedeCargar = ROLES_CARGA.includes(role);
    const puedeAprobar = ROLES_APROBACION.includes(role);
    const puedeVerAprobadas = ROLES_APROBADAS.includes(role);

    // Qué se está mirando: los saldos, la carga o la bandeja de aprobación. Va
    // en la URL para que el link sea compartible, igual que /rrhh?tab=.
    //
    // La pestaña vive en el estado y la URL la acompaña. Antes salía solo de la
    // URL (router.replace) y a veces tocar "Días y saldos" dejaba "Para aprobar"
    // (2026-11-02): ahora el clic cambia la pantalla en el acto y después
    // acomoda la dirección. Los links del menú siguen funcionando porque la
    // pestaña se vuelve a leer cuando cambia la URL.
    const tabUrl = TABS.includes(searchParams.get('tab')) ? searchParams.get('tab') : 'saldos';
    const [tab, setTab] = useState(tabUrl);
    useEffect(() => { setTab(tabUrl); }, [tabUrl]);
    const irATab = (t) => {
        setTab(t);
        window.history.replaceState(null, '', t === 'saldos' ? '/vacaciones' : `/vacaciones?tab=${t}`);
    };

    // La bandeja de la jefa: lo que espera aprobación y, para cada uno, quién
    // más del servicio está afuera en esas fechas.
    const [pendientes, setPendientes] = useState([]);
    const [vigentes, setVigentes] = useState([]);
    const [cobros, setCobros] = useState([]);
    const cargarPendientes = useCallback(async () => {
        try {
            const [rP, rV] = await Promise.all([
                fetch('/api/vacaciones/movimientos?estado=pendiente', { credentials: 'include' }),
                fetch('/api/vacaciones/movimientos', { credentials: 'include' }),
            ]);
            const p = await rP.json().catch(() => []);
            const v = await rV.json().catch(() => []);
            setPendientes(Array.isArray(p) ? p : []);
            setVigentes(Array.isArray(v) ? v.filter(m => m.tipo === 'tomado' && m.fecha_desde) : []);
            setCobros(Array.isArray(v) ? v.filter(m => m.tipo === 'pagado') : []);
        } catch {
            notify.error('No se pudieron traer las vacaciones por aprobar.');
        }
    }, []);
    useEffect(() => { if (puedeAprobar) cargarPendientes(); }, [puedeAprobar, cargarPendientes]);

    // En el celular las pestañas se deslizan: la elegida tiene que quedar a la
    // vista, también cuando se entra desde el menú. Se vuelve a acomodar cada
    // vez que una pestaña cambia de ancho ("Para aprobar" suma su número, llega
    // la fuente). Solo de costado y dentro de la barra: scrollIntoView movía
    // también la página, y la jefa aprueba con la lista bajada.
    const barraTabs = useRef(null);
    useEffect(() => {
        const barra = barraTabs.current;
        if (!barra) return undefined;
        const mostrar = () => {
            const b = barra.querySelector('[aria-selected="true"]');
            if (!b) return;
            const r = b.getBoundingClientRect();
            const c = barra.getBoundingClientRect();
            if (r.left < c.left) barra.scrollLeft += r.left - c.left;
            else if (r.right > c.right) barra.scrollLeft += r.right - c.right;
        };
        mostrar();
        const ro = new ResizeObserver(mostrar);
        ro.observe(barra);
        for (const b of barra.children) ro.observe(b);
        return () => ro.disconnect();
    }, [tab, role]);

    // Lo cargado en esta sesión, sin volver a pedirle los saldos al servidor.
    //
    // Recalcular los 338 empleados después de cada persona haría que cargar en
    // tanda sea insoportable. El delta se aplica recién con la respuesta OK del
    // servidor: mostrar un saldo que después no existe es peor que esperar.
    const [cargasLocales, setCargasLocales] = useState(() => new Map());
    const [calculadoA, setCalculadoA] = useState(null);

    // `sinAprobar`: de esos días, cuántos son tomados y esperan a la jefa.
    // `cobrados`: cuántos se cobran; el resto se los toma (para el Excel).
    const anotarCarga = useCallback((employeeId, dias, sinAprobar = 0, cobrados = 0) => {
        setCargasLocales(prev => {
            const siguiente = new Map(prev);
            const antes = siguiente.get(employeeId) || { dias: 0, sinAprobar: 0, cobrados: 0 };
            siguiente.set(employeeId, {
                dias: antes.dias + dias,
                sinAprobar: antes.sinAprobar + sinAprobar,
                cobrados: antes.cobrados + cobrados,
            });
            return siguiente;
        });
    }, []);
    // Qué tramo se está mirando. Arranca en 'largas' (21 y 28 días) porque son
    // las ausencias que hay que planificar y cubrir sí o sí; el resto está a un
    // clic para que el total cierre.
    const [tramo, setTramo] = useState('largas');
    // El filtro de la tarjeta verde (uno de PEDIDOS), o null para ver a todos.
    const [pedido, setPedido] = useState(null);
    // Orden de la tabla. Arranca por antigüedad porque es lo que se viene a ver;
    // se cambia tocando el encabezado de cualquier columna.
    const [orden, setOrden] = useState({ col: 'anios', desc: true });

    const cargar = useCallback(async (a) => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch(`/api/vacaciones?anio=${a}`, { credentials: 'include' });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) { setError(json.error || 'No se pudo cargar.'); return; }
            setData(json);
            // Lo que trae el servidor ya incluye lo que se cargó: el delta local
            // deja de hacer falta y sumarlo contaría dos veces.
            setCargasLocales(new Map());
            setCalculadoA(new Date());
        } catch {
            setError('Error de red.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { cargar(anio); }, [anio, cargar]);

    // Las filas del servidor con lo cargado en esta sesión ya descontado. TODO lo
    // que muestre saldos tiene que salir de acá —la tabla, los contadores, el
    // Excel y la pantalla de carga—, o alguno va a mostrar números viejos.
    const filasEfectivas = useMemo(() => {
        const todas = data?.filas || [];
        if (!cargasLocales.size) return todas;
        return todas.map(f => {
            const extra = cargasLocales.get(f.employee_id);
            if (!extra) return f;
            return {
                ...f,
                usados: f.usados + extra.dias,
                tomados: (f.tomados || 0) + extra.dias - extra.cobrados,
                cobrados: (f.cobrados || 0) + extra.cobrados,
                saldo: f.saldo - extra.dias,
                sin_aprobar: (f.sin_aprobar || 0) + extra.sinAprobar,
            };
        });
    }, [data, cargasLocales]);

    const filasGrupo = useMemo(() => {
        const grupo = GRUPOS.find(g => g.id === tramo);
        let f = grupo ? filasEfectivas.filter(grupo.filtra) : filasEfectivas;
        // matchesSearch y no includes(): busca las palabras en cualquier orden y
        // sin acentos, así "juana perez" encuentra a "PÉREZ JUANA".
        const q = busqueda.trim();
        if (q) f = f.filter(x => matchesSearch(q, [x.nombre, x.legajo, x.servicio]));

        const { col, desc } = orden;
        const signo = desc ? -1 : 1;
        return [...f].sort((a, b) => {
            let r;
            if (col === 'nombre' || col === 'servicio') {
                // Los que no tienen servicio van siempre al final, ordene como ordene:
                // no aportan nada arriba de la lista.
                const va = a[col] || '';
                const vb = b[col] || '';
                if (col === 'servicio' && !va !== !vb) return va ? -1 : 1;
                r = va.localeCompare(vb, 'es');
            } else if (col === 'fecha_ingreso') {
                r = String(a.fecha_ingreso).localeCompare(String(b.fecha_ingreso));
            } else {
                r = (a[col] || 0) - (b[col] || 0);
            }
            // A igualdad, por nombre: así el orden es estable y no baila al
            // volver a tocar la misma columna.
            return r * signo || a.nombre.localeCompare(b.nombre, 'es');
        });
    }, [filasEfectivas, busqueda, orden, tramo]);

    // Lo que se ve en la tabla y baja el Excel: el grupo, más el filtro de la
    // tarjeta verde si hay uno elegido.
    const filas = useMemo(() => {
        const p = PEDIDOS.find(x => x.id === pedido);
        return p ? filasGrupo.filter(p.filtra) : filasGrupo;
    }, [filasGrupo, pedido]);

    // Tocar la misma columna invierte; cambiar de columna arranca en el orden
    // más útil para esa columna (los nombres de la A, los números de mayor a menor).
    const ordenarPor = (col) => {
        setOrden(prev => prev.col === col
            ? { col, desc: !prev.desc }
            : { col, desc: col === 'anios' || col === 'dias' });
    };

    // A cuánta gente todavía le falta pedir días, en el grupo elegido. Es el
    // número accionable: son las personas a las que hay que agendarles algo
    // antes de que termine el año, y se cuenta en gente porque lo que se
    // coordina es una persona a la vez, no un día suelto.
    const cuentaPedido = Object.fromEntries(PEDIDOS.map(p => [p.id, filasGrupo.filter(p.filtra).length]));

    // Cuánta gente hay en cada grupo, para el renglón de apoyo de la tarjeta.
    const resumen = useMemo(
        () => GRUPOS.map(g => ({ ...g, personas: filasEfectivas.filter(g.filtra).length })),
        [filasEfectivas]
    );

    const exportar = async () => {
        if (!filas.length) { notify.error('No hay nada para exportar.'); return; }
        const XLSX = await import('xlsx');
        // Los ajustes casi no se usan: la columna sale solo si alguno tiene.
        const hayAjustes = filas.some(f => f.ajustes);
        const ws = XLSX.utils.json_to_sheet(filas.map(f => ({
            Legajo: f.legajo || '',
            Operario: f.nombre,
            'Fecha de ingreso': fmtFecha(f.fecha_ingreso),
            Antigüedad: f.anios,
            Corresponden: f.dias,
            // Para el proporcional se exporta la cuenta: quien revise la
            // planilla tiene que poder rehacerla sin volver a la app.
            Cómo: f.proporcional ? `${f.dias_habiles} hábiles ÷ 20 (art. 153)` : 'por antigüedad',
            // Antes era una sola columna "Usó" y no se veía quién cobra
            // (2026-11-13). Lo que espera aprobación ya cuenta, igual que en el saldo.
            'Se tomó': f.tomados || 0,
            Cobra: f.cobrados || 0,
            ...(hayAjustes ? { Ajustes: f.ajustes || 0 } : {}),
            'Le quedan': f.saldo,
            Servicio: f.servicio || '',
        })));
        ws['!cols'] = [9, 34, 15, 11, 13, 26, 8, 7, ...(hayAjustes ? [8] : []), 11, 32].map(w => ({ wch: w }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Vacaciones');
        // Segunda hoja: quién cobra días en vez de tomárselos, igual que en los
        // Excel de Para aprobar y Aprobadas (2026-11-13). Van todos los del
        // período, no solo los del grupo elegido: es una lista corta y una hoja
        // vacía se lee como que no cobra nadie.
        try {
            const res = await fetch(`/api/vacaciones/movimientos?periodo=${data.anio}`, { credentials: 'include' });
            const movs = await res.json();
            if (!res.ok || !Array.isArray(movs)) throw new Error();
            XLSX.utils.book_append_sheet(wb, hojaCobran(XLSX, movs.filter(m => m.tipo === 'pagado'), movs), 'Cobran');
        } catch {
            notify.error('No se pudo traer quién cobra: el Excel sale sin la hoja Cobran.');
        }
        const sufijo = (GRUPOS.find(g => g.id === tramo)?.id || 'todos') + (pedido ? `_${pedido}` : '');
        downloadWorkbook(XLSX, wb, `Vacaciones_${data.anio}_${sufijo}.xlsx`);
    };

    return (
        <MainLayout>
            <div style={{ maxWidth: '1000px', margin: '0 auto' }}>
                <header style={{ marginBottom: '1rem' }}>
                    <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Vacaciones</h1>
                    {tab !== 'aprobar' && tab !== 'aprobadas' && (
                        <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                            {tab === 'cargar'
                                ? <>Cargá los días que cada uno se tomó o cobró del período <strong>{data?.anio || anio}</strong>.</>
                                : tab === 'relevamiento'
                                ? <>Buscá a cualquiera para ver en qué están sus vacaciones del período <strong>{data?.anio || anio}</strong>.</>
                                : <>Cuántos días le corresponden a cada uno, contando la antigüedad al{' '}
                                    <strong>31 de diciembre de {data?.anio || anio}</strong>.</>}
                        </p>
                    )}
                </header>

                {/* Dos pestañas y no dos pantallas: así cambiar de una a otra no
                    vuelve a pedir el cálculo de los 338 empleados, y lo cargado
                    en esta sesión se ve reflejado de los dos lados. */}
                {(puedeCargar || puedeAprobar || puedeVerAprobadas) && (
                    // Con cinco pestañas no entran en el celular: se deslizan de
                    // costado en vez de cortarse o empujar la página.
                    <div ref={barraTabs} role="tablist" style={{ display: 'flex', gap: '0.4rem', marginBottom: '1.1rem', boxShadow: 'inset 0 -1px 0 var(--border-color)', overflowX: 'auto', scrollbarWidth: 'none' }}>
                        {[
                            { id: 'saldos', label: 'Días y saldos' },
                            puedeCargar && { id: 'cargar', label: 'Cargar vacaciones' },
                            puedeAprobar && { id: 'aprobar', label: `Para aprobar${pendientes.length ? ` (${pendientes.length})` : ''}` },
                            puedeVerAprobadas && { id: 'aprobadas', label: 'Aprobadas' },
                            // Todos en una lista, para buscar por nombre (2026-12-15).
                            puedeVerAprobadas && { id: 'relevamiento', label: 'Relevamiento' },
                        ].filter(Boolean).map(t => (
                            <button
                                key={t.id}
                                role="tab"
                                aria-selected={tab === t.id}
                                onClick={() => irATab(t.id)}
                                style={{
                                    font: 'inherit', cursor: 'pointer', background: 'none', border: 'none',
                                    padding: '0.5rem 0.9rem', fontSize: '0.9rem', whiteSpace: 'nowrap', flexShrink: 0,
                                    fontWeight: tab === t.id ? 700 : 500,
                                    color: tab === t.id ? 'var(--text-main)' : 'var(--text-muted)',
                                    borderBottom: `2px solid ${tab === t.id ? 'var(--color-primary)' : 'transparent'}`,
                                }}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>
                )}

                {error && <div className="card" style={{ padding: '1.25rem', color: 'var(--error)' }}>{error}</div>}
                {loading && <div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>Calculando…</div>}

                {!loading && !error && data && tab === 'cargar' && puedeCargar && (
                    <>
                        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            {cargasLocales.size > 0 && (
                                <span><strong style={{ color: '#15803D' }}>{cargasLocales.size}</strong> cargadas en esta sesión</span>
                            )}
                            <button
                                className="btn btn-secondary"
                                style={{ marginLeft: 'auto', fontSize: '0.82rem' }}
                                onClick={() => cargar(anio)}
                                title="Vuelve a pedirle los saldos al servidor"
                            >
                                Recalcular
                            </button>
                            {calculadoA && (
                                <span style={{ fontSize: '0.78rem' }}>
                                    calculado a las {calculadoA.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                            )}
                        </div>
                        <VacacionesCarga
                            filas={filasEfectivas}
                            periodo={data.anio}
                            cargadasAhora={cargasLocales.size}
                            onCargado={anotarCarga}
                        />
                    </>
                )}

                {!loading && !error && data && tab === 'aprobadas' && puedeVerAprobadas && (
                    <VacacionesAprobadas periodo={data.anio} puedeMarcarPago={puedeAprobar} esAdmin={role === 'admin'} />
                )}

                {!loading && !error && data && tab === 'relevamiento' && puedeVerAprobadas && (
                    <VacacionesRelevamiento filas={filasEfectivas} periodo={data.anio} sinFecha={data.sinFecha?.length || 0} />
                )}

                {!loading && !error && data && tab === 'aprobar' && puedeAprobar && (
                    <VacacionesAprobar
                        periodo={data.anio}
                        pendientes={pendientes}
                        vigentes={vigentes}
                        cobros={cobros}
                        filas={filasEfectivas}
                        // Sale de la lista sin volver a pedir todo. Si fue un
                        // rechazo el saldo cambia, pero eso se ve al recalcular.
                        // El resumen por quincena se vuelve a pedir: lo aprobado
                        // pasa de "sin aprobar" a "aprobado" (o cambia de quincena).
                        onResuelto={(id) => { setPendientes(prev => prev.filter(m => m.id !== id)); cargarPendientes(); }}
                    />
                )}

                {!loading && !error && data && tab === 'saldos' && (
                    <>
                        {/* Las tarjetas son los filtros: se toca la que se
                            quiere mirar. Antes eran solo números y el recorte a
                            21+ estaba escondido en el código, así que no había
                            forma de ver a los demás. */}
                        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                            {resumen.map(g => {
                                const activo = tramo === g.id;
                                return (
                                    <button
                                        key={g.id}
                                        onClick={() => setTramo(g.id)}
                                        className="card"
                                        style={{
                                            padding: '0.9rem 1.15rem', flex: '1 1 170px', textAlign: 'left',
                                            cursor: 'pointer', font: 'inherit',
                                            border: `2px solid ${activo ? g.color : 'transparent'}`,
                                            opacity: activo ? 1 : 0.72,
                                        }}
                                    >
                                        {/* El tramo manda: la tarjeta dice ANTE TODO de
                                            qué grupo se trata. Cuánta gente lo compone es
                                            el dato de apoyo, no el titular. */}
                                        <div style={{ fontSize: '1.15rem', fontWeight: 800, lineHeight: 1.15, color: g.color }}>
                                            {g.titulo}
                                        </div>
                                        <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '0.3rem' }}>
                                            {g.personas} {g.personas === 1 ? 'persona' : 'personas'}
                                        </div>
                                    </button>
                                );
                            })}
                            {/* Separada del resto con un borde: las tres de la
                                izquierda eligen el grupo; esta dice a cuántos
                                del grupo elegido todavía les falta pedir días,
                                y cada renglón filtra la lista (se toca de nuevo
                                para volver a ver a todos). Sin el corte se leía
                                como una cuarta categoría. */}
                            <div
                                className="card"
                                style={{
                                    padding: '0.55rem 0.6rem', flex: '1 1 210px',
                                    borderLeft: '3px solid #15803D', marginLeft: '0.35rem',
                                    display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '0.15rem',
                                }}
                            >
                                {PEDIDOS.map(p => {
                                    const n = cuentaPedido[p.id];
                                    const activo = pedido === p.id;
                                    return (
                                        <button
                                            key={p.id}
                                            onClick={() => setPedido(activo ? null : p.id)}
                                            aria-pressed={activo}
                                            title={activo ? 'Tocá de nuevo para ver a todos' : 'Ver solo a estas personas'}
                                            style={{
                                                font: 'inherit', cursor: 'pointer', textAlign: 'left',
                                                display: 'flex', alignItems: 'baseline', gap: '0.4rem',
                                                padding: '0.3rem 0.55rem', borderRadius: '8px',
                                                border: `1px solid ${activo ? '#15803D' : 'transparent'}`,
                                                background: activo ? 'rgba(21,128,61,0.1)' : 'transparent',
                                                color: 'var(--text-main)',
                                            }}
                                        >
                                            <span style={{ fontSize: '1.2rem', fontWeight: 800, lineHeight: 1.15, color: '#15803D', minWidth: '1.6em', fontVariantNumeric: 'tabular-nums' }}>
                                                {n}
                                            </span>
                                            <span style={{ fontSize: '0.85rem', fontWeight: activo ? 700 : 500, color: activo ? 'var(--text-main)' : 'var(--text-muted)' }}>
                                                {n === 1 ? p.uno : p.varios}
                                            </span>
                                            {activo && <span style={{ marginLeft: 'auto', fontSize: '0.8rem', color: 'var(--text-muted)' }}>✕</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="card" style={{ padding: '0.85rem 1.1rem', marginBottom: '1rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                            <input
                                type="text"
                                value={busqueda}
                                onChange={e => setBusqueda(e.target.value)}
                                placeholder="Buscar por nombre, legajo o servicio…"
                                style={{ flex: 1, minWidth: '180px', padding: '0.45rem 0.6rem', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--color-surface)', color: 'var(--text-main)' }}
                            />
                            <button className="btn btn-secondary" style={{ fontSize: '0.85rem' }} onClick={exportar}>
                                Excel
                            </button>
                        </div>

                        <div className="card" style={{ padding: 0 }}>
                            <div className="table-container">
                                <table className="mobile-cards-table">
                                    <thead>
                                        <tr>
                                            {[
                                                { col: 'nombre', label: 'Operario' },
                                                { col: 'fecha_ingreso', label: 'Ingreso' },
                                                { col: 'anios', label: 'Antigüedad', der: true },
                                                { col: 'dias', label: 'Corresponden', der: true },
                                                { col: 'usados', label: 'Usó', der: true },
                                                { col: 'saldo', label: 'Le quedan', der: true },
                                                { col: 'servicio', label: 'Servicio' },
                                            ].map(h => (
                                                <th
                                                    key={h.col}
                                                    onClick={() => ordenarPor(h.col)}
                                                    title="Ordenar por esta columna"
                                                    style={{ textAlign: h.der ? 'right' : 'left', cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
                                                >
                                                    {h.label}
                                                    <span style={{ marginLeft: '0.3rem', opacity: orden.col === h.col ? 1 : 0.25 }}>
                                                        {orden.col === h.col ? (orden.desc ? '▼' : '▲') : '▽'}
                                                    </span>
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filas.map(f => (
                                            <tr key={f.employee_id} onClick={() => router.push(`/vacaciones/${f.employee_id}`)} style={{ cursor: "pointer" }} title="Ver el detalle y cargar días">
                                                <td data-label="Operario">
                                                    {f.nombre}
                                                    {f.legajo && <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}> · leg {f.legajo}</span>}
                                                    {/* Quien cambia de tramo este año: hoy le tocan
                                                        menos días de los que va a tener en diciembre. */}
                                                    {f.sube_este_anio && (
                                                        <span style={{ marginLeft: '0.4rem', fontSize: '0.7rem', fontWeight: 700, color: '#B45309', background: 'rgba(180,83,9,0.12)', padding: '0.1rem 0.4rem', borderRadius: '999px' }}>
                                                            sube este año
                                                        </span>
                                                    )}
                                                </td>
                                                <td data-label="Ingreso" style={{ whiteSpace: 'nowrap' }}>{fmtFecha(f.fecha_ingreso)}</td>
                                                <td data-label="Antigüedad" style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                                    {f.anios} año{f.anios === 1 ? '' : 's'}
                                                </td>
                                                <td data-label="Corresponden" style={{ textAlign: 'right', fontWeight: 700, color: f.proporcional ? '#9333EA' : COLOR_TRAMO[f.dias], fontVariantNumeric: 'tabular-nums' }}>
                                                    {f.dias}
                                                    {f.arrastre > 0 && (
                                                        <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: '0.78rem' }}>
                                                            {' '}+{f.arrastre}
                                                        </span>
                                                    )}
                                                    {/* De dónde salió el número: "6" solo no se
                                                        entiende cuando no viene de la escala. */}
                                                    {f.proporcional && (
                                                        <span style={{ display: 'block', color: 'var(--text-muted)', fontWeight: 400, fontSize: '0.72rem' }}>
                                                            {f.dias_habiles} háb. ÷ 20
                                                        </span>
                                                    )}
                                                </td>
                                                <td data-label="Usó" style={{ textAlign: 'right', color: f.usados ? 'inherit' : 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                                                    {f.usados || '—'}
                                                </td>
                                                {/* El número que se viene a mirar: rojo si quedó
                                                    negativo (se cargó de más), gris si ya usó todo. */}
                                                <td data-label="Le quedan" style={{
                                                    textAlign: 'right', fontWeight: 800, fontVariantNumeric: 'tabular-nums',
                                                    color: f.saldo < 0 ? 'var(--error)' : f.saldo === 0 ? 'var(--text-muted)' : '#15803D',
                                                }}>
                                                    {f.saldo}
                                                    {/* El saldo ya los descuenta (son una reserva),
                                                        pero hay que ver que todavía no están firmes. */}
                                                    {f.sin_aprobar > 0 && (
                                                        <span style={{ display: 'block', color: '#B45309', fontWeight: 600, fontSize: '0.72rem' }}>
                                                            {f.sin_aprobar} sin aprobar
                                                        </span>
                                                    )}
                                                </td>
                                                <td data-label="Servicio" style={{ color: f.servicio ? 'inherit' : 'var(--text-muted)' }}>
                                                    {f.servicio || 'sin asignar'}
                                                </td>
                                            </tr>
                                        ))}
                                        {!filas.length && (
                                            <tr><td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                                                No hay nadie que cumpla ese filtro.
                                            </td></tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '1rem', lineHeight: 1.65 }}>
                            La antigüedad se cuenta al <strong>31 de diciembre</strong>, no al día de hoy (art. 150
                            LCT). La escala es 14 días de 1 a 4 años, 21 de 5 a 9, 28 de 10 a 19 y 35 de 20 en
                            adelante.
                            {tramo === 'proporcionales' && (
                                <>
                                    {' '}Quien <strong>trabajó la mitad de los días hábiles del año</strong> (unos 130,
                                    o sea entrar antes de julio) ya cobra los <strong>14 días completos</strong> aunque
                                    no haya cumplido el año: lo fija el art. 151 LCT. Los que aparecen acá entraron
                                    después de ese corte, así que les toca el <strong>proporcional</strong> del art.
                                    153: un día por cada 20 días hábiles trabajados. No se descuentan faltas; si hace
                                    falta ajustar un caso puntual, se carga un movimiento de tipo ajuste.
                                </>
                            )}
                            {data.sinFecha?.length > 0 && (
                                <> Quedan afuera {data.sinFecha.length} sin fecha de ingreso cargada.</>
                            )}
                        </p>
                    </>
                )}
            </div>
        </MainLayout>
    );
}
