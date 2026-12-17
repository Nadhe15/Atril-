-- ============================================================================
-- MIGRACIÓN v5.0 (US-08): Cursos Académicos y Horarios Disponibles de Docentes
-- Archivo: supabase/migrations/20261209_v5_us08_cursos_horarios.sql
-- Prerrequisitos: Migraciones 20261118 .. 20261208 aplicadas.
-- Propósito:
--   1. Crear `public.cursos` y `public.horarios_disponibles` con FK a
--      `public.usuarios(id) ON DELETE CASCADE` (convención del esquema ATRIL).
--   2. Respetar SEG-01..SEG-05:
--      - Helper `es_docente_activo_atril()` compatible con roles `'docente'`
--        y legados (`'profesor_docente'`, `'profesor'`) con verificación activa.
--      - Trigger `curso_guard()` que resuelve `docente_nombre` priorizando
--        `perfiles_profesores.nombre_publico` (SEG-03), impide cambio de dueño
--        y fuerza `estado = 'pendiente'` en altas/ediciones de no-admins.
--   3. RLS granular: catálogo público solo para cursos aprobados de docentes
--      verificados, edición de cursos propios por el docente (con re-aprobación),
--      aprobación/moderación/eliminación por admin, y `GRANT UPDATE` completo
--      en `horarios_disponibles`.
--   4. Índices de consulta ROB-03 en ambas tablas.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. FUNCIÓN HELPER SECURITY DEFINER PARA DOCENTE VERIFICADO (v5 + LEGADO)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.es_docente_activo_atril()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuarios u
    WHERE u.id = auth.uid()
      AND u.estado_verificacion = 'verificado'
      AND LOWER(TRIM(u.rol::TEXT)) IN ('docente', 'profesor_docente', 'profesor')
  );
$$;

REVOKE ALL ON FUNCTION public.es_docente_activo_atril() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.es_docente_activo_atril() TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. TABLA: public.cursos (MVP: 8 cátedras oficiales Fundaoboe)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cursos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  docente_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.usuarios(id) ON DELETE CASCADE,
  docente_nombre TEXT,
  titulo TEXT NOT NULL CHECK (char_length(trim(titulo)) BETWEEN 3 AND 80),
  catedra TEXT NOT NULL CHECK (
    catedra IN (
      'Oboe Sinfónico',
      'Guitarra Clásica',
      'Cuatro Venezolano',
      'Fagot',
      'Violín',
      'Canto',
      'Armonía',
      'Lenguaje Musical'
    )
  ),
  nivel TEXT NOT NULL CHECK (nivel IN ('Inicial', 'Intermedio', 'Avanzado')),
  horario TEXT NOT NULL CHECK (char_length(trim(horario)) BETWEEN 5 AND 100),
  descripcion TEXT NOT NULL CHECK (char_length(trim(descripcion)) BETWEEN 10 AND 500),
  cupos INTEGER NOT NULL CHECK (cupos BETWEEN 1 AND 100),
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'publicado')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. TABLA: public.horarios_disponibles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.horarios_disponibles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  docente_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.usuarios(id) ON DELETE CASCADE,
  dia TEXT NOT NULL CHECK (
    dia IN ('Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo')
  ),
  inicio TIME NOT NULL,
  fin TIME NOT NULL CHECK (fin > inicio),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT horarios_disponibles_docente_dia_inicio_unique UNIQUE (docente_id, dia, inicio)
);

-- ----------------------------------------------------------------------------
-- 4. TRIGGERS DE INTEGRIDAD, SEG-03 (nombre_publico) Y MODERACIÓN
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.curso_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF auth.uid() IS NOT NULL AND NOT public.es_admin_atril() THEN
      NEW.docente_id := OLD.docente_id;
    END IF;
    NEW.updated_at := NOW();
  END IF;

  -- SEG-03: Priorizar nombre_publico del muro docente para evitar exponer PII innecesaria
  SELECT COALESCE(
    NULLIF(TRIM(p.nombre_publico), ''),
    NULLIF(TRIM(u.nombre_completo), ''),
    'Maestro Verificado Fundaoboe'
  )
  INTO NEW.docente_nombre
  FROM public.usuarios u
  LEFT JOIN public.perfiles_profesores p ON p.user_id = u.id
  WHERE u.id = NEW.docente_id;

  -- Solo un administrador verificado (o service_role) puede publicar/aprobar cursos
  IF auth.uid() IS NOT NULL AND NOT public.es_admin_atril() THEN
    NEW.estado := 'pendiente';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.curso_guard() FROM PUBLIC;

