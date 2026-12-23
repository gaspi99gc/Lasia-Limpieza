'use client';

import { useEffect, useMemo, useState } from 'react';
import FaltoInput from '@/components/FaltoInput';
import { contarFaltantes, pedidosParaRegistrar } from '@/lib/faltantes';
import { formatArgentinaDate, formatArgentinaDateTime } from '@/lib/datetime';
import { getSessionUser } from '@/lib/session';
import { notify } from '@/lib/toast';

// Pestaña Registrar de Faltantes: Compras busca el pedido (el número sale en el
// remito) y anota cuánto no entregó el proveedor de cada insumo. Solo pedidos
// ya enviados al proveedor o cerrados: antes no hay entrega.

const TOPE = 1000;
const ESTADO = { revisado: 'Enviado al proveedor', cerrado: 'Cerrado' };
const fmt = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });

export default function RegistrarFaltantes({ desde, hasta }) {
    const [pedidos, setPedidos] = useState([]);
    const [totalEnRango, setTotalEnRango] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [busqueda, setBusqueda] = useState('');
    const [abierto, setAbierto] = useState(null);
    const [guardando, setGuardando] = useState(() => new Set());

    useEffect(() => {
        let vigente = true;
        (async () => {
            setLoading(true);
            setError('');
            try {
                const q = new URLSearchParams({ status: 'todos', start_date: desde, end_date: hasta, include_meta: 'true', limit: String(TOPE), page: '1' });
                const res = await fetch(`/api/supply-requests?${q}`);
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || 'No se pudieron cargar los pedidos.');
                if (vigente) {
                    setPedidos(json.requests || []);
                    setTotalEnRango(json.totalCount || 0);
                }
            } catch (e) {
                if (vigente) { setError(e.message); setPedidos([]); }
            } finally {
                if (vigente) setLoading(false);
            }
        })();
        return () => { vigente = false; };
    }, [desde, hasta]);

    const lista = useMemo(() => pedidosParaRegistrar(pedidos, busqueda), [pedidos, busqueda]);

    // Si la búsqueda deja un solo pedido, se abre solo: escribir el número del
    // remito y anotar, sin un clic de más.
    const buscar = (texto) => {
        setBusqueda(texto);
        const encontrados = pedidosParaRegistrar(pedidos, texto);
        if (texto.trim() && encontrados.length === 1) setAbierto(encontrados[0].id);
    };

    const guardar = async (pedidoId, item, valor) => {
        const u = getSessionUser();
        const anotadoPor = u ? `${u.name || ''} ${u.surname || ''}`.trim() || null : null;
        setGuardando((prev) => new Set(prev).add(item.id));
        try {
            const res = await fetch('/api/supply-requests/items', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ item_id: item.id, cantidad_faltante: valor, faltante_por: anotadoPor }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'No se pudo guardar lo que faltó.');
            setPedidos((prev) => prev.map((p) => (p.id !== pedidoId ? p : {
                ...p,
                items: p.items.map((it) => (it.id !== item.id ? it : {
                    ...it,
                    cantidad_faltante: data.cantidad_faltante,
                    faltante: data.faltante,
                    faltante_por: data.faltante_por,
                    faltante_at: data.faltante_at,
                })),
            })));
            return true;
        } catch (e) {
            notify.error(`${item.nombre}: ${e.message}`);
            return false;
        } finally {
            setGuardando((prev) => {
                const next = new Set(prev);
                next.delete(item.id);
                return next;
            });
        }
    };

    return (
        <>
            <div className="falt-barra">
                <div className="form-group falt-buscar">
                    <label htmlFor="falt-buscar">Buscar pedido</label>
                    <input
                        id="falt-buscar"
                        type="search"
                        placeholder="N° de pedido (está en el remito) o servicio"
                        value={busqueda}
                        onChange={(e) => buscar(e.target.value)}
                        autoComplete="off"
                    />
                </div>
                {!loading && !error && (
                    <span className="falt-barra-cuenta">
                        {lista.length} pedido{lista.length !== 1 ? 's' : ''} enviado{lista.length !== 1 ? 's' : ''} al proveedor
                    </span>
                )}
            </div>

            {loading ? (
                <div className="falt-vacio">Cargando pedidos...</div>
            ) : error ? (
                <div className="falt-vacio falt-vacio-error">{error}</div>
            ) : lista.length === 0 ? (
                <div className="falt-vacio">
                    {busqueda.trim()
                        ? <>Ningún pedido enviado al proveedor coincide con «{busqueda.trim()}» en estas fechas.</>
                        : <>No hay pedidos enviados al proveedor en estas fechas.</>}
                </div>
            ) : (
                <ul className="falt-pedidos">
                    {lista.map((p) => {
                        const n = contarFaltantes(p.items);
                        const abiertoEste = abierto === p.id;
                        const items = (p.items || []).filter((it) => !it.eliminado);
                        return (
                            <li key={p.id} className={`falt-pedido${abiertoEste ? ' abierto' : ''}`}>
                                <button
                                    type="button"
                                    className="falt-pedido-cab"
                                    aria-expanded={abiertoEste}
                                    onClick={() => setAbierto(abiertoEste ? null : p.id)}
                                >
                                    <span className="falt-pedido-num">#{p.id}</span>
                                    <span className="falt-pedido-fecha">{p.created_at ? formatArgentinaDate(p.created_at) : ''}</span>
                                    <span className="falt-pedido-serv">{p.service_name || 'Sin servicio'}</span>
                                    <span className="falt-pedido-estado">{ESTADO[p.status] || p.status}</span>
                                    <span className="falt-pedido-cuenta">{n > 0 ? `${n} con faltante` : ''}</span>
                                    <span className="falt-pedido-flecha" aria-hidden="true">▾</span>
                                </button>
                                {abiertoEste && (
                                    <div className="falt-items">
                                        <div className="falt-items-cab" aria-hidden="true">
                                            <span>Insumo</span>
                                            <span>Pedido</span>
                                            <span>Faltó</span>
                                        </div>
                                        {items.map((it) => {
                                            const falto = Number(it.cantidad_faltante) > 0;
                                            return (
                                                <div
                                                    key={it.id}
                                                    className={`falt-item${falto ? ' con-falta' : ''}`}
                                                    title={falto ? `Anotado${it.faltante_por ? ' por ' + it.faltante_por : ''}${it.faltante_at ? ' el ' + formatArgentinaDateTime(it.faltante_at) : ''}` : undefined}
                                                >
                                                    <div className="falt-item-nombre">
                                                        {it.nombre}
                                                        {it.unidad && <small>{it.unidad}</small>}
                                                    </div>
                                                    <div className="falt-item-pedido">{fmt(it.cantidad)}</div>
                                                    <FaltoInput
                                                        item={it}
                                                        onSave={(item, valor) => guardar(p.id, item, valor)}
                                                        saving={guardando.has(it.id)}
                                                        width="100%"
                                                    />
                                                </div>
                                            );
                                        })}
                                        <p className="falt-items-ayuda">
                                            Anotá cuánto no llegó de cada insumo. Vacío = llegó todo. Se guarda solo al salir de la casilla.
                                        </p>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            {!loading && totalEnRango > TOPE && (
                <p className="falt-nota">Hay más de {TOPE} pedidos en estas fechas: se muestran los más nuevos. Acortá el rango para ver los anteriores.</p>
            )}
        </>
    );
}
