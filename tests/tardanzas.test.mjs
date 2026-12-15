import { test } from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import { periodoDe, rangoPeriodo, etiquetaPeriodo, moverMes } from '../src/lib/periodo-liquidacion.js';
import {
    INICIO_TARDANZAS, PRIMER_PERIODO, BLOQUES_RAPIDOS, BLOQUES_OTRO, fmtTiempo, minutosValidos,
    validarTardanza, resumenPorPersona, resumenAsistencia, armarLibroTardanzas, nombresDuplicados,
} from '../src/lib/tardanzas.js';

const t = (id, employee_id, nombre, fecha, minutos, extra = {}) => ({
    id, employee_id, nombre, legajo: employee_id * 10, cuil: `20-${employee_id}-3`, fecha, minutos, origen: 'app', nota: null, ...extra,
});

test('período 26 al 25', () => {
    assert.equal(periodoDe('2026-12-25'), '2026-12');
    assert.equal(periodoDe('2026-12-26'), '2027-01');
    assert.equal(periodoDe(INICIO_TARDANZAS), PRIMER_PERIODO);
    assert.deepEqual(rangoPeriodo('2027-01'), { desde: '2026-12-26', hasta: '2027-01-25' });
    assert.equal(etiquetaPeriodo('2026-12'), '26/11 al 25/12');
    assert.equal(moverMes('2026-12', 1), '2027-01');
});

test('fmtTiempo: siempre como reloj, nunca decimales', () => {
    assert.equal(fmtTiempo(15), '0:15');
    assert.equal(fmtTiempo(60), '1:00');
    assert.equal(fmtTiempo(90), '1:30');
    assert.equal(fmtTiempo(3150), '52:30');
    assert.equal(fmtTiempo(0), '0:00');
    assert.equal(fmtTiempo(null), '0:00');
});

test('bloques y minutosValidos', () => {
    assert.deepEqual(BLOQUES_RAPIDOS, [15, 30, 45, 60]);
    assert.equal(BLOQUES_OTRO.length, 12);
    assert.equal(BLOQUES_OTRO[0], 75);
    assert.equal(BLOQUES_OTRO.at(-1), 240);
    for (const m of [15, 45, 240]) assert.equal(minutosValidos(m), true);
    for (const m of [0, 10, 255, 22.5, '15', null]) assert.equal(minutosValidos(m), false);
});

test('validarTardanza', () => {
    const hoy = '2026-12-14';
    assert.equal(validarTardanza({ fecha: '2026-12-14', minutos: 15 }, hoy), null);
    assert.equal(validarTardanza({ fecha: '2026-11-26', minutos: 240 }, hoy), null);
    assert.equal(validarTardanza({ fecha: '2026-11-25', minutos: 15 }, hoy), 'Las tardanzas se cargan desde el 26/11/2026.');
    assert.equal(validarTardanza({ fecha: '2026-12-15', minutos: 15 }, hoy), 'No se puede cargar una tardanza a futuro.');
    assert.equal(validarTardanza({ fecha: '14/12/2026', minutos: 15 }, hoy), 'Fecha inválida.');
    assert.equal(validarTardanza({ fecha: '2026-12-14', minutos: 20 }, hoy), 'El tiempo va de a 15 minutos, hasta 4 horas.');
});

test('resumenPorPersona: más veces primero, después más tiempo, después nombre', () => {
    const r = resumenPorPersona([
        t(1, 1, 'PÉREZ JUAN', '2026-12-02', 15), t(2, 2, 'GÓMEZ ANA', '2026-12-01', 60),
        t(3, 1, 'PÉREZ JUAN', '2026-11-30', 30), t(4, 3, 'ARIAS LUZ', '2026-12-03', 30),
        t(5, 3, 'ARIAS LUZ', '2026-12-04', 15),
    ]);
    assert.deepEqual(r.map(p => [p.nombre, p.veces, p.minutos]), [
        ['ARIAS LUZ', 2, 45], ['PÉREZ JUAN', 2, 45], ['GÓMEZ ANA', 1, 60],
    ]);
    assert.deepEqual(r[1].dias.map(d => d.fecha), ['2026-11-30', '2026-12-02']);
});

test('resumenAsistencia: faltas por día, las de licencia aparte', () => {
    const r = resumenAsistencia(
        [
            { fecha: '2026-12-01', horas: 4, licencia: null }, { fecha: '2026-12-01', horas: 4, licencia: null },
            { fecha: '2026-12-03', horas: 8, licencia: null }, { fecha: '2026-12-05', horas: 8, licencia: { tipo: 'art' } },
        ],
        [{ minutos: 15 }, { minutos: 30 }],
    );
    assert.deepEqual(r, { faltasDias: 2, faltasHoras: 16, licenciaDias: 1, tardanzas: 2, tardanzasMinutos: 45 });
});

test('armarLibroTardanzas: dos hojas y el tiempo como hora de Excel', () => {
    const resumen = resumenPorPersona([
        t(1, 1, 'PÉREZ JUAN', '2026-12-02', 15), t(3, 1, 'PÉREZ JUAN', '2026-11-30', 30, { origen: 'planilla', nota: 'colectivo' }),
    ]);
    const wb = armarLibroTardanzas(XLSX, resumen);
    const leido = XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellNF: true });
    assert.deepEqual(leido.SheetNames, ['Resumen', 'Detalle']);
    const res = XLSX.utils.sheet_to_json(leido.Sheets.Resumen, { header: 1, raw: false, defval: '' });
    assert.deepEqual(res[0], ['Persona', 'Legajo', 'CUIL', 'Veces', 'Tiempo total']);
    assert.deepEqual(res[1], ['PÉREZ JUAN', '10', '20-1-3', '2', '0:45']);
    const det = XLSX.utils.sheet_to_json(leido.Sheets.Detalle, { header: 1, raw: false, defval: '' });
    assert.deepEqual(det[0], ['Fecha', 'Persona', 'Legajo', 'Tiempo', 'Origen', 'Nota']);
    assert.deepEqual(det[1], ['30/11/2026', 'PÉREZ JUAN', '10', '0:30', 'Planilla', 'colectivo']);
    assert.deepEqual(det[2], ['02/12/2026', 'PÉREZ JUAN', '10', '0:15', 'App', '']);
});

test('nombresDuplicados: los nombres que comparten dos o más personas', () => {
    const r = nombresDuplicados([{ nombre: 'GOMEZ ANA' }, { nombre: 'PEREZ JUAN' }, { nombre: 'GOMEZ ANA' }]);
    assert.deepEqual([...r], ['GOMEZ ANA']);
});