DROP TRIGGER IF EXISTS curso_guard ON public.cursos;
CREATE TRIGGER curso_guard
  BEFORE INSERT OR UPDATE ON public.cursos
  FOR EACH ROW
  EXECUTE FUNCTION public.curso_guard();

CREATE OR REPLACE FUNCTION public.fn_horarios_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.es_admin_atril() THEN
    NEW.docente_id := OLD.docente_id;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_horarios_touch_updated_at() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_horarios_touch_updated_at ON public.horarios_disponibles;
CREATE TRIGGER trg_horarios_touch_updated_at
  BEFORE UPDATE ON public.horarios_disponibles
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_horarios_touch_updated_at();

-- ----------------------------------------------------------------------------
-- 5. ÍNDICES DE ESCALABILIDAD (ROB-03)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_cursos_publicados_catedra
  ON public.cursos (catedra, created_at DESC)
  WHERE estado = 'publicado';

CREATE INDEX IF NOT EXISTS idx_cursos_docente_estado
  ON public.cursos (docente_id, estado, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cursos_estado_created
  ON public.cursos (estado, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_horarios_dia_inicio
  ON public.horarios_disponibles (dia, inicio);

-- ----------------------------------------------------------------------------
-- 6. SEGURIDAD A NIVEL DE FILA (RLS) Y PERMISOS GRANT
-- ----------------------------------------------------------------------------
ALTER TABLE public.cursos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.horarios_disponibles ENABLE ROW LEVEL SECURITY;

-- Políticas de public.cursos
DROP POLICY IF EXISTS "cursos_ver" ON public.cursos;
CREATE POLICY "cursos_ver"
  ON public.cursos
  FOR SELECT
  TO anon, authenticated
  USING (
    (estado = 'publicado' AND public.es_docente_verificado_atril(docente_id))
    OR docente_id = auth.uid()
  );

DROP POLICY IF EXISTS "cursos_admin_ver" ON public.cursos;
CREATE POLICY "cursos_admin_ver"
  ON public.cursos
  FOR SELECT
  TO authenticated
  USING (public.es_admin_atril());

DROP POLICY IF EXISTS "cursos_crear" ON public.cursos;
CREATE POLICY "cursos_crear"
  ON public.cursos
  FOR INSERT
  TO authenticated
  WITH CHECK (
    docente_id = auth.uid()
    AND public.es_docente_activo_atril()
  );

DROP POLICY IF EXISTS "cursos_docente_editar" ON public.cursos;
CREATE POLICY "cursos_docente_editar"
  ON public.cursos
  FOR UPDATE
  TO authenticated
  USING (
    docente_id = auth.uid()
    AND public.es_docente_activo_atril()
  )
  WITH CHECK (
    docente_id = auth.uid()
    AND public.es_docente_activo_atril()
  );

DROP POLICY IF EXISTS "cursos_admin_aprobar" ON public.cursos;
CREATE POLICY "cursos_admin_aprobar"
  ON public.cursos
  FOR UPDATE
  TO authenticated
  USING (public.es_admin_atril())
  WITH CHECK (public.es_admin_atril());

DROP POLICY IF EXISTS "cursos_borrar" ON public.cursos;
CREATE POLICY "cursos_borrar"
  ON public.cursos
  FOR DELETE
  TO authenticated
  USING (
    docente_id = auth.uid()
    OR public.es_admin_atril()
  );

-- Políticas de public.horarios_disponibles
DROP POLICY IF EXISTS "horarios_ver" ON public.horarios_disponibles;
CREATE POLICY "horarios_ver"
  ON public.horarios_disponibles
  FOR SELECT
  TO anon, authenticated
  USING (
    public.es_docente_verificado_atril(docente_id)
    OR docente_id = auth.uid()
    OR public.es_admin_atril()
  );

DROP POLICY IF EXISTS "horarios_mios" ON public.horarios_disponibles;
CREATE POLICY "horarios_mios"
  ON public.horarios_disponibles
  FOR ALL
  TO authenticated
  USING (
    docente_id = auth.uid()
    OR public.es_admin_atril()
  )
  WITH CHECK (
    (docente_id = auth.uid() AND public.es_docente_activo_atril())
    OR public.es_admin_atril()
  );

-- Permisos explícitos por rol (incluye UPDATE en horarios_disponibles)
GRANT SELECT ON public.cursos, public.horarios_disponibles TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cursos, public.horarios_disponibles TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
