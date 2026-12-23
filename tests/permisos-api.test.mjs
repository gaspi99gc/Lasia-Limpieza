import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    ROLES, puedeUsarApi, reglaDe, soloNominaBasica, autorDeInformes, puedeBorrarEvento,
} from '../src/lib/permisos-api.js';

const quienes = (metodo, ruta) => ROLES.filter((r) => puedeUsarApi(r, metodo, ruta)).sort();
const son = (metodo, ruta, esperados) =>
    assert.deepEqual(quienes(metodo, ruta), [...esperados].sort(), `${metodo} ${ruta}`);

// Todas las rutas del repo con los métodos que exponen, para que una ruta nueva
// sin regla haga fallar los tests en vez de quedar cerrada (o abierta) en silencio.
function rutasDelRepo(dir = 'src/app/api') {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return rutasDelRepo(p);
        if (e.name !== 'route.js') return [];
        const ruta = '/' + path.relative('src/app', dir).replaceAll('\\', '/').replace(/\[[^\]]+\]/g, '7');
        return [ruta];
    });
}

test('toda ruta de la API tiene una regla propia', () => {
    const rutas = rutasDelRepo().filter((r) => !r.startsWith('/api/cron/'));
    assert.ok(rutas.length > 100);
    assert.deepEqual(rutas.filter((r) => !reglaDe(r)), []);
});

test('lo que no tiene regla queda cerrado para todos', () => {
    son('GET', '/api/algo-nuevo', []);
    son('GET', '/api/payment-sheetsX', []);
    son('GET', '/api/payment%2Dsheets', []);
});

test('un rol desconocido o vacío no puede nada', () => {
    for (const rol of [undefined, null, '', 'otro']) {
        assert.equal(puedeUsarApi(rol, 'GET', '/api/services'), false);
    }
});

test('planillas de pago: admin carga y dirección mira', () => {
    for (const ruta of ['/api/payment-sheets', '/api/payment-sheets/7']) {
        son('GET', ruta, ['admin', 'direccion']);
        for (const m of ['POST', 'PUT', 'DELETE']) son(m, ruta, ['admin']);
    }
});

test('legajos: los leen los de gestión y el supervisor; escriben admin, RRHH y la jefa', () => {
    son('GET', '/api/employees', ['admin', 'rrhh', 'jefe_operativo', 'direccion', 'operaciones', 'supervisor']);
    son('POST', '/api/employees', ['admin', 'rrhh', 'jefe_operativo']);
    son('PUT', '/api/employees/7', ['admin', 'rrhh', 'jefe_operativo']);
    son('DELETE', '/api/employees/7', ['admin', 'rrhh', 'jefe_operativo']);
    son('GET', '/api/employees/next-legajo', ['admin', 'rrhh', 'jefe_operativo']);
});

test('el supervisor recibe la nómina básica; el resto, la completa', () => {
    assert.equal(soloNominaBasica('supervisor'), true);
    for (const r of ['admin', 'rrhh', 'jefe_operativo', 'direccion', 'operaciones']) {
        assert.equal(soloNominaBasica(r), false, r);
    }
});

test('el supervisor solo ve sus informes, pida lo que pida', () => {
    assert.equal(autorDeInformes({ role: 'supervisor', appUserId: 'u-1' }, 'u-2'), 'u-1');
    assert.equal(autorDeInformes({ role: 'supervisor', appUserId: 'u-1' }, null), 'u-1');
    assert.equal(autorDeInformes({ role: 'rrhh', appUserId: 'u-3' }, 'u-2'), 'u-2');
    assert.equal(autorDeInformes({ role: 'rrhh', appUserId: 'u-3' }, null), null);
});

test('calendario: borran admin y RRHH, y cada uno lo suyo', () => {
    assert.equal(puedeBorrarEvento({ role: 'admin', appUserId: 'u-1' }, 'u-9'), true);
    assert.equal(puedeBorrarEvento({ role: 'rrhh', appUserId: 'u-1' }, 'u-9'), true);
    assert.equal(puedeBorrarEvento({ role: 'jefe_operativo', appUserId: 'u-1' }, 'u-1'), true);
    assert.equal(puedeBorrarEvento({ role: 'jefe_operativo', appUserId: 'u-1' }, 'u-9'), false);
    assert.equal(puedeBorrarEvento({ role: 'jefe_operativo', appUserId: null }, null), false);
    assert.equal(puedeBorrarEvento(null, 'u-1'), false);
});

test('solicitud de personal: carga la jefa, gestiona RRHH', () => {
    const ven = ['admin', 'rrhh', 'jefe_operativo', 'direccion', 'operaciones'];
    son('GET', '/api/staff-requests', ven);
    son('GET', '/api/staff-requests/bandejas', ven);
    son('POST', '/api/staff-requests', ['admin', 'jefe_operativo']);
    son('PUT', '/api/staff-requests/7', ['admin', 'jefe_operativo', 'rrhh']);
    son('PATCH', '/api/staff-requests/7', ['admin', 'jefe_operativo', 'rrhh']);
    son('DELETE', '/api/staff-requests/7', ['admin', 'jefe_operativo']);
});

