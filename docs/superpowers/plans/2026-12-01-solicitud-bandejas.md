# Solicitud de Personal: dos bandejas de RRHH. Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La jefa operativa elige si una solicitud va a la bandeja principal o a la segunda. La segunda tiene su propia pestaña, y la "Nota nueva" la ven solo los miembros de la bandeja de cada solicitud.

**Architecture:**
- **Lógica pura** en `src/lib/bandejas-solicitud.js`, sin imports de framework (lo usan la API, la pantalla y `npm test`).
- **Datos:**
  - columna `staff_requests.bandeja`;
  - tabla `staff_request_bandejas` (nombres + miembros) cargada fuera del repo.
- **API:** un GET nuevo (`/api/staff-requests/bandejas`) le dice a la pantalla los nombres y a qué bandeja pertenece quien mira.

**Tech Stack:** Next.js 16 (app router, JS), React 19, Supabase (service_role), `node --test`.

**Spec:** [docs/superpowers/specs/2026-12-01-solicitud-bandejas-design.md](../specs/2026-12-01-solicitud-bandejas-design.md)

## Global Constraints

- **Nombres reales:** ninguno en el repo (código, tests, docs, commits). Los tests usan `'Equipo A'` / `'Equipo B'`.
- **Bandejas:** las claves son exactamente `'principal'` y `'segunda'`. Los nombres de respaldo son `'RRHH'` y `'Segunda bandeja'`.
- **Libs:** los archivos de `src/lib` que usa `npm test` no importan nada de Next ni de `@/`. Entre ellos, importan con ruta relativa y `.js`.
- **Base:** `.env.local` apunta a la base de PRODUCCIÓN. Todo dato de prueba se borra al terminar. Nunca correr el cron.
- **Servidor local:** no matar procesos de Node. Se prueba contra el localhost:3000 del usuario.
- **Git:**
  - se commitea en `dev`;
  - se publica con cherry-pick a `main` solo con el OK del usuario;
  - no se commitea `.claude/settings*.json`.

## Review Focus

1. Un PUT sin `bandeja` (pantalla vieja, o el cambio de estado) no mueve la solicitud a la principal: el PUT solo toca `bandeja` si viene. Se verifica en el E2E de la Task 5.
2. Si la tabla de bandejas no existe o está vacía, la pantalla no se rompe:
   - usa los nombres de respaldo;
   - nadie ve "Nota nueva";
   - el PATCH responde 403.

   Los respaldos los cubre `armarBandejas` en la Task 1; el resto, el E2E de la Task 5.
3. Con 4 pestañas en el celular (375 px) no hay scroll horizontal ni texto cortado. Se mira en la captura de la Task 5.
4. Quien no está en ninguna bandeja (dirección, jefa operativa) no ve "Nota nueva" y no dispara el PATCH. Lo cubre `notaNuevaPara` en la Task 1.
5. El PDF y el Excel bajados desde la pestaña de la segunda bandeja incluyen también sus solicitudes de vacaciones. Lo cubren `dePestana` (Task 1) y `filasExcelIngresos` (Task 2).

---

### Task 1: Lógica de bandejas

**Files:**
- Create: `src/lib/bandejas-solicitud.js`
- Test: `tests/bandejas-solicitud.test.mjs`

**Interfaces:**
- Consumes: `notaNueva(r)` de `./nota-solicitud.js`.
- Produces:
  - `limpiarBandeja(v) -> 'principal'|'segunda'`
  - `bandejaDe(r) -> 'principal'|'segunda'`
  - `armarBandejas(filas, appUserId) -> { bandejas: [{clave, nombre}] (siempre principal y segunda, en ese orden), mia: clave|null }`
  - `puedeMarcarNota(filas, solicitud, appUserId) -> boolean`
  - `dePestana(solicitudes, pestana) -> solicitudes[]`, con pestana `'solicitudes'|'vacaciones'|'segunda'`; cualquier otra da `[]`
  - `pestanaDe(r) -> 'solicitudes'|'vacaciones'|'segunda'`
  - `notaNuevaPara(r, mia) -> boolean`

- [ ] **Step 1: Escribir los tests**

```js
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
```

- [ ] **Step 2: Correr los tests**

Run: `node --test tests/bandejas-solicitud.test.mjs`

Expected: FAIL. No encuentra el módulo `bandejas-solicitud.js`.

- [ ] **Step 3: Implementar las 7 funciones** en `src/lib/bandejas-solicitud.js`.

`armarBandejas` arma la lista recorriendo `['principal', 'segunda']`. El nombre sale de la fila de la base o, si falta, de `RESPALDO`. `mia` es la primera clave cuya fila tiene `appUserId` en `miembros`.

`puedeMarcarNota` es: `!!appUserId && armarBandejas(filas, appUserId).mia === bandejaDe(solicitud)`.

- [ ] **Step 4: Correr los tests de nuevo**

Run: `npm test`

Expected: todo en verde (46 + 8).

- [ ] **Step 5: Commit**

