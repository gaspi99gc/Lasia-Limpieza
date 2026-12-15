# Relevamiento de vacaciones — diseño corto

Fecha: 2026-12-15 · Aprobado por el usuario el mismo día.

## Para qué

RRHH quiere buscar a cualquier activo por nombre y ver en qué situación están
sus vacaciones (no pidió, esperando aprobación, aprobada, rechazada) sin saltar
entre pestañas. Pestaña nueva "Relevamiento" en /vacaciones, "por ahora".

Hoy no se puede: el buscador de "Días y saldos" busca solo dentro del grupo
elegido (arranca en 21 y 28 días) y muestra números, no fechas; "Para aprobar"
no la ve RRHH.

## Objetivos / no objetivos

- Sí: todos los activos con fecha de ingreso, buscador (nombre, legajo,
  servicio, sin acentos ni orden de palabras), una fila por persona con
  etiqueta de estado y cada pedido con su quincena y estado; rechazos con motivo
  en rojo; tocar la fila abre /vacaciones/[id].
- No: filtros por estado, Excel, cambios de servidor o de base.
- Anti-objetivo: que diga algo distinto de lo que dicen Para aprobar / Aprobadas.

## Enfoques considerados

1. **Pestaña nueva que reusa lo que ya trae la página** (elegido): las filas de
   /api/vacaciones (ya cargadas) + /api/vacaciones/movimientos?periodo=X&anulados=1
   (vigentes y rechazados; se descartan los anulados). Sin tocar el servidor.
2. Ampliar el buscador de "Días y saldos" para que ignore el grupo: no muestra
   fechas ni estado por pedido; habría que meter todo en esa tabla ya cargada.
3. Endpoint nuevo con el estado resumido: no hace falta, el GET actual alcanza.

## Cómo queda

- Pestaña "Relevamiento", visible para admin, rrhh y jefe_operativo (los mismos
  que Aprobadas). `?tab=relevamiento` en la URL.
- Estado de la persona (etiqueta), en este orden:
  1. algún pedido pendiente → "Esperando aprobación" (ámbar)
  2. algo vigente y todo aprobado → "Aprobada" (verde)
  3. solo rechazados → "Rechazada" (rojo)
  4. nada → "No pidió todavía" (gris)
- Debajo, cada pedido: quincena (describirPeriodo) y fechas; 2ª opción si
  está pendiente; "le dieron otra fecha" si se movió; cobros con su quincena
  (nombreCobro / cobroSegunSalida) y "ya pagado"; rechazados con el motivo.
- A la derecha: "Le quedan N" (saldo de la fila, con lo cargado en la sesión).

## Lo que queda a criterio de quien lo construye

Estilos (los mismos chips de VacacionesAprobadas), orden de la lista
(alfabético), texto del vacío.
