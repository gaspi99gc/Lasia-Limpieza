import { supabase } from '@/lib/db';
import { cronAutorizado } from '@/lib/cronAuth';
import { enviarA } from '@/lib/push-server';
import { avisosVencimientos } from '@/lib/avisos-vencimientos';
import { avisosCobrosVacaciones } from '@/lib/avisos-cobros-vacaciones';
import { supervisoresPorServicio } from '@/lib/supervisores-servicio';
import {
    AVISOS_DIAS_ANTES, CONFIRMAR_DIAS_ANTES, MAX_INTENTOS_AVISO, VISPERA_DIAS_ANTES, diasEntre, fmtHorario, hoyArgentina,
    sumarDias, textoAvisoConfirmar,
} from '@/lib/trabajos';

// Avisos automaticos de los trabajos programados y de los vencimientos de
// RRHH (estos en src/lib/avisos-vencimientos.js).
//
// Lo llama el cron de Vercel una vez por dia: en vercel.json dice '0 11 * * *'
// porque Vercel lo interpreta en UTC, y 11 UTC son las 8 de Argentina. En el
// plan Hobby puede salir en cualquier momento de esa hora (8 a 8:59).
//
// Manda tres clases de aviso:
//   - Para coordinar (sprint 3): trabajos SIN COORDINAR, 7 y 2 dias antes, a
//     Operaciones (con el boton "Coordinar") y a los supervisores.
//   - La vispera (sprint 5): trabajos YA COORDINADOS, el dia anterior, a
//     Operaciones y a los supervisores, con quienes van. Solo informa.
//   - Para confirmar (novedades mensuales, 2026-12): el dia DESPUES de un
//     trabajo que nadie confirmo, solo a Operaciones, con el boton
//     "Confirmar". Se guarda con dias_antes = -1 y sale una sola vez: si
//     nadie confirma, queda en "Para confirmar" de la pantalla.
//
// Los supervisores son los del servicio segun el operativo (desde el
// 2026-11-18, ver src/lib/supervisores-servicio.js) mas el que se haya elegido
// a mano en el trabajo, que queda para los servicios que el operativo no cubre.
//
// Para correrlo a mano (es seguro: no duplica):
//   curl -H "Authorization: Bearer $CRON_SECRET" https://<dominio>/api/cron/avisos
//
// El cron no tiene sesion: el middleware lo deja pasar solo con CRON_SECRET.

export const runtime = 'nodejs';
// El envio tarda: cada push es una llamada a Google o Apple.
export const maxDuration = 60;

// Una corrida dura como mucho maxDuration (60 s): un aviso que sigue
// 'enviando' despues de 15 minutos es de una corrida que se corto.
const ENVIANDO_VENCE_MIN = 15;

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function cuandoEs(dias) {
    if (dias === 0) return 'Hoy';
    if (dias === 1) return 'Mañana';
    if (dias === 2) return 'Pasado mañana';
    return `En ${dias} días`;
}

// "Ana, Pedro y María"
const listaConY = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

// "En 7 días: Limpieza de vidrios" / "CONS. LACROZE 2252 · jueves 15/10 · 8:00 h · 3 operarios"
// Cerca de la fecha cambia el tono: a 2 dias o menos, sin coordinar, ya es un
// problema y la notificacion lo tiene que decir.
//
// Coordinan las de Operaciones: a ellas les llega con el boton "Coordinar",
// que abre el trabajo para elegir quienes van. El supervisor recibe lo mismo
// sin el boton, para estar al tanto (decidido el 2026-10-05).
function armarAvisoCoordinar(t, dias, { paraOperaciones }) {
    const cuando = cuandoEs(dias);
    const [, m, d] = t.fecha.split('-');
    const diaSemana = DIAS_SEMANA[new Date(`${t.fecha}T12:00:00Z`).getUTCDay()];
    const n = t.operarios_necesarios;
    // Si ya anotaron a algunos (sin darlo por coordinado), se dice cuantos.
    const asignados = t.trabajos_operarios?.[0]?.count || 0;
    const gente = asignados
        ? `${asignados} de ${n} operarios`
        : `${n} ${n === 1 ? 'operario' : 'operarios'}`;

    return {
        titulo: dias <= 2 ? `⚠ ${cuando} y sin coordinar: ${t.titulo}` : `${cuando}: ${t.titulo}`,
        cuerpo: [t.services?.name, `${diaSemana} ${d}/${m}`, fmtHorario(t.hora_inicio, t.hora_fin), gente].filter(Boolean).join(' · '),
        // A Operaciones la lleva directo a coordinar ese trabajo. Tocar la
        // notificacion o el boton hace lo mismo: el service worker abre `url`.
        url: paraOperaciones ? `/trabajos?coordinar=${t.id}` : '/trabajos',
        acciones: paraOperaciones ? [{ action: 'coordinar', title: 'Coordinar' }] : [],
        // El mismo tag por trabajo: el aviso nuevo reemplaza al anterior en el
        // celular en vez de apilarse.
        tag: `trabajo-${t.id}`,
        requiereAccion: true,
    };
}

