import { NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/authCookie';
import { cronAutorizado } from '@/lib/cronAuth';
// Solo los roles: vencimientos.js usa BroadcastChannel y el Edge Runtime no
// lo acepta (el build de Vercel con Turbopack falla).
import { ROLES_VER } from '@/lib/vencimientos-roles';

// Únicas rutas de API que pueden responder sin sesión: las que sirven para
// obtenerla. Todo lo demás exige una cookie firmada válida.
const PUBLIC_API_ROUTES = new Set([
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/webauthn/auth-options',
    '/api/auth/webauthn/auth-verify',
]);

// Las restricciones por rol existían solo para las pantallas: la API no las
// aplicaba, así que un supervisor logueado podía pedir /api/app-users y sacar
// el listado de cuentas. Estas reglas replican, para la API, el permiso de la
// pantalla que hoy consume cada ruta:
//   /api/app-users          <- solo /usuarios (admin)
//   /api/licenses           <- HRSection, dentro de /rrhh
//   /api/employee-documents <- HRSection, dentro de /rrhh
const RRHH_ROLES = ['admin', 'jefe_operativo', 'rrhh', 'direccion', 'operaciones'];
// Los casos legales son datos sensibles de personas: los ve solo quien los
// gestiona. Operaciones queda afuera (no tiene la pestaña ni le corresponde).
const LEGALES_ROLES = ['admin', 'jefe_operativo', 'rrhh', 'direccion'];
const API_ROLE_RULES = [
    { prefix: '/api/app-users', roles: ['admin'] },
    { prefix: '/api/licenses', roles: RRHH_ROLES },
    { prefix: '/api/employee-documents', roles: RRHH_ROLES },
    { prefix: '/api/legal-cases', roles: LEGALES_ROLES },
    // El operativo de operarios: los mismos roles de gestion que RRHH lo leen;
    // la importacion la restringe la propia ruta a operaciones/admin.
    { prefix: '/api/operativo', roles: RRHH_ROLES },
    // Uniformes: los carga RRHH y los consulta direccion (que ademas edita los
    // precios). Los supervisores NO entran: son a quien se asigna el uniforme,
    // no quienes lo cargan.
    { prefix: '/api/uniformes', roles: ['admin', 'rrhh', 'direccion'] },
    // Vacaciones por antiguedad: datos de legajo, los mismos que ven la nomina.
    // Operaciones y la jefa operativa solo consultan; la carga la restringe la
    // propia ruta a admin/rrhh.
    { prefix: '/api/vacaciones', roles: ['admin', 'rrhh', 'direccion', 'operaciones', 'jefe_operativo'] },
    // Altas de banco: es un tramite administrativo de RRHH. Direccion queda
    // afuera, igual que Documentacion faltante: son pendientes internos.
    { prefix: '/api/altas-banco', roles: ['admin', 'rrhh'] },
    // Trabajos programados: los carga Operaciones y los ve el supervisor del
    // servicio, que es quien va a estar ese dia. La ruta restringe la escritura
    // a operaciones/admin por su cuenta.
    { prefix: '/api/trabajos-programados', roles: ['admin', 'operaciones', 'rrhh', 'jefe_operativo', 'supervisor'] },
    // Documentacion mensual (ex Vencimientos): la ven admin, RRHH, Operaciones
    // y la jefa operativa, que arman la nomina. Cada ruta corta por su cuenta
    // la escritura: crear, editar, "Hecho" y borrar es solo de admin y RRHH.
    { prefix: '/api/vencimientos', roles: ROLES_VER },
    // Clientes (2026-12-02): los contactos que maneja Compras. La jefa
    // operativa y Operaciones los consultan; la ruta corta la escritura a
    // admin y Compras. El detalle del servicio muestra el cliente a todos por
    // /api/services/[id], no por acá.
    { prefix: '/api/clients', roles: ['admin', 'purchases', 'jefe_operativo', 'operaciones'] },
    // Novedades mensuales (2026-12): lo que se factura fuera del abono. Lo
    // factura el director, asi que lo ve Direccion (y admin). Solo lectura:
    // la ruta no tiene nada mas que GET.
    { prefix: '/api/novedades', roles: ['admin', 'direccion'] },
];

// Rutas donde el rol "direccion", que por lo demás es de solo lectura, sí puede
// escribir. Los casos legales los gestiona el jefe en persona, así que necesita
// crearlos y editarlos como RRHH.
//
// Los precios de los uniformes y los supuestos de la proyección también son
// suyos: los pone él y de ahí sale el gasto que mira. Se listan los dos
// prefijos exactos y NO '/api/uniformes' entero, porque el match es por
// prefijo: con la ruta completa, dirección podría además cargar y anular
// movimientos de stock, y eso lo carga solo RRHH. El corte fino de qué campos
// puede tocar está en la propia ruta (PATCH de prendas acepta a dirección solo
// si lo único que cambia es el precio).
const DIRECCION_WRITABLE_PREFIXES = [
    '/api/legal-cases',
    '/api/uniformes/prendas',
    '/api/uniformes/parametros',
];

// El legajo, que Operaciones solo consulta (ver el corte en middleware()).
const OPERACIONES_SOLO_LECTURA = ['/api/employees', '/api/employee-documents'];

function isDireccionWritable(pathname) {
    return DIRECCION_WRITABLE_PREFIXES.some(
        (p) => pathname === p || pathname.startsWith(p + '/')
    );
}

function apiRoleDenied(pathname, role) {
    const rule = API_ROLE_RULES.find(
        (r) => pathname === r.prefix || pathname.startsWith(r.prefix + '/')
    );
    return rule ? !rule.roles.includes(role) : false;
}

// El atajo de desarrollo entrega sesión sin credenciales; en producción la ruta
// devuelve 404 por su cuenta, así que acá solo se abre fuera de producción.
function isPublicApi(pathname) {
    if (PUBLIC_API_ROUTES.has(pathname)) return true;
    return pathname === '/api/auth/quick-access' && process.env.NODE_ENV !== 'production';
}

const HOME_BY_ROLE = {
    admin: '/',
    purchases: '/compras',
    supervisor: '/mi-panel',
    jefe_operativo: '/',
    rrhh: '/',
    direccion: '/',
    operaciones: '/informe-fichada',
    supervisor_tecnico: '/mi-panel-tecnico',
    wework: '/wework',
    mantenimiento: '/mantenimiento',
    ventas: '/mapa-servicios',
};

const ALLOWED_PREFIXES_BY_ROLE = {
    // '/operativo' es SOLO de admin (2026-10-21): la usa el usuario para ver el
    // operativo que se importa del Excel. Operaciones y la jefa operativa la van
    // a usar cuando se arme el flujo de carga en la app; hasta entonces no la ven.
    admin: ['/', '/supervisores', '/informe-fichada', '/visitas-supervisor', '/presentismo-admin', '/rrhh', '/usuarios', '/config', '/compras', '/alta-personal', '/wework', '/admin', '/mapa-servicios', '/pagos', '/kpis', '/operativo', '/faltas', '/uniformes', '/vacaciones', '/altas-banco', '/trabajos', '/vencimientos', '/clientes', '/novedades'],
    purchases: ['/compras', '/visitas-supervisor', '/mapa-servicios', '/kpis', '/clientes'],
    supervisor: ['/mi-panel', '/visitas-supervisor', '/trabajos'],
    jefe_operativo: ['/', '/supervisores', '/informe-fichada', '/visitas-supervisor', '/presentismo-admin', '/rrhh', '/alta-personal', '/compras/maquinaria', '/operaciones/servicios', '/mapa-servicios', '/jefe-operativo', '/kpis', '/faltas', '/trabajos', '/vacaciones', '/vencimientos', '/clientes'],
    // '/trabajos' (2026-11-18): solo consulta, como el supervisor. Cargan y
    // coordinan Operaciones y la jefa operativa.
    rrhh: ['/', '/rrhh', '/visitas-supervisor', '/alta-personal', '/faltas', '/uniformes', '/vacaciones', '/altas-banco', '/vencimientos', '/trabajos'],
    // '/jefe-operativo/pedidos' (2026-11-13): el listado de pedidos de insumos en
    // modo consulta, el mismo que usa la jefa operativa. Solo esa ruta, no el
    // panel '/jefe-operativo'.
    // '/compras/maquinaria' (2026-11-19): maquinaria e incidencias en modo
    // consulta, como la jefa operativa.
    // '/novedades' (2026-12): Novedades mensuales, lo que factura el director.
    direccion: ['/', '/rrhh', '/visitas-supervisor', '/config', '/informe-fichada', '/presentismo-admin', '/mapa-servicios', '/pagos', '/kpis', '/faltas', '/uniformes', '/vacaciones', '/jefe-operativo/pedidos', '/compras/maquinaria', '/novedades'],
    operaciones: ['/informe-fichada', '/visitas-supervisor', '/mi-panel/informes', '/rrhh', '/faltas', '/trabajos', '/vacaciones', '/vencimientos', '/clientes'],
    supervisor_tecnico: ['/mi-panel-tecnico', '/visitas-supervisor'],
    wework: ['/wework', '/visitas-supervisor'],
    mantenimiento: ['/mantenimiento', '/visitas-supervisor'],
    // Ventas: mapa, listado de servicios y maquinaria, todo de solo lectura.
    // Las mismas pantallas que usa la jefa operativa para esto. NO lleva
    // '/visitas-supervisor' como el resto: son las fichadas con GPS de los
    // supervisores y no le corresponde.
    // '/ventas/insumos': la lista de insumos solo con nombres (2026-11-12).
    ventas: ['/mapa-servicios', '/operaciones/servicios', '/compras/maquinaria', '/ventas/insumos'],
};

// /operativo NO va a produccion (decision del usuario 2026-10-21: "dejemoslo en
// dev porque igual no lo van a usar"). En vez de sacarlo a mano en cada
// publicacion, se apaga segun donde corre: Vercel define VERCEL_ENV=production
// en el sitio publicado; en el localhost no existe y la pantalla se ve.
// Asi dev y main siguen siendo iguales y publicar sigue siendo un merge directo.
const OPERATIVO_APAGADO = process.env.VERCEL_ENV === 'production';

function canAccess(role, pathname) {
    if (OPERATIVO_APAGADO && (pathname === '/operativo' || pathname.startsWith('/operativo/'))) return false;
    const prefixes = ALLOWED_PREFIXES_BY_ROLE[role] || [];
    return prefixes.some(prefix => pathname === prefix || pathname.startsWith(prefix + '/'));
}

export async function middleware(request) {
    const { pathname } = request.nextUrl;

    // El rol sale de la cookie firmada: si viene manipulada, `session` es null.
    const session = await getSessionFromRequest(request);
    const role = session?.role;

    if (pathname.startsWith('/api/')) {
        // Lo llama el cron de Vercel, que no tiene sesion: entra con su propio
        // secreto (CRON_SECRET) o no entra. Ni siquiera con sesion de admin,
        // para que solo se dispare desde el cron o desde quien tenga el secreto.
        if (pathname.startsWith('/api/cron/')) {
            return cronAutorizado(request)
                ? NextResponse.next()
                : NextResponse.json({ error: 'No autorizado' }, { status: 401 });
        }

        // Antes todo /api/ pasaba sin control: cualquiera que conociera la URL
        // podía leer y escribir datos sin iniciar sesión.
        if (!isPublicApi(pathname) && (!role || !HOME_BY_ROLE[role])) {
            return NextResponse.json({ error: 'Tu sesión venció. Volvé a iniciar sesión.' }, { status: 401 });
        }

        if (apiRoleDenied(pathname, role)) {
            return NextResponse.json(
                { error: 'No tenés permiso para acceder a estos datos.' },
                { status: 403 }
            );
        }

        // Read-only "direccion" role: reject any write to the API (except auth).
        // Single enforcement point — guarantees no mutations regardless of UI.
        // Excepción: los casos legales los lleva la propia dirección, así que
        // sobre esa ruta sí puede escribir.
        if (
            role === 'direccion' &&
            !pathname.startsWith('/api/auth/') &&
            !isDireccionWritable(pathname) &&
            ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)
        ) {
            return NextResponse.json(
                { error: 'Tu rol es de solo lectura. No tenés permiso para modificar datos.' },
                { status: 403 }
            );
        }

        // Operaciones ve Personal (la nomina del legajo) en solo lectura
        // (2026-11-25). Estas rutas no cortan por rol por su cuenta, y
        // Operaciones no tiene ningun uso de escritura en ellas: el alta es de
        // /alta-personal, que no es suya.
        if (
            role === 'operaciones' &&
            OPERACIONES_SOLO_LECTURA.some((p) => pathname === p || pathname.startsWith(p + '/')) &&
            ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)
        ) {
            return NextResponse.json(
                { error: 'Tu rol es de solo lectura. No tenés permiso para modificar datos.' },
                { status: 403 }
            );
        }

        // Ventas es de solo lectura en todo, sin excepciones. Ocultar los
        // botones en pantalla no alcanza: sin este corte podria escribir igual
        // llamando a la API por su cuenta.
        if (
            role === 'ventas' &&
            !pathname.startsWith('/api/auth/') &&
            ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)
        ) {
            return NextResponse.json(
                { error: 'Tu rol es de solo lectura. No tenés permiso para modificar datos.' },
                { status: 403 }
            );
        }

        // Ventas tampoco ve las incidencias de las máquinas (ni sus notas):
        // pedido del usuario, 2026-11-12. La pantalla ya no las pide; esto
        // corta también al que las pida por su cuenta.
        if (
            role === 'ventas' &&
            (pathname.startsWith('/api/machine-incidents') || pathname.startsWith('/api/incident-notes'))
        ) {
            return NextResponse.json({ error: 'No disponible para tu rol.' }, { status: 403 });
        }

        return NextResponse.next();
    }

    // Pass through public paths
    if (
        pathname === '/login' ||
        pathname.startsWith('/_next/') ||
        pathname.startsWith('/favicon') ||
        pathname.startsWith('/branding/') ||
        pathname.startsWith('/icons/') ||
        pathname.startsWith('/images/') ||
        pathname.startsWith('/pdf.worker')
    ) {
        return NextResponse.next();
    }

    // No session → login. Se guarda adonde iba, para volver despues de entrar:
    // el boton "Coordinar" de una notificacion abre un trabajo puntual, y si la
    // sesion vencio no tiene que terminar en la pantalla de inicio.
    if (!role || !HOME_BY_ROLE[role]) {
        const login = new URL('/login', request.url);
        if (pathname !== '/') login.searchParams.set('volver', pathname + request.nextUrl.search);
        return NextResponse.redirect(login);
    }

    // Wrong role for this route → redirect to role's home
    if (!canAccess(role, pathname)) {
        return NextResponse.redirect(new URL(HOME_BY_ROLE[role], request.url));
    }

    return NextResponse.next();
}

