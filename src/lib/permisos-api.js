// Qué rol puede usar cada ruta de la API. Lo aplica el middleware, así que corre
// en el Edge Runtime: nada de APIs del navegador ni de Node acá adentro.
//
// REGLA DE ORO: lo que no figura en la lista queda CERRADO para todos. Antes era
// al revés (solo se controlaba lo que alguien se acordaba de anotar) y unas 40
// rutas respondían a cualquier usuario logueado, incluidas las planillas de pago
// y el legajo (2026-12-23). tests/permisos-api.test.mjs falla si una ruta del
// repo no tiene regla.
//
// Esto decide QUIÉN entra a cada ruta. Lo más fino (qué filas, qué campos) sigue
// en la propia ruta, y el solo lectura de Dirección, Ventas y Operaciones se
// corta además en el middleware.

import { ROLES_VER } from './vencimientos-roles.js';

export const ROLES = [
    'admin', 'purchases', 'supervisor', 'jefe_operativo', 'rrhh', 'direccion',
    'operaciones', 'supervisor_tecnico', 'wework', 'mantenimiento', 'ventas',
];

const ADMIN = ['admin'];
const COMPRAS = ['admin', 'purchases'];
const CARGA_LEGAJO = ['admin', 'rrhh', 'jefe_operativo'];
const PERSONAL = ['admin', 'jefe_operativo', 'rrhh', 'direccion', 'operaciones'];
const PERSONAL_Y_SUPERVISOR = [...PERSONAL, 'supervisor'];
// Los que ven la operación completa, más el supervisor, que ve lo suyo: el
// recorte por supervisor lo hace cada ruta con getSupervisorScope.
const FICHADAS = [...PERSONAL_Y_SUPERVISOR, 'purchases'];
const MAQUINAS = ['admin', 'purchases', 'jefe_operativo', 'direccion', 'ventas', 'supervisor', 'supervisor_tecnico', 'wework'];
const INCIDENCIAS = MAQUINAS.filter((r) => r !== 'ventas');
const WEWORK = ['admin', 'wework', 'mantenimiento'];

