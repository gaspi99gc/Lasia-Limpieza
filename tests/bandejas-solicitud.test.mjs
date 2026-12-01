import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    limpiarBandeja, bandejaDe, armarBandejas, puedeMarcarNota, dePestana, pestanaDe, notaNuevaPara,
} from '../src/lib/bandejas-solicitud.js';

// Nombres de mentira: los de verdad viven en la base (el repo es público).
const FILAS = [
    { clave: 'principal', nombre: 'Equipo A', miembros: ['u-a'] },
    { clave: 'segunda', nombre: 'Equipo B', miembros: ['u-b', 'u-admin'] },
];
const ids = (rs) => rs.map(r => r.id);

test('limpiarBandeja: solo segunda o principal', () => {
    assert.equal(limpiarBandeja('segunda'), 'segunda');
    assert.equal(limpiarBandeja('principal'), 'principal');
    assert.equal(limpiarBandeja('otra'), 'principal');
    assert.equal(limpiarBandeja(undefined), 'principal');
});

test('bandejaDe: las viejas (sin columna) son de la principal', () => {
    assert.equal(bandejaDe({}), 'principal');
    assert.equal(bandejaDe(null), 'principal');
    assert.equal(bandejaDe({ bandeja: 'segunda' }), 'segunda');
});

test('armarBandejas: nombres de la base y de qué bandeja es quien pregunta', () => {
    assert.deepEqual(armarBandejas(FILAS, 'u-admin'), {
        bandejas: [{ clave: 'principal', nombre: 'Equipo A' }, { clave: 'segunda', nombre: 'Equipo B' }],
        mia: 'segunda',
    });
    assert.equal(armarBandejas(FILAS, 'u-a').mia, 'principal');
    assert.equal(armarBandejas(FILAS, 'u-x').mia, null);
    assert.equal(armarBandejas(FILAS, null).mia, null);
});

test('armarBandejas: sin tabla o con una fila de menos usa los nombres de respaldo', () => {
    assert.deepEqual(armarBandejas([], 'u-a'), {
        bandejas: [{ clave: 'principal', nombre: 'RRHH' }, { clave: 'segunda', nombre: 'Segunda bandeja' }],
        mia: null,
    });
    assert.deepEqual(armarBandejas(null, 'u-a').bandejas.map(b => b.nombre), ['RRHH', 'Segunda bandeja']);
    assert.deepEqual(armarBandejas([FILAS[1]], 'u-b'), {
        bandejas: [{ clave: 'principal', nombre: 'RRHH' }, { clave: 'segunda', nombre: 'Equipo B' }],
        mia: 'segunda',
    });
});

test('puedeMarcarNota: solo un miembro de la bandeja de esa solicitud', () => {
    assert.equal(puedeMarcarNota(FILAS, { bandeja: 'segunda' }, 'u-b'), true);
    assert.equal(puedeMarcarNota(FILAS, { bandeja: 'segunda' }, 'u-admin'), true);
    assert.equal(puedeMarcarNota(FILAS, { bandeja: 'segunda' }, 'u-a'), false);
    assert.equal(puedeMarcarNota(FILAS, {}, 'u-a'), true);
    assert.equal(puedeMarcarNota(FILAS, {}, 'u-b'), false);
    assert.equal(puedeMarcarNota(FILAS, {}, null), false);
    assert.equal(puedeMarcarNota([], {}, 'u-a'), false);
});

test('dePestana: Solicitudes y Vacaciones son de la principal; la segunda junta todo lo suyo', () => {
    const rs = [
        { id: 1 }, { id: 2, por_vacaciones: true }, { id: 3, bandeja: 'segunda' },
        { id: 4, bandeja: 'segunda', por_vacaciones: true }, { id: 5, bandeja: 'principal' },
    ];
    assert.deepEqual(ids(dePestana(rs, 'solicitudes')), [1, 5]);
    assert.deepEqual(ids(dePestana(rs, 'vacaciones')), [2]);
    assert.deepEqual(ids(dePestana(rs, 'segunda')), [3, 4]);
    assert.deepEqual(dePestana(rs, 'ingresos'), []);
});

test('pestanaDe: en qué pestaña queda una solicitud', () => {
    assert.equal(pestanaDe({}), 'solicitudes');
    assert.equal(pestanaDe({ por_vacaciones: true }), 'vacaciones');
    assert.equal(pestanaDe({ bandeja: 'segunda', por_vacaciones: true }), 'segunda');
});

test('notaNuevaPara: solo para los de la bandeja de esa solicitud', () => {
    const r = { notas: 'ojo', estado: 'pendiente' };
    assert.equal(notaNuevaPara(r, 'principal'), true);
    assert.equal(notaNuevaPara(r, 'segunda'), false);
    assert.equal(notaNuevaPara(r, null), false);
    assert.equal(notaNuevaPara({ ...r, bandeja: 'segunda' }, 'segunda'), true);
    assert.equal(notaNuevaPara({ ...r, nota_vista_at: '2026-12-01T10:00:00Z' }, 'principal'), false);
});
