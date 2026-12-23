import { supabase } from '@/lib/db';
import { getSupervisorScope, canViewAllSupplyRequests, denyIfSupplyReadOnly } from '@/lib/apiAuth';
import { ultimoPedidoDelServicio } from '@/lib/pedidos-servicio';
import { formatArgentinaDate } from '@/lib/datetime';

const ACTIVE_REQUEST_STATUSES = ['pendiente', 'revisado'];
const ALLOWED_REQUEST_STATUSES = ['pendiente', 'revisado', 'cerrado'];

function normalizeStatusFilter(status) {
    if (!status) return '';
    if (status === 'ok') return 'cerrado';
    if (status === 'en_gestion' || status === 'pedido_proveedor' || status === 'recibido') return 'revisado';
    return status;
}

// Argentina is UTC-3. Convert an Argentina YYYY-MM-DD to UTC range [start, end).
function argentinaDateToUTCRange(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1, d, 3, 0, 0)); // midnight AR = 03:00 UTC
    const end = new Date(Date.UTC(y, m - 1, d + 1, 3, 0, 0));
    return { start: start.toISOString(), end: end.toISOString() };
}

function applyFilters(query, searchParams) {
    const requestId = searchParams.get('request_id');
    const supervisorId = searchParams.get('supervisor_id');
    const serviceId = searchParams.get('service_id');
    const date = searchParams.get('date');
    const startDate = searchParams.get('start_date');
    const endDate = searchParams.get('end_date');
    const status = searchParams.get('status');
    const providerId = searchParams.get('provider_id');
    const urgency = searchParams.get('urgency');

    const normalizedStatus = normalizeStatusFilter(status);
    if (normalizedStatus === 'activos') {
        query = query.in('status', ACTIVE_REQUEST_STATUSES);
    } else if (normalizedStatus && normalizedStatus !== 'todos') {
        query = query.eq('status', normalizedStatus);
    }

    if (requestId) query = query.eq('id', requestId);
    if (supervisorId) query = query.eq('supervisor_id', supervisorId);
    if (serviceId) query = query.eq('service_id', serviceId);
    if (providerId) query = query.eq('provider_id', providerId);
    if (urgency === 'solo_urgentes') query = query.eq('urgent', true);

    if (date) {
        const { start, end } = argentinaDateToUTCRange(date);
        query = query.gte('created_at', start).lt('created_at', end);
    }
    if (startDate) {
        const { start } = argentinaDateToUTCRange(startDate);
        query = query.gte('created_at', start);
    }
    if (endDate) {
        const { end } = argentinaDateToUTCRange(endDate);
        query = query.lt('created_at', end);
    }

    return query;
}

