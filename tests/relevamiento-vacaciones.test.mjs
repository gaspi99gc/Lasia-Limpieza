import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ESTADOS_RELEVAMIENTO, armarRelevamiento, describirPedido, hojasRelevamiento,
} from '../src/lib/relevamiento-vacaciones.js';

// Nombres de mentira: los de verdad viven en la base (el repo es público).
const fila = (id, nombre) => ({ employee_id: id, nombre, legajo: String(id), servicio: 'Servicio X', saldo: 14 });

let siguienteId = 1;
const mov = (employeeId, extra) => ({
    id: siguienteId++,
    employee_id: employeeId,
    periodo: 2026,
    tipo: 'tomado',
    cantidad: 14,
    estado: 'aprobado',
    fecha_desde: '2027-01-04',
    fecha_hasta: '2027-01-17',
    fecha_desde_opcion2: null,
    fecha_desde_original: null,
    fecha_cobro: null,
    pago_at: null,
    anulado_at: null,
    resuelto_nota: null,
    created_at: '2026-11-01T10:00:00Z',
    ...extra,
});

const estadoDe = (filas, movs, id) => armarRelevamiento(filas, movs).find(p => p.employee_id === id).estado;

test('ESTADOS_RELEVAMIENTO: las cuatro etiquetas', () => {
    assert.equal(ESTADOS_RELEVAMIENTO.pendiente.label, 'Esperando aprobación');
    assert.equal(ESTADOS_RELEVAMIENTO.aprobada.label, 'Aprobada');
    assert.equal(ESTADOS_RELEVAMIENTO.rechazada.label, 'Rechazada');
    assert.equal(ESTADOS_RELEVAMIENTO.no_pidio.label, 'No pidió todavía');
});

test('armarRelevamiento: un pendiente gana sobre lo aprobado', () => {
    const movs = [mov(1, { estado: 'aprobado' }), mov(1, { estado: 'pendiente', fecha_desde: '2027-02-01', fecha_hasta: '2027-02-14' })];
    assert.equal(estadoDe([fila(1, 'A')], movs, 1), 'pendiente');
});

test('armarRelevamiento: rechazado y después aprobado queda Aprobada, y el rechazo se lista', () => {
    const movs = [mov(1, { estado: 'rechazado', resuelto_nota: 'sin cobertura' }), mov(1, { estado: 'aprobado', fecha_desde: '2027-02-01', fecha_hasta: '2027-02-14' })];
    const [p] = armarRelevamiento([fila(1, 'A')], movs);
    assert.equal(p.estado, 'aprobada');
    assert.equal(p.pedidos.length, 2);
    assert.equal(p.pedidos.at(-1).estado, 'rechazado');
});

test('armarRelevamiento: solo rechazados queda Rechazada', () => {
    assert.equal(estadoDe([fila(1, 'A')], [mov(1, { estado: 'rechazado' })], 1), 'rechazada');
});

test('armarRelevamiento: nada, o solo un ajuste, es No pidió todavía', () => {
    const filas = [fila(1, 'A'), fila(2, 'B')];
    const movs = [mov(2, { tipo: 'ajuste', cantidad: -2, fecha_desde: null, fecha_hasta: null })];
    assert.equal(estadoDe(filas, movs, 1), 'no_pidio');
    assert.equal(estadoDe(filas, movs, 2), 'no_pidio');
    assert.equal(armarRelevamiento(filas, movs).find(p => p.employee_id === 2).pedidos.length, 0);
});

test('armarRelevamiento: lo anulado no cuenta', () => {
    const movs = [mov(1, { estado: 'pendiente', anulado_at: '2026-11-02T10:00:00Z' })];
    const [p] = armarRelevamiento([fila(1, 'A')], movs);
    assert.equal(p.estado, 'no_pidio');
    assert.equal(p.pedidos.length, 0);
});

test('armarRelevamiento: orden alfabético; tomados por fecha, después cobros, rechazados al final', () => {
    const filas = [fila(1, 'ZETA ANA'), fila(2, 'ÁLVAREZ LUIS')];
    const rech = mov(1, { estado: 'rechazado', fecha_desde: '2026-12-07', fecha_hasta: '2026-12-20' });
    const cobro = mov(1, { tipo: 'pagado', cantidad: 7, fecha_desde: null, fecha_hasta: null, fecha_cobro: '2026-12-07' });
    const feb = mov(1, { fecha_desde: '2027-02-01', fecha_hasta: '2027-02-14' });
    const ene = mov(1, {});
    const r = armarRelevamiento(filas, [rech, cobro, feb, ene]);
    assert.deepEqual(r.map(p => p.employee_id), [2, 1]);
    assert.deepEqual(r[1].pedidos.map(p => p.id), [ene.id, feb.id, cobro.id, rech.id]);
});