export const config = {
    // sw.js queda AFUERA del control de sesion a proposito: el navegador pide
    // el service worker por fuera de la navegacion normal y sin garantia de
    // mandar la cookie, asi que si se lo protege recibe el redirect al login en
    // vez del archivo, no lo puede registrar, y las notificaciones no se pueden
    // activar nunca. Pasó en produccion el 2026-10-01.
    //
    // No expone nada: el archivo no tiene datos ni logica de negocio, solo sabe
    // mostrar una notificacion que YA le llego firmada desde el servidor.
    //
    // Por lo mismo quedan afuera el manifest y los iconos (2026-12-02): Chrome
    // pide el manifest SIN cookie, y el servidor de Google que arma el icono
    // del celular baja los PNG tambien sin cookie. Al pasar por aca recibian
    // el redirect al login (HTML) y Android ponia un icono gris con una letra.
    // Afuera: manifest.json / manifest.webmanifest, la carpeta /icons, /icon y
    // /apple-icon (los que genera Next) y cualquier .png/.svg/.ico, que cubre
    // apple-touch-icon.png, favicon.ico y los icon-*.png. Ninguna pantalla ni
    // ruta de la API termina asi; en /public no hay imagenes con datos.
    matcher: [
        '/((?!_next/static|_next/image|favicon\\.ico|sw\\.js|manifest\\.json$|manifest\\.webmanifest$|icons/|icon(?:/|$)|apple-icon(?:/|$)|.*\\.(?:png|svg|ico)$).*)',
    ],
};
