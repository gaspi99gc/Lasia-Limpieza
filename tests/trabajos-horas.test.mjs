import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    minutosTrabajo, fmtDuracion, horasDecimal, fmtHorario, puedeConfirmar,
    textoAvisoConfirmar, CONFIRMAR_DIAS_ANTES, ESTADO_LABEL, HORA_RE,
} from '../src/lib/trabajos.js';

test('minutosTrabajo: mismo día, con segundos, y cruzando la medianoche', () => {
    assert.equal(minutosTrabajo('13:00', '17:00'), 240);
    assert.equal(minutosTrabajo('08:30:00', '13:00:00'), 270);
    assert.equal(minutosTrabajo('22:00', '02:00'), 240);
    assert.equal(minutosTrabajo('08:00', '08:00'), 1440);
    assert.equal(minutosTrabajo('08:00', null), null);
    assert.equal(minutosTrabajo(null, '08:00'), null);
});

test('fmtDuracion y horasDecimal', () => {
    assert.equal(fmtDuracion(240), '4 h');
    assert.equal(fmtDuracion(330), '5 h 30 min');
    assert.equal(fmtDuracion(45), '45 min');
    assert.equal(fmtDuracion(null), '');
    assert.equal(horasDecimal(330), 5.5);
    assert.equal(horasDecimal(20), 0.33);
    assert.equal(horasDecimal(null), null);
});

test('fmtHorario', () => {
    assert.equal(fmtHorario('13:00:00', '17:00:00'), '13 a 17 h');
    assert.equal(fmtHorario('08:30', '13:00'), '8:30 a 13 h');
    assert.equal(fmtHorario('13:00', null), '13 a ? h');
    assert.equal(fmtHorario(null, null), '');
});

test('puedeConfirmar: desde el día del trabajo, no cancelados', () => {
    const hoy = '2026-12-02';
    assert.equal(puedeConfirmar({ estado: 'coordinado', fecha: '2026-12-02' }, hoy), true);
    assert.equal(puedeConfirmar({ estado: 'pendiente', fecha: '2026-11-28' }, hoy), true);
    assert.equal(puedeConfirmar({ estado: 'hecho', fecha: '2026-11-28' }, hoy), true);
    assert.equal(puedeConfirmar({ estado: 'coordinado', fecha: '2026-12-03' }, hoy), false);
    assert.equal(puedeConfirmar({ estado: 'cancelado', fecha: '2026-11-28' }, hoy), false);
});

test('textoAvisoConfirmar', () => {
    assert.deepEqual(
        textoAvisoConfirmar({ titulo: 'Evento', servicio: 'CASAS DE CATAMARCA', hora_inicio: '13:00:00', hora_fin: '17:00:00', asignados: 2 }),
        { titulo: '¿Salió como estaba previsto? Evento', cuerpo: 'CASAS DE CATAMARCA · ayer 13 a 17 h · 2 operarios' });
    assert.equal(
        textoAvisoConfirmar({ titulo: 'Evento', servicio: 'X', hora_inicio: '08:00', hora_fin: null, asignados: 0 }).cuerpo,
        'X · ayer 8 a ? h · sin operarios anotados');
    assert.equal(
        textoAvisoConfirmar({ titulo: 'Evento', servicio: 'X', hora_inicio: '08:00', hora_fin: '12:00', asignados: 1 }).cuerpo,
        'X · ayer 8 a 12 h · 1 operario');
});

test('constantes: aviso del día siguiente, etiqueta y formato de hora', () => {
    assert.equal(CONFIRMAR_DIAS_ANTES, -1);
    assert.equal(ESTADO_LABEL.hecho, 'Confirmado');
    assert.ok(HORA_RE.test('23:59'));
    assert.ok(!HORA_RE.test('24:00'));
    assert.ok(!HORA_RE.test('8:00'));
});