test('armarRelevamiento: cada pedido trae su descripción', () => {
    const [p] = armarRelevamiento([fila(1, 'A')], [mov(1, {})]);
    assert.equal(p.pedidos[0].titulo, '1° de enero');
});

test('describirPedido: quincena del calendario con sus fechas', () => {
    const d = describirPedido(mov(1, {}), []);
    assert.equal(d.titulo, '1° de enero');
    assert.ok(d.detalles.includes('04/01/2027 al 17/01/2027'));
    assert.equal(d.estado, 'aprobado');
});

test('describirPedido: fecha suelta no repite las fechas', () => {
    const d = describirPedido(mov(1, { fecha_desde: '2026-12-10', fecha_hasta: '2026-12-19', cantidad: 10 }), []);
    assert.equal(d.titulo, '10/12/2026 al 19/12/2026');
    assert.ok(!d.detalles.some(x => x.includes('10/12/2026')));
});

test('describirPedido: pendiente con 2ª opción', () => {
    const d = describirPedido(mov(1, { estado: 'pendiente', fecha_desde_opcion2: '2027-01-18' }), []);
    assert.equal(d.estado, 'pendiente');
    assert.ok(d.detalles.includes('2ª opción: 2° de enero'));
});

test('describirPedido: aprobada la 1ª opción, la 2ª ya no aparece', () => {
    const d = describirPedido(mov(1, { estado: 'aprobado', fecha_desde_opcion2: '2027-02-15' }), []);
    assert.ok(!d.detalles.some(x => x.includes('2ª opción')));
    assert.ok(!d.detalles.some(x => x.includes('febrero')));
});

test('describirPedido: aprobada en la 2ª opción o en otra fecha dice qué había pedido', () => {
    const en2 = describirPedido(mov(1, {
        fecha_desde: '2027-01-18', fecha_hasta: '2027-01-31', fecha_desde_opcion2: '2027-01-18', fecha_desde_original: '2027-01-04',
    }), []);
    assert.ok(en2.detalles.includes('salió en su 2ª opción · había pedido 1° de enero'));
    const movida = describirPedido(mov(1, {
        fecha_desde: '2027-02-01', fecha_hasta: '2027-02-14', fecha_desde_original: '2027-01-04',
    }), []);
    assert.ok(movida.detalles.includes('le dieron otra fecha · había pedido 1° de enero'));
});

test('describirPedido: cobro con quincena, en singular y plural', () => {
    const d = describirPedido(mov(1, { tipo: 'pagado', cantidad: 7, fecha_desde: null, fecha_hasta: null, fecha_cobro: '2026-12-07' }), []);
    assert.equal(d.titulo, 'Cobra 7 días');
    assert.ok(d.detalles.includes('se pagan en la quincena 1° de diciembre (07/12 al 20/12)'));
    const uno = describirPedido(mov(1, { tipo: 'pagado', cantidad: 1, fecha_desde: null, fecha_hasta: null, fecha_cobro: '2026-12-07' }), []);
    assert.equal(uno.titulo, 'Cobra 1 día');
    assert.ok(uno.detalles.includes('se paga en la quincena 1° de diciembre (07/12 al 20/12)'));
});

test('describirPedido: cobro ya pagado', () => {
    const d = describirPedido(mov(1, {
        tipo: 'pagado', cantidad: 7, fecha_desde: null, fecha_hasta: null, fecha_cobro: '2026-12-07', pago_at: '2026-12-10T12:00:00Z',
    }), []);
    assert.ok(d.detalles.includes('ya pagado'));
});

test('describirPedido: cobro al salir de vacaciones, según la salida cargada junto', () => {
    const salida = mov(1, { estado: 'pendiente', created_at: '2026-11-05T09:00:00Z' });
    const cobro = mov(1, { tipo: 'pagado', cantidad: 7, fecha_desde: null, fecha_hasta: null, estado: 'pendiente', created_at: '2026-11-05T09:00:00Z' });
    const d = describirPedido(cobro, [salida, cobro]);
    assert.ok(d.detalles.includes('se pagan al salir de vacaciones: 1° de enero (04/01 al 17/01)'));
    const sinSalida = describirPedido(cobro, [cobro]);
    assert.ok(sinSalida.detalles.includes('se pagan al salir de vacaciones'));
});

test('describirPedido: rechazado con el motivo', () => {
    const d = describirPedido(mov(1, { estado: 'rechazado', resuelto_nota: 'no hay cobertura' }), []);
    assert.equal(d.estado, 'rechazado');
    assert.ok(d.detalles.includes('motivo: no hay cobertura'));
});

// --- Excel del relevamiento (pedido del usuario, 2026-12-16) ---

const conIngreso = (id, nombre, fecha_ingreso, anios, dias = 14) => ({ ...fila(id, nombre), fecha_ingreso, anios, dias });

