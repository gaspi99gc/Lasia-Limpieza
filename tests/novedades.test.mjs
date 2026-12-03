import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mesAnterior, mesPorDefecto, rangoMes, armarNovedades, filasExcel } from '../src/lib/novedades.js';

test('mesAnterior y rangoMes', () => {
    assert.equal(mesAnterior('2026-12-02'), '2026-11');
    assert.equal(mesAnterior('2027-01-15'), '2026-12');
    assert.deepEqual(rangoMes('2026-11'), { desde: '2026-11-01', hasta: '2026-11-30' });
    assert.deepEqual(rangoMes('2028-02'), { desde: '2028-02-01', hasta: '2028-02-29' });
    assert.equal(rangoMes('2026-13'), null);
    assert.equal(rangoMes('noviembre'), null);
    assert.equal(rangoMes(null), null);
});

const t = (o) => ({
    titulo: 'Evento', hora_inicio: '13:00:00', hora_fin: '17:00:00', operarios_necesarios: 2,
    confirmado_por: null, confirmado_at: null, operarios: ['Ana', 'Pedro'], ...o,
});

test('armarNovedades: confirmados por servicio, sin confirmar aparte y sin sumar', () => {
    const n = armarNovedades([
        t({ id: 1, fecha: '2026-12-19', estado: 'hecho', service_id: 7, servicio_nombre: 'CASAS DE CATAMARCA' }),
        t({ id: 2, fecha: '2026-12-30', estado: 'hecho', hora_inicio: '22:00', hora_fin: '02:00', service_id: 3, servicio_nombre: 'ALFA', operarios: ['Ana'] }),
        t({ id: 3, fecha: '2026-12-28', estado: 'pendiente', service_id: 7, servicio_nombre: 'CASAS DE CATAMARCA', operarios: [] }),
        t({ id: 4, fecha: '2026-12-20', estado: 'cancelado', service_id: 7, servicio_nombre: 'CASAS DE CATAMARCA' }),
    ], '2027-01-02');
    assert.equal(n.totalMinutos, 480 + 240);
    assert.deepEqual(n.servicios.map((s) => [s.nombre, s.minutos]), [['ALFA', 240], ['CASAS DE CATAMARCA', 480]]);
    assert.deepEqual(n.sinConfirmar.map((f) => [f.id, f.cantidad, f.minutosTotales]), [[3, 2, 480]]);
});

test('armarNovedades: lo de hoy o después sin confirmar no aparece', () => {
    const n = armarNovedades([t({ id: 5, fecha: '2027-01-02', estado: 'coordinado', service_id: 1, servicio_nombre: 'X' })], '2027-01-02');
    assert.equal(n.sinConfirmar.length, 0);
    assert.equal(n.servicios.length, 0);
});

test('armarNovedades: sin confirmar viejo sin hora de fin, y orden por fecha dentro del servicio', () => {
    const n = armarNovedades([
        t({ id: 8, fecha: '2026-12-20', estado: 'hecho', service_id: 7, servicio_nombre: 'C' }),
        t({ id: 9, fecha: '2026-12-03', estado: 'hecho', service_id: 7, servicio_nombre: 'C' }),
        t({ id: 10, fecha: '2026-12-10', estado: 'coordinado', hora_fin: null, service_id: 7, servicio_nombre: 'C', operarios: ['Ana'] }),
    ], '2027-01-02');
    assert.deepEqual(n.servicios[0].trabajos.map((f) => f.id), [9, 8]);
    assert.equal(n.sinConfirmar[0].minutosTotales, null);
    assert.equal(n.sinConfirmar[0].horario, '13 a ? h');
});