test('catálogo: lo leen todos porque carga con la app; lo escriben admin y Compras', () => {
    for (const ruta of ['/api/services', '/api/supplies', '/api/supervisors']) son('GET', ruta, ROLES);
    son('POST', '/api/services', ['admin', 'purchases']);
    son('DELETE', '/api/services/7', ['admin', 'purchases']);
    son('PATCH', '/api/services/7/plantel', ['admin', 'purchases']);
    son('POST', '/api/services/import', ['admin', 'purchases']);
    son('PUT', '/api/supplies/7', ['admin', 'purchases']);
    son('POST', '/api/supplies/precios/import', ['admin', 'purchases']);
    son('POST', '/api/supervisors', ['admin']);
    son('DELETE', '/api/supervisors/7', ['admin']);
});

test('pedidos de insumos: cada rol conserva lo que hace en su pantalla', () => {
    son('POST', '/api/supply-requests', ['admin', 'purchases', 'supervisor']);
    son('PATCH', '/api/supply-requests', ['admin', 'purchases', 'supervisor', 'supervisor_tecnico']);
    son('DELETE', '/api/supply-requests', ['admin', 'purchases']);
    // El faltante lo anota Compras desde 2026-12-23 (el técnico nunca lo usó).
    son('PATCH', '/api/supply-requests/items', ['admin', 'purchases']);
    // El informe de faltantes es de Compras: con eso descuenta en la factura.
    son('GET', '/api/supply-requests/faltantes', ['admin', 'purchases']);
    son('POST', '/api/supply-requests/items', ['admin', 'purchases', 'supervisor']);
    son('DELETE', '/api/supply-requests/items', ['admin', 'purchases', 'supervisor']);
});

test('maquinaria: reporta el supervisor, resuelve Compras y el técnico', () => {
    son('POST', '/api/machine-incidents', ['admin', 'purchases', 'supervisor']);
    son('POST', '/api/machine-incidents/sign-uploads', ['admin', 'purchases', 'supervisor']);
    son('PUT', '/api/machine-incidents/7', ['admin', 'purchases', 'supervisor_tecnico']);
    son('DELETE', '/api/machine-incidents/7', ['admin', 'purchases']);
    son('POST', '/api/incident-notes', ['admin', 'purchases', 'supervisor', 'supervisor_tecnico']);
    son('POST', '/api/machines', ['admin', 'purchases']);
    son('DELETE', '/api/service-machines', ['admin', 'purchases']);
    assert.equal(puedeUsarApi('ventas', 'GET', '/api/machine-incidents'), false);
    assert.equal(puedeUsarApi('ventas', 'GET', '/api/machines'), true);
});

test('tickets de WeWork: los abre wework y los mueve mantenimiento', () => {
    son('GET', '/api/maintenance-tickets', ['admin', 'wework', 'mantenimiento']);
    son('POST', '/api/maintenance-tickets', ['admin', 'wework']);
    son('PATCH', '/api/maintenance-tickets/7', ['admin', 'mantenimiento']);
    son('POST', '/api/maintenance-tickets/7/comments', ['admin', 'wework', 'mantenimiento']);
    son('POST', '/api/maintenance-tasks/logs', ['admin', 'wework', 'mantenimiento']);
});

test('las reglas que ya existían no cambian', () => {
    const rrhh = ['admin', 'jefe_operativo', 'rrhh', 'direccion', 'operaciones'];
    for (const m of ['GET', 'POST', 'PATCH', 'DELETE']) {
        son(m, '/api/app-users', ['admin']);
        son(m, '/api/licenses/7', rrhh);
        son(m, '/api/employee-documents/7/ver', rrhh);
        son(m, '/api/operativo/faltas', rrhh);
        son(m, '/api/vacaciones/movimientos', rrhh);
        son(m, '/api/legal-cases', ['admin', 'jefe_operativo', 'rrhh', 'direccion']);
        son(m, '/api/uniformes/prendas/7', ['admin', 'rrhh', 'direccion']);
        son(m, '/api/altas-banco', ['admin', 'rrhh']);
        son(m, '/api/trabajos-programados/confirmar', ['admin', 'operaciones', 'rrhh', 'jefe_operativo', 'supervisor']);
        son(m, '/api/vencimientos/nomina', ['admin', 'rrhh', 'operaciones', 'jefe_operativo']);
        son(m, '/api/clients/7', ['admin', 'purchases', 'jefe_operativo', 'operaciones', 'rrhh']);
        son(m, '/api/novedades', ['admin', 'direccion']);
        son(m, '/api/auth/webauthn/register-options', ROLES);
        son(m, '/api/push/suscribir', ROLES);
    }
});
