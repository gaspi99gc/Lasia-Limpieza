import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    diaArgentina, indiceLegajos, legajoDe, ingresosDelMes, moverMes, nombreMes, filasExcelIngresos,
    ingresosSinAlta, partirNombre, periodoDe, rangoPeriodo,
} from '../src/lib/ingresos-solicitud.js';

test('ingresosSinAlta: las que entran y no tienen legajo, de 60 días para acá', () => {
    const sols = [
        {
            id: 31, estado: 'cubierta', service_id: 4, service_name: 'ADACHI', cubierta_at: '2026-11-30T15:00:00Z',
            personas_tomadas: [
                { nombre: 'SOSA FLORENCIA', fecha_ingreso: '2026-12-02', legajo_info: { estado: 'falta' } },
                { nombre: 'YA TIENE', fecha_ingreso: '2026-12-01', legajo_info: { estado: 'activo', id: 9, legajo: 1 } },
                { nombre: 'GALVAN MARICEL', fecha_ingreso: '2026-12-01', legajo_info: { estado: 'falta' } },
            ],
        },
        // Sin fecha de entrada (cubierta vieja): cuenta el día que se marcó cubierta.
        { id: 20, estado: 'cubierta', service_id: 7, service_name: 'ZARA', cubierta_at: '2026-09-30T15:00:00Z', personas_tomadas: [{ nombre: 'MUY VIEJA', dni: '30111222', legajo_info: { estado: 'falta' } }] },
        { id: 21, estado: 'cubierta', service_id: 7, service_name: 'ZARA', cubierta_at: '2026-10-02T15:00:00Z', personas_tomadas: [{ nombre: 'JUSTO 60', dni: '30111223', legajo_info: { estado: 'falta' } }] },
        { id: 22, estado: 'en_proceso', service_id: 7, personas_tomadas: null },
        // Sin legajo_info (falló el cruce): cuenta como que falta.
        { id: 23, estado: 'cubierta', service_id: 8, service_name: 'DENO', cubierta_at: '2026-11-29T15:00:00Z', personas_tomadas: [{ nombre: 'SIN CRUCE', fecha_ingreso: '2026-11-29' }] },
    ];
    assert.deepEqual(ingresosSinAlta(sols, '2026-12-01').map((f) => [f.key, f.nombre, f.dia]), [
        ['21-0', 'JUSTO 60', '2026-10-02'],
        ['23-0', 'SIN CRUCE', '2026-11-29'],
        ['31-2', 'GALVAN MARICEL', '2026-12-01'],
        ['31-0', 'SOSA FLORENCIA', '2026-12-02'],
    ]);
    const [, , galvan] = ingresosSinAlta(sols, '2026-12-01');
    assert.deepEqual(galvan, { key: '31-2', solicitud_id: 31, idx: 2, nombre: 'GALVAN MARICEL', dia: '2026-12-01', service_id: 4, service_name: 'ADACHI' });
    assert.deepEqual(ingresosSinAlta(null, '2026-12-01'), []);
});

test('partirNombre: la primera palabra es el apellido, el resto el nombre', () => {
    assert.deepEqual(partirNombre('GALVAN LOPEZ MARICEL'), { apellido: 'GALVAN', nombre: 'LOPEZ MARICEL' });
    assert.deepEqual(partirNombre('  sosa   florencia '), { apellido: 'SOSA', nombre: 'FLORENCIA' });
    assert.deepEqual(partirNombre('PEREZ'), { apellido: 'PEREZ', nombre: '' });
    assert.deepEqual(partirNombre(null), { apellido: '', nombre: '' });
});

test('diaArgentina: el día en Argentina (UTC-3) de un timestamp', () => {
    // 23:30 del 30 en Argentina.
    assert.equal(diaArgentina('2026-12-01T02:30:00+00:00'), '2026-11-30');
    assert.equal(diaArgentina('2026-12-01T03:30:00Z'), '2026-12-01');
    // Sin zona (created_at de la base) es UTC.
    assert.equal(diaArgentina('2026-12-01T02:30:00'), '2026-11-30');
    assert.equal(diaArgentina('2026-12-01'), '2026-12-01');
    assert.equal(diaArgentina(null), null);
    assert.equal(diaArgentina('cualquier cosa'), null);
});