```bash
git add src/lib/bandejas-solicitud.js tests/bandejas-solicitud.test.mjs
git commit -m "feat(solicitud-personal): lógica de las dos bandejas de RRHH"
```

### Task 2: PDF y Excel con el nombre de la bandeja

**Files:**
- Modify: `src/lib/solicitud-personal.js` (`tituloPdf`)
- Modify: `src/lib/pdf-solicitudes.js` (`descargarPdfSolicitudes`)
- Modify: `src/lib/ingresos-solicitud.js` (`filasExcelIngresos`)
- Test: `tests/solicitud-personal.test.mjs`, `tests/ingresos-solicitud.test.mjs`

**Interfaces:**
- Consumes: `bandejaDe` (Task 1).
- Produces:
  - `tituloPdf(filtro, hoy, vacaciones = false, de = '')`
  - `descargarPdfSolicitudes(solicitudes, filtro, vacaciones = false, de = '')`
  - `filasExcelIngresos(filas, nombres = {})`, donde `nombres` es `{ principal, segunda }`. Agrega la columna `Para` después de `Servicio`.

- [ ] **Step 1: Escribir los tests**

En `tituloPdf` se agrega:

```js
assert.equal(tituloPdf('todos', '01/12/2026', false, 'Equipo B'), 'Solicitudes de personal de Equipo B abiertas al 01/12/2026');
```

En el test existente de `filasExcelIngresos`, la fila esperada suma `Para: ''`. Además se agrega este test:

```js
test('filasExcelIngresos: la columna Para dice de qué bandeja es la solicitud', () => {
    const filas = ingresosDelMes([SOL({ bandeja: 'segunda', personas_tomadas: [{ nombre: 'PEREZ JUANA', fecha_ingreso: '2026-12-01' }] })], '2026-12');
    assert.equal(filasExcelIngresos(filas, { principal: 'Equipo A', segunda: 'Equipo B' })[0].Para, 'Equipo B');
});
```

- [ ] **Step 2: Correr los tests**

Run: `npm test`

Expected: FAIL en los dos: el título y la columna `Para`.

- [ ] **Step 3: Implementar.** El título queda así:

```
Solicitudes de personal${de ? ` de ${de}` : ''} ${QUE}${para} al ${hoy}
```

`ingresos-solicitud.js` importa `bandejaDe` desde `./bandejas-solicitud.js`.

- [ ] **Step 4: Correr los tests de nuevo**

Run: `npm test`

Expected: todo en verde.

- [ ] **Step 5: Commit**

Mensaje: `feat(solicitud-personal): PDF y Excel dicen de qué bandeja es`.

### Task 3: Migración y API

**Files:**
- Create: `supabase/migrations/20261201_staff_requests_bandeja.sql`
- Create: `src/app/api/staff-requests/bandejas/route.js`
- Modify: `src/app/api/staff-requests/route.js` (POST)
- Modify: `src/app/api/staff-requests/[id]/route.js` (PUT, PATCH)

**Interfaces:**
- Consumes: `limpiarBandeja`, `bandejaDe`, `armarBandejas`, `puedeMarcarNota` (Task 1).
- Produces:
  - `GET /api/staff-requests/bandejas` devuelve `{ bandejas, mia }`. Si la consulta falla, devuelve `armarBandejas([], null)` con status 200.
  - Las solicitudes llevan `bandeja`.

- [ ] **Step 1: Escribir la migración**

Es idempotente y sigue el patrón de `20261126_staff_requests_sexo.sql` y `20261125_documentacion_nomina.sql`:
- `ADD COLUMN IF NOT EXISTS bandeja TEXT NOT NULL DEFAULT 'principal'`;
- el CHECK `staff_requests_bandeja_check`, con `DROP` antes del `ADD`;
- `CREATE TABLE IF NOT EXISTS staff_request_bandejas`:
  - `clave TEXT PRIMARY KEY`, con CHECK en `('principal', 'segunda')`;
  - `nombre TEXT NOT NULL`;
  - `miembros UUID[] NOT NULL DEFAULT '{}'`;
- `ENABLE ROW LEVEL SECURITY`;
- `GRANT ALL ... TO service_role`.

El comentario del archivo explica que las filas se cargan aparte, porque el repo es público.

- [ ] **Step 2: Endpoint GET de bandejas**

Lee la sesión con `getSessionFromRequest(req)`. Hace `select('clave, nombre, miembros')` y devuelve `armarBandejas(data, session?.appUserId)`.

- [ ] **Step 3: POST y PUT**

- POST: `bandeja: limpiarBandeja(body.bandeja)`.
- PUT: `...(body.bandeja !== undefined && { bandeja: limpiarBandeja(body.bandeja) })`.

- [ ] **Step 4: PATCH**

Se saca `denyUnlessRole(['rrhh'])`:
- Sin sesión responde 401.
- Lee `bandeja` de la solicitud y las filas de bandejas.
- Si la solicitud no existe, responde 404.
- Si no pasa `puedeMarcarNota(filas, row, session.appUserId)`, responde 403 con `{ error: 'La nota es para la otra bandeja.' }`.
- Si pasa, hace el mismo update que hoy.

