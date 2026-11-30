import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    diaArgentina, indiceLegajos, legajoDe, ingresosDelMes, moverMes, nombreMes, filasExcelIngresos,
} from '../src/lib/ingresos-solicitud.js';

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
        SOL({ id: 2, personas_tomadas: [{ nombre: 'C', fecha_ingreso: '2026-11-30' }] }),
        // Reabierta: ya no cuenta.
        SOL({ id: 3, estado: 'pendiente', personas_tomadas: [{ nombre: 'D', fecha_ingreso: '2026-12-02' }] }),
    ], '2026-12');
    assert.deepEqual(filas.map((f) => [f.dia, f.nombre]), [['2026-12-01', 'A'], ['2026-12-03', 'B']]);
    assert.equal(filas[0].solicitud.id, 1);
    // Sin cruce hecho, se muestra como que falta el alta.
    assert.deepEqual(filas[0].legajo, { estado: 'falta' });
    assert.deepEqual(filas[1].legajo, { estado: 'activo', id: 10, legajo: 1858 });
});

test('ingresosDelMes: las cubiertas viejas (sin día) cuentan por el día que se cubrieron', () => {
    const [f] = ingresosDelMes([SOL({ personas_tomadas: [{ dni: '40123456', nombre: 'X' }] })], '2026-11');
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
        Vacaciones: 'Sí',
        Jornada: 'Completa · 06:00 a 14:00',
        Pedida: '24/11/2026',
        Cubierta: '27/11/2026',
        Legajo: 1700,
        'Estado del legajo': 'Baja',
    }]);
});
