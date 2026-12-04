-- Documentación mensual: el número de FAO, la autorización del cliente para
-- que entren los operarios. Solo lo usan las FAO (hoy las cuatro de Zara: la
-- app lo muestra cuando el título empieza con "FAO"). Las demás lo dejan vacío.
--
-- Correr en: Supabase Dashboard -> SQL Editor -> pegar y Run. Es idempotente.
-- Correrla ANTES de publicar el código: la pantalla pide la columna.

ALTER TABLE rrhh_vencimientos
    ADD COLUMN IF NOT EXISTS numero_fao TEXT;
