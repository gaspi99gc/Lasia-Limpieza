import { supabase } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/authCookie';
import { armarBandejas } from '@/lib/bandejas-solicitud';

// Las dos bandejas de RRHH (2026-12-01): el nombre de cada una, para la
// pantalla, y de cuál es quien pregunta, para la "Nota nueva". Si la tabla no
// está, salen los nombres de respaldo y no es de ninguna: la pantalla anda igual.
export async function GET(req) {
    const session = await getSessionFromRequest(req);
    try {
        const { data, error } = await supabase
            .from('staff_request_bandejas')
            .select('clave, nombre, miembros');
        if (error) throw error;
        return Response.json(armarBandejas(data, session?.appUserId));
    } catch (error) {
        console.error('Error fetching staff_request_bandejas:', error);
        return Response.json(armarBandejas([], null));
    }
}
