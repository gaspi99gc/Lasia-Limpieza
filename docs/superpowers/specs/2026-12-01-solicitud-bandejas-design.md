# Solicitud de Personal: dos bandejas de RRHH (diseño corto)

2026-12-01. Cambio chico.

## Para qué

En RRHH trabajan de dos maneras distintas y no quieren cargar a una sola
persona con todo. La jefa operativa elige, al crear una solicitud, para quién
es: la **bandeja principal** (la mayoría de los pedidos) o la **segunda
bandeja**. No es por privacidad: todos pueden ver todo. Sirve para que cada uno
sepa qué le toca.

Los nombres de cada bandeja y quiénes están en cada una viven en la base, no en
el código: el repositorio es público.

## Enfoques

1. **Pestaña aparte (elegido por el usuario).** `Solicitudes | Vacaciones |
   <segunda bandeja> | Ingresos del mes`. Solicitudes y Vacaciones son de la
   principal; la pestaña nueva junta todo lo de la segunda.
2. Selector arriba que cambia las tres pestañas a una bandeja u otra.
   Descartado: hace falta un clic más para mirar lo del otro.

## Datos

- `staff_requests.bandeja TEXT NOT NULL DEFAULT 'principal'`, con CHECK
  `('principal', 'segunda')`. Las solicitudes existentes quedan en la principal.
- Tabla `staff_request_bandejas`:
  - `clave` TEXT PK, con el mismo CHECK.
  - `nombre` TEXT NOT NULL: lo que se lee en la pantalla.
  - `miembros` UUID[] NOT NULL DEFAULT '{}': ids de `app_users`.
  - RLS activado y sin políticas: la app usa service_role.
- Migración `supabase/migrations/20261201_staff_requests_bandeja.sql`. La corre
  el usuario antes de publicar.
- Las dos filas de la tabla, con nombres e ids, se cargan con un script que no
  va al repositorio.

## API

- `GET /api/staff-requests/bandejas` devuelve `{ bandejas: [{clave, nombre}],
  mia }`. `mia` es la bandeja de la que forma parte quien pregunta, o `null`.
  - Si la tabla no está o le falta una fila, usa nombres de respaldo ("RRHH",
    "Segunda bandeja") y `mia: null`.
- POST guarda `limpiarBandeja(body.bandeja)`. Cualquier valor raro cae en
  `'principal'`.
- PUT toca `bandeja` solo si viene en el body (mismo criterio que `sexo`).
- PATCH (nota leída): ya no alcanza con tener el rol rrhh. Marca la nota solo
  si quien la abre es miembro de la bandeja de esa solicitud; si no, responde
  403.

## Pantalla

- **Pestañas:**
  - Solicitudes y Vacaciones muestran solo las de la principal.
  - La pestaña de la segunda bandeja lleva su nombre y junta todas sus
    solicitudes. Las de vacaciones se marcan con la etiqueta violeta.
  - Cada pestaña cuenta sus solicitudes abiertas.
- **Formulario:**
  - Tiene "Para" con dos botones, con los nombres de la tabla.
  - Arranca en la principal. Si la solicitud se crea desde la pestaña de la
    segunda, arranca en la segunda.
  - Pueden cambiarlo los mismos que hoy editan: la jefa operativa y el admin.
- **Aviso al guardar:** si la solicitud quedó en otra pestaña, dice en cuál
  quedó. Esto ya pasa hoy con Vacaciones.
- **Nota nueva:**
  - La etiqueta la ven solo los miembros de la bandeja de esa solicitud, y
    cualquiera de ellos la marca como leída al abrirla.
  - El admin deja de verla en las de la principal.
- **Ingresos del mes:**
  - Sigue mostrando todas las solicitudes.
  - Las de la segunda bandeja llevan una marquita con su nombre.
  - El Excel suma la columna "Para".
- **PDF:** baja lo que se ve en la pestaña. En la de la segunda bandeja, el
  título lleva su nombre.

## Fuera de alcance

- Permisos por bandeja: todos los que hoy ven la pantalla siguen viendo todo.
- Avisos push.
- Que RRHH pase una solicitud de una bandeja a la otra. Lo hace quien edita.
- Más de dos bandejas.

## Queda a criterio de quien lo arma

Estilos (reusar los botones de Sexo y la etiqueta violeta), nombres de
funciones internas y dónde va la marquita en Ingresos del mes.
