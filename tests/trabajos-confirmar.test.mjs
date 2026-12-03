import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarConfirmacion } from '../src/lib/trabajos.js';

const base = { fecha: '2026-12-30', estado: 'coordinado', hora_inicio: '13:00:00', hora_fin: '17:00:00', operarios_necesarios: 2, operarios: [5, 9] };
const hoy = '2027-01-02';

test('"Sí, salió así": confirma sin cambios', () => {
    assert.deepEqual(validarConfirmacion({ trabajo: base, hoy }), { cambios: {}, operarios: [5, 9] });
});

test('el mismo día del trabajo ya se puede confirmar', () => {
    assert.deepEqual(validarConfirmacion({ trabajo: { ...base, fecha: hoy }, hoy }), { cambios: {}, operarios: [5, 9] });
});

test('trabajo viejo sin hora de fin: pide la hora', () => {
    assert.equal(validarConfirmacion({ trabajo: { ...base, hora_fin: null }, hoy }).error, 'Poné a qué hora terminó.');
    assert.deepEqual(validarConfirmacion({ trabajo: { ...base, hora_fin: null }, hoy, hora_fin: '18:00' }).cambios, { hora_fin: '18:00' });
});

test('antes de la fecha no se confirma', () => {
    assert.equal(validarConfirmacion({ trabajo: { ...base, fecha: '2027-01-03' }, hoy }).error, 'Todavía no llegó el día del trabajo.');
});

test('nunca coordinado: hay que elegir quiénes fueron', () => {
    const t = { ...base, estado: 'pendiente', operarios: [] };
    assert.equal(validarConfirmacion({ trabajo: t, hoy }).error, 'Elegí quiénes fueron.');
    assert.deepEqual(validarConfirmacion({ trabajo: t, hoy, operarios: [3] }).operarios, [3]);
    assert.equal(validarConfirmacion({ trabajo: base, hoy, operarios: [] }).error, 'Elegí quiénes fueron.');
});

test('fueron más de los que hacían falta: sube operarios_necesarios', () => {
    const r = validarConfirmacion({ trabajo: base, hoy, operarios: [5, 9, 11] });
    assert.deepEqual(r, { cambios: { operarios_necesarios: 3 }, operarios: [5, 9, 11] });
});

test('corregir: solo cuenta lo que de verdad cambia, operarios sin repetir', () => {
    assert.deepEqual(
        validarConfirmacion({ trabajo: base, hoy, hora_inicio: '13:00', hora_fin: '18:30', operarios: [9, 5, 9] }),
        { cambios: { hora_fin: '18:30' }, operarios: [9, 5] });
});

test('hora con formato inválido, operario inválido, tope y cancelados', () => {
    assert.equal(validarConfirmacion({ trabajo: base, hoy, hora_fin: '25:00' }).error, 'Hora inválida.');
    assert.equal(validarConfirmacion({ trabajo: base, hoy, hora_inicio: '' }).error, 'Hora inválida.');
    assert.equal(validarConfirmacion({ trabajo: base, hoy, operarios: [5, 'x'] }).error, 'Operario inválido.');
    const muchos = Array.from({ length: 51 }, (_, i) => i + 1);
    assert.equal(validarConfirmacion({ trabajo: base, hoy, operarios: muchos }).error, 'No pueden ser más de 50 operarios.');
    assert.equal(validarConfirmacion({ trabajo: { ...base, estado: 'cancelado' }, hoy }).error, 'El trabajo está cancelado.');
});

test('uno ya confirmado se puede corregir', () => {
    const r = validarConfirmacion({ trabajo: { ...base, estado: 'hecho' }, hoy, hora_inicio: '12:00' });
    assert.deepEqual(r, { cambios: { hora_inicio: '12:00' }, operarios: [5, 9] });
});

test('los de antes de diciembre no se confirman', () => {
    assert.equal(validarConfirmacion({ trabajo: { ...base, fecha: '2026-11-19' }, hoy }).error,
        'Los trabajos de antes de diciembre no se confirman.');
});