const EMPS = [
    { id: 10, legajo: 1858, dni: '40.123.456', cuil: '27401234564', estado_empleado: 'Activo' },
    // Sin DNI cargado: sale del CUIL.
    { id: 11, legajo: 1700, dni: null, cuil: '20-38555120-3', estado_empleado: 'Baja' },
    // La misma persona dos veces: se fue y volvió a entrar.
    { id: 12, legajo: 1500, dni: '30111222', estado_empleado: 'Baja' },
    { id: 13, legajo: 1860, dni: '30111222', estado_empleado: 'Activo' },
];

test('legajoDe: cruza por DNI (columna o CUIL) y dice si sigue o se fue', () => {
    const ix = indiceLegajos(EMPS);
    assert.deepEqual(legajoDe({ dni: '40123456' }, ix), { estado: 'activo', id: 10, legajo: 1858 });
    assert.deepEqual(legajoDe({ dni: '38555120' }, ix), { estado: 'baja', id: 11, legajo: 1700 });
});

test('legajoDe: si volvió a entrar, gana el legajo activo', () => {
    assert.deepEqual(legajoDe({ dni: '30111222' }, indiceLegajos(EMPS)), { estado: 'activo', id: 13, legajo: 1860 });
});

test('legajoDe: sin DNI o sin legajo con ese DNI, falta el alta', () => {
    const ix = indiceLegajos(EMPS);
    assert.deepEqual(legajoDe({ nombre: 'GALVAN MARICEL' }, ix), { estado: 'falta' });
    assert.deepEqual(legajoDe({ dni: '99999999' }, ix), { estado: 'falta' });
});

test('legajoDe: el legajo enganchado a mano manda sobre el DNI', () => {
    assert.deepEqual(legajoDe({ employee_id: 11, dni: '40123456' }, indiceLegajos(EMPS)), { estado: 'baja', id: 11, legajo: 1700 });
});

const SOL = (over) => ({
    id: 1, estado: 'cubierta', service_name: 'DENO', por_vacaciones: false,
    tipo_jornada: 'completa', hora_desde: '06:00:00', hora_hasta: '14:00:00',
    created_at: '2026-11-24T13:00:00', cubierta_at: '2026-11-27T15:00:00+00:00',
    personas_tomadas: [], ...over,
});

test('ingresosDelMes: una fila por persona, del mes pedido, por día', () => {
    const filas = ingresosDelMes([
        SOL({ id: 1, personas_tomadas: [
            { nombre: 'B', fecha_ingreso: '2026-12-03', legajo_info: { estado: 'activo', id: 10, legajo: 1858 } },
            { nombre: 'A', fecha_ingreso: '2026-12-01' },
        ] }),
        // Del período anterior (26/10 al 25/11).
        SOL({ id: 2, personas_tomadas: [{ nombre: 'C', fecha_ingreso: '2026-11-25' }] }),
        // Reabierta: ya no cuenta.
        SOL({ id: 3, estado: 'pendiente', personas_tomadas: [{ nombre: 'D', fecha_ingreso: '2026-12-02' }] }),
    ], '2026-12');
    // Lo más nuevo arriba (2026-12-01).
    assert.deepEqual(filas.map((f) => [f.dia, f.nombre]), [['2026-12-03', 'B'], ['2026-12-01', 'A']]);
    assert.equal(filas[0].solicitud.id, 1);
    assert.deepEqual(filas[0].legajo, { estado: 'activo', id: 10, legajo: 1858 });
    // Sin cruce hecho, se muestra como que falta el alta.
    assert.deepEqual(filas[1].legajo, { estado: 'falta' });
});

test('ingresosDelMes: las cubiertas viejas (sin día) cuentan por el día que se cubrieron', () => {
    // Se cubrió el 27/11: período de diciembre (26/11 al 25/12).
    const [f] = ingresosDelMes([SOL({ personas_tomadas: [{ dni: '40123456', nombre: 'X' }] })], '2026-12');
    assert.equal(f.dia, '2026-11-27');
    assert.equal(f.dni, '40123456');
});

