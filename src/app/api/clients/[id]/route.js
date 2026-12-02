import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { limpiarCliente, limpiarIds } from '@/lib/clientes';
import { ROLES_EDITAN, asignarServicios } from '@/lib/clientes-server';

// Editar un cliente. service_ids es la lista completa de sus servicios; si no
// viene, los servicios no se tocan.
export async function PUT(req, { params }) {
    const denied = await denyUnlessRole(req, ROLES_EDITAN);
    if (denied) return denied;
    try {
        const { id } = await params;
        const body = await req.json();
        const { datos, error: invalido } = limpiarCliente(body);
        if (invalido) return Response.json({ error: invalido }, { status: 400 });
        const { data, error } = await supabase
            .from('clients')
            .update({ ...datos, updated_at: new Date().toISOString() })
            .eq('id', id)
            .select()
            .maybeSingle();
        if (error) throw error;
        if (!data) return Response.json({ error: 'El cliente ya no existe.' }, { status: 404 });
        if (body.service_ids !== undefined) await asignarServicios(data.id, limpiarIds(body.service_ids));
        return Response.json(data);
    } catch (error) {
        console.error('Error updating client:', error);
        return Response.json({ error: 'No se pudo guardar el cliente.' }, { status: 500 });
    }
}

// Sus servicios quedan sin cliente (ON DELETE SET NULL).
export async function DELETE(req, { params }) {
    const denied = await denyUnlessRole(req, ROLES_EDITAN);
    if (denied) return denied;
    try {
        const { id } = await params;
        const { error } = await supabase.from('clients').delete().eq('id', id);
        if (error) throw error;
        return Response.json({ ok: true });
    } catch (error) {
        console.error('Error deleting client:', error);
        return Response.json({ error: 'No se pudo borrar el cliente.' }, { status: 500 });
    }
}