// "Mañana: Limpieza de vidrios" / "CONS. LACROZE 2252 · 8:00 h · Van Ana Gómez, Pedro Ruiz y María Pérez"
// Es el mismo mensaje para todos: ya no hay nada que coordinar, es para que el
// supervisor sepa quien va a aparecer y Operaciones lo tenga presente.
function armarAvisoVispera(t) {
    const nombres = (t.trabajos_operarios || [])
        .map((o) => [o.employees?.nombre, o.employees?.apellido].filter(Boolean).join(' '))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'es'));
    const n = t.operarios_necesarios;
    const van = nombres.length
        ? `Van ${nombres.length < n ? `${nombres.length} de ${n}: ` : ''}${listaConY(nombres)}`
        : `${n} ${n === 1 ? 'operario' : 'operarios'}`;

    return {
        titulo: `Mañana: ${t.titulo}`,
        cuerpo: [t.services?.name, fmtHorario(t.hora_inicio, t.hora_fin), van].filter(Boolean).join(' · '),
        url: '/trabajos',
        acciones: [],
        tag: `trabajo-${t.id}`,
        requiereAccion: true,
    };
}

// "¿Salió como estaba previsto? Evento" / "CASAS DE CATAMARCA · ayer 13 a 17 h · 2 operarios"
// Solo a Operaciones: son las que confirman. El boton abre la ventana para
// confirmar de un toque o corregir.
function armarAvisoConfirmar(t) {
    return {
        ...textoAvisoConfirmar({
            titulo: t.titulo,
            servicio: t.services?.name || 'Sin servicio',
            hora_inicio: t.hora_inicio,
            hora_fin: t.hora_fin,
            asignados: t.trabajos_operarios?.[0]?.count || 0,
        }),
        url: `/trabajos?confirmar=${t.id}`,
        acciones: [{ action: 'confirmar', title: 'Confirmar' }],
        tag: `trabajo-${t.id}`,
        requiereAccion: true,
    };
}

