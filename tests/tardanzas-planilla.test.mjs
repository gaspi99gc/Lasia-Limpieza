import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    minutosDePlanilla, parseFechaPlanilla, leerFilasTardes, nombresRepetidos, clasificarContraBase,
    asignarLegajos, enDiasDeLicencia, conFechaReal,
} from '../src/lib/tardanzas-planilla.js';

test('minutosDePlanilla: el 0,25 de siempre y también 0:15', () => {
    assert.equal(minutosDePlanilla(0.25), 15);
    assert.equal(minutosDePlanilla('0.5'), 30);
    assert.equal(minutosDePlanilla('0,75'), 45);
    assert.equal(minutosDePlanilla('1'), 60);
    assert.equal(minutosDePlanilla('0:15'), 15);
    assert.equal(minutosDePlanilla('1:30'), 90);
    for (const v of ['7.5', '22,5', '0.3', '', null, 'tarde', '5:00']) assert.equal(minutosDePlanilla(v), null);
});

test('parseFechaPlanilla', () => {
    assert.equal(parseFechaPlanilla('46351', 2026), '2026-11-25');
    assert.equal(parseFechaPlanilla(46352, 2026), '2026-11-26');
    assert.equal(parseFechaPlanilla('3-Dec', 2026), '2026-12-03');
    assert.equal(parseFechaPlanilla('2026-12-01', 2026), '2026-12-01');
    assert.equal(parseFechaPlanilla('', 2026), null);
});

test('leerFilasTardes: desde el 26/11 hasta hoy, raros aparte, repetidas una vez', () => {
    const r = leerFilasTardes([
        ['46351', 'PÉREZ JUAN', '0.25'],
        ['46352', 'PÉREZ JUAN', '0.25'],
        ['46352', 'EXTRA PÉREZ JUAN', '0.5'],
        ['46353', 'GÓMEZ ANA', '22.5'],
        ['46353', 'ARIAS LUZ', '0:30'],
        ['46400', 'ARIAS LUZ', '0.25'],
        ['', 'SIN FECHA', '0.25'],
    ], { anio: 2026, hoy: '2026-12-14' });
    assert.deepEqual(r.registros, [
        { fecha: '2026-11-26', nombre: 'PÉREZ JUAN', minutos: 15 },
        { fecha: '2026-11-27', nombre: 'ARIAS LUZ', minutos: 30 },
    ]);
    assert.equal(r.anteriores, 1);
    assert.equal(r.futuras, 1);
    assert.equal(r.repetidas, 1);
    assert.deepEqual(r.paraRevisar, [
        { fecha: '2026-11-27', nombre: 'GÓMEZ ANA', valor: '22.5' },
        { fecha: null, fechaTexto: '', nombre: 'SIN FECHA', valor: '0.25' },
    ]);
});

test('nombresRepetidos: dos activos con el mismo nombre no se adivinan', () => {
    const s = nombresRepetidos([
        { apellido: 'MOLINA', nombre: 'LUIS', estado_empleado: 'Activo' },
        { apellido: 'MOLINA', nombre: 'LUIS', estado_empleado: 'Activo' },
        { apellido: 'GÓMEZ', nombre: 'ANA', estado_empleado: 'Activo' },
        { apellido: 'GÓMEZ', nombre: 'ANA', estado_empleado: 'Baja' },
    ]);
    assert.equal(s.has('MOLINA LUIS'), true);
    assert.equal(s.has('LUIS MOLINA'), true);
    assert.equal(s.has('GOMEZ ANA'), false);
});

test('clasificarContraBase: la de la app gana y las anuladas no vuelven', () => {
    const regs = [1, 2, 3, 4].map(id => ({ fecha: '2026-12-01', employee_id: id, minutos: 15 }));
    const r = clasificarContraBase(regs, [
        { fecha: '2026-12-01', employee_id: 1, origen: 'app', anulada_at: null },
        { fecha: '2026-12-01', employee_id: 2, origen: 'planilla', anulada_at: null },
        { fecha: '2026-12-01', employee_id: 3, origen: 'app', anulada_at: '2026-12-02T10:00:00Z' },
    ]);
    assert.deepEqual(r.nuevas.map(x => x.employee_id), [4]);
    assert.deepEqual([r.yaApp, r.yaImportadas, r.anuladas], [1, 1, 1]);
});

