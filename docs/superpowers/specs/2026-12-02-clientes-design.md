# Clientes (contacto de clientes) — diseño

Fecha: 2026-12-02. Aprobado por el usuario en el chat ("dale armalo así").

## Para qué

Compras maneja hoy un Excel con los contactos de cada cliente (una fila por
cliente: contacto, otro contacto, mails, dirección, CUIT). El usuario quiere
pasar ese Excel a la app sin cambiar la forma de trabajar: se edita en la app,
no se vuelve a subir el Excel. Cada cliente queda enganchado a sus servicios,
y el detalle del servicio muestra los datos de su cliente solo.

## Decisiones del usuario

- Pantalla nueva "Clientes". La editan Compras (y el admin). La consultan la
  jefa operativa y Operaciones.
- Mismas columnas que el Excel, texto libre (no se fuerza formato de teléfono
  ni de mail).
- Un cliente tiene varios servicios; un servicio tiene un cliente.
- El bloque "Administrador" del servicio se saca y lo reemplaza "Cliente".
- Los datos del cliente en el detalle del servicio los ve todo el que hoy abre
  ese detalle (también RRHH, Dirección y Ventas).
- Carga inicial única desde el Excel; después se usa solo la app. No hay botón
  de subir Excel.

## Enfoques considerados

1. **Tabla `clients` + `services.client_id` (elegido).** Se edita una vez por
   cliente y se refleja en todos sus servicios.
2. Copiar el contacto en el bloque Administrador de cada servicio: se repite
   el mismo contacto en cada servicio del cliente y hay que editarlo N veces.
   Descartado.

## Diseño

- Tabla `clients` (nombre obligatorio, contacto, contacto_2, mails, direccion,
  cuit, todo texto) con RLS. `services.client_id` opcional, `ON DELETE SET NULL`.
- API `/api/clients`: GET para admin, purchases, jefe_operativo, operaciones;
  POST/PUT/DELETE solo admin y purchases. El PUT recibe la lista de servicios
  del cliente: los agrega (si eran de otro cliente, pasan a este) y suelta los
  que se sacaron.
- `/api/services/[id]` devuelve además `client` para el detalle.
- Pantalla `/clientes`: buscador (cliente, contacto, mail, CUIT, servicio),
  tabla con Cliente / Contacto / Mail / CUIT / Servicios; los mails son links.
  Quien edita abre el cliente en un modal con los campos y los servicios.
- Carga inicial con un script fuera del repo (el repo es público y los
  contactos son datos de personas): engancha solo lo claro y lo dudoso se
  confirma con el usuario.

## Fuera de alcance

- Borrar las columnas `administrador_*` de `services`: quedan sin uso y se
  pueden borrar más adelante. Borrarlas ahora rompería la versión publicada
  mientras se despliega la nueva.
- Links de WhatsApp desde el contacto (el contacto es texto libre).
