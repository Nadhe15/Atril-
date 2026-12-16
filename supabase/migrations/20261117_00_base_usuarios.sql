-- ============================================================================
-- ARCHIVO: supabase/migrations/20261117_00_base_usuarios.sql
-- PROYECTO: ATRIL v5.0 (Fundación Venezolana del Oboe / USB)
-- PROPÓSITO (P3 — Reconstrucción limpia desde el repositorio):
--   Crear la tabla base `public.usuarios` (antes creada manualmente en el
--   panel de Supabase) junto con tablas mínimas referenciadas por migraciones
--   posteriores para que cualquier entorno nuevo pueda levantarse desde cero.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.usuarios (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  nombre_completo TEXT NOT NULL DEFAULT 'Usuario ATRIL',
  rol TEXT NOT NULL DEFAULT 'estudiante',
  estado_verificacion TEXT NOT NULL DEFAULT 'pendiente',
  tipo_estudiante TEXT,
  cedula_identidad TEXT,
  telefono TEXT,
  es_menor BOOLEAN NOT NULL DEFAULT FALSE,
  fecha_nacimiento DATE,
  nombre_representante TEXT,
  cedula_representante TEXT,
  area_docente TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usuarios_email_lower
  ON public.usuarios (LOWER(email));

CREATE INDEX IF NOT EXISTS idx_usuarios_rol_estado
  ON public.usuarios (rol, estado_verificacion);

ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.usuarios FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON TABLE public.usuarios TO authenticated;
GRANT ALL ON TABLE public.usuarios TO service_role;

COMMIT;
