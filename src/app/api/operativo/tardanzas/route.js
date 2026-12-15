import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { getSessionFromRequest } from '@/lib/authCookie';
import { describirLicencia, licenciaDelDia, licenciasPorEmpleado } from '@/lib/faltas-licencias';
import { quienEs } from '@/lib/quien-es';
import {
    fmtTiempo, minutosValidos, validarTardanza, ROLES_ESCRITURA_TARDANZAS, ROLES_LECTURA_TARDANZAS,
} from '@/lib/tardanzas';

// Tardanzas de operarios (2026-12-14): una por persona y día, en minutos de a
// 15. Sirven para el presentismo en la liquidación. No importa a qué servicio
// o turno llegó tarde: solo la persona, el día y el tiempo.
//
// Cargan y corrigen operaciones (y el admin). La jefa operativa, RRHH y
// Dirección miran. El corte va acá, en el servidor.

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const todayAR = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

const nombreDe = (e) => (e ? `${e.apellido || ''} ${e.nombre || ''}`.trim() : 'Sin identificar');

export async function GET(request) {
    const denied = await denyUnlessRole(request, ROLES_LECTURA_TARDANZAS);
    if (denied) return denied;

    try {
        const { searchParams } = new URL(request.url);
        const desde = searchParams.get('desde') || todayAR();
        const hasta = searchParams.get('hasta') || desde;
        if (!FECHA_RE.test(desde) || !FECHA_RE.test(hasta) || desde > hasta) {
            return Response.json({ error: 'Rango de fechas inválido' }, { status: 400 });
        }
        const soloAnuladas = searchParams.get('anuladas') === '1';
        const employeeId = Number(searchParams.get('employee_id')) || null;

        // Un período entero puede pasar las 1000 filas: se pide de a páginas.
        const filas = [];
        for (let from = 0; ; from += 1000) {
            let query = supabase
                .from('tardanzas')
                .select('*, employees:employee_id (nombre, apellido, legajo, cuil, services:servicio_id (name))')
                .gte('fecha', desde)
                .lte('fecha', hasta);
            if (employeeId) query = query.eq('employee_id', employeeId);
            query = soloAnuladas
                ? query.not('anulada_at', 'is', null).order('anulada_at', { ascending: false })
                : query.is('anulada_at', null).order('created_at', { ascending: false });
            const { data, error } = await query.order('id', { ascending: false }).range(from, from + 999);
            if (error) throw new Error(error.message);
            filas.push(...(data || []));
            if (!data || data.length < 1000) break;
        }

        // El historial viaja con cada tardanza y lo ven todos (como en faltas).
        // Los rangos largos no lo necesitan: historial=0.
        const conHistorial = searchParams.get('historial') !== '0';
        const historialPor = {};
        const ids = conHistorial ? filas.map(t => t.id) : [];
        if (ids.length) {
            const { data: hist, error: eHist } = await supabase
                .from('tardanzas_historial')
                .select('id, tardanza_id, campo, valor_anterior, valor_nuevo, usuario, created_at')
                .in('tardanza_id', ids)
                .order('created_at', { ascending: true });
            if (eHist) throw new Error(eHist.message);
            for (const h of hist || []) (historialPor[h.tardanza_id] = historialPor[h.tardanza_id] || []).push(h);
        }

        return Response.json(filas.map(({ employees: e, ...t }) => ({
            ...t,
            fecha: t.fecha?.slice(0, 10),
            nombre: nombreDe(e),
            legajo: e?.legajo ?? null,
            cuil: e?.cuil ?? null,
            servicio: e?.services?.name || null,
            historial: historialPor[t.id] || [],
        })));
    } catch (error) {
        console.error('Error listando tardanzas:', error);
        return Response.json({ error: 'No se pudieron cargar las tardanzas: ' + error.message }, { status: 500 });
    }
}

export async function POST(request) {
    const denied = await denyUnlessRole(request, ROLES_ESCRITURA_TARDANZAS);
    if (denied) return denied;

    try {
        const body = await request.json();
        const fecha = String(body.fecha || '');
        const minutos = Number(body.minutos);
        const invalida = validarTardanza({ fecha, minutos }, todayAR());
        if (invalida) return Response.json({ error: invalida }, { status: 400 });

        const employeeId = Number(body.employee_id);
        const { data: emp, error: eEmp } = employeeId
            ? await supabase.from('employees').select('id, apellido, nombre, fecha_baja').eq('id', employeeId).maybeSingle()
            : { data: null, error: null };
        if (eEmp) throw new Error(eEmp.message);
        if (!emp) return Response.json({ error: 'Esa persona no está en el legajo.' }, { status: 400 });
        if (emp.fecha_baja && String(emp.fecha_baja).slice(0, 10) < fecha) {
            return Response.json({ error: 'Esa persona estaba dada de baja ese día.' }, { status: 400 });
        }

        const licencias = await licenciasPorEmpleado(fecha, fecha);
        const licencia = licenciaDelDia(licencias, emp.id, fecha);
        if (licencia) {
            return Response.json(
                { error: `${nombreDe(emp)} tiene licencia por ${describirLicencia(licencia)}: ese día no puede tener tardanza.` },
                { status: 409 }
            );
        }

        // Una vigente por persona y día, venga de la app o de la planilla. Si
        // llegó tarde dos veces, se corrige el tiempo de la que está.
        const { data: ya, error: eYa } = await supabase
            .from('tardanzas').select('minutos')
            .eq('fecha', fecha).eq('employee_id', emp.id).is('anulada_at', null)
            .limit(1);
        if (eYa) throw new Error(eYa.message);
        if (ya?.length) return yaCargada(ya[0].minutos);

        const session = await getSessionFromRequest(request);
        const { data, error } = await supabase.from('tardanzas').insert({
            fecha,
            employee_id: emp.id,
            minutos,
            nota: String(body.nota || '').trim() || null,
            origen: 'app',
            registrado_por: await quienEs(session),
        }).select().single();
        if (error) {
            // Dos cargas al mismo tiempo: el índice único frena la segunda.
            if (error.code === '23505') {
                const { data: otra } = await supabase
                    .from('tardanzas').select('minutos')
                    .eq('fecha', fecha).eq('employee_id', emp.id).is('anulada_at', null).maybeSingle();
                return yaCargada(otra?.minutos ?? minutos);
            }
            throw new Error(error.message);
        }
        return Response.json({ tardanza: data }, { status: 201 });
    } catch (error) {
        console.error('Error registrando tardanza:', error);
        return Response.json({ error: 'No se pudo registrar la tardanza: ' + error.message }, { status: 500 });
    }
}

