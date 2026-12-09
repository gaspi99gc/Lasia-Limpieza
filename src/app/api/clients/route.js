import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { limpiarCliente, limpiarIds } from '@/lib/clientes';
import { ROLES_EDITAN, asignarServicios } from '@/lib/clientes-server';

// Clientes (2026-12-02). El middleware deja entrar a admin, purchases, rrhh,
// jefe_operativo y operaciones; escribir es solo de ROLES_EDITAN.

// Los clientes con sus servicios, y la lista de todos los servicios (con su
// cliente) para elegir al editar.
export async function GET() {
    try {
        const [cli, svc] = await Promise.all([
            supabase.from('clients').select('*').order('nombre'),
            supabase.from('services').select('id, name, client_id').order('name'),
        ]);
        if (cli.error) throw cli.error;
        if (svc.error) throw svc.error;
        const porCliente = new Map();
        for (const s of svc.data || []) {
            if (s.client_id == null) continue;
            porCliente.set(s.client_id, [...(porCliente.get(s.client_id) || []), { id: s.id, name: s.name }]);
        }
        const clientes = (cli.data || []).map((c) => ({ ...c, servicios: porCliente.get(c.id) || [] }));
        return Response.json({ clientes, servicios: svc.data || [] });
    } catch (error) {
        console.error('Error fetching clients:', error);
        return Response.json({ error: 'No se pudieron cargar los clientes.' }, { status: 500 });
    }
}

export async function POST(req) {
    const denied = await denyUnlessRole(req, ROLES_EDITAN);
    if (denied) return denied;
    try {
        const body = await req.json();
        const { datos, error: invalido } = limpiarCliente(body);
        if (invalido) return Response.json({ error: invalido }, { status: 400 });
        const { data, error } = await supabase.from('clients').insert(datos).select().single();
        if (error) throw error;
        await asignarServicios(data.id, limpiarIds(body.service_ids));
        return Response.json(data, { status: 201 });
    } catch (error) {
        console.error('Error creating client:', error);
        return Response.json({ error: 'No se pudo guardar el cliente.' }, { status: 500 });
    }
}
