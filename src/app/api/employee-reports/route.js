import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { getSessionFromRequest } from '@/lib/authCookie';
import { autorDeInformes, soloNominaBasica } from '@/lib/permisos-api';
import { moverServicioDelLegajo } from '@/lib/cambio-servicio';

// Quienes pueden cargar un cambio de servicio: ahora tambien mueve el legajo,
// asi que no alcanza con estar logueado (los supervisores cargan informes).
const ROLES_CAMBIO_SERVICIO = ['admin', 'rrhh', 'jefe_operativo', 'operaciones'];

const CATEGORIAS = ['sancion', 'advertencia', 'felicitacion', 'incidente', 'suspension', 'cambio_servicio'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req) {
    try {
        const { searchParams } = new URL(req.url);
        const empleadoId = searchParams.get('empleado_id');
        const session = await getSessionFromRequest(req);
        const autorId = autorDeInformes(session, searchParams.get('autor_id'));
        // Sin usuario identificado no hay "mis informes": nada, en vez de todos.
        if (!autorId && soloNominaBasica(session?.role)) return Response.json([]);

        let query = supabase
            .from('employee_reports')
            .select('id, empleado_id, categoria, descripcion, autor, autor_rol, autor_id, created_at, fecha_desde, fecha_hasta, servicio_origen_id, servicio_destino_id, employees(nombre, apellido, legajo)')
            .order('created_at', { ascending: false });

        if (empleadoId) query = query.eq('empleado_id', empleadoId);
        if (autorId) query = query.eq('autor_id', autorId);

        const { data, error } = await query;
        if (error) throw error;

        // Nombres de servicio para los informes de cambio de servicio (sin depender de FK/join).
        const svcIds = [...new Set((data || []).flatMap(r => [r.servicio_origen_id, r.servicio_destino_id]).filter(Boolean))];
        const svcName = new Map();
        if (svcIds.length) {
            const { data: svcs } = await supabase.from('services').select('id, name').in('id', svcIds);
            (svcs || []).forEach(s => svcName.set(s.id, s.name));
        }

        const rows = (data || []).map(r => ({
            id: r.id,
            empleado_id: r.empleado_id,
            categoria: r.categoria,
            descripcion: r.descripcion,
            autor: r.autor,
            autor_rol: r.autor_rol,
            autor_id: r.autor_id,
            created_at: r.created_at,
            fecha_desde: r.fecha_desde || null,
            fecha_hasta: r.fecha_hasta || null,
            servicio_origen_id: r.servicio_origen_id || null,
            servicio_destino_id: r.servicio_destino_id || null,
            servicio_origen_nombre: r.servicio_origen_id ? (svcName.get(r.servicio_origen_id) || null) : null,
            servicio_destino_nombre: r.servicio_destino_id ? (svcName.get(r.servicio_destino_id) || null) : null,
            empleado_nombre: r.employees ? `${r.employees.apellido}, ${r.employees.nombre}` : null,
            empleado_legajo: r.employees?.legajo || null,
        }));
        return Response.json(rows);
    } catch (error) {
        console.error('Error fetching employee_reports:', error);
        return Response.json({ error: 'Failed to fetch reports' }, { status: 500 });
    }
}

