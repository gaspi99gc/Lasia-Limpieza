import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { getArgentinaDateStamp } from '@/lib/datetime';
import { cantidadRecibida } from '@/lib/faltantes';

export const runtime = 'nodejs';

// Los mismos roles que entran a /kpis (ver middleware).
const ROLES_GASTO = ['admin', 'direccion', 'jefe_operativo', 'purchases'];

// KPI: gasto de insumos por servicio y por mes.
// Gasto = suma de (cantidad recibida × precio del insumo) de los items NO eliminados,
// donde recibida = cantidad final menos lo que faltó (Compras lo descuenta de la
// factura, así que no es gasto; decisión del 2026-12-23),
// contando pedidos ya procesados por compras: status 'cerrado' o 'revisado'
// (los 'pendiente' NO cuentan porque todavía pueden cambiar). El precio es el
// actual del insumo, no el del día del pedido.
//
// El mes es el CICLO de pedido, no el mes en que se cargó: los pedidos se cargan
// a fin de mes para el mes siguiente (el 86% entre el 21 y el 31). Si se contara
// por fecha de carga, un servicio que pide el 31/8 y el 22/9 daría 0 en agosto y
// doble en septiembre. Regla (dirección, 2026-11-17): lo cargado del 16 en
// adelante es del mes siguiente; lo cargado hasta el 15 (el que se olvidó y lo
// carga los primeros días) sigue siendo de ese mes. Fecha en hora argentina.
const DIA_CORTE = 16;

const mesTexto = (y, m) => `${y}-${String(m).padStart(2, '0')}`;

/** 'YYYY-MM-DD' (hora argentina) -> 'YYYY-MM' del ciclo de pedido. */
function cicloDe(fecha) {
    const [y, m, d] = fecha.split('-').map(Number);
    if (d < DIA_CORTE) return mesTexto(y, m);
    return m === 12 ? mesTexto(y + 1, 1) : mesTexto(y, m + 1);
}

/** El ciclo anterior a 'YYYY-MM'. */
function cicloAnterior(ciclo) {
    const [y, m] = ciclo.split('-').map(Number);
    return m === 1 ? mesTexto(y - 1, 12) : mesTexto(y, m - 1);
}

const PAGE = 1000;

async function fetchAll(table, selectStr, applyRange) {
    const all = [];
    for (let from = 0; ; from += PAGE) {
        let q = supabase.from(table).select(selectStr).range(from, from + PAGE - 1);
        q = applyRange(q);
        const { data, error } = await q;
        if (error) throw error;
        all.push(...(data || []));
        if (!data || data.length < PAGE) break;
    }
    return all;
}

export async function GET(req) {
    try {
        const denied = await denyUnlessRole(req, ROLES_GASTO);
        if (denied) return denied;

        const { searchParams } = new URL(req.url);
        const monthFilter = searchParams.get('month'); // opcional: 'YYYY-MM' (ciclo)

        // El ciclo que se está cargando ahora (incompleto) y el último completo.
        const cicloEnCurso = cicloDe(getArgentinaDateStamp());
        const ultimoCerrado = cicloAnterior(cicloEnCurso);

        // 1) Pedidos completados
        const requests = await fetchAll(
            'supply_requests',
            'id, service_id, created_at, status',
            (q) => q.in('status', ['cerrado', 'revisado']).order('id', { ascending: true }),
        );
        const reqById = new Map();
        for (const r of requests) {
            if (!r.service_id || !r.created_at) continue;
            const mes = cicloDe(getArgentinaDateStamp(r.created_at));
            reqById.set(r.id, { service_id: r.service_id, mes });
        }

        const requestIds = [...reqById.keys()];
        if (requestIds.length === 0) return Response.json({ servicios: [], meses: [], cicloEnCurso, ultimoCerrado });

        // 2) Items de esos pedidos (con precio del insumo)
        const items = [];
        for (let i = 0; i < requestIds.length; i += 200) {
            const chunk = requestIds.slice(i, i + 200);
            const part = await fetchAll(
                'supply_request_items',
                'request_id, cantidad, cantidad_faltante, eliminado, supplies:supply_id(precio)',
                (q) => q.in('request_id', chunk).order('id', { ascending: true }),
            );
            items.push(...part);
        }

        // 3) Nombres y dotación de servicios
        const serviceIds = [...new Set(requests.map(r => r.service_id).filter(Boolean))];
        const servicesData = await fetchAll(
            'services',
            'id, name, dotacion_equivalente',
            (q) => q.in('id', serviceIds).order('id', { ascending: true }),
        );
        const serviceName = new Map(servicesData.map(s => [s.id, s.name]));
        const serviceDot = new Map(servicesData.map(s => [s.id, s.dotacion_equivalente != null ? Number(s.dotacion_equivalente) : null]));

        // 4) Agregar: gasto por servicio y mes
        // acc[service_id] = { total, porMes: { 'YYYY-MM': monto } }
        const acc = new Map();
        const mesesSet = new Set();

        for (const it of items) {
            if (it.eliminado) continue;
            const req = reqById.get(it.request_id);
            if (!req) continue;
            if (monthFilter && req.mes !== monthFilter) continue;
            const precio = Number(it.supplies?.precio) || 0;
            const cant = cantidadRecibida(it);
            const sub = precio * cant;
            if (sub <= 0) continue;

            mesesSet.add(req.mes);
            if (!acc.has(req.service_id)) acc.set(req.service_id, { total: 0, porMes: {} });
            const entry = acc.get(req.service_id);
            entry.total += sub;
            entry.porMes[req.mes] = (entry.porMes[req.mes] || 0) + sub;
        }

        const servicios = [...acc.entries()]
            .map(([id, v]) => ({
                service_id: id,
                service_name: serviceName.get(id) || `Servicio ${id}`,
                dotacion: serviceDot.get(id) ?? null, // jornadas equivalentes/día; null si no cargada
                total: Math.round(v.total),
                porMes: Object.fromEntries(Object.entries(v.porMes).map(([m, val]) => [m, Math.round(val)])),
            }))
            .sort((a, b) => b.total - a.total);

        const meses = [...mesesSet].sort().reverse();

        return Response.json({ servicios, meses, cicloEnCurso, ultimoCerrado });
    } catch (error) {
        console.error('Error KPI gasto-insumos:', error);
        return Response.json({ error: String(error?.message || error) }, { status: 500 });
    }
}
