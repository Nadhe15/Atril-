-- ============================================================================
-- ARCHIVO: supabase/migrations/20261205_v5_security_rls_and_indexes.down.sql
-- PROPÓSITO: Rollback reversible de `20261205_v5_security_rls_and_indexes.sql`
-- ============================================================================

BEGIN;

-- Restaurar políticas previas antes de eliminar las funciones dependientes (evita error 2BP01)
DROP POLICY IF EXISTS "conversaciones_insert_participantes" ON public.conversaciones;
DROP POLICY IF EXISTS "conversaciones_insert_participante" ON public.conversaciones;
CREATE POLICY "conversaciones_insert_participantes"
  ON public.conversaciones
  FOR INSERT
  WITH CHECK (auth.uid() = alumno_id OR auth.uid() = profesor_id);

DROP POLICY IF EXISTS "mensajes_insert_participantes" ON public.mensajes;
CREATE POLICY "mensajes_insert_participantes"
  ON public.mensajes
  FOR INSERT
  WITH CHECK (
    auth.uid() = remitente_id
    AND EXISTS (
      SELECT 1 FROM public.conversaciones c
      WHERE c.id = mensajes.conversacion_id
        AND (c.alumno_id = auth.uid() OR c.profesor_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "mensajes_update_participantes" ON public.mensajes;
CREATE POLICY "mensajes_update_participantes"
  ON public.mensajes
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.conversaciones c
      WHERE c.id = mensajes.conversacion_id
        AND (c.alumno_id = auth.uid() OR c.profesor_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "resenas_insert_estudiante_verificado" ON public.resenas_profesores;
CREATE POLICY "resenas_insert_estudiante_verificado"
  ON public.resenas_profesores
  FOR INSERT
  WITH CHECK (
    auth.uid() = alumno_id
    AND alumno_id <> profesor_id
    AND (public.es_estudiante_verificado_atril() OR public.es_admin_atril())
  );

DROP POLICY IF EXISTS "resenas_update_own_or_admin" ON public.resenas_profesores;
CREATE POLICY "resenas_update_own_or_admin"
  ON public.resenas_profesores
  FOR UPDATE
  USING (auth.uid() = alumno_id OR public.es_admin_atril())
  WITH CHECK (
    (auth.uid() = alumno_id AND alumno_id <> profesor_id)
    OR public.es_admin_atril()
  );

DO $$
DECLARE
  v_tabla TEXT;
BEGIN
  FOREACH v_tabla IN ARRAY ARRAY[
    'movimientos_escrow',
    'sesiones_clase',
    'sesiones_clases',
    'health_check_fase0',
    'subperfiles_alumnos'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_tabla
    ) THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', v_tabla || '_deny_all_clients', v_tabla);
    END IF;
  END LOOP;
END
$$;

DROP INDEX IF EXISTS public.idx_mensajes_conversacion_created;
DROP INDEX IF EXISTS public.idx_conversaciones_profesor_updated;
DROP INDEX IF EXISTS public.idx_conversaciones_alumno_updated;
DROP INDEX IF EXISTS public.idx_perfiles_profesores_verificado;
DROP INDEX IF EXISTS public.idx_usuarios_estado_created;

DROP TRIGGER IF EXISTS trg_proteger_inmutabilidad_mensaje ON public.mensajes;
DROP FUNCTION IF EXISTS public.fn_proteger_inmutabilidad_mensaje();

DROP TRIGGER IF EXISTS trg_proteger_verificado_profesor ON public.perfiles_profesores;
DROP FUNCTION IF EXISTS public.fn_proteger_verificado_profesor();

DROP TRIGGER IF EXISTS trg_proteger_columnas_criticas_usuario ON public.usuarios;
DROP FUNCTION IF EXISTS public.fn_proteger_columnas_criticas_usuario();

DROP VIEW IF EXISTS public.docentes_publicos_v5;

ALTER TABLE public.usuarios DROP CONSTRAINT IF EXISTS usuarios_lopnna_representante_check;
ALTER TABLE public.mensajes DROP CONSTRAINT IF EXISTS mensajes_contenido_max_len_check;

DROP FUNCTION IF EXISTS public.es_docente_verificado_atril(UUID);
DROP FUNCTION IF EXISTS public.es_usuario_verificado_atril();

NOTIFY pgrst, 'reload schema';

COMMIT;
