-- Guardar una planilla de pago entera o no guardar nada.
--
-- Problema: al editar, la app borraba todas las lineas y despues insertaba las
-- nuevas, en pedidos separados. Si el segundo fallaba (un monto imposible, un
-- corte de conexion), la planilla quedaba vacia. Dentro de una funcion todo
-- corre en una sola transaccion: si algo falla, Postgres deshace el conjunto.
--
-- Solo AGREGA una funcion. No toca tablas ni datos, y la version de la app que
-- esta publicada hoy no la usa: se puede correr antes de publicar la nueva.
--
-- Correr en: Supabase Dashboard -> SQL Editor -> pegar y Run.

CREATE OR REPLACE FUNCTION public.guardar_planilla_pago(
    p_id      integer,   -- null = planilla nueva
    p_tipo    text,
    p_nombre  text,
    p_fecha   date,
    p_lineas  jsonb      -- [{ "operario": texto, "monto": numero }, ...]
)
RETURNS integer          -- id de la planilla, o null si p_id no existe
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    v_id integer;
BEGIN
    IF p_lineas IS NULL OR jsonb_typeof(p_lineas) <> 'array' OR jsonb_array_length(p_lineas) = 0 THEN
        RAISE EXCEPTION 'La planilla tiene que tener al menos una linea';
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.payment_sheets (tipo, nombre, fecha)
        VALUES (p_tipo, p_nombre, p_fecha)
        RETURNING id INTO v_id;
    ELSE
        -- El UPDATE deja tomada la fila: dos ediciones a la vez van de a una.
        UPDATE public.payment_sheets
        SET tipo = p_tipo, nombre = p_nombre, fecha = p_fecha
        WHERE id = p_id
        RETURNING id INTO v_id;

        IF v_id IS NULL THEN
            RETURN NULL;
        END IF;

        DELETE FROM public.payment_sheet_lines WHERE sheet_id = v_id;
    END IF;

    -- WITH ORDINALITY: las lineas quedan en el orden en que vinieron.
    INSERT INTO public.payment_sheet_lines (sheet_id, operario, monto)
    SELECT v_id, l.linea->>'operario', (l.linea->>'monto')::numeric
    FROM jsonb_array_elements(p_lineas) WITH ORDINALITY AS l(linea, orden)
    ORDER BY l.orden;

    RETURN v_id;
END;
$$;

-- Las funciones nuevas nacen abiertas a las claves de afuera: se cierra aca
-- mismo (ver 20261112_cerrar_funciones_publicas.sql). Solo la usa el servidor.
REVOKE EXECUTE ON FUNCTION public.guardar_planilla_pago(integer, text, text, date, jsonb)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guardar_planilla_pago(integer, text, text, date, jsonb)
    TO service_role;

-- Que la API de Supabase la vea enseguida.
NOTIFY pgrst, 'reload schema';
