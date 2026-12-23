import { supabase } from '@/lib/db';
import { rangoArgentinaUTC, totalesPorProveedor } from '@/lib/faltantes';

export const runtime = 'nodejs';

// Informe de faltantes: lo que el proveedor no entregó, por fechas de carga del
// pedido (hora argentina, como los remitos) y, si se elige, un proveedor. El
// proveedor sale de cada insumo. El monto usa el precio actual del catálogo: es
// de referencia, el que vale es el de la factura. Los insumos eliminados no van.

const PAGE = 1000;
const TANDA = 200;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req) {
    try {
        const { searchParams } = new URL(req.url);
        const dateFrom = searchParams.get('date_from');
        const dateTo = searchParams.get('date_to');
        const providerId = searchParams.get('provider_id');

        if (!FECHA.test(dateFrom || '') || !FECHA.test(dateTo || '')) {
            return Response.json({ error: 'Faltan las fechas (desde y hasta).' }, { status: 400 });
        }
        if (dateFrom > dateTo) {
            return Response.json({ error: 'La fecha "desde" no puede ser posterior a "hasta".' }, { status: 400 });
        }

        const { start, end } = rangoArgentinaUTC(dateFrom, dateTo);

        // 1) Pedidos cargados en el rango
        const pedidos = [];
        for (let from = 0; ; from += PAGE) {
            const { data, error } = await supabase
                .from('supply_requests')
                .select('id, service_id, created_at')
                .gte('created_at', start)
                .lt('created_at', end)
                .order('id', { ascending: true })
                .range(from, from + PAGE - 1);
            if (error) throw error;
            pedidos.push(...(data || []));
            if (!data || data.length < PAGE) break;
        }
        if (pedidos.length === 0) return Response.json({ dateFrom, dateTo, filas: [], totales: [] });

        // 2) Insumos con faltante de esos pedidos
        const ids = pedidos.map((p) => p.id);
        const items = [];
        for (let i = 0; i < ids.length; i += TANDA) {
            const tanda = ids.slice(i, i + TANDA);
            for (let from = 0; ; from += PAGE) {
                const { data, error } = await supabase
                    .from('supply_request_items')
                    .select('id, request_id, cantidad, cantidad_faltante, faltante_por, faltante_at, supplies:supply_id(nombre, unidad, precio, provider_id)')
                    .in('request_id', tanda)
                    .eq('eliminado', false)
                    .not('cantidad_faltante', 'is', null)
                    .order('id', { ascending: true })
                    .range(from, from + PAGE - 1);
                if (error) throw error;
                items.push(...(data || []));
                if (!data || data.length < PAGE) break;
            }
        }

        const conProveedor = providerId
            ? items.filter((it) => String(it.supplies?.provider_id) === String(providerId))
            : items;
        if (conProveedor.length === 0) return Response.json({ dateFrom, dateTo, filas: [], totales: [] });

        // 3) Nombres de servicios y proveedores
        const pedidoPorId = new Map(pedidos.map((p) => [p.id, p]));
        const serviceIds = [...new Set(conProveedor.map((it) => pedidoPorId.get(it.request_id)?.service_id).filter(Boolean))];
        const [servRes, provRes] = await Promise.all([
            supabase.from('services').select('id, name').in('id', serviceIds),
            supabase.from('providers').select('id, name'),
        ]);
        if (servRes.error) throw servRes.error;
        if (provRes.error) throw provRes.error;
        const servicio = new Map((servRes.data || []).map((s) => [s.id, s.name]));
        const proveedor = new Map((provRes.data || []).map((p) => [p.id, p.name]));

        const filas = conProveedor.map((it) => {
            const pedido = pedidoPorId.get(it.request_id);
            const cantidad = Number(it.cantidad) || 0;
            // Si después bajaron la cantidad por debajo de lo anotado, cuenta lo pedido.
            const falto = Math.min(Number(it.cantidad_faltante) || 0, cantidad);
            const precio = Number(it.supplies?.precio) || 0;
            const provId = it.supplies?.provider_id ?? null;
            return {
                request_id: it.request_id,
                fecha: pedido?.created_at || null,
                servicio: servicio.get(pedido?.service_id) || 'Sin servicio',
                insumo: it.supplies?.nombre || 'Insumo sin nombre',
                unidad: it.supplies?.unidad || '',
                proveedor_id: provId,
                proveedor: proveedor.get(provId) || 'Sin proveedor',
                pedido: cantidad,
                falto,
                precio,
                monto: Math.round(falto * precio),
                anotado_por: it.faltante_por || null,
                anotado_at: it.faltante_at || null,
            };
        }).sort((a, b) =>
            a.proveedor.localeCompare(b.proveedor, 'es')
            || String(a.fecha).localeCompare(String(b.fecha))
            || a.request_id - b.request_id
            || a.insumo.localeCompare(b.insumo, 'es'));

        return Response.json({ dateFrom, dateTo, filas, totales: totalesPorProveedor(filas) });
    } catch (error) {
        console.error('Error informe de faltantes:', error);
        return Response.json({ error: String(error?.message || error) }, { status: 500 });
    }
}