export async function POST(req) {
    try {
        const { empleado_id, categoria, descripcion, autor, autor_rol, autor_id, fecha_desde, fecha_hasta, servicio_origen_id, servicio_destino_id } = await req.json();

        if (!empleado_id) {
            return Response.json({ error: 'empleado_id es obligatorio' }, { status: 400 });
        }
        if (!CATEGORIAS.includes(categoria)) {
            return Response.json({ error: 'Categoría inválida' }, { status: 400 });
        }
        // En cambio de servicio la nota es opcional; en el resto la descripción es obligatoria.
        if (categoria !== 'cambio_servicio' && !descripcion?.trim()) {
            return Response.json({ error: 'La descripción es obligatoria' }, { status: 400 });
        }

        let desdeFinal = null;
        let hastaFinal = null;
        let origenFinal = null;
        let destinoFinal = null;

        if (categoria === 'suspension') {
            if (!fecha_desde || !fecha_hasta || !DATE_RE.test(fecha_desde) || !DATE_RE.test(fecha_hasta)) {
                return Response.json({ error: 'Las fechas desde y hasta son obligatorias en una suspensión (formato YYYY-MM-DD).' }, { status: 400 });
            }
            if (fecha_hasta < fecha_desde) {
                return Response.json({ error: 'La fecha "hasta" no puede ser anterior a "desde".' }, { status: 400 });
            }
            desdeFinal = fecha_desde;
            hastaFinal = fecha_hasta;
        }

        // La nota del cambio de servicio es opcional en la pantalla, pero la
        // columna `descripcion` es NOT NULL en la base: guardar sin nota tiraba
        // un 500 ("Failed to create report") sin explicar nada.
        //
        // Se completa con el cambio contado en una frase en vez de aflojar la
        // restriccion: asi el informe siempre dice que paso, aunque nadie haya
        // escrito. Leer "Cambio de servicio: A -> B" es mucho mas util que un
        // renglon vacio.
        let descripcionFinal = descripcion?.trim() || null;

        if (categoria === 'cambio_servicio') {
            const session = await getSessionFromRequest(req);
            if (!ROLES_CAMBIO_SERVICIO.includes(session?.role)) {
                return Response.json({ error: 'No tenés permiso para cargar un cambio de servicio.' }, { status: 403 });
            }
            const origen = Number(servicio_origen_id);
            const destino = Number(servicio_destino_id);
            if (!Number.isFinite(origen) || !Number.isFinite(destino)) {
                return Response.json({ error: 'Elegí el servicio de origen y el de destino.' }, { status: 400 });
            }
            if (origen === destino) {
                return Response.json({ error: 'El servicio de origen y el de destino no pueden ser el mismo.' }, { status: 400 });
            }
            origenFinal = origen;
            destinoFinal = destino;

            if (!descripcionFinal) {
                const { data: svcs } = await supabase
                    .from('services')
                    .select('id, name')
                    .in('id', [origen, destino]);
                const nombre = (id) => svcs?.find(s => s.id === id)?.name || `servicio ${id}`;
                descripcionFinal = `Cambio de servicio: ${nombre(origen)} → ${nombre(destino)}`;
            }
        }

        const { data, error } = await supabase
            .from('employee_reports')
            .insert({
                empleado_id,
                categoria,
                descripcion: descripcionFinal,
                autor: autor?.trim() || null,
                autor_rol: autor_rol?.trim() || null,
                autor_id: (autor_id || '').toString().trim() || null,
                fecha_desde: desdeFinal,
                fecha_hasta: hastaFinal,
                servicio_origen_id: origenFinal,
                servicio_destino_id: destinoFinal,
            })
            .select()
            .single();

        if (error) throw error;

        // El cambio de servicio mueve tambien al legajo. Si eso falla, el
        // informe ya quedo guardado: se avisa en vez de tirar todo abajo.
        if (categoria === 'cambio_servicio') {
            try {
                await moverServicioDelLegajo(Number(empleado_id), origenFinal, destinoFinal);
                return Response.json({ ...data, legajo_actualizado: true }, { status: 201 });
            } catch (e) {
                console.error('Cambio de servicio guardado, pero no se pudo actualizar el legajo:', e);
                return Response.json({ ...data, legajo_actualizado: false }, { status: 201 });
            }
        }
        return Response.json(data, { status: 201 });
    } catch (error) {
        // El mensaje real de la base va al log y tambien a la pantalla: "Failed
        // to create report" no le decia a nadie que estaba pasando.
        console.error('Error creating employee_report:', error);
        return Response.json(
            { error: `No se pudo crear el informe: ${error.message || 'error desconocido'}` },
            { status: 500 }
        );
    }
}

// Borrar un informe. SOLO admin.
//
// Los informes son el registro de lo que pasó y no se editan: si alguien anotó
// mal, se anota de nuevo. Pero una carga equivocada (la persona equivocada, un
// duplicado) no puede quedar para siempre en el legajo de alguien, y menos
// ahora que de un informe sale un acta que se firma.
//
// Se borra de verdad en vez de anular: un informe tachado que igual se ve en el
// legajo no arregla el problema de haberle cargado un apercibimiento a quien no
// correspondía. Por eso queda restringido a admin y no lo puede hacer RRHH.
export async function DELETE(req) {
    const denied = await denyUnlessRole(req, ['admin']);
    if (denied) return denied;

    try {
        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');
        if (!id) return Response.json({ error: 'Falta el id del informe' }, { status: 400 });

        const { data: existe } = await supabase
            .from('employee_reports')
            .select('id')
            .eq('id', id)
            .maybeSingle();

        if (!existe) return Response.json({ error: 'El informe no existe' }, { status: 404 });

        const { error } = await supabase.from('employee_reports').delete().eq('id', id);
        if (error) throw error;

        return Response.json({ ok: true });
    } catch (error) {
        console.error('Error deleting employee_report:', error);
        return Response.json(
            { error: `No se pudo borrar el informe: ${error.message || 'error desconocido'}` },
            { status: 500 }
        );
    }
}