test('hojasRelevamiento: cuatro hojas en el orden pedido, cada persona en la suya', () => {
    const filas = [
        conIngreso(1, 'APROBADA UNO', '2015-03-01', 11),
        conIngreso(2, 'SOLICITADA DOS', '2020-05-10', 6),
        conIngreso(3, 'RECHAZADA TRES', '2019-01-01', 7),
        conIngreso(4, 'PENDIENTE CUATRO', '2010-08-01', 16, 28),
    ];
    const movs = [
        mov(1, { estado: 'aprobado' }),
        mov(2, { estado: 'pendiente' }),
        mov(3, { estado: 'rechazado', resuelto_nota: 'no hay cobertura' }),
    ];
    const hojas = hojasRelevamiento(armarRelevamiento(filas, movs));
    assert.deepEqual(hojas.map(h => h.nombre), ['Pendientes', 'Aprobadas', 'Solicitadas', 'Rechazadas']);
    const operarios = (n) => hojas.find(h => h.nombre === n).filas.map(f => f.Operario);
    assert.deepEqual(operarios('Pendientes'), ['PENDIENTE CUATRO']);
    assert.deepEqual(operarios('Aprobadas'), ['APROBADA UNO']);
    assert.deepEqual(operarios('Solicitadas'), ['SOLICITADA DOS']);
    assert.deepEqual(operarios('Rechazadas'), ['RECHAZADA TRES']);
});

test('hojasRelevamiento: Pendientes va por antigüedad, el más antiguo arriba', () => {
    const filas = [
        conIngreso(1, 'ANA NUEVA', '2024-02-01', 2),
        conIngreso(2, 'BETO VIEJO', '2008-06-15', 18, 28),
        conIngreso(3, 'CARLA MEDIA', '2016-09-01', 10, 21),
        conIngreso(4, 'DORA MEDIA', '2016-09-01', 10, 21),
    ];
    const pend = hojasRelevamiento(armarRelevamiento(filas, [])).find(h => h.nombre === 'Pendientes');
    assert.deepEqual(pend.filas.map(f => f.Operario), ['BETO VIEJO', 'CARLA MEDIA', 'DORA MEDIA', 'ANA NUEVA']);
    assert.deepEqual(pend.filas[0], {
        Legajo: '2', Operario: 'BETO VIEJO', 'Fecha de ingreso': '15/06/2008', Antigüedad: 18,
        Corresponden: 28, 'Le quedan': 14, Servicio: 'Servicio X',
    });
    // Pendientes no lleva la columna de pedidos: no pidió nada.
    assert.ok(!pend.columnas.includes('Pedidos'));
});

test('hojasRelevamiento: todas las hojas van por antigüedad, no solo Pendientes', () => {
    const filas = [
        conIngreso(1, 'ANA NUEVA', '2024-02-01', 2),
        conIngreso(2, 'BETO VIEJO', '2008-06-15', 18, 28),
        conIngreso(3, 'CARLA MEDIA', '2016-09-01', 10, 21),
    ];
    for (const estado of ['aprobado', 'pendiente', 'rechazado']) {
        const movs = [1, 2, 3].map(id => mov(id, { estado }));
        const hoja = hojasRelevamiento(armarRelevamiento(filas, movs)).find(h => h.filas.length);
        assert.deepEqual(hoja.filas.map(f => f.Operario), ['BETO VIEJO', 'CARLA MEDIA', 'ANA NUEVA'], hoja.nombre);
    }
});

test('hojasRelevamiento: los pedidos van en una columna, con su estado solo si se mezclan', () => {
    const filas = [conIngreso(1, 'MEZCLA UNO', '2015-03-01', 11, 28), conIngreso(2, 'SOLO UNO', '2015-03-01', 11)];
    const movs = [
        mov(1, { estado: 'aprobado' }),
        mov(1, { estado: 'pendiente', fecha_desde: '2027-02-15', fecha_hasta: '2027-02-28' }),
        mov(2, { estado: 'aprobado' }),
    ];
    const hojas = hojasRelevamiento(armarRelevamiento(filas, movs));
    const mezcla = hojas.find(h => h.nombre === 'Solicitadas').filas[0];
    assert.match(mezcla.Pedidos, /^aprobado: 1° de enero .* \| sin aprobar: /);
    const solo = hojas.find(h => h.nombre === 'Aprobadas').filas[0];
    assert.ok(solo.Pedidos.startsWith('1° de enero'));
});

test('hojasRelevamiento: una hoja sin nadie igual tiene sus columnas', () => {
    const hojas = hojasRelevamiento(armarRelevamiento([conIngreso(1, 'NADIE', '2015-03-01', 11)], []));
    const rech = hojas.find(h => h.nombre === 'Rechazadas');
    assert.equal(rech.filas.length, 0);
    assert.deepEqual(rech.columnas, ['Legajo', 'Operario', 'Fecha de ingreso', 'Antigüedad', 'Corresponden', 'Le quedan', 'Servicio', 'Pedidos']);
    assert.equal(rech.anchos.length, rech.columnas.length);
});
