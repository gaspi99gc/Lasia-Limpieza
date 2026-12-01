-- Dos bandejas de RRHH en la Solicitud de Personal (2026-12-01).
--
-- La jefa operativa elige al crear la solicitud si va a la bandeja principal
-- (la mayoría de los pedidos) o a la segunda. Las que ya existen quedan en la
-- principal.
--
-- staff_request_bandejas guarda el nombre que se ve en la pantalla y quiénes
-- son de cada bandeja (ids de app_users). Las dos filas NO van en este archivo:
-- el repositorio es público. Se cargan aparte, con service_role.
--
-- Correr en: Supabase Dashboard -> SQL Editor. Es idempotente.

ALTER TABLE staff_requests
    ADD COLUMN IF NOT EXISTS bandeja TEXT NOT NULL DEFAULT 'principal';

ALTER TABLE staff_requests DROP CONSTRAINT IF EXISTS staff_requests_bandeja_check;
ALTER TABLE staff_requests
    ADD CONSTRAINT staff_requests_bandeja_check CHECK (bandeja IN ('principal', 'segunda'));

CREATE TABLE IF NOT EXISTS staff_request_bandejas (
    clave TEXT PRIMARY KEY CHECK (clave IN ('principal', 'segunda')),
    nombre TEXT NOT NULL,
    miembros UUID[] NOT NULL DEFAULT '{}'
);

-- RLS como todas las tablas: la app entra con service_role, anon no ve nada.
ALTER TABLE staff_request_bandejas ENABLE ROW LEVEL SECURITY;
GRANT ALL ON staff_request_bandejas TO service_role;
