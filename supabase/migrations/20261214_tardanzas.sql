-- Tardanzas de operarios (2026-12-14). Una por persona y dia, en minutos de a
-- 15. Se usan para el presentismo en la liquidacion. Ver
-- docs/superpowers/specs/2026-12-14-tardanzas-design.md
CREATE TABLE IF NOT EXISTS tardanzas (
    id BIGSERIAL PRIMARY KEY,
    fecha DATE NOT NULL,
    employee_id BIGINT NOT NULL REFERENCES employees(id),
    minutos INT NOT NULL CHECK (minutos > 0 AND minutos <= 240 AND minutos % 15 = 0),
    nota TEXT,
    origen TEXT NOT NULL DEFAULT 'app' CHECK (origen IN ('app', 'planilla')),
    registrado_por TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    anulada_at TIMESTAMPTZ,
    anulada_por TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tardanzas_unica_vigente
    ON tardanzas (fecha, employee_id) WHERE anulada_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tardanzas_fecha ON tardanzas (fecha);
CREATE INDEX IF NOT EXISTS idx_tardanzas_employee ON tardanzas (employee_id);

CREATE TABLE IF NOT EXISTS tardanzas_historial (
    id BIGSERIAL PRIMARY KEY,
    tardanza_id BIGINT NOT NULL REFERENCES tardanzas(id) ON DELETE CASCADE,
    campo TEXT NOT NULL,
    valor_anterior TEXT,
    valor_nuevo TEXT,
    usuario TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tardanzas_historial_tardanza ON tardanzas_historial (tardanza_id);

-- RLS + grants: la app entra con service_role; anon/authenticated quedan
-- bloqueados por deny-by-default al no haber politicas.
ALTER TABLE tardanzas ENABLE ROW LEVEL SECURITY;
ALTER TABLE tardanzas_historial ENABLE ROW LEVEL SECURITY;
GRANT ALL ON tardanzas TO service_role;
GRANT ALL ON tardanzas_historial TO service_role;
GRANT USAGE, SELECT ON SEQUENCE tardanzas_id_seq TO service_role;
GRANT USAGE, SELECT ON SEQUENCE tardanzas_historial_id_seq TO service_role;
