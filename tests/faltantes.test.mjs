import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    validarFaltante, cantidadRecibida, totalesPorServicio, rangoArgentinaUTC,
    contarFaltantes, pedidosParaRegistrar, hojaExcelPorServicio,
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

test('totales por servicio: cuenta los faltantes y suma el monto, en orden alfabético', () => {
    const filas = [
        { servicio: 'YATAY 535', monto: 100 },
        { servicio: 'ALSINA 20', monto: 500 },
        { servicio: 'YATAY 535', monto: 50 },
    ];
    assert.deepEqual(totalesPorServicio(filas), [
        { servicio: 'ALSINA 20', faltantes: 1, monto: 500 },
        { servicio: 'YATAY 535', faltantes: 2, monto: 150 },
    ]);
});

test('contar faltantes: solo insumos no eliminados con algo anotado', () => {
    assert.equal(contarFaltantes([
        { cantidad_faltante: 2 },
        { cantidad_faltante: null },
        { cantidad_faltante: 1, eliminado: true },
        { cantidad_faltante: 0.5 },
    ]), 2);
    assert.equal(contarFaltantes(undefined), 0);
});

const PEDIDOS = [
    { id: 879, status: 'revisado', service_name: 'CONS. PROPIETARIOS YATAY 535' },
    { id: 878, status: 'pendiente', service_name: 'OFICINA CENTRAL' },
    { id: 877, status: 'cerrado', service_name: 'JOSÉ HERNÁNDEZ 1200' },
    { id: 870, status: 'revisado', service_name: 'ALSINA 20' },
    { id: 187, status: 'cerrado', service_name: 'DEPOSITO NORTE' },
];
const ids = (lista) => lista.map((p) => p.id);

test('registrar: los pedidos que todavía no se enviaron al proveedor no aparecen', () => {
    assert.deepEqual(ids(pedidosParaRegistrar(PEDIDOS, '')), [879, 877, 870, 187]);
});

test('registrar: el número de pedido busca por cómo empieza, con o sin #', () => {
    assert.deepEqual(ids(pedidosParaRegistrar(PEDIDOS, '877')), [877]);
    assert.deepEqual(ids(pedidosParaRegistrar(PEDIDOS, '#877')), [877]);
    assert.deepEqual(ids(pedidosParaRegistrar(PEDIDOS, '87')), [879, 877, 870]);
});

test('registrar: busca el servicio sin importar mayúsculas ni tildes', () => {
    assert.deepEqual(ids(pedidosParaRegistrar(PEDIDOS, 'yatay')), [879]);
    assert.deepEqual(ids(pedidosParaRegistrar(PEDIDOS, 'jose hernandez')), [877]);
});

test('registrar: números que están en el nombre del servicio también encuentran', () => {
    assert.deepEqual(ids(pedidosParaRegistrar(PEDIDOS, '535')), [879]);
});

test('registrar: un pedido pendiente no aparece aunque se lo busque', () => {
    assert.deepEqual(ids(pedidosParaRegistrar(PEDIDOS, '878')), []);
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

test('excel por servicio: cada servicio con su detalle y subtotal, y el total al final', () => {
    const filas = [
        { servicio: 'YATAY 535', request_id: 880, fecha: '2026-12-21', insumo: 'TRAPO', unidad: 'UN', proveedor: 'PROV B', pedido: 10, falto: 1, precio: 0, monto: 0 },
        { servicio: 'ALSINA 20', request_id: 877, fecha: '2026-12-20', insumo: 'LAVANDINA', unidad: 'BIDON', proveedor: 'PROV A', pedido: 4, falto: 2, precio: 250, monto: 500 },
        { servicio: 'YATAY 535', request_id: 881, fecha: '2026-12-22', insumo: 'GUANTES', unidad: 'PAR', proveedor: 'PROV B', pedido: 6, falto: 3, precio: 50, monto: 150 },
    ];
    const enc = ['Pedido', 'Fecha', 'Insumo', 'Unidad', 'Proveedor', 'Cantidad pedida', 'Faltó', 'Precio unitario', 'Monto'];
    assert.deepEqual(hojaExcelPorServicio(filas, (f) => `F${f}`), [
        ['ALSINA 20'],
        enc,
        [877, 'F2026-12-20', 'LAVANDINA', 'BIDON', 'PROV A', 4, 2, 250, 500],
        ['', '', '', '', '', '', '', 'Subtotal', 500],
        [],
        ['YATAY 535'],
        enc,
        [880, 'F2026-12-21', 'TRAPO', 'UN', 'PROV B', 10, 1, '', 0],
        [881, 'F2026-12-22', 'GUANTES', 'PAR', 'PROV B', 6, 3, 50, 150],
        ['', '', '', '', '', '', '', 'Subtotal', 150],
        [],
        ['', '', '', '', '', '', '', 'TOTAL', 650],
    ]);
});