export async function GET(req) {
    try {
        const { searchParams } = new URL(req.url);
        const includeMeta = searchParams.get('include_meta') === 'true';

        // Un supervisor solo ve sus propios pedidos. Se reescribe el filtro
        // antes de applyFilters, que es quien lee supervisor_id del query.
        // El supervisor_tecnico (y management) ven TODOS los pedidos: entregan los
        // insumos de todo lo enviado al proveedor, no solo lo de un supervisor.
        const { session, supervisorId, forced } = await getSupervisorScope(req, searchParams.get('supervisor_id'));
        if (forced && !canViewAllSupplyRequests(session?.role)) {
            if (!supervisorId) {
                return Response.json(includeMeta ? { requests: [], totalCount: 0, page: 1, limit: 0, totalPages: 1 } : []);
            }
            searchParams.set('supervisor_id', String(supervisorId));
        }

        const page = Math.max(1, Number(searchParams.get('page')) || 1);
        const limit = Math.max(1, Math.min(1000, Number(searchParams.get('limit')) || 20));
        const from = (page - 1) * limit;
        const to = from + limit - 1;

        // Step 1: fetch supply_requests with simple select + count
        let baseQuery = supabase
            .from('supply_requests')
            .select('*', includeMeta ? { count: 'exact' } : undefined)
            .order('created_at', { ascending: false });

        baseQuery = applyFilters(baseQuery, searchParams);

        const { data: requestsRaw, error, count } = await baseQuery.range(from, to);
        if (error) throw error;

        const rows = requestsRaw || [];

        if (rows.length === 0) {
            if (!includeMeta) return Response.json([]);
            return Response.json({ requests: [], totalCount: count || 0, page, limit, totalPages: Math.ceil((count || 0) / limit) || 1 });
        }

        const requestIds = rows.map(r => r.id);
        const supervisorIds = [...new Set(rows.map(r => r.supervisor_id).filter(Boolean))];
        const serviceIds = [...new Set(rows.map(r => r.service_id).filter(Boolean))];

        // Step 2: fetch related data in parallel (each query is simple, no nested joins).
        // Items: PostgREST tope ~1000 filas por respuesta; paginamos hasta agotar
        // (necesario cuando varios pedidos en la página suman muchos items).
        const fetchAllItems = async () => {
            const PAGE = 1000;
            const all = [];
            for (let from = 0; ; from += PAGE) {
                const { data, error } = await supabase
                    .from('supply_request_items')
                    .select('id, request_id, cantidad, cantidad_original, supply_id, faltante, cantidad_faltante, faltante_por, faltante_at, agregado, marcado_at, marcado_por, editado_por, editado_at, eliminado, eliminado_por, eliminado_at, supplies:supply_id(nombre, unidad)')
                    .in('request_id', requestIds)
                    .order('id', { ascending: true })
                    .range(from, from + PAGE - 1);
                if (error) return { data: null, error };
                all.push(...(data || []));
                if (!data || data.length < PAGE) break;
            }
            return { data: all, error: null };
        };

        const [itemsRes, supervisorsRes, servicesRes] = await Promise.all([
            fetchAllItems(),
            supabase
                .from('supervisors')
                .select('id, app_users:app_user_id(name, surname, username)')
                .in('id', supervisorIds),
            supabase
                .from('services')
                .select('id, name, address, encargado_nombre, encargado_telefono')
                .in('id', serviceIds),
        ]);

        // Build lookup maps
        const itemsByRequest = {};
        for (const item of (itemsRes.data || [])) {
            if (!itemsByRequest[item.request_id]) itemsByRequest[item.request_id] = [];
            itemsByRequest[item.request_id].push({
                id: item.id,
                supply_id: item.supply_id,
                cantidad: item.cantidad,
                cantidad_original: item.cantidad_original ?? null,
                nombre: item.supplies?.nombre || null,
                unidad: item.supplies?.unidad || null,
                faltante: Boolean(item.faltante),
                cantidad_faltante: item.cantidad_faltante ?? null,
                faltante_por: item.faltante_por || null,
                faltante_at: item.faltante_at || null,
                agregado: Boolean(item.agregado),
                marcado_at: item.marcado_at || null,
                marcado_por: item.marcado_por || null,
                editado_por: item.editado_por || null,
                editado_at: item.editado_at || null,
                eliminado: Boolean(item.eliminado),
                eliminado_por: item.eliminado_por || null,
                eliminado_at: item.eliminado_at || null,
            });
        }

        const supervisorMap = {};
        for (const s of (supervisorsRes.data || [])) {
            supervisorMap[s.id] = s.app_users;
        }

        const serviceMap = {};
        for (const s of (servicesRes.data || [])) {
            serviceMap[s.id] = s;
        }

        const requests = rows.map(row => ({
            ...row,
            service_name: serviceMap[row.service_id]?.name || null,
            service_address: serviceMap[row.service_id]?.address || null,
            service_encargado_nombre: serviceMap[row.service_id]?.encargado_nombre || null,
            service_encargado_telefono: serviceMap[row.service_id]?.encargado_telefono || null,
            supervisor_name: supervisorMap[row.supervisor_id]?.name || null,
            supervisor_surname: supervisorMap[row.supervisor_id]?.surname || null,
            supervisor_dni: supervisorMap[row.supervisor_id]?.username || null,
            provider_name: null,
            urgent: Boolean(row.urgent),
            status: normalizeStatusFilter(row.status) || 'pendiente',
            items: itemsByRequest[row.id] || [],
        }));

        if (!includeMeta) return Response.json(requests);

        const totalCount = count || 0;
        const totalPages = Math.ceil(totalCount / limit) || 1;
        return Response.json({ requests, totalCount, page, limit, totalPages });
    } catch (error) {
        console.error('Error fetching supply requests:', error);
        return Response.json({ error: String(error?.message || error) }, { status: 500 });
    }
}

export async function POST(req) {
    try {
        const denied = await denyIfSupplyReadOnly(req);
        if (denied) return denied;

        const { supervisor_id, service_id, notas, items, urgent, crear_otro } = await req.json();

        if (!supervisor_id || !service_id) {
            return Response.json({ error: 'Supervisor y servicio son obligatorios.' }, { status: 400 });
        }

        const preparedItems = Array.isArray(items)
            ? items.filter((item) => item?.supply_id && Number(item.cantidad) > 0)
            : [];

        if (preparedItems.length === 0) {
            return Response.json({ error: 'El pedido debe incluir al menos un insumo con cantidad.' }, { status: 400 });
        }

        // Pedido repetido: un segundo pedido del mismo servicio dentro de los 15
        // días solo entra si lo pidieron a propósito ("No, crear otro pedido").
        // Frena también el doble toque y la pantalla vieja abierta en el celular.
        if (!crear_otro) {
            const ultimo = await ultimoPedidoDelServicio(service_id);
            if (ultimo?.reciente) {
                return Response.json({
                    error: `Este servicio ya tiene un pedido del ${formatArgentinaDate(ultimo.created_at)} (N° ${ultimo.id}).`,
                    pedido_reciente: { id: ultimo.id, created_at: ultimo.created_at, status: ultimo.status },
                }, { status: 409 });
            }
        }

        const { data: requestId, error } = await supabase.rpc('create_supply_request_with_items', {
            p_supervisor_id: supervisor_id,
            p_service_id: service_id,
            p_notas: notas || '',
            p_urgent: Boolean(urgent),
            p_items: preparedItems.map(item => ({
                supply_id: item.supply_id,
                cantidad: item.cantidad,
            })),
        });

        if (error) throw error;

        return Response.json({ success: true, request_id: requestId }, { status: 201 });
    } catch (error) {
        console.error('Error creating supply request:', error);
        return Response.json({ error: 'Failed to create request' }, { status: 500 });
    }
}

