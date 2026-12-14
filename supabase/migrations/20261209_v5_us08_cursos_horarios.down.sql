-- ============================================================================
-- ROLLBACK (DOWN) — US-08: Cursos Académicos y Horarios Disponibles (20261209)
-- Archivo: supabase/migrations/20261209_v5_us08_cursos_horarios.down.sql
-- ============================================================================

BEGIN;

-- Políticas de public.horarios_disponibles
DROP POLICY IF EXISTS "horarios_mios" ON public.horarios_disponibles;
DROP POLICY IF EXISTS "horarios_ver" ON public.horarios_disponibles;

-- Políticas de public.cursos
DROP POLICY IF EXISTS "cursos_borrar" ON public.cursos;
DROP POLICY IF EXISTS "cursos_admin_aprobar" ON public.cursos;
DROP POLICY IF EXISTS "cursos_docente_editar" ON public.cursos;
DROP POLICY IF EXISTS "cursos_crear" ON public.cursos;
DROP POLICY IF EXISTS "cursos_admin_ver" ON public.cursos;
DROP POLICY IF EXISTS "cursos_ver" ON public.cursos;

-- Triggers y funciones de trigger
DROP TRIGGER IF EXISTS trg_horarios_touch_updated_at ON public.horarios_disponibles;
DROP FUNCTION IF EXISTS public.fn_horarios_touch_updated_at();

DROP TRIGGER IF EXISTS curso_guard ON public.cursos;
DROP FUNCTION IF EXISTS public.curso_guard();

-- Índices
DROP INDEX IF EXISTS public.idx_horarios_dia_inicio;
DROP INDEX IF EXISTS public.idx_cursos_estado_created;
DROP INDEX IF EXISTS public.idx_cursos_docente_estado;
DROP INDEX IF EXISTS public.idx_cursos_publicados_catedra;

-- Tablas
DROP TABLE IF EXISTS public.horarios_disponibles;
DROP TABLE IF EXISTS public.cursos;

-- Helper específico de US-08
DROP FUNCTION IF EXISTS public.es_docente_activo_atril();

NOTIFY pgrst, 'reload schema';

COMMIT;
