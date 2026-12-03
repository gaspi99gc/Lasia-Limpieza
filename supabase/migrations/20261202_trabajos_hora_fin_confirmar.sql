-- Novedades mensuales, parte Operaciones: hora de fin y confirmar.
--
-- Para facturar las horas de cada trabajo hace falta saber cuanto duro. Hasta
-- ahora un trabajo tenia hora de inicio pero no de fin. Ademas, al dia
-- siguiente Operaciones confirma que salio como estaba previsto (o lo
-- corrige), y Direccion factura solo lo confirmado.
--
-- Correr en: Supabase Dashboard -> SQL Editor -> pegar y Run. Es idempotente.
-- Correrla ANTES de publicar el codigo: la pantalla de trabajos ya pide la
-- hora de fin, y sin la columna la lista da error.

-- 1) Hora de fin y quien confirmo.
--    Si hora_fin <= hora_inicio, el trabajo termina al dia siguiente (de 22 a
--    2 h son 4 horas). confirmado_por/at se llenan al confirmar (estado
--    'hecho', que en pantalla dice "Confirmado") y se borran al deshacerlo.
ALTER TABLE trabajos_programados
    ADD COLUMN IF NOT EXISTS hora_fin TIME,
    ADD COLUMN IF NOT EXISTS confirmado_por TEXT,
    ADD COLUMN IF NOT EXISTS confirmado_at TIMESTAMPTZ;

-- 2) El aviso para confirmar sale el dia DESPUES del trabajo: se guarda con
--    dias_antes = -1. El check viejo pedia dias_antes >= 0.
ALTER TABLE trabajos_avisos DROP CONSTRAINT IF EXISTS trabajos_avisos_dias_antes_check;
ALTER TABLE trabajos_avisos
    ADD CONSTRAINT trabajos_avisos_dias_antes_check CHECK (dias_antes >= -1);
