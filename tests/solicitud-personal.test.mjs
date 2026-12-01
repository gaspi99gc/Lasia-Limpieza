import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    direccionCorta, resumenDias, limpiarPersonas, limpiarGrupo, filasPdf, tituloPdf, fechaPorDefecto,
    conEmpleado, conservarEnganches, porCierre,
} from '../src/lib/solicitud-personal.js';

test('conservarEnganches: una pantalla vieja (sin el enganche) no lo borra', () => {
    const guardadas = [
        { nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01', employee_id: 673 },
        { nombre: 'SOSA ANA', fecha_ingreso: '2026-12-02' },
    ];
    const llegan = [
        { nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01' },
        { nombre: 'SOSA ANA', fecha_ingreso: '2026-12-02' },
    ];
    assert.deepEqual(conservarEnganches(llegan, guardadas), [
        { nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01', employee_id: 673 },
        { nombre: 'SOSA ANA', fecha_ingreso: '2026-12-02' },
    ]);
});

test('conservarEnganches: si en ese lugar hay otra persona, el enganche no pasa', () => {
    const guardadas = [{ nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01', employee_id: 673 }];
    assert.deepEqual(
        conservarEnganches([{ nombre: 'GOMEZ LUZ', fecha_ingreso: '2026-12-01' }], guardadas),
        [{ nombre: 'GOMEZ LUZ', fecha_ingreso: '2026-12-01' }]
    );
    // Si lo que llega ya trae un enganche, manda lo que llega.
    assert.deepEqual(
        conservarEnganches([{ nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01', employee_id: 700 }], guardadas),
        [{ nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01', employee_id: 700 }]
    );
    assert.deepEqual(conservarEnganches(guardadas, null), guardadas);
});

test('limpiarPersonas: conserva el legajo enganchado (editar no lo borra)', () => {
    assert.deepEqual(
        limpiarPersonas([{ nombre: 'PEREZ', fecha_ingreso: '2026-12-01', employee_id: 1858, legajo_info: { estado: 'activo' } }], 1),
        { personas: [{ nombre: 'PEREZ', fecha_ingreso: '2026-12-01', employee_id: 1858 }] }
    );
    // Lo que no es un id válido no se guarda.
    assert.deepEqual(
        limpiarPersonas([{ nombre: 'PEREZ', fecha_ingreso: '2026-12-01', employee_id: 'x' }], 1),
        { personas: [{ nombre: 'PEREZ', fecha_ingreso: '2026-12-01' }] }
    );
});

test('conEmpleado: engancha a la persona elegida sin tocar a las otras', () => {
    const lista = [{ nombre: 'A', fecha_ingreso: '2026-12-01' }, { nombre: 'B', fecha_ingreso: '2026-12-02' }];
    assert.deepEqual(conEmpleado(lista, 1, 77), {
        personas: [{ nombre: 'A', fecha_ingreso: '2026-12-01' }, { nombre: 'B', fecha_ingreso: '2026-12-02', employee_id: 77 }],
    });
    // No cambia la lista que recibe.
    assert.equal(lista[1].employee_id, undefined);
});

test('conEmpleado: no pisa un enganche ni acepta una persona que no existe', () => {
    const lista = [{ nombre: 'A', fecha_ingreso: '2026-12-01', employee_id: 5 }];
    assert.deepEqual(conEmpleado(lista, 0, 6), { error: 'Esa persona ya está enganchada a otro legajo.' });
    // El mismo legajo otra vez no es error.
    assert.deepEqual(conEmpleado(lista, 0, 5), { personas: lista });
    assert.deepEqual(conEmpleado(lista, 3, 6), { error: 'Esa persona ya no está en la solicitud.' });
    assert.deepEqual(conEmpleado(null, 0, 6), { error: 'Esa persona ya no está en la solicitud.' });
});

test('direccionCorta: saca códigos postales y repetidos, y CABA va corto', () => {
    assert.equal(
        direccionCorta('Calle Quevedo 3365, Buenos Aires, Ciudad Autónoma de Buenos Aires, C1417, Ciudad Autónoma de Buenos Aires'),
        'Calle Quevedo 3365, CABA'
    );
    assert.equal(
        direccionCorta('Avenida del Libertador 1000, Vicente López, B1638, Provincia de Buenos Aires'),
        'Avenida del Libertador 1000, Vicente López, Provincia de Buenos Aires'
    );
    assert.equal(direccionCorta(null), '');
});

test('resumenDias: igual que antes en la pantalla', () => {
    assert.equal(resumenDias('lun,mar,mie,jue,vie,sab,dom'), 'Todos los días');
    assert.equal(resumenDias('lun,mar,mie,jue,vie'), 'Lunes a viernes');
    assert.equal(resumenDias(['sab', 'dom']), 'Fines de semana');
    assert.equal(resumenDias(''), '');
});

test('limpiarPersonas: nombre en mayúsculas y el día que entra, sin DNI', () => {
    assert.deepEqual(
        limpiarPersonas([{ nombre: ' perez  juana ', fecha_ingreso: '2026-12-01' }], 1),
        { personas: [{ nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01' }] }
    );
});

test('limpiarPersonas: si viene un DNI se guarda solo con números', () => {
    assert.deepEqual(
        limpiarPersonas([{ dni: '40.123.456', nombre: 'PEREZ', fecha_ingreso: '2026-12-01' }], 1),
        { personas: [{ nombre: 'PEREZ', fecha_ingreso: '2026-12-01', dni: '40123456' }] }
    );
});

test('limpiarPersonas: pide nombre y día de cada persona pedida', () => {
    const falta = { error: 'Completá el nombre y el día que entra de cada persona.' };
    assert.deepEqual(limpiarPersonas([{ nombre: 'PEREZ', fecha_ingreso: '' }], 1), falta);
    assert.deepEqual(limpiarPersonas([{ nombre: '  ', fecha_ingreso: '2026-12-01' }], 1), falta);
    assert.deepEqual(limpiarPersonas([{ nombre: 'PEREZ', fecha_ingreso: '01/12/2026' }], 1), falta);
    assert.deepEqual(limpiarPersonas([{ dni: '123', nombre: 'PEREZ', fecha_ingreso: '2026-12-01' }], 1), { error: 'El DNI tiene que tener 7 u 8 números.' });
    assert.deepEqual(limpiarPersonas([{ nombre: 'PEREZ', fecha_ingreso: '2026-12-01' }], 2), { error: 'Faltan personas: se pidieron 2.' });
    assert.deepEqual(limpiarPersonas(null, 1), { error: 'Faltan personas: se pidieron 1.' });
});

test('fechaPorDefecto: la fecha pedida si está cerca; si no, hoy', () => {
    assert.equal(fechaPorDefecto('2026-12-01', '2026-11-30'), '2026-12-01');
    assert.equal(fechaPorDefecto('2026-11-20', '2026-11-30'), '2026-11-20');
    // 2027 en vez de 2026: error de tipeo, no se arrastra.
    assert.equal(fechaPorDefecto('2027-11-27', '2026-11-30'), '2026-11-30');
    assert.equal(fechaPorDefecto('2026-08-01', '2026-11-30'), '2026-11-30');
    assert.equal(fechaPorDefecto(null, '2026-11-30'), '2026-11-30');
});

test('limpiarGrupo: solo un uuid', () => {
    assert.equal(limpiarGrupo('5f0c1a52-6a3e-4c2b-9d43-2b7f0e6a2311'), '5f0c1a52-6a3e-4c2b-9d43-2b7f0e6a2311');
    assert.equal(limpiarGrupo('x'), null);
    assert.equal(limpiarGrupo(undefined), null);
});

const DENO = {
    service_name: 'DENO', urgencia: 'urgente', por_vacaciones: true, cantidad: 1, sexo: 'mujer',
    tipo_jornada: 'completa', hora_desde: '06:00', hora_hasta: '14:00', dias: 'lun,mar,mie,jue,vie,sab,dom',
    fecha_necesaria: '2026-11-27', motivo: null, notas: 'franquero', personas_tomadas: null,
};

test('filasPdf: servicio, qué se pide, para cuándo y comentarios', () => {
    assert.deepEqual(filasPdf([DENO]), [[
        'DENO\nUrgente\nVacaciones',
        '1 mujer · Completa\n06:00 a 14:00\nTodos los días',
        '27/11/2026',
        'franquero',
    ]]);
});

test('filasPdf: si ya entró alguien, va primero con el día que entra', () => {
    const [fila] = filasPdf([{ ...DENO, personas_tomadas: [{ nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01' }] }]);
    assert.ok(fila[3].startsWith('Entra: PEREZ JUANA · el 01/12/2026\n'));
});

test('filasPdf: las cubiertas viejas siguen mostrando el DNI', () => {
    const [fila] = filasPdf([{ ...DENO, personas_tomadas: [{ dni: '40123456', nombre: 'PEREZ JUANA' }] }]);
    assert.ok(fila[3].startsWith('Entra: PEREZ JUANA · DNI 40123456\n'));
});

test('tituloPdf: dice qué se está bajando y de qué pestaña', () => {
    assert.equal(tituloPdf('todos', '27/11/2026'), 'Solicitudes de personal abiertas al 27/11/2026');
    assert.equal(tituloPdf('cubierta', '27/11/2026'), 'Solicitudes de personal cubiertas al 27/11/2026');
    assert.equal(tituloPdf('todos', '27/11/2026', true), 'Solicitudes de personal abiertas para cubrir vacaciones al 27/11/2026');
    assert.equal(tituloPdf('pendiente', '27/11/2026', true), 'Solicitudes de personal pendientes para cubrir vacaciones al 27/11/2026');
    // Desde la pestaña de la segunda bandeja (2026-12-01).
    assert.equal(tituloPdf('todos', '01/12/2026', false, 'Equipo B'), 'Solicitudes de personal de Equipo B abiertas al 01/12/2026');
});

test('porCierre: las cubiertas, de la última que se cerró a la primera', () => {
    const rs = [
        { id: 1, created_at: '2026-11-30T10:00:00Z', cubierta_at: '2026-12-01T09:00:00Z' },
        { id: 2, created_at: '2026-11-01T10:00:00Z', cubierta_at: '2026-12-01T15:00:00Z' },
        { id: 3, created_at: '2026-11-20T10:00:00Z', cubierta_at: '2026-11-25T12:00:00Z' },
        // Sin fecha de cierre (viejas): al final, por fecha de pedido.
        { id: 4, created_at: '2026-10-01T10:00:00Z', cubierta_at: null },
        { id: 5, created_at: '2026-10-05T10:00:00Z' },
    ];
    assert.deepEqual(porCierre(rs).map(r => r.id), [2, 1, 3, 5, 4]);
    assert.deepEqual(rs.map(r => r.id), [1, 2, 3, 4, 5], 'no toca la lista original');
});
