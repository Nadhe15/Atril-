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

ALTER TABLE public.perfiles_profesores DROP COLUMN IF EXISTS areas_declaradas;
ALTER TABLE public.usuarios DROP COLUMN IF EXISTS fecha_nacimiento;

NOTIFY pgrst, 'reload schema';

COMMIT;