test('ingresosDelMes: cuándo se pidió y cuántos días tardó en cubrirse', () => {
    const [f] = ingresosDelMes([SOL({ personas_tomadas: [{ nombre: 'X', fecha_ingreso: '2026-12-01' }] })], '2026-12');
    assert.equal(f.pedida, '2026-11-24');
    assert.equal(f.cubierta, '2026-11-27');
    assert.equal(f.demora, 3);
});

test('moverMes y nombreMes: navegar de a un mes', () => {
    assert.equal(moverMes('2026-12', 1), '2027-01');
    assert.equal(moverMes('2026-01', -1), '2025-12');
    assert.equal(nombreMes('2026-12'), 'Diciembre 2026');
});

test('filasExcelIngresos: lo mismo que la pantalla, en columnas', () => {
    const filas = ingresosDelMes([SOL({ por_vacaciones: true, personas_tomadas: [
        { nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01', legajo_info: { estado: 'baja', id: 11, legajo: 1700 } },
    ] })], '2026-12');
    assert.deepEqual(filasExcelIngresos(filas), [{
        Entra: '01/12/2026',
        Persona: 'PEREZ JUANA',
        DNI: '',
        Servicio: 'DENO',
        Para: '',
        Vacaciones: 'Sí',
        Jornada: 'Completa · 06:00 a 14:00',
        Pedida: '24/11/2026',
        Cubierta: '27/11/2026',
        Legajo: 1700,
        'Estado del legajo': 'Baja',
    }]);
});

test('filasExcelIngresos: la columna Para dice de qué bandeja es la solicitud', () => {
    const nombres = { principal: 'Equipo A', segunda: 'Equipo B' };
    const filas = ingresosDelMes([
        SOL({ id: 1, bandeja: 'segunda', personas_tomadas: [{ nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01' }] }),
        SOL({ id: 2, personas_tomadas: [{ nombre: 'SOSA ANA', fecha_ingreso: '2026-12-02' }] }),
    ], '2026-12');
    assert.deepEqual(filasExcelIngresos(filas, nombres).map(f => f.Para), ['Equipo A', 'Equipo B']);
});

// Ingresos del mes va del 26 al 25, como el resto de RRHH (pedido del usuario,
// 2026-12-01). El período se llama por el mes en que termina.
test('periodoDe: del 26 en adelante ya es el período del mes siguiente', () => {
    assert.equal(periodoDe('2026-11-25'), '2026-11');
    assert.equal(periodoDe('2026-11-26'), '2026-12');
    assert.equal(periodoDe('2026-12-01'), '2026-12');
    assert.equal(periodoDe('2026-12-31'), '2027-01');
});

test('rangoPeriodo: del 26 del mes anterior al 25', () => {
    assert.deepEqual(rangoPeriodo('2026-12'), { desde: '2026-11-26', hasta: '2026-12-25' });
    assert.deepEqual(rangoPeriodo('2027-01'), { desde: '2026-12-26', hasta: '2027-01-25' });
});

test('ingresosDelMes: cuenta del 26 al 25', () => {
    const filas = ingresosDelMes([SOL({ personas_tomadas: [
        { nombre: 'NOV 25', fecha_ingreso: '2026-11-25' },
        { nombre: 'NOV 26', fecha_ingreso: '2026-11-26' },
        { nombre: 'DIC 25', fecha_ingreso: '2026-12-25' },
        { nombre: 'DIC 26', fecha_ingreso: '2026-12-26' },
    ] })], '2026-12');
    assert.deepEqual(filas.map(f => f.nombre), ['DIC 25', 'NOV 26']);
});

test('ingresosDelMes: lo más nuevo arriba y los viejos quedan abajo; el mismo día, por nombre', () => {
    const filas = ingresosDelMes([SOL({ personas_tomadas: [
        { nombre: 'VIEJO', fecha_ingreso: '2026-11-27' },
        { nombre: 'ZETA', fecha_ingreso: '2026-12-02' },
        { nombre: 'ALFA', fecha_ingreso: '2026-12-02' },
        { nombre: 'MEDIO', fecha_ingreso: '2026-12-01' },
    ] })], '2026-12');
    assert.deepEqual(filas.map(f => f.nombre), ['ALFA', 'ZETA', 'MEDIO', 'VIEJO']);
});
