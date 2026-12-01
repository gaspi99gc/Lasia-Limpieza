# Enganchar el ingreso de una solicitud con su legajo (al dar el alta)

Aprobado por el usuario el 2026-12-01 ("dale, armalo así"). Eligió la opción 2 de las dos que vio con fotos.

## Por qué

Desde el 2026-11-30, quien toma personal marca la solicitud como Cubierta con el nombre de la persona y el día que entra, sin DNI. Sin DNI, el cruce con los legajos no encuentra a nadie. Por eso, en Ingresos del mes, las cubiertas nuevas quedan en "Falta el alta" aunque el alta ya exista. El alta en la app la hace el usuario más tarde, después del alta en AFIP. Ese es el momento de enganchar a la persona con su solicitud.

## Qué se hace

- **Recuadro en Alta de Personal.** Arriba del formulario de Alta de Nuevo Legajo va un recuadro "¿Es alguien que tomó RRHH?". Muestra un botón por persona que entra y todavía no tiene legajo, con el nombre y el día que entra.
  - Entran las personas de solicitudes cubiertas cuyo cruce da "Falta el alta" y cuyo día de entrada es de hace 60 días o menos, o futuro.
  - Si no hay ninguna, el recuadro no aparece.
- **Al tocar un botón** se completan apellido, nombre, servicio asignado y fecha de ingreso. Tocarlo de nuevo lo desmarca, y lo que ya se escribió queda.
- **Partir el nombre.** La primera palabra va como apellido y el resto como nombre, igual que la carga por Excel. Un apellido doble se corrige a mano antes de guardar.
- **Al guardar el alta**, la persona queda enganchada a su solicitud: se guarda `employee_id` en esa persona de `personas_tomadas`. Ingresos del mes la muestra como "Ya tiene legajo" con el link. `legajoDe` ya da prioridad a `employee_id`.
- **Botón "Dar de alta"** de Ingresos del mes: abre `/alta-personal?ingreso=<solicitud>-<n>` con el formulario abierto y esa persona ya elegida.
- **Si el enganche falla**, el legajo se crea igual y el cartel de éxito avisa que no quedó enganchado.

## Fuera del alcance

- **Altas por Excel:** no se enganchan. Esas personas siguen en "Falta el alta". Si molesta, más adelante se suma la opción 1: sugerencia y confirmar desde Ingresos del mes.
- **Cubiertas viejas:** no hay nada que recuperar hacia atrás. Al 2026-12-01 las 6 cubiertas existentes tienen DNI y ya cruzan solas.

## Enfoques considerados

1. **Desde Ingresos del mes:** sugerir "¿Es X, legajo N?" y confirmar. Sirve también para altas por Excel, pero suma un paso aparte. No elegido por ahora.
2. **Al dar el alta:** elegir el ingreso y que se precomplete el formulario. Engancha en el mismo momento en que se carga y ahorra tipear. **Elegido.**

## Decisiones del implementador

- **Dónde se hace el enganche:** del lado del servidor, en el mismo POST de `/api/employees`, con un campo opcional `solicitud_ingreso: { solicitud_id, idx }`. Así no depende de una segunda llamada del navegador.
- **No pisar un enganche:** si esa persona ya tiene `employee_id`, no se pisa y se avisa.
- **Editar no borra el enganche:** `limpiarPersonas` conserva `employee_id`. El selector de estado manda la fila entera, y sin esto, editar una cubierta lo borraría.
- **Reabrir sí lo borra:** como ya pasaba, reabrir una cubierta borra las personas y, con ellas, el enganche.
