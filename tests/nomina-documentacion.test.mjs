import test from 'node:test';
import assert from 'node:assert/strict';
import { estaDeBaja, dniDeCelda, snapshotNomina, resumenNomina, nombreArchivoNomina, llevaNumeroFao, limpiarNumeroFao } from '../src/lib/nomina-documentacion.js';

test('estaDeBaja', () => {
    assert.equal(estaDeBaja({ estado_empleado: 'Activo', fecha_baja: null }), false);
    assert.equal(estaDeBaja({ estado_empleado: 'Baja', fecha_baja: null }), true);
    assert.equal(estaDeBaja({ estado_empleado: 'Activo', fecha_baja: '2026-11-20' }), true);
});

test('dniDeCelda: DNI, CUIL en la columna DNI, basura', () => {
    assert.equal(dniDeCelda(21307696), '21307696');
    assert.equal(dniDeCelda('27411643609'), '41164360');   // CUIL de DUARTE KAREN
    assert.equal(dniDeCelda('20-26887835-2'), '26887835');
    assert.equal(dniDeCelda(' 5.123.456 '), '5123456');
    assert.equal(dniDeCelda(''), null);
    assert.equal(dniDeCelda('ZARA AVELLANEDA'), null);
    assert.equal(dniDeCelda(123), null);
});

test('snapshotNomina ordena y deja solo los 4 campos', () => {
    const s = snapshotNomina([
        { employee_id: 2, apellido: 'PEREZ', nombre: 'JUAN', dni: '1', enviado_at: null, extra: 1 },
        { employee_id: 1, apellido: 'GOMEZ', nombre: 'ANA', dni: '2' },
    ]);
    assert.deepEqual(s, [
        { employee_id: 1, apellido: 'GOMEZ', nombre: 'ANA', dni: '2' },
        { employee_id: 2, apellido: 'PEREZ', nombre: 'JUAN', dni: '1' },
    ]);
});

test('resumenNomina cuenta total y pendientes por documentación', () => {
    assert.deepEqual(resumenNomina([
        { vencimiento_id: 6, enviado_at: '2026-11-25T10:00:00Z' },
        { vencimiento_id: 6, enviado_at: null },
        { vencimiento_id: 7, enviado_at: null },
    ]), { 6: { total: 2, pendientes: 1 }, 7: { total: 1, pendientes: 1 } });
});

test('nombreArchivoNomina limpia caracteres que Windows no acepta', () => {
    assert.equal(nombreArchivoNomina('FAO ZARA TOM', '2026-12-04'), 'Nomina FAO ZARA TOM 2026-12.xlsx');
    assert.equal(
        nombreArchivoNomina('DOCU POSIBLES REEMPLAZOS WE WORK BUTTY / CORRIENTES', '2026-11-28'),
        'Nomina DOCU POSIBLES REEMPLAZOS WE WORK BUTTY - CORRIENTES 2026-11.xlsx'
    );
});

// Número de FAO (2026-12-04): la autorización del cliente para que entren los
// operarios. Solo en las FAO (hoy las cuatro de Zara); las demás, como están.
test('llevaNumeroFao: solo las documentaciones que son una FAO', () => {
    assert.equal(llevaNumeroFao('FAO ZARA UNI'), true);
    assert.equal(llevaNumeroFao('  fao zara tom'), true);
    assert.equal(llevaNumeroFao('Documentacion WeWork Butty'), false);
    assert.equal(llevaNumeroFao('DOCU PAOLINI'), false);
    assert.equal(llevaNumeroFao('FAOTEX'), false);
    assert.equal(llevaNumeroFao(null), false);
});

test('limpiarNumeroFao: sin espacios de más, vacío borra, con tope', () => {
    assert.deepEqual(limpiarNumeroFao('  123 456 '), { numero: '123 456' });
    assert.deepEqual(limpiarNumeroFao('FAO-2026/0042'), { numero: 'FAO-2026/0042' });
    assert.deepEqual(limpiarNumeroFao(98765), { numero: '98765' });
    assert.deepEqual(limpiarNumeroFao('   '), { numero: null });
    assert.deepEqual(limpiarNumeroFao(null), { numero: null });
    assert.equal(limpiarNumeroFao('9'.repeat(41)).error, 'El número de FAO es muy largo.');
    assert.deepEqual(limpiarNumeroFao('9'.repeat(40)), { numero: '9'.repeat(40) });
});