// Los avisos de los trabajos programados. Devuelve el resumen o tira error.
async function avisosTrabajos(hoy) {
    const manana = sumarDias(hoy, VISPERA_DIAS_ANTES);

    // Avisos que una corrida anterior tomo y no llego a marcar: se corto a
    // la mitad (Vercel la mata a los 60 s, o fallo la base). Pasan a
    // fallido y se reintentan como cualquier otro. Puede que alguno haya
    // llegado y no se haya podido marcar: mejor un aviso repetido que uno
    // perdido. enviado_at dice cuando se tomo; los que no lo tienen son de
    // antes de que se guardara. Son dos updates porque PostgREST 12.2 no
    // acepta .or() en un update.
    const vence = new Date(Date.now() - ENVIANDO_VENCE_MIN * 60 * 1000).toISOString();
    const recuperar = () => supabase
        .from('trabajos_avisos')
        .update({ estado: 'fallido', ultimo_error: 'El envío se cortó a la mitad.' })
        .eq('estado', 'enviando');
    const [
        { data: vencidos, error: errVencidos },
        { data: viejos, error: errViejos },
    ] = await Promise.all([
        recuperar().lt('enviado_at', vence).select('id'),
        recuperar().is('enviado_at', null).lt('created_at', vence).select('id'),
    ]);
    if (errVencidos) throw errVencidos;
    if (errViejos) throw errViejos;
    const nRecuperados = (vencidos?.length || 0) + (viejos?.length || 0);

    const [
        { data: pendientes, error: errPend },
        { data: deManana, error: errManana },
        { data: deAyer, error: errAyer },
    ] = await Promise.all([
        supabase
            .from('trabajos_programados')
            .select('id, titulo, fecha, hora_inicio, hora_fin, operarios_necesarios, service_id, services:service_id (name), supervisors:supervisor_id (app_user_id), trabajos_operarios (count)')
            .is('anulado_at', null)
            .eq('estado', 'pendiente')
            .gte('fecha', hoy)
            .lte('fecha', sumarDias(hoy, Math.max(...AVISOS_DIAS_ANTES))),
        supabase
            .from('trabajos_programados')
            .select('id, titulo, fecha, hora_inicio, hora_fin, operarios_necesarios, service_id, services:service_id (name), supervisors:supervisor_id (app_user_id), trabajos_operarios (employees:employee_id (nombre, apellido))')
            .is('anulado_at', null)
            .eq('estado', 'coordinado')
            .eq('fecha', manana),
        // Los de ayer que nadie confirmo (estado 'hecho' = confirmado).
        supabase
            .from('trabajos_programados')
            .select('id, titulo, fecha, hora_inicio, hora_fin, operarios_necesarios, service_id, services:service_id (name), trabajos_operarios (count)')
            .is('anulado_at', null)
            .in('estado', ['pendiente', 'coordinado'])
            .eq('fecha', sumarDias(hoy, CONFIRMAR_DIAS_ANTES)),
    ]);
    if (errPend) throw errPend;
    if (errManana) throw errManana;
    if (errAyer) throw errAyer;
    const revisados = (pendientes?.length || 0) + (deManana?.length || 0) + (deAyer?.length || 0);

    // Que aviso le toca hoy a cada trabajo.
    //
    // Sin coordinar: el mas cercano a la fecha de los que ya llegaron a su
    // dia. Si el trabajo se cargo tarde (a 5 dias), el de 7 sale igual, ese
    // mismo dia. Si se cargo muy tarde (a 1 dia), sale solo el de 2 y el de
    // 7 queda como omitido.
    //
    // Coordinados para mañana: la vispera.
    //
    // Sin confirmar de ayer: el de confirmar.
    const tocan = [];
    for (const t of pendientes || []) {
        const dias = diasEntre(hoy, t.fecha);
        const llegados = AVISOS_DIAS_ANTES.filter((d) => dias <= d);
        if (!llegados.length) continue;
        const actual = Math.min(...llegados);
        tocan.push({ t, dias, tipo: 'coordinar', diasAntes: actual, salteados: llegados.filter((d) => d !== actual) });
    }
    for (const t of deManana || []) {
        tocan.push({ t, dias: VISPERA_DIAS_ANTES, tipo: 'vispera', diasAntes: VISPERA_DIAS_ANTES, salteados: [] });
    }
    for (const t of deAyer || []) {
        tocan.push({ t, dias: CONFIRMAR_DIAS_ANTES, tipo: 'confirmar', diasAntes: CONFIRMAR_DIAS_ANTES, salteados: [] });
    }

    if (!tocan.length) return { revisados, recuperados: nRecuperados, avisos: [] };

    // Todo lo que hay que leer va antes de reclamar los avisos: si una
    // lectura falla despues, quedan 'enviando' sin que nadie los mande.
    //
    // Reintentos: el aviso de hoy ya existia pero no le llego a nadie.
    // A quien: Operaciones siempre, los supervisores del servicio segun el
    // operativo y el elegido a mano en el trabajo. Solo usuarios
    // habilitados: alguien dado de baja puede seguir teniendo el celular
    // suscripto.
    //
    // Cada trabajo esta en una sola de las tres listas (sin coordinar desde
    // hoy, coordinado de mañana, sin confirmar de ayer): el id alcanza para
    // encontrar que le tocaba.
    const porTrabajo = new Map(tocan.map((x) => [x.t.id, x]));

    // Si el operativo no se puede leer, el aviso sale igual a Operaciones y
    // al supervisor elegido a mano: mejor un aviso sin el supervisor del
    // servicio que ninguno. El de confirmar no va a supervisores.
    const conSupervisor = tocan.filter((x) => x.tipo !== 'confirmar');
    let delOperativo = new Map();
    try {
        if (conSupervisor.length) delOperativo = await supervisoresPorServicio(supabase, conSupervisor.map((x) => x.t.service_id));
    } catch (e) {
        console.error('No se pudo leer el supervisor de cada servicio del operativo:', e?.message || e);
    }
    const supervisoresDe = (t) => [...new Set([
        ...(delOperativo.get(t.service_id) || []).map((s) => s.app_user_id),
        t.supervisors?.app_user_id,
    ].filter(Boolean))];
    const supervisoresIds = [...new Set(conSupervisor.flatMap((x) => supervisoresDe(x.t)))];
    const [
        { data: fallidos, error: errFallidos },
        { data: ops, error: errOps },
        { data: sups, error: errSups },
        { data: admins, error: errAdmins },
    ] = await Promise.all([
        supabase
            .from('trabajos_avisos')
            .select('id, trabajo_id, fecha_trabajo, dias_antes, intentos')
            .eq('estado', 'fallido')
            .lt('intentos', MAX_INTENTOS_AVISO)
            .in('trabajo_id', [...porTrabajo.keys()]),
        supabase.from('app_users').select('id').eq('role', 'operaciones').eq('login_enabled', true),
        supervisoresIds.length
            ? supabase.from('app_users').select('id').in('id', supervisoresIds).eq('login_enabled', true)
            : Promise.resolve({ data: [] }),
        supabase.from('app_users').select('id').eq('role', 'admin').eq('login_enabled', true),
    ]);
    if (errFallidos) throw errFallidos;
    if (errOps) throw errOps;
    if (errSups) throw errSups;
    if (errAdmins) throw errAdmins;

    const operaciones = (ops || []).map((u) => u.id);
    // Los trabajos de prueba (con "(prueba)" en el título) también le
    // avisan al admin, para poder ver el aviso real sin depender del
    // celular de Operaciones. Los trabajos de verdad no le llegan.
    const adminIds = (admins || []).map((u) => u.id).filter((id) => !operaciones.includes(id));
    const esPrueba = (t) => /\(prueba\)/i.test(t.titulo || '');
    const supervisoresActivos = new Set((sups || []).map((u) => u.id));

    // Reclamar los avisos de hoy: insertar y que la base descarte los que
    // ya existen. Solo se manda lo que este insert creo de verdad, asi que
    // si el cron corre dos veces (o dos corridas se pisan), la segunda no
    // encuentra nada nuevo y no manda nada. enviado_at queda como la hora
    // en que se tomo: es lo que mira la proxima corrida para saber si este
    // envio se corto.
    const tomadoAt = new Date().toISOString();
    const filas = tocan.flatMap(({ t, diasAntes, salteados }) => [
        { trabajo_id: t.id, fecha_trabajo: t.fecha, dias_antes: diasAntes, estado: 'enviando', intentos: 1, ultimo_error: null, enviado_at: tomadoAt },
        ...salteados.map((d) => ({
            trabajo_id: t.id, fecha_trabajo: t.fecha, dias_antes: d, estado: 'omitido', intentos: 0,
            ultimo_error: 'Se cargó o se reprogramó tarde: ya correspondía un aviso más cercano.',
        })),
    ]);

    const { data: creados, error: errCrear } = await supabase
        .from('trabajos_avisos')
        .upsert(filas, { onConflict: 'trabajo_id,fecha_trabajo,dias_antes', ignoreDuplicates: true })
        .select('id, trabajo_id, dias_antes, estado');
    if (errCrear) throw errCrear;

    const aMandar = (creados || [])
        .filter((a) => a.estado === 'enviando')
        .map((a) => ({ avisoId: a.id, ...porTrabajo.get(a.trabajo_id) }));

    // Los reintentos se reclaman con un update condicionado al estado y los
    // intentos que se leyeron, para que dos corridas simultaneas no lo
    // manden las dos. Desde aca ya no se corta la corrida: lo reclamado se
    // manda, y lo que no se pudo reclamar queda para la proxima.
    for (const f of fallidos || []) {
        const x = porTrabajo.get(f.trabajo_id);
        // Solo si sigue siendo el aviso que corresponde hoy: un "en 7 dias"
        // que fallo no se reintenta cuando ya toca el de 2.
        if (!x || x.t.fecha !== f.fecha_trabajo || x.diasAntes !== f.dias_antes) continue;
        const { data: tomado, error: errTomar } = await supabase
            .from('trabajos_avisos')
            .update({ estado: 'enviando', intentos: f.intentos + 1, enviado_at: tomadoAt })
            .eq('id', f.id)
            .eq('estado', 'fallido')
            .eq('intentos', f.intentos)
            .select('id');
        if (errTomar) {
            console.error('No se pudo tomar el reintento', f.id, errTomar.message);
            continue;
        }
        if (tomado?.length) aMandar.push({ avisoId: f.id, ...x });
    }

    if (!aMandar.length) return { revisados, recuperados: nRecuperados, avisos: [] };

    const resultados = [];
    for (const { avisoId, t, dias, tipo, diasAntes } of aMandar) {
        // El de confirmar no va al supervisor: no confirma.
        const alSupervisor = tipo === 'confirmar' ? []
            : supervisoresDe(t).filter((id) => supervisoresActivos.has(id) && !operaciones.includes(id));
        const conBoton = esPrueba(t) ? [...operaciones, ...adminIds] : operaciones;
        const destinatarios = [...conBoton, ...alSupervisor];

        let cambios;
        let r = null;
        try {
            if (!destinatarios.length) {
                throw new Error('No hay a quién avisarle: no hay usuarios de Operaciones habilitados ni supervisor del servicio.');
            }
            // Para coordinar, dos envios porque el mensaje no es el mismo:
            // Operaciones recibe el boton y el supervisor no. La vispera es
            // igual para todos. El de confirmar, solo a los del boton.
            const nada = Promise.resolve({ enviados: 0, fallidos: 0, limpiados: 0 });
            const [rOps, rSup] = await Promise.all(tipo === 'vispera'
                ? [enviarA(destinatarios, armarAvisoVispera(t)), nada]
                : tipo === 'confirmar'
                    ? [enviarA(conBoton, armarAvisoConfirmar(t)), nada]
                    : [
                    enviarA(conBoton, armarAvisoCoordinar(t, dias, { paraOperaciones: true })),
                    enviarA(alSupervisor, armarAvisoCoordinar(t, dias, { paraOperaciones: false })),
                ]);
            r = {
                enviados: rOps.enviados + rSup.enviados,
                fallidos: rOps.fallidos + rSup.fallidos,
                limpiados: rOps.limpiados + rSup.limpiados,
                error: rOps.error || rSup.error,
            };
            if (r.error) throw new Error(r.error);

            cambios = r.enviados > 0
                ? {
                    estado: 'enviado',
                    enviado_at: new Date().toISOString(),
                    destinatarios: destinatarios.length,
                    dispositivos: r.enviados,
                    ultimo_error: r.fallidos ? `${r.fallidos} dispositivo(s) no lo recibieron.` : null,
                }
                : {
                    estado: 'fallido',
                    destinatarios: destinatarios.length,
                    dispositivos: 0,
                    ultimo_error: r.fallidos
                        ? 'El servicio de notificaciones rechazó todos los envíos.'
                        : 'Ninguno de los destinatarios tiene las notificaciones activadas.',
                };
        } catch (e) {
            cambios = { estado: 'fallido', ultimo_error: e?.message || String(e) };
        }

        const { error: errMarcar } = await supabase.from('trabajos_avisos').update(cambios).eq('id', avisoId);
        // Si no se pudo marcar, el aviso queda 'enviando' y la proxima
        // corrida lo pasa a fallido (ver arriba).
        if (errMarcar) console.error('No se pudo marcar el aviso', avisoId, errMarcar.message);

        resultados.push({
            trabajo_id: t.id,
            titulo: t.titulo,
            fecha: t.fecha,
            tipo,
            dias_antes: diasAntes,
            estado: cambios.estado,
            destinatarios: destinatarios.length,
            dispositivos: r?.enviados || 0,
            limpiados: r?.limpiados || 0,
            error: cambios.ultimo_error || null,
        });
    }

    return { revisados, recuperados: nRecuperados, avisos: resultados };
}

export async function GET(request) {
    // El middleware ya lo controla; se repite para que la ruta no dependa de
    // que el middleware este bien configurado.
    if (!cronAutorizado(request)) {
        return Response.json({ error: 'No autorizado' }, { status: 401 });
    }

    const hoy = hoyArgentina();
    // Cada parte por su lado: si fallan los trabajos, los vencimientos de RRHH
    // salen igual, y al revés. La respuesta da 500 si falló alguna, para que se
    // vea en los registros del cron.
    const falla = (que) => (error) => {
        console.error(`Error en los avisos de ${que}:`, error);
        return { error: `Fallaron los avisos de ${que}: ${error?.message || 'error desconocido'}` };
    };
    const [trabajos, vencimientos, cobros] = await Promise.all([
        avisosTrabajos(hoy).catch(falla('trabajos')),
        avisosVencimientos(hoy).catch(falla('vencimientos')),
        avisosCobrosVacaciones(hoy).catch(falla('cobros de vacaciones')),
    ]);
    return Response.json(
        { hoy, ...trabajos, vencimientos, cobros },
        { status: trabajos.error || vencimientos.error || cobros.error ? 500 : 200 }
    );
}
