import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esFilaTotal } from '../src/lib/planillas-pago.js';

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
