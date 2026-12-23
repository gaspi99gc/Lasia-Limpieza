import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esFilaTotal, validarLinea, validarPlanilla } from '../src/lib/planillas-pago.js';

test('la fila de total que repite el titulo "MONTO A PAGAR" no es un operario', () => {
    // La planilla de adicionales cierra con "MONTO A PAGAR" y la suma de todo.
    assert.equal(esFilaTotal('MONTO A PAGAR '), true);
    assert.equal(esFilaTotal('Monto total'), true);
    assert.equal(esFilaTotal('IMPORTE TOTAL'), true);
});

test('las filas de total de siempre se siguen salteando', () => {
    assert.equal(esFilaTotal('TOTAL'), true);
    assert.equal(esFilaTotal('Totales'), true);
    assert.equal(esFilaTotal('SUMA'), true);
    assert.equal(esFilaTotal('  total general a pagar'), true);
});

test('un apellido que empieza igual que esas palabras sigue siendo un operario', () => {
    assert.equal(esFilaTotal('MONTOYA JUAN'), false);
    assert.equal(esFilaTotal('SUMARAN ANA'), false);
    assert.equal(esFilaTotal('TOTALINO PEDRO'), false);
    assert.equal(esFilaTotal('PEREZ JUAN'), false);
});

const PLANILLA = { tipo: 'adelanto', nombre: ' Adelantos ', fecha: '2026-12-20', lines: [{ operario: ' PEREZ JUAN ', monto: '150.5' }] };

test('una planilla completa sale limpia', () => {
    assert.deepEqual(validarPlanilla(PLANILLA), {
        planilla: { tipo: 'adelanto', nombre: 'Adelantos', fecha: '2026-12-20', lineas: [{ operario: 'PEREZ JUAN', monto: 150.5 }] },
    });
});

test('a una planilla le tienen que venir tipo, nombre y fecha válidos', () => {
    assert.match(validarPlanilla({ ...PLANILLA, tipo: 'otro' }).error, /Tipo/);
    assert.match(validarPlanilla({ ...PLANILLA, nombre: '  ' }).error, /nombre/);
    assert.match(validarPlanilla({ ...PLANILLA, fecha: '20/12/2026' }).error, /fecha/);
    assert.ok(validarPlanilla(null).error);
});

test('una planilla sin operarios no se guarda: vaciaría la que ya está', () => {
    for (const lines of [undefined, null, [], [{ operario: '', monto: 5 }]]) {
        assert.match(validarPlanilla({ ...PLANILLA, lines }).error, /operario/, JSON.stringify(lines));
    }
});

test('las líneas sin nombre o con monto inválido se saltean, como hasta ahora', () => {
    const lines = [{ operario: 'A', monto: 0 }, { operario: 'B', monto: -1 }, { operario: 'C', monto: 'x' }, { operario: ' ', monto: 3 }];
    assert.deepEqual(validarPlanilla({ ...PLANILLA, lines }).planilla.lineas, [{ operario: 'A', monto: 0 }]);
});

test('un adelanto suelto necesita operario y un monto mayor a cero', () => {
    assert.deepEqual(validarLinea({ operario: ' PEREZ ', monto: 10 }), { linea: { operario: 'PEREZ', monto: 10 } });
    for (const monto of [0, -1, 'x', null, undefined, '']) assert.ok(validarLinea({ operario: 'PEREZ', monto }).error, String(monto));
    assert.ok(validarLinea({ operario: ' ', monto: 10 }).error);
    assert.ok(validarLinea(null).error);
});