test('filasExcel: columnas y horas en decimal', () => {
    const n = armarNovedades([t({
        id: 1, fecha: '2026-12-19', estado: 'hecho', hora_fin: '17:30:00', service_id: 7, servicio_nombre: 'C',
        confirmado_por: 'Silvina Díaz', confirmado_at: '2027-01-02T13:00:00Z',
    })], '2027-01-02');
    assert.deepEqual(filasExcel(n)[0], {
        Servicio: 'C', Fecha: '19/12/2026', Trabajo: 'Evento', Desde: '13:00', Hasta: '17:30', Operarios: 2, Nombres: 'Ana, Pedro',
        'Horas por operario': 4.5, 'Horas totales': 9, Estado: 'Confirmado', 'Confirmado por': 'Silvina Díaz', 'Confirmado el': '02/01/2027',
    });
});

test('filasExcel: los sin confirmar van al final, con su estado', () => {
    const n = armarNovedades([
        t({ id: 3, fecha: '2026-12-28', estado: 'pendiente', service_id: 7, servicio_nombre: 'C', operarios: [] }),
        t({ id: 1, fecha: '2026-12-19', estado: 'hecho', service_id: 7, servicio_nombre: 'C' }),
    ], '2027-01-02');
    const filas = filasExcel(n);
    assert.deepEqual(filas.map((f) => [f.Fecha, f.Estado, f.Operarios, f['Horas totales']]),
        [['19/12/2026', 'Confirmado', 2, 8], ['28/12/2026', 'Sin confirmar', 2, 8]]);
    assert.equal(filas[1]['Confirmado por'], '');
});

test('confirmado a las 22 h de Argentina cuenta como ese día, no el siguiente', () => {
    const n = armarNovedades([t({
        id: 1, fecha: '2026-12-30', estado: 'hecho', service_id: 7, servicio_nombre: 'C',
        confirmado_por: 'X', confirmado_at: '2026-12-31T01:00:00Z',
    })], '2027-01-02');
    assert.equal(filasExcel(n)[0]['Confirmado el'], '30/12/2026');
});

test('un "hecho" viejo sin hora de fin va a sin confirmar y no suma (trabajo 15, WEWORK CORRIENTES)', () => {
    const n = armarNovedades([
        t({ id: 15, fecha: '2026-12-16', estado: 'hecho', hora_fin: null, service_id: 4, servicio_nombre: 'WEWORK CORRIENTES', operarios: ['Ana'] }),
        t({ id: 1, fecha: '2026-12-19', estado: 'hecho', service_id: 7, servicio_nombre: 'C' }),
    ], '2027-01-02');
    assert.equal(n.totalMinutos, 480);
    assert.deepEqual(n.servicios.map((s) => s.nombre), ['C']);
    assert.deepEqual(n.sinConfirmar.map((f) => [f.id, f.confirmado]), [[15, false]]);
    assert.equal(filasExcel(n)[1].Estado, 'Sin confirmar');
});

test('mesPorDefecto: el mes anterior, pero nunca antes de diciembre de 2026', () => {
    assert.equal(mesPorDefecto('2026-12-03'), '2026-12');
    assert.equal(mesPorDefecto('2027-01-05'), '2026-12');
    assert.equal(mesPorDefecto('2027-03-01'), '2027-02');
});

test('armarNovedades: lo de antes de diciembre no aparece (octubre y noviembre quedaron como estaban)', () => {
    const n = armarNovedades([
        t({ id: 15, fecha: '2026-11-16', estado: 'hecho', hora_fin: null, service_id: 4, servicio_nombre: 'WEWORK CORRIENTES' }),
        t({ id: 18, fecha: '2026-11-19', estado: 'coordinado', service_id: 7, servicio_nombre: 'C' }),
        t({ id: 30, fecha: '2026-11-30', estado: 'hecho', service_id: 7, servicio_nombre: 'C' }),
        t({ id: 20, fecha: '2026-12-01', estado: 'coordinado', hora_fin: null, service_id: 7, servicio_nombre: 'C' }),
    ], '2026-12-03');
    assert.equal(n.totalMinutos, 0);
    assert.equal(n.servicios.length, 0);
    assert.deepEqual(n.sinConfirmar.map((f) => f.id), [20]);
});