export async function PATCH(req) {
    try {
        const denied = await denyIfSupplyReadOnly(req);
        if (denied) return denied;

        const body = await req.json();
        const { request_id, status, completed_by, provider_id, notas } = body;
        const hasStatus = Object.prototype.hasOwnProperty.call(body, 'status');
        const hasNotas = Object.prototype.hasOwnProperty.call(body, 'notas');

        if (!request_id) {
            return Response.json({ error: 'request_id es requerido.' }, { status: 400 });
        }

        // Si solo se editan las notas (sin tocar status), no permitir en pedidos cerrados.
        if (hasNotas && !hasStatus) {
            const { data: current, error: getErr } = await supabase
                .from('supply_requests')
                .select('status')
                .eq('id', request_id)
                .single();
            if (getErr) throw getErr;
            if (current?.status === 'cerrado') {
                return Response.json({ error: 'No se pueden editar las notas de un pedido cerrado.' }, { status: 403 });
            }

            const { error: updErr } = await supabase
                .from('supply_requests')
                .update({ notas: (notas || '').toString() })
                .eq('id', request_id);
            if (updErr) throw updErr;

            const { data } = await supabase
                .from('supply_requests')
                .select('id, notas, status')
                .eq('id', request_id)
                .single();
            return Response.json({ ...data, status: normalizeStatusFilter(data.status) || 'pendiente' });
        }

        const normalizedStatus = normalizeStatusFilter(status) || 'pendiente';

        if (!ALLOWED_REQUEST_STATUSES.includes(normalizedStatus)) {
            return Response.json({ error: 'Estado inválido.' }, { status: 400 });
        }

        const normalizedProviderId = provider_id ? Number(provider_id) : null;
        if (provider_id && !Number.isFinite(normalizedProviderId)) {
            return Response.json({ error: 'Proveedor inválido.' }, { status: 400 });
        }

        const updateData = {
            status: normalizedStatus,
            provider_id: normalizedProviderId,
            completed_by: normalizedStatus === 'cerrado' ? completed_by || null : null,
            completed_at: normalizedStatus === 'cerrado' ? new Date().toISOString() : null,
        };
        // Permitir actualizar notas junto con el cambio de status (caso compras).
        if (hasNotas) updateData.notas = (notas || '').toString();

        const { error: updateError } = await supabase
            .from('supply_requests')
            .update(updateData)
            .eq('id', request_id);

        if (updateError) throw updateError;

        const { data, error } = await supabase
            .from('supply_requests')
            .select('id, status, provider_id, completed_by, completed_at')
            .eq('id', request_id)
            .single();

        if (error) throw error;

        const row = {
            ...data,
            provider_name: null,
            status: normalizeStatusFilter(data.status) || 'pendiente',
        };

        return Response.json(row);
    } catch (error) {
        console.error('Error updating supply request status:', error);
        return Response.json({ error: 'Failed to update request status' }, { status: 500 });
    }
}

// Elimina un pedido completo (sus items y la cabecera). Usado por compras.
// DELETE /api/supply-requests?request_id=123
export async function DELETE(req) {
    try {
        const denied = await denyIfSupplyReadOnly(req);
        if (denied) return denied;

        const { searchParams } = new URL(req.url);
        let requestId = searchParams.get('request_id');
        if (!requestId) {
            const body = await req.json().catch(() => ({}));
            requestId = body.request_id;
        }
        if (!requestId) {
            return Response.json({ error: 'request_id es requerido.' }, { status: 400 });
        }

        // Borrar primero los items (FK), despues la cabecera.
        const { error: itemsError } = await supabase
            .from('supply_request_items')
            .delete()
            .eq('request_id', requestId);
        if (itemsError) throw itemsError;

        const { error: reqError } = await supabase
            .from('supply_requests')
            .delete()
            .eq('id', requestId);
        if (reqError) throw reqError;

        return Response.json({ success: true, request_id: Number(requestId) });
    } catch (error) {
        console.error('Error deleting supply request:', error);
        return Response.json({ error: 'Failed to delete request' }, { status: 500 });
    }
}
