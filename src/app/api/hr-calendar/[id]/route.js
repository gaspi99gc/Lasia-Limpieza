import { supabase } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/authCookie';
import { puedeBorrarEvento } from '@/lib/permisos-api';
import { quienEs } from '@/lib/quien-es';

export const runtime = 'nodejs';

// Soft delete. Solo admin/rrhh pueden borrar cualquiera; el resto solo los propios.
export async function DELETE(req, { params }) {
    try {
        const { id } = await params;
        // Quién borra sale de la sesión firmada. Antes el rol venía en la URL y
        // alcanzaba con escribir user_rol=admin.
        const session = await getSessionFromRequest(req);

        if (!id) {
            return Response.json({ error: 'Falta el id.' }, { status: 400 });
        }

        const { data: existing, error: fetchErr } = await supabase
            .from('hr_calendar_events')
            .select('id, creado_por_id')
            .eq('id', id)
            .eq('eliminado', false)
            .single();

        if (fetchErr || !existing) {
            return Response.json({ error: 'Evento no encontrado.' }, { status: 404 });
        }

        if (!puedeBorrarEvento(session, existing.creado_por_id)) {
            return Response.json({ error: 'No tenés permiso para borrar este evento.' }, { status: 403 });
        }

        const { error } = await supabase
            .from('hr_calendar_events')
            .update({
                eliminado: true,
                updated_at: new Date().toISOString(),
                // Trazabilidad: quién y cuándo borró (soft delete, el evento sigue en la base).
                eliminado_por_id: session.appUserId || null,
                eliminado_por_nombre: await quienEs(session),
                eliminado_at: new Date().toISOString(),
            })
            .eq('id', id);
        if (error) throw error;

        return Response.json({ ok: true });
    } catch (error) {
        console.error('Error deleting hr_calendar_event:', error);
        return Response.json({ error: 'Failed to delete event' }, { status: 500 });
    }
}