test('leerFilasTardes: con nombre pero fecha ilegible va para revisar; la fila sin nada más, no', () => {
    const r = leerFilasTardes([
        ['01/12/2026', 'PEREZ JUAN', '0.25'],
        ['', 'GOMEZ ANA', '0.5'],
        ['', 'SOLO NOMBRE', ''],
        ['', '', ''],
    ], { anio: 2026, hoy: '2026-12-15' });
    assert.deepEqual(r.paraRevisar, [
        { fecha: null, fechaTexto: '01/12/2026', nombre: 'PEREZ JUAN', valor: '0.25' },
        { fecha: null, fechaTexto: '', nombre: 'GOMEZ ANA', valor: '0.5' },
    ]);
    assert.equal(r.registros.length, 0);
});

test('asignarLegajos: nombre repetido, sin legajo, de baja ese día y mismo día dos veces', () => {
    const employees = [
        { id: 1, apellido: 'PEREZ', nombre: 'JUAN', estado_empleado: 'Activo', fecha_baja: null },
        { id: 2, apellido: 'GOMEZ', nombre: 'ANA', estado_empleado: 'Activo', fecha_baja: null },
        { id: 3, apellido: 'GOMEZ', nombre: 'ANA', estado_empleado: 'Activo', fecha_baja: null },
        { id: 4, apellido: 'LOPEZ', nombre: 'RAUL', estado_empleado: 'Baja', fecha_baja: '2026-11-30' },
    ];
    const r = asignarLegajos([
        { fecha: '2026-12-01', nombre: 'PEREZ JUAN', minutos: 15 },
        { fecha: '2026-12-01', nombre: 'JUAN PEREZ', minutos: 30 },
        { fecha: '2026-12-02', nombre: 'GOMEZ ANA', minutos: 15 },
        { fecha: '2026-12-02', nombre: 'NADIE EXISTE', minutos: 45 },
        { fecha: '2026-12-01', nombre: 'LOPEZ RAUL', minutos: 30 },
        { fecha: '2026-11-30', nombre: 'LOPEZ RAUL', minutos: 15 },
    ], employees);
    assert.deepEqual(r.asignados.map(x => [x.fecha, x.employee_id, x.minutos]), [['2026-12-01', 1, 15], ['2026-11-30', 4, 15]]);
    assert.equal(r.repetidas, 1);
    assert.deepEqual(r.nombreRepetido, [{ fecha: '2026-12-02', nombre: 'GOMEZ ANA', minutos: 15 }]);
    assert.deepEqual(r.sinLegajo, [{ fecha: '2026-12-02', nombre: 'NADIE EXISTE', minutos: 45 }]);
    assert.deepEqual(r.deBaja, [{ fecha: '2026-12-01', nombre: 'LOPEZ RAUL', minutos: 30, fecha_baja: '2026-11-30' }]);
});

test('enDiasDeLicencia: las filas que caen en una licencia, con el tipo', () => {
    const lic = new Map([[1, [{ tipo: 'enfermedad', desde: '2026-12-01', hasta: '2026-12-03' }]]]);
    const r = enDiasDeLicencia([
        { fecha: '2026-12-02', employee_id: 1, nombre: 'PEREZ JUAN', minutos: 15 },
        { fecha: '2026-12-04', employee_id: 1, nombre: 'PEREZ JUAN', minutos: 15 },
        { fecha: '2026-12-02', employee_id: 2, nombre: 'GOMEZ ANA', minutos: 30 },
    ], lic);
    assert.deepEqual(r, [{ fecha: '2026-12-02', employee_id: 1, nombre: 'PEREZ JUAN', minutos: 15, licencia: 'enfermedad' }]);
});

test("conFechaReal: la celda \"3-Dec\" usa el año de la fecha real, no el del archivo", () => {
    // Así viene el PRESENTISMO: formato d-mmm, el texto no tiene año.
    // 45994 = 3/12/2025 y 46359 = 3/12/2026 (serie de Excel).
    const formateadas = [
        ["3-Dec", "PÉREZ JUAN", "0.25"],
        ["3-Dec", "GÓMEZ ANA", "0.5"],
        ["3-Dec", "RUIZ LUIS", "0.25"],
    ];
    const crudas = [
        [45994, "PÉREZ JUAN", 0.25],
        [46359, "GÓMEZ ANA", 0.5],
        ["3-Dec", "RUIZ LUIS", 0.25], // escrita como texto: queda el año del archivo
    ];
    const r = leerFilasTardes(conFechaReal(formateadas, crudas), { anio: 2026, hoy: "2026-12-15" });
    assert.equal(r.anteriores, 1); // la del año pasado no entra
    assert.deepEqual(r.registros, [
        { fecha: "2026-12-03", nombre: "GÓMEZ ANA", minutos: 30 },
        { fecha: "2026-12-03", nombre: "RUIZ LUIS", minutos: 15 },
    ]);
    assert.deepEqual(formateadas[0], ["3-Dec", "PÉREZ JUAN", "0.25"]); // no toca lo que recibe
});
