import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    validarFaltante, cantidadRecibida, totalesPorProveedor, rangoArgentinaUTC,
} from '../src/lib/faltantes.js';

test('vacío, cero o nada borra el faltante (llegó todo)', () => {
    for (const v of ['', '  ', 0, '0', null, undefined]) {
        assert.deepEqual(validarFaltante(v, 10), { ok: true, valor: null }, `valor ${JSON.stringify(v)}`);
    }
});

test('una cantidad válida se guarda como número', () => {
    assert.deepEqual(validarFaltante('4', 10), { ok: true, valor: 4 });
    assert.deepEqual(validarFaltante(10, 10), { ok: true, valor: 10 });
});

test('acepta coma decimal', () => {
    assert.deepEqual(validarFaltante('0,5', 2), { ok: true, valor: 0.5 });
});

test('no puede faltar más de lo que se pidió', () => {
    const r = validarFaltante(11, 10);
    assert.equal(r.ok, false);
    assert.match(r.error, /pedid/i);
});

test('negativos y texto se rechazan', () => {
    assert.equal(validarFaltante(-1, 10).ok, false);
    assert.equal(validarFaltante('abc', 10).ok, false);
});

test('lo recibido es lo pedido menos lo que faltó', () => {
    assert.equal(cantidadRecibida({ cantidad: 10, cantidad_faltante: 4 }), 6);
    assert.equal(cantidadRecibida({ cantidad: 10, cantidad_faltante: null }), 10);
    assert.equal(cantidadRecibida({ cantidad: 10 }), 10);
});

test('si después bajaron la cantidad por debajo del faltante, lo recibido es 0 y no negativo', () => {
    assert.equal(cantidadRecibida({ cantidad: 3, cantidad_faltante: 5 }), 0);
});

test('totales por proveedor: cuenta los faltantes y suma el monto, el mayor primero', () => {
    const filas = [
        { proveedor: 'HENSE', monto: 100 },
        { proveedor: 'LIMPOS', monto: 500 },
        { proveedor: 'HENSE', monto: 50 },
    ];
    assert.deepEqual(totalesPorProveedor(filas), [
        { proveedor: 'LIMPOS', faltantes: 1, monto: 500 },
        { proveedor: 'HENSE', faltantes: 2, monto: 150 },
    ]);
});

test('el rango de fechas cubre los días enteros en hora argentina', () => {
    assert.deepEqual(rangoArgentinaUTC('2026-12-01', '2026-12-15'), {
        start: '2026-12-01T03:00:00.000Z',
        end: '2026-12-16T03:00:00.000Z',
    });
});

test('un pedido cargado a las 23:30 del último día entra en el rango', () => {
    const { start, end } = rangoArgentinaUTC('2026-12-01', '2026-12-15');
    const cargado = '2026-12-16T02:30:00.000Z'; // 15/12 23:30 en Argentina
    assert.ok(cargado >= start && cargado < end);
});

test('el rango cruza fin de mes y de año', () => {
    assert.equal(rangoArgentinaUTC('2026-12-20', '2026-12-31').end, '2027-01-01T03:00:00.000Z');
});