// Cada regla vale para su ruta y todo lo que cuelga de ella. Gana la primera que
// coincide: lo específico va ARRIBA de lo general.
//   GET / POST / PUT / PATCH / DELETE: roles de ese método
//   escribir: roles de cualquier método que no sea GET y no esté aclarado
//   todo:     roles de cualquier método no aclarado (la ruta corta por su cuenta)
const REGLAS = [
    // --- Sesión y notificaciones: cada uno maneja lo propio ---
    { ruta: '/api/auth', todo: ROLES },
    { ruta: '/api/push', todo: ROLES },

    // --- Usuarios y dinero ---
    { ruta: '/api/app-users', todo: ADMIN },
    { ruta: '/api/payment-sheets', GET: ['admin', 'direccion'], escribir: ADMIN },
    // Novedades mensuales: lo que se factura fuera del abono. Lo factura el director.
    { ruta: '/api/novedades', todo: ['admin', 'direccion'] },

    // --- Personal ---
    { ruta: '/api/employees/next-legajo', GET: CARGA_LEGAJO, escribir: [] },
    // El supervisor la lee para cargar un informe, pero recibe solo la nómina
    // básica: ver soloNominaBasica().
    { ruta: '/api/employees', GET: PERSONAL_Y_SUPERVISOR, escribir: CARGA_LEGAJO },
    { ruta: '/api/employee-servicios', GET: PERSONAL, escribir: [] },
    { ruta: '/api/document-types', GET: PERSONAL, escribir: [] },
    { ruta: '/api/employee-documents', todo: PERSONAL },
    // Cargan informes también los supervisores; ven solo los suyos (autorDeInformes).
    { ruta: '/api/employee-reports', GET: PERSONAL_Y_SUPERVISOR, POST: PERSONAL_Y_SUPERVISOR, escribir: ADMIN },
    { ruta: '/api/licenses', todo: PERSONAL },
    // Datos sensibles de personas: Operaciones queda afuera, no tiene la pestaña.
    { ruta: '/api/legal-cases', todo: ['admin', 'jefe_operativo', 'rrhh', 'direccion'] },
    // Quién borra qué evento lo decide la ruta (puedeBorrarEvento).
    { ruta: '/api/hr-calendar', GET: PERSONAL, escribir: CARGA_LEGAJO },
    // La jefa operativa pide el personal; RRHH mueve el estado y marca las notas.
    { ruta: '/api/staff-requests', GET: PERSONAL, POST: ['admin', 'jefe_operativo'], DELETE: ['admin', 'jefe_operativo'], escribir: CARGA_LEGAJO },
    { ruta: '/api/operativo', todo: PERSONAL },
    { ruta: '/api/vacaciones', todo: PERSONAL },
    // Trámites internos de RRHH: Dirección queda afuera.
    { ruta: '/api/altas-banco', todo: ['admin', 'rrhh'] },
    { ruta: '/api/vencimientos', todo: ROLES_VER },
    // Los supervisores NO entran: son a quien se asigna el uniforme.
    { ruta: '/api/uniformes', todo: ['admin', 'rrhh', 'direccion'] },
    { ruta: '/api/trabajos-programados', todo: ['admin', 'operaciones', 'rrhh', 'jefe_operativo', 'supervisor'] },
    // Cada indicador corta por su cuenta con denyUnlessRole.
    { ruta: '/api/kpis', GET: [...PERSONAL, 'purchases'], escribir: [] },

    // --- Clientes, servicios e insumos ---
    { ruta: '/api/clients', todo: ['admin', 'purchases', 'jefe_operativo', 'operaciones', 'rrhh'] },
    { ruta: '/api/services/import', GET: [...COMPRAS, 'direccion'], escribir: COMPRAS },
    { ruta: '/api/services/export', GET: COMPRAS, escribir: [] },
    // services, supplies y supervisors los carga CatalogContext en toda la app:
    // si a un rol se le cierra la lectura, se le rompen las pantallas.
    { ruta: '/api/services', GET: ROLES, escribir: COMPRAS },
    { ruta: '/api/supplies/import', GET: [...COMPRAS, 'direccion'], escribir: COMPRAS },
    { ruta: '/api/supplies', GET: ROLES, escribir: COMPRAS },
    { ruta: '/api/supervisors', GET: ROLES, escribir: ADMIN },
    { ruta: '/api/providers', GET: [...COMPRAS, 'direccion'], escribir: COMPRAS },
    { ruta: '/api/remitos', GET: COMPRAS, escribir: [] },
    { ruta: '/api/geocode', escribir: COMPRAS, GET: [] },

    // --- Pedidos de insumos (el técnico es quien los entrega) ---
    { ruta: '/api/supply-requests/ultimo', GET: [...COMPRAS, 'supervisor'], escribir: [] },
    // Informe de faltantes: con eso Compras descuenta en la factura del proveedor.
    { ruta: '/api/supply-requests/faltantes', GET: COMPRAS, escribir: [] },
    // PATCH = cambiar cantidad o anotar lo que faltó: solo Compras (el faltante
    // era del técnico, que nunca lo usó; desde 2026-12-23 lo anota Compras).
    { ruta: '/api/supply-requests/items', PATCH: COMPRAS, escribir: [...COMPRAS, 'supervisor'], GET: [] },
    {
        ruta: '/api/supply-requests',
        GET: [...FICHADAS, 'supervisor_tecnico'],
        POST: [...COMPRAS, 'supervisor'],
        PATCH: [...COMPRAS, 'supervisor', 'supervisor_tecnico'],
        escribir: COMPRAS,
    },

    // --- Maquinaria ---
    { ruta: '/api/machines', GET: MAQUINAS, escribir: COMPRAS },
    { ruta: '/api/service-machines', GET: MAQUINAS, escribir: COMPRAS },
    { ruta: '/api/services-with-machines', GET: MAQUINAS, escribir: [] },
    { ruta: '/api/machine-incidents/sign-uploads', GET: [], escribir: [...COMPRAS, 'supervisor'] },
    // Ventas no ve las incidencias (pedido del 2026-11-12). "exacta" separa el
    // reporte de una falla nueva de lo que cuelga de una ya cargada.
    { ruta: '/api/machine-incidents', exacta: true, GET: INCIDENCIAS, escribir: [...COMPRAS, 'supervisor'] },
    { ruta: '/api/machine-incidents', GET: INCIDENCIAS, PUT: [...COMPRAS, 'supervisor_tecnico'], escribir: COMPRAS },
    { ruta: '/api/incident-notes', GET: INCIDENCIAS, escribir: [...COMPRAS, 'supervisor', 'supervisor_tecnico'] },

    // --- WeWork y mantenimiento ---
    { ruta: '/api/maintenance-tasks', todo: WEWORK },
    { ruta: '/api/maintenance-tickets', exacta: true, GET: WEWORK, escribir: ['admin', 'wework'] },
    { ruta: '/api/maintenance-tickets/sign-uploads', GET: [], escribir: ['admin', 'wework'] },
    { ruta: '/api/maintenance-tickets', GET: WEWORK, PATCH: ['admin', 'mantenimiento'], escribir: WEWORK },

    // --- Fichadas de los supervisores ---
    // Visitas: todos menos Ventas, que no ve los movimientos de los supervisores.
    { ruta: '/api/visitas-supervisor', GET: ROLES.filter((r) => r !== 'ventas'), escribir: [] },
    { ruta: '/api/presentismo-logs', todo: FICHADAS },
    { ruta: '/api/presentismo-pdf', todo: FICHADAS },
    { ruta: '/api/reports', todo: FICHADAS },
    { ruta: '/api/supervisor-status', todo: FICHADAS },
    { ruta: '/api/supervisor-routes', todo: FICHADAS },
    { ruta: '/api/attendance', todo: FICHADAS },
];

/** La regla que le toca a una ruta, o null si no tiene (y entonces está cerrada). */
export function reglaDe(pathname) {
    return REGLAS.find((r) => pathname === r.ruta || (!r.exacta && pathname.startsWith(r.ruta + '/'))) || null;
}

export function puedeUsarApi(role, method, pathname) {
    const regla = reglaDe(pathname);
    if (!regla) return false;
    const leer = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
    const roles = regla[leer ? 'GET' : method] ?? (leer ? undefined : regla.escribir) ?? regla.todo ?? [];
    return roles.includes(role);
}

/**
 * El supervisor usa la nómina para elegir a quién le carga un informe: le
 * alcanza con el nombre y el legajo. DNI, CUIL, domicilio y teléfonos no salen.
 */
export function soloNominaBasica(role) {
    return !PERSONAL.includes(role);
}

/**
 * De quién son los informes a buscar. Para el supervisor es siempre él, mande lo
 * que mande el navegador: ahí hay sanciones de otras personas.
 */
export function autorDeInformes(session, pedido) {
    if (PERSONAL.includes(session?.role)) return pedido || null;
    return session?.appUserId ?? null;
}

/** Admin y RRHH borran cualquier evento del calendario; el resto, los propios. */
export function puedeBorrarEvento(session, creadoPorId) {
    if (session?.role === 'admin' || session?.role === 'rrhh') return true;
    return Boolean(session?.appUserId) && session.appUserId === creadoPorId;
}
