import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limpiarCliente, limpiarIds, partesConMails, lineasDeMails, buscarClientes } from '../src/lib/clientes.js';

test('limpiarCliente: recorta, lo vacío queda null y no deja pasar campos de más', () => {
    const r = limpiarCliente({ nombre: '  Cliente A ', contacto: '  ', mails: ' a@b.com ', cuit: '', otro: 'x' });
    assert.deepEqual(r, {
        datos: { nombre: 'Cliente A', contacto: null, contacto_2: null, mails: 'a@b.com', direccion: null, cuit: null },
    });
});

test('limpiarCliente: sin nombre da error', () => {
    assert.ok(limpiarCliente({ nombre: '   ', mails: 'a@b.com' }).error);
    assert.ok(limpiarCliente(null).error);
});

test('limpiarIds: enteros positivos, sin repetir', () => {
    assert.deepEqual(limpiarIds([3, '3', 5, 0, -1, 'x', null, 2.5, 7]), [3, 5, 7]);
    assert.deepEqual(limpiarIds('no'), []);
});

test('partesConMails: el texto queda entero y los mails se separan para el link', () => {
    assert.deepEqual(partesConMails('tere: A@B.com ; c@d.com.ar (retenciones)'), [
        { texto: 'tere: ' },
        { mail: 'A@B.com' },
        { texto: ' ; ' },
        { mail: 'c@d.com.ar' },
        { texto: ' (retenciones)' },
    ]);
    assert.deepEqual(partesConMails('sin mail'), [{ texto: 'sin mail' }]);
    assert.deepEqual(partesConMails(null), []);
});

test("partesConMails: la comilla que queda pegada al copiar del Excel no entra en el mail", () => {
    assert.deepEqual(partesConMails("x@y.com'"), [{ mail: 'x@y.com' }, { texto: "'" }]);
});

test('lineasDeMails: un mail por renglón, con lo que tiene escrito al lado', () => {
    assert.deepEqual(lineasDeMails('Paula@amc.com (produccion ); valeria@amc.com;\nmelina@amc.com'), [
        [{ mail: 'Paula@amc.com' }, { texto: ' (produccion )' }],
        [{ mail: 'valeria@amc.com' }],
        [{ mail: 'melina@amc.com' }],
    ]);
});

test('lineasDeMails: dos mails pegados también se separan, y la basura del Excel se va', () => {
    assert.deepEqual(lineasDeMails("tere: a@b.com / c@d.com  ,  YTERAN@BAIC.COM.AR'"), [
        [{ texto: 'tere: ' }, { mail: 'a@b.com' }],
        [{ mail: 'c@d.com' }],
        [{ mail: 'YTERAN@BAIC.COM.AR' }],
    ]);
    assert.deepEqual(lineasDeMails('facturacion por mail'), [[{ texto: 'facturacion por mail' }]]);
    assert.deepEqual(lineasDeMails(' ; '), []);
    assert.deepEqual(lineasDeMails(null), []);
});

test('buscarClientes: sin acentos, por cualquier campo y por el nombre del servicio', () => {
    const clientes = [
        { id: 1, nombre: 'Panadería Sur', contacto: 'Ana 11 5555', mails: 'pagos@sur.com', cuit: '30-1', servicios: [{ name: 'SUR CENTRO' }] },
        { id: 2, nombre: 'Taller Norte', contacto: null, mails: null, cuit: '30-2', servicios: [{ name: 'NORTE DEPOSITO' }] },
    ];
    assert.deepEqual(buscarClientes(clientes, 'panaderia').map(c => c.id), [1]);
    assert.deepEqual(buscarClientes(clientes, 'deposito').map(c => c.id), [2]);
    assert.deepEqual(buscarClientes(clientes, 'pagos@').map(c => c.id), [1]);
    assert.deepEqual(buscarClientes(clientes, '30-2').map(c => c.id), [2]);
    assert.deepEqual(buscarClientes(clientes, '  ').map(c => c.id), [1, 2]);
});
