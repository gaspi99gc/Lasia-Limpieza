// Clientes (2026-12-02): lo que toca la base, compartido por las rutas de
// /api/clients. La lógica pura está en clientes.js.
import { supabase } from '@/lib/db';

// Escriben Compras y el admin. La jefa operativa y Operaciones solo consultan
// (el middleware ya corta a los demás roles).
export const ROLES_EDITAN = ['admin', 'purchases'];

// Deja al cliente con exactamente estos servicios: suelta los que ya no están
// y engancha los nuevos. Un servicio que era de otro cliente pasa a este (un
// servicio tiene un solo cliente).
export async function asignarServicios(clientId, ids) {
    let soltar = supabase.from('services').update({ client_id: null }).eq('client_id', clientId);
    if (ids.length) soltar = soltar.not('id', 'in', `(${ids.join(',')})`);
    const { error: e1 } = await soltar;
    if (e1) throw e1;
    if (!ids.length) return;
    const { error: e2 } = await supabase.from('services').update({ client_id: clientId }).in('id', ids);
    if (e2) throw e2;
}
