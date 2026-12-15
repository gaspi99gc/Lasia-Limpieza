# Relevamiento de vacaciones Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pestaña "Relevamiento" en /vacaciones: todos los activos, buscador, y en qué situación están sus vacaciones.

**Architecture:** La lógica (estado de cada persona y texto de cada pedido) va en un módulo puro con tests; un componente nuevo la pinta y la página lo monta como pestaña. Sin cambios de servidor: usa las filas de /api/vacaciones que la página ya tiene y `/api/vacaciones/movimientos?periodo=X&anulados=1`.

**Tech Stack:** Next.js (app router, client components), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-15-relevamiento-vacaciones-design.md`

## Global Constraints

- Visible para `admin`, `rrhh`, `jefe_operativo` (los de `ROLES_APROBADAS`).
- URL: `/vacaciones?tab=relevamiento`.
- Sin filtros ni Excel. Sin tocar API ni base.
- Los movimientos anulados no se muestran; los rechazados sí, con su motivo.
- Los de tipo `ajuste` no son un pedido: no cuentan para el estado ni se listan.
- Repo público: los tests usan nombres de mentira.

## Review Focus

- Persona con un rechazo y después una carga nueva aprobada → estado "Aprobada", el rechazo se lista igual en rojo.
- Persona con solo un ajuste → "No pidió todavía".
- Cobro "al salir de vacaciones" sin fecha_cobro → dice "al salir de vacaciones" y, si hay salida, la quincena según la salida.
- Lo cargado en esta sesión desde "Cargar vacaciones" → aparece al abrir la pestaña (el componente pide los movimientos al montarse).
- Búsqueda "juana perez" encuentra "PÉREZ JUANA" (matchesSearch).

---

### Task 1: Lógica del relevamiento

**Files:**
- Create: `src/lib/relevamiento-vacaciones.js`
- Test: `tests/relevamiento-vacaciones.test.mjs`

**Interfaces:**
- Consumes: `describirPeriodo`, `fmtFecha`, `nombreCobro`, `cobroSegunSalida`, `salidaDelCobro`, `sumarDias` de `src/lib/quincenas-vacaciones.js`.
- Produces:
  - `ESTADOS_RELEVAMIENTO`: `{ pendiente, aprobada, rechazada, no_pidio }` → `{ label, tono }` con labels "Esperando aprobación" / "Aprobada" / "Rechazada" / "No pidió todavía" y tonos `ambar` / `verde` / `rojo` / `gris`.
  - `armarRelevamiento(filas, movimientos) -> Array<fila & { estado, pedidos }>`: una entrada por fila, orden alfabético por `nombre`. `pedidos` = movimientos de esa persona sin anulados ni ajustes: primero los vigentes (tomados por `fecha_desde`, después cobros), al final los rechazados.
  - `describirPedido(m, movimientosDeLaPersona) -> { titulo: string, detalles: string[], estado: 'pendiente'|'aprobado'|'rechazado' }`.

- [ ] **Step 1: Tests que fallan** — `armarRelevamiento`: (a) pendiente gana sobre aprobado; (b) rechazado + aprobado → `aprobada`; (c) solo rechazado → `rechazada`; (d) solo ajuste o nada → `no_pidio`; (e) anulados se ignoran; (f) orden alfabético y rechazados al final de `pedidos`. `describirPedido`: tomado de quincena → título "1° de enero" con fechas en detalles; pendiente con 2ª opción → detalle "2ª opción: 2° de enero"; aprobado movido → detalle con "había pedido"; cobro con fecha → "Cobra 7 días" + nombre de la quincena; cobro pagado → detalle "ya pagado"; cobro sin fecha → "al salir de vacaciones"; rechazado → detalle con el motivo.
- [ ] **Step 2:** `npm test` → falla (módulo inexistente).
- [ ] **Step 3:** Implementar en `src/lib/relevamiento-vacaciones.js`.
- [ ] **Step 4:** `npm test` → todo PASS.
- [ ] **Step 5:** Commit `feat(vacaciones): logica del relevamiento por persona`.

### Task 2: Pestaña en la pantalla

**Files:**
- Create: `src/components/VacacionesRelevamiento.jsx`
- Modify: `src/app/vacaciones/page.js` (TABS, botones de pestaña, encabezado, render)

**Interfaces:**
- Consumes: Task 1 completo; `matchesSearch` de `src/lib/search`.
- Produces: `<VacacionesRelevamiento filas={filasEfectivas} periodo={data.anio} />`.

- [ ] **Step 1:** Componente: pide `/api/vacaciones/movimientos?periodo=${periodo}&anulados=1` al montarse y al volver a la pestaña del navegador (como VacacionesAprobadas); buscador (nombre, legajo, servicio); lista de tarjetas: nombre · leg · servicio, "Le quedan N" a la derecha, chip de estado, y debajo una línea por pedido (chip chico de su estado + título + detalles); rechazados en rojo. Clic → `/vacaciones/${employee_id}`. Pie: "Quedan afuera N sin fecha de ingreso" si los hay (lo pasa la página).
- [ ] **Step 2:** Página: `'relevamiento'` en TABS, botón "Relevamiento" si `puedeVerAprobadas`, subtítulo propio, render.
- [ ] **Step 3:** `npm test` y `npm run lint -- src/components/VacacionesRelevamiento.jsx src/lib/relevamiento-vacaciones.js src/app/vacaciones/page.js` sin errores.
- [ ] **Step 4:** Mirarlo en el localhost del usuario (sin matar procesos de Node) con captura de Chrome headless; revisar escritorio y celular.
- [ ] **Step 5:** Commit `feat(vacaciones): pestaña Relevamiento para ver en que esta cada uno`.
