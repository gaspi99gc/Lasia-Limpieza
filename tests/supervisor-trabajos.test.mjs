import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esTrabajoDelSupervisor, apodosDe } from '../src/lib/supervisores-servicio.js';

const porServicio = new Map([[10, [{ id: 1 }]], [20, [{ id: 1 }, { id: 2 }]], [30, [{ id: 3 }]]]);

test('lo ve si es del servicio según el operativo, también compartido', () => {
    assert.equal(esTrabajoDelSupervisor({ service_id: 10, supervisor_id: null }, 1, porServicio), true);
    assert.equal(esTrabajoDelSupervisor({ service_id: 20, supervisor_id: null }, 2, porServicio), true);
});

test('lo ve si se lo asignaron a mano, aunque el servicio sea de otro', () => {
    assert.equal(esTrabajoDelSupervisor({ service_id: 30, supervisor_id: 1 }, 1, porServicio), true);
});

test('no ve los de otros', () => {
    assert.equal(esTrabajoDelSupervisor({ service_id: 30, supervisor_id: null }, 1, porServicio), false);
    assert.equal(esTrabajoDelSupervisor({ service_id: 99, supervisor_id: 3 }, 1, porServicio), false);
});

test('sin operativo (mapa vacío): solo lo asignado a mano', () => {
    assert.equal(esTrabajoDelSupervisor({ service_id: 10, supervisor_id: null }, 1, new Map()), false);
    assert.equal(esTrabajoDelSupervisor({ service_id: 10, supervisor_id: 1 }, 1, new Map()), true);
});

test('ids como texto o número dan lo mismo; sin supervisor no ve nada', () => {
    assert.equal(esTrabajoDelSupervisor({ service_id: 30, supervisor_id: '1' }, 1, porServicio), true);
    assert.equal(esTrabajoDelSupervisor({ service_id: 10, supervisor_id: null }, '1', porServicio), true);
    assert.equal(esTrabajoDelSupervisor({ service_id: 10, supervisor_id: null }, null, porServicio), false);
});

test('apodos del operativo: "y", guion y paréntesis separan supervisores', () => {
    assert.deepEqual(apodosDe('ANTONIO y ROIMAN'), ['ANTONIO', 'ROIMAN']);
    assert.deepEqual(apodosDe('CLARA Y NOE - ANTONIO'), ['CLARA', 'NOE', 'ANTONIO']);
    assert.deepEqual(apodosDe('LUCAS Y CLARA ( ANTONIO )'), ['LUCAS', 'CLARA', 'ANTONIO']);
    assert.deepEqual(apodosDe('NOELIA'), ['NOELIA']);
    assert.deepEqual(apodosDe(null), []);
});
