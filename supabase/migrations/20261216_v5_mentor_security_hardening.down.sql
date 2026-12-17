-- Reversión controlada de 20261216_v5_mentor_security_hardening.sql
BEGIN;

DROP TRIGGER IF EXISTS trg_calcular_nombre_alumno_resena ON public.resenas_profesores;
DROP FUNCTION IF EXISTS public.fn_calcular_nombre_alumno_resena();

DROP TRIGGER IF EXISTS trg_inmutabilidad_participantes_conversacion ON public.conversaciones;
DROP FUNCTION IF EXISTS public.fn_inmutabilidad_participantes_conversacion();

DROP TRIGGER IF EXISTS trg_auditoria_moderacion_usuarios ON public.usuarios;
DROP FUNCTION IF EXISTS public.fn_registrar_auditoria_moderacion();

DROP FUNCTION IF EXISTS public.es_estudiante_verificado_id_atril(UUID);

DROP INDEX IF EXISTS idx_usuarios_cedula_normalizada_unique;

DROP TABLE IF EXISTS public.denuncias_chat;
DROP TABLE IF EXISTS public.bloqueos_chat;
DROP TABLE IF EXISTS public.auditoria_moderacion;

DROP TRIGGER IF EXISTS trg_proteger_verificado_profesor ON public.perfiles_profesores;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND proname = 'proteger_campos_sensibles_profesor'
  ) THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_proteger_campos_sensibles_profesor ON public.perfiles_profesores;';
    EXECUTE 'CREATE TRIGGER trg_proteger_campos_sensibles_profesor BEFORE INSERT OR UPDATE ON public.perfiles_profesores FOR EACH ROW EXECUTE FUNCTION public.proteger_campos_sensibles_profesor();';
  END IF;
END
$$;

DROP POLICY IF EXISTS "profesores_select_public" ON public.perfiles_profesores;
DROP POLICY IF EXISTS "perfiles_profesores_select_public_or_own_or_admin" ON public.perfiles_profesores;
CREATE POLICY "perfiles_profesores_select_public_or_own_or_admin"
  ON public.perfiles_profesores
  FOR SELECT
  USING (
    verificado_fundaoboe = TRUE
    OR auth.uid() = user_id
    OR public.es_admin_atril()
  );

DROP POLICY IF EXISTS "mensajes_insert_remitente" ON public.mensajes;
DROP POLICY IF EXISTS "mensajes_insert_participantes" ON public.mensajes;
CREATE POLICY "mensajes_insert_participantes"
  ON public.mensajes
  FOR INSERT
  WITH CHECK (
    auth.uid() = remitente_id
    AND public.es_usuario_verificado_atril()
    AND EXISTS (
      SELECT 1
      FROM public.conversaciones c
      WHERE c.id = conversacion_id
        AND (c.alumno_id = auth.uid() OR c.profesor_id = auth.uid())
    )
  );

ALTER TABLE public.perfiles_profesores DROP COLUMN IF EXISTS areas_declaradas;
ALTER TABLE public.usuarios DROP COLUMN IF EXISTS fecha_nacimiento;

NOTIFY pgrst, 'reload schema';

COMMIT;