function yaCargada(min) {
    return Response.json(
        { error: `Ya tiene una tardanza cargada ese día (${fmtTiempo(min)}). Corregila desde la lista.` },
        { status: 409 }
    );
}

// Corregir: solo el tiempo y la nota. Persona o día equivocados → se borra y
// se carga de nuevo. Cada cambio queda en tardanzas_historial y se ve en la
// pantalla.
export async function PATCH(request) {
    const denied = await denyUnlessRole(request, ROLES_ESCRITURA_TARDANZAS);
    if (denied) return denied;

    try {
        const { searchParams } = new URL(request.url);
        const id = Number(searchParams.get('id'));
        if (!id) return Response.json({ error: 'Falta el id.' }, { status: 400 });
        const body = await request.json();

        const { data: actual, error: eActual } = await supabase
            .from('tardanzas').select('id, minutos, nota, anulada_at').eq('id', id).maybeSingle();
        if (eActual) throw new Error(eActual.message);
        if (!actual) return Response.json({ error: 'Esa tardanza no existe.' }, { status: 404 });
        if (actual.anulada_at) {
            return Response.json({ error: 'Esa tardanza está anulada: no se puede editar.' }, { status: 409 });
        }

        const cambios = {};
        if ('minutos' in body) {
            const m = Number(body.minutos);
            if (!minutosValidos(m)) {
                return Response.json({ error: 'El tiempo va de a 15 minutos, hasta 4 horas.' }, { status: 400 });
            }
            if (m !== actual.minutos) cambios.minutos = m;
        }
        if ('nota' in body) {
            const n = String(body.nota || '').trim() || null;
            if (n !== actual.nota) cambios.nota = n;
        }
        if (!Object.keys(cambios).length) return Response.json({ sinCambios: true, tardanza: actual });

        const session = await getSessionFromRequest(request);
        const usuario = await quienEs(session);

        const { data: nueva, error } = await supabase
            .from('tardanzas').update({ ...cambios, updated_at: new Date().toISOString() })
            .eq('id', id).select().single();
        if (error) throw new Error(error.message);

        // El asiento va DESPUÉS del cambio: si el update falla, no queda
        // historial de algo que no pasó. El tiempo se guarda como reloj.
        const comoTexto = (campo, v) => (v === null || v === undefined ? null : (campo === 'minutos' ? fmtTiempo(v) : String(v)));
        const asientos = Object.entries(cambios).map(([campo, valorNuevo]) => ({
            tardanza_id: id,
            campo,
            valor_anterior: comoTexto(campo, actual[campo]),
            valor_nuevo: comoTexto(campo, valorNuevo),
            usuario,
        }));
        const { error: eHist } = await supabase.from('tardanzas_historial').insert(asientos);
        if (eHist) console.error('No se pudo guardar el historial de la tardanza', id, eHist.message);

        return Response.json({ tardanza: nueva, cambios: Object.keys(cambios) });
    } catch (error) {
        console.error('Error editando tardanza:', error);
        return Response.json({ error: 'No se pudo editar: ' + error.message }, { status: 500 });
    }
}

// Borrar = anular: sale de la lista pero queda quién y cuándo.
export async function DELETE(request) {
    const denied = await denyUnlessRole(request, ROLES_ESCRITURA_TARDANZAS);
    if (denied) return denied;

    try {
        const { searchParams } = new URL(request.url);
        const id = Number(searchParams.get('id'));
        if (!id) return Response.json({ error: 'Falta el id.' }, { status: 400 });

        const session = await getSessionFromRequest(request);
        const { data, error } = await supabase
            .from('tardanzas')
            .update({ anulada_at: new Date().toISOString(), anulada_por: await quienEs(session) })
            .eq('id', id)
            .is('anulada_at', null)
            .select('id')
            .maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) return Response.json({ error: 'Esa tardanza no existe o ya estaba anulada.' }, { status: 404 });
        return Response.json({ ok: true });
    } catch (error) {
        console.error('Error anulando tardanza:', error);
        return Response.json({ error: 'No se pudo borrar: ' + error.message }, { status: 500 });
    }
}
