-- Faltantes de los pedidos de insumos: cuánto faltó de cada insumo, quién lo
-- anotó y cuándo. Lo anota Compras; sale en el informe de faltantes y el KPI
-- de gasto lo resta. NULL = llegó todo.
--
-- La marca vieja "faltante" (sí/no) queda y se mantiene en sincronía.
-- No se reusan marcado_por / marcado_at porque son de los insumos agregados.
--
-- Correr en: Supabase Dashboard -> SQL Editor -> pegar y Run. Es idempotente.
-- Correrla ANTES de publicar el código: la pantalla pide las columnas.

ALTER TABLE supply_request_items
    ADD COLUMN IF NOT EXISTS cantidad_faltante REAL,
    ADD COLUMN IF NOT EXISTS faltante_por TEXT,
    ADD COLUMN IF NOT EXISTS faltante_at TIMESTAMPTZ;
