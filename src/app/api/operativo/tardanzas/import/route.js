import * as XLSX from 'xlsx';
import { supabase } from '@/lib/db';
import { denyUnlessRole } from '@/lib/apiAuth';
import { getSessionFromRequest } from '@/lib/authCookie';
import { buildEmployeeMatcher, normText, nombreParaMatch } from '@/lib/operativo-import';
import { quienEs } from '@/lib/quien-es';
import { INICIO_TARDANZAS, MAX_BYTES_PLANILLA, MENSAJE_ARCHIVO_GRANDE, ROLES_ESCRITURA_TARDANZAS } from '@/lib/tardanzas';
import { clasificarContraBase, leerFilasTardes, nombresRepetidos } from '@/lib/tardanzas-planilla';

// Importa la hoja TARDES del PRESENTISMO desde el Resumen de tardanzas
// (2026-12-14). Solo trae desde el 26/11/2026: lo de antes no se usa para la
// liquidación y no se importa.
//
// Se sube la hoja TARDES sola: el PRESENTISMO entero pesa 30 MB y Vercel corta
// en ~4,5 MB. Si alguien manda el archivo entero, el error explica cómo
// separarla. Dos pasos, como faltas: primero el resumen, y escribe solo al
// confirmar.

const todayAR = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

async function fetchAll(buildQuery, pageSize = 1000) {
    const all = [];
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await buildQuery().range(from, from + pageSize - 1);
        if (error) throw new Error(error.message);
        all.push(...(data || []));
        if (!data || data.length < pageSize) break;
    }
    return all;
}

export async function POST(request) {
    const denied = await denyUnlessRole(request, ROLES_ESCRITURA_TARDANZAS);
    if (denied) return denied;

    try {
        // Pasados los 10 MB, Next le entrega a la ruta el cuerpo cortado y el
        // formulario no se puede leer: es el archivo entero.
        let form;
        try {
            form = await request.formData();
        } catch {
            return Response.json({ error: MENSAJE_ARCHIVO_GRANDE }, { status: 400 });
        }
        const file = form.get('file');
        const confirmar = String(form.get('confirmar') || '') === '1';

        if (!file || typeof file.arrayBuffer !== 'function') {
            return Response.json({ error: 'Falta el archivo.' }, { status: 400 });
        }
        if (file.size > MAX_BYTES_PLANILLA) {
            return Response.json({ error: MENSAJE_ARCHIVO_GRANDE }, { status: 400 });
        }

        const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { cellStyles: false });
        const hoja = wb.SheetNames.find(n => normText(n) === 'TARDES') || wb.SheetNames[0];
        if (!hoja) return Response.json({ error: 'El archivo no tiene ninguna hoja.' }, { status: 400 });

        const filas = XLSX.utils
            .sheet_to_json(wb.Sheets[hoja], { header: 1, defval: '', raw: false })
            .slice(1); // la primera fila son los encabezados

        // El año sale del nombre del archivo si está; si no, el año en curso.
        // Solo hace falta para las fechas escritas "3-Dec".
        const delNombre = String(file.name || '').match(/(20\d{2})/);
        const anio = delNombre ? Number(delNombre[1]) : new Date().getFullYear();
        const hoy = todayAR();

        const leido = leerFilasTardes(filas, { anio, hoy });
        const filasLeidas = leido.registros.length + leido.anteriores + leido.futuras
            + leido.repetidas + leido.paraRevisar.length;
        if (!filasLeidas) {
            return Response.json({
                error: `No encontré tardanzas en la hoja "${hoja}". Se esperan las columnas: fecha, nombre, tiempo.`,
            }, { status: 400 });
        }

        const employees = await fetchAll(() =>
            supabase.from('employees').select('id, nombre, apellido, estado_empleado').order('id')
        );
        const match = buildEmployeeMatcher(employees);
        const repetidosEnLegajo = nombresRepetidos(employees);

        // Cada nombre de la planilla a una persona del legajo. Si dos activos se
        // llaman igual, el matcher se quedaría con el primero: esa fila no se
        // importa, se carga a mano.
        const sinLegajo = new Set();
        const nombreRepetido = new Set();
        const conLegajo = [];
        const vistas = new Set();
        let repetidas = leido.repetidas;
        for (const r of leido.registros) {
            if (repetidosEnLegajo.has(normText(nombreParaMatch(r.nombre)))) { nombreRepetido.add(r.nombre); continue; }
            const e = match(r.nombre);
            if (!e) { sinLegajo.add(r.nombre); continue; }
            // Dos formas de escribir el mismo nombre el mismo día: una sola.
            const clave = `${r.fecha}|${e.id}`;
            if (vistas.has(clave)) { repetidas++; continue; }
            vistas.add(clave);
            conLegajo.push({ ...r, employee_id: e.id });
        }

        // Lo que ya hay desde el 26/11, vigente o anulado: la de la app gana y
        // lo anulado en la app no vuelve.
        const existentes = await fetchAll(() =>
            supabase.from('tardanzas')
                .select('fecha, employee_id, origen, anulada_at')
                .gte('fecha', INICIO_TARDANZAS).lte('fecha', hoy)
                .order('id')
        );
        const { nuevas, yaApp, yaImportadas, anuladas } = clasificarContraBase(conLegajo, existentes);

        const resumen = {
            archivo: file.name,
            hoja,
            filasLeidas,
            anteriores: leido.anteriores,
            futuras: leido.futuras,
            repetidas,
            paraRevisar: leido.paraRevisar,
            sinLegajo: [...sinLegajo].sort(),
            nombreRepetido: [...nombreRepetido].sort(),
            yaApp,
            yaImportadas,
            anuladas,
            aCargar: nuevas.length,
            minutos: nuevas.reduce((s, r) => s + r.minutos, 0),
            muestra: nuevas.slice(0, 8).map(r => ({ fecha: r.fecha, nombre: r.nombre, minutos: r.minutos })),
        };

        if (!confirmar) return Response.json({ ...resumen, importado: false });
        if (!nuevas.length) return Response.json({ ...resumen, importado: true, creadas: 0 });

        const quien = await quienEs(await getSessionFromRequest(request));
        const aInsertar = nuevas.map(r => ({
            fecha: r.fecha,
            employee_id: r.employee_id,
            minutos: r.minutos,
            origen: 'planilla',
            registrado_por: `Importado de la planilla por ${quien || 'sistema'}`,
        }));

        // De a 500. Si mientras tanto alguien cargó una de esas en la app, el
        // índice único frena la tanda: se reintenta de a una y esa se saltea.
        let creadas = 0;
        let yaEstaban = 0;
        for (let i = 0; i < aInsertar.length; i += 500) {
            const tanda = aInsertar.slice(i, i + 500);
            const { error } = await supabase.from('tardanzas').insert(tanda);
            if (!error) { creadas += tanda.length; continue; }
            if (error.code !== '23505') throw new Error(error.message);
            for (const fila of tanda) {
                const { error: e1 } = await supabase.from('tardanzas').insert(fila);
                if (!e1) creadas++;
                else if (e1.code === '23505') yaEstaban++;
                else throw new Error(e1.message);
            }
        }

        return Response.json({ ...resumen, importado: true, creadas, yaEstaban });
    } catch (error) {
        console.error('Error importando tardanzas de la planilla:', error);
        return Response.json({ error: 'No se pudo importar: ' + error.message }, { status: 500 });
    }
}
