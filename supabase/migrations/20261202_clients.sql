-- Clientes (2026-12-02): el Excel de contactos de Compras pasado a la app.
--
-- Una fila por cliente, con las mismas columnas del Excel y texto libre.
-- Cada servicio apunta a su cliente (services.client_id); un cliente puede
-- tener varios servicios. Si se borra el cliente, sus servicios quedan sin
-- cliente.
--
-- Los datos NO van en este archivo: el repositorio es público y son contactos
-- de personas. Se cargan aparte, con service_role.
--
-- Las columnas administrador_* de services quedan sin uso (las reemplaza el
-- cliente). No se borran acá para no romper la versión publicada mientras se
-- despliega la nueva.
--
-- Correr en: Supabase Dashboard -> SQL Editor. Es idempotente.

CREATE TABLE IF NOT EXISTS clients (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre TEXT NOT NULL,
    contacto TEXT,
    contacto_2 TEXT,
    mails TEXT,
    direccion TEXT,
    cuit TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RLS como todas las tablas: la app entra con service_role, anon no ve nada.
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
GRANT ALL ON clients TO service_role;

ALTER TABLE services
    ADD COLUMN IF NOT EXISTS client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS services_client_id_idx ON services (client_id);
