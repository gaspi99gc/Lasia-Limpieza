# Enganche ingreso ↔ legajo al dar el alta: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** En Alta de Personal, elegir a una persona que tomó RRHH (cubierta sin legajo) para precompletar el formulario y dejarla enganchada a su solicitud al guardar.

**Architecture:**
- Lógica pura en `src/lib/ingresos-solicitud.js` y `src/lib/solicitud-personal.js`, con tests.
- Enganche del lado del servidor en el POST de `/api/employees`, a través de un helper en `src/lib/solicitud-personal-server.js`.
- La UI está en `src/app/alta-personal/page.js`, y el link "Dar de alta" en `StaffRequestsView.jsx`.

**Tech Stack:** Next.js 16 (JS), React 19, Supabase (service_role), `node --test`.

**Spec:** docs/superpowers/specs/2026-12-01-enganche-ingreso-alta-design.md

## Global Constraints

- Textos de la pantalla:
  - Título del recuadro: "¿Es alguien que tomó RRHH?"
  - Ayuda: "Tocá a la persona y se completan nombre, servicio y fecha de ingreso. Queda enganchada a su solicitud."
- Ventana: día de entrada >= hoy − 60 días (zona Argentina).
- Nunca se pisa un `employee_id` existente.
- No hay migración: `personas_tomadas` es jsonb.

## Review Focus

- **Persona ya enganchada:** si dos altas eligen la misma persona, la segunda no pisa y el alta igual se crea.
- **Editar una cubierta enganchada:** desde el selector de estado o desde el modal, el `employee_id` se conserva.
- **`?ingreso=` inválido o que ya no está pendiente:** el formulario abre sin nada elegido y no se rompe.
- **Servicio de la solicitud que no está en el catálogo:** el selector queda en "Ninguno" y no se rompe.
- **Nombre de una sola palabra:** queda como apellido con el nombre vacío, y el campo requerido obliga a completarlo.

---

### Task 1: Lógica pura + tests

**Files:** `src/lib/ingresos-solicitud.js`, `src/lib/solicitud-personal.js`, `tests/ingresos-solicitud.test.mjs`, `tests/solicitud-personal.test.mjs`

**Produces:**
- `ingresosSinAlta(solicitudes, hoy)` devuelve `[{ key, solicitud_id, idx, nombre, dia, service_id, service_name }]`.
  - Toma solo cubiertas, personas con `legajo_info.estado === 'falta'` y `dia >= hoy − 60`.
  - Ordena por día y después por nombre.
  - `dia` es `p.fecha_ingreso`, o el día en que se marcó cubierta si no hay fecha.
- `partirNombre(nombre)` devuelve `{ apellido, nombre }`: la primera palabra y el resto. Los espacios se colapsan.
- `conEmpleado(personas, idx, employeeId)` devuelve `{ personas }` o `{ error }`:
  - Error si `idx` está fuera de rango.
  - Error si esa persona ya tiene `employee_id` distinto de `employeeId`.
  - No muta la lista original.
- `limpiarPersonas` conserva `employee_id` si es un entero positivo.

- [ ] Tests primero (RED), después el código (GREEN), después `npm test`.

### Task 2: Enganche en el servidor

**Files:** `src/lib/solicitud-personal-server.js`, `src/app/api/employees/route.js`

**Produces:**
- `engancharIngreso(db, solicitudId, idx, employeeId)` devuelve `{ ok: true }` o `{ error }`:
  - Lee `personas_tomadas`, aplica `conEmpleado` y hace el update.
  - Antes exige `estado === 'cubierta'`.
- El POST de `/api/employees`:
  - Si viene `solicitud_ingreso`, después del insert llama a `engancharIngreso`.
  - Devuelve `enganche: 'ok'` o `enganche_error: '<mensaje>'`.
  - El legajo se crea igual aunque falle el enganche.

### Task 3: Pantalla

**Files:** `src/app/alta-personal/page.js`, `src/components/StaffRequestsView.jsx`, `src/app/globals.css`

- **Al abrir el formulario**, la página trae `/api/staff-requests` y arma `ingresosSinAlta(rows, hoyAR())`.
  - Muestra el recuadro con un botón por persona (nombre + "entra dd/mm").
  - Los botones tienen `aria-pressed`.
- **Al elegir una persona** se cargan los valores en el form con un ref sobre los inputs, que no son controlados: `fecha_ingreso`, `apellido`, `nombre` y `servicio_id`.
- **Al guardar** se manda `solicitud_ingreso`. Si vuelve `enganche_error`, se suma al texto del cartel.
- **Al montar**, si `?ingreso=` coincide con una persona pendiente, el formulario se abre con ella elegida. Después la URL se limpia con `history.replaceState`.
- **En StaffRequestsView**, "Dar de alta" va a `/alta-personal?ingreso=${f.key}`.
- [ ] Capturas con Chrome headless, en compu y en celular, claro y oscuro. No se guarda nada en la base.

### Task 4: Cierre

- [ ] `npm test` y `npm run build`, en un worktree con `npm ci`.
- [ ] Revisión del diff completo.
- [ ] Commit en dev. Publicar solo con el OK del usuario, con cherry-pick a main.