Hay que actualizar el comentario de arriba.

- [ ] **Step 5: Correr los tests**

Run: `npm test`

Expected: todo en verde. La API se prueba en la Task 5, con la base.

- [ ] **Step 6: Commit**

Mensaje: `feat(solicitud-personal): bandeja en la solicitud, endpoint de bandejas y nota leída por bandeja`.

### Task 4: Pantalla

**Files:**
- Modify: `src/components/StaffRequestsView.jsx`
- Modify: `src/app/globals.css`, si hace falta una clase para la marquita

**Interfaces:**
- Consumes:
  - de la Task 1: `dePestana`, `pestanaDe`, `notaNuevaPara`, `bandejaDe`;
  - de la Task 2: `descargarPdfSolicitudes(..., de)` y `filasExcelIngresos(filas, nombres)`;
  - de la Task 3: `GET /api/staff-requests/bandejas`.

- [ ] **Step 1: Estado de bandejas**

Estado inicial `armarBandejas([], null)`. Se completa con el GET al montar; si falla, queda el respaldo.

`nombres = { principal, segunda }` sale de ahí.

- [ ] **Step 2: Pestañas**

Orden: Solicitudes, Vacaciones, `{ key: 'segunda', label: nombres.segunda }`, Ingresos del mes.

- La lista y los contadores usan `dePestana`. Cada contador muestra las abiertas.
- En la pestaña `segunda`, las de vacaciones muestran `<EtiquetaVacaciones />` al lado del nombre del servicio.
- Texto vacío de esa pestaña: `No hay solicitudes abiertas de ${nombres.segunda}.`

- [ ] **Step 3: Formulario**

- `emptyForm` suma `bandeja: 'principal'`.
- `openNew` pone `bandeja: pestana === 'segunda' ? 'segunda' : 'principal'`.
- Editar carga `bandeja: bandejaDe(r)`.
- El body del POST y del PUT manda `bandeja`.
- Arriba de todo del formulario va "Para", con dos botones (`nombres.principal`, `nombres.segunda`), con el mismo estilo y `aria-pressed` que los botones de Sexo.

- [ ] **Step 4: Aviso al guardar**

Si `pestanaDe(form) !== pestana`, el aviso dice `Está en la pestaña <label de esa pestaña>.`

- [ ] **Step 5: Nota nueva**

La etiqueta de la lista y `abrirNota` usan `notaNuevaPara(r, mia)`. Se saca el chequeo `role !== 'rrhh'`, y se actualizan los dos comentarios.

- [ ] **Step 6: PDF**

`descargarPdfSolicitudes(filtered, filterEstado, pestana === 'vacaciones', pestana === 'segunda' ? nombres.segunda : '')`.

- [ ] **Step 7: Ingresos del mes**

`IngresosDelMes` recibe `nombres`:
- las filas con `bandejaDe(s) === 'segunda'` muestran una marquita neutra con `nombres.segunda` al lado del servicio;
- el Excel usa `filasExcelIngresos(filas, nombres)`.

- [ ] **Step 8: Tests y build**

Run: `npm test`

Expected: todo en verde.

La pantalla se mira en la Task 5. El build se corre antes de publicar.

- [ ] **Step 9: Commit**

Mensaje: `feat(solicitud-personal): pestaña de la segunda bandeja, "Para" en el formulario y Nota nueva por bandeja`.

### Task 5: Carga de bandejas, prueba de punta a punta y capturas

Necesita que el usuario haya corrido la migración en Supabase.

- [ ] **Step 1: Cargar las dos filas**

Script en el scratchpad, que no va al repo. Hace upsert de `staff_request_bandejas` con los ids de `app_users`:
- principal: la de RRHH que lleva la mayoría;
- segunda: la otra de RRHH + el admin.

Imprime las filas para revisarlas.

- [ ] **Step 2: Prueba E2E contra la base, por API, con una solicitud de prueba que se borra al final**

1. La crea la jefa con `bandeja: 'segunda'` y una nota.
2. Un PATCH como rrhh de la principal da 403.
3. Un PATCH como admin la marca.
4. Un PUT sin `bandeja` (estado `en_proceso`) la deja en `segunda`.
5. Al final se borra la solicitud.

Ojo: quick-access por rol entra con un usuario fijo de ese rol, así que hay que anotar cuál es.

- [ ] **Step 3: Capturas con Chrome headless, bloqueando los PATCH**

- Las 4 pestañas como admin y como rrhh, en 1280 px y en 375 px.
- El formulario con "Para" como jefa.
- Ingresos del mes con la marquita.
- Revisar cada captura antes de mostrarla.

- [ ] **Step 4: Commit de docs (spec + plan) y memoria**

Se actualiza `project_solicitud_personal.md`. Se publica solo con el OK del usuario.
