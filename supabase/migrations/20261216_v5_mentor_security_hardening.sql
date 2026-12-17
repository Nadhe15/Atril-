-- ============================================================================
-- ARCHIVO: supabase/migrations/20261216_v5_mentor_security_hardening.sql
-- PROYECTO: ATRIL v5.0 (Cierre de Auditoría Externa — Crítico, A1-A7, S1)
-- PROPÓSITO:
--   1. CRÍTICO: Revocar y eliminar `public.resolver_correo_por_documento(TEXT)`
--      (reemplazada por Edge Function `login-por-documento`) + unicidad de
--      cédula/pasaporte normalizado en `public.usuarios`.
--   2. A1: Endurecer `conversaciones` (INSERT y UPDATE validan ambos extremos:
--      estudiante verificado + docente verificado) + trigger de inmutabilidad.
--   3. A2: Congelar columnas críticas de identidad (`cedula_identidad`,
--      `nombre_completo`, `es_menor`, `fecha_nacimiento`, `email`, `created_at`,
--      datos de representante) tras verificación o cuando es menor + añadir
--      `fecha_nacimiento` y validar LOPNNA.
--   4. A3: Trigger en `resenas_profesores` que calcula `nombre_alumno` desde
--      `public.usuarios` e ignora el valor enviado por el cliente + exigir
--      conversación previa entre estudiante y docente para publicar reseña.
--   5. A5: Reforzar RLS de `perfiles_profesores` para ocultar muros privados
--      (`muro_publico = FALSE`) también a nivel de base de datos.
--   6. A6: Bloquear autoasignación de `nombre_publico`, `nivel_docente` y
--      `areas_certificadas` por docentes; separar `areas_declaradas`.
--   7. A7: Eliminar funciones legacy `rpc_bloquear_fondos_escrow` y
--      `rpc_confirmar_asistencia_y_liberar` si existen en `public`.
--   8. S1: Controles de resguardo para menores en chat (`denuncias_chat`,
--      `bloqueos_chat`, lectura admin de chats denunciados, `auditoria_moderacion`).
--   9. A4: Declarar explícitamente REVOKE/GRANT por tabla y operación.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. CRÍTICO: Eliminar fuga de correos por cédula y asegurar unicidad
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.resolver_correo_por_documento(TEXT) FROM PUBLIC, anon, authenticated;
DROP FUNCTION IF EXISTS public.resolver_correo_por_documento(TEXT);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_cedula_normalizada_unique
  ON public.usuarios (upper(regexp_replace(trim(cedula_identidad), '\s+', '', 'g')))
  WHERE cedula_identidad IS NOT NULL AND trim(cedula_identidad) <> '';

-- ----------------------------------------------------------------------------
-- 2. A2 & S1: Fecha de nacimiento, inmutabilidad de identidad y auditoría admin
-- ----------------------------------------------------------------------------
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS fecha_nacimiento DATE;

CREATE TABLE IF NOT EXISTS public.auditoria_moderacion (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.usuarios(id) ON DELETE SET NULL,
  usuario_objetivo_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  rol_anterior TEXT,
  rol_nuevo TEXT,
  estado_anterior TEXT,
  estado_nuevo TEXT,
  motivo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auditoria_moderacion_objetivo
  ON public.auditoria_moderacion(usuario_objetivo_id, created_at DESC);

ALTER TABLE public.auditoria_moderacion ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "auditoria_moderacion_select_admin" ON public.auditoria_moderacion;
CREATE POLICY "auditoria_moderacion_select_admin"
  ON public.auditoria_moderacion
  FOR SELECT
  USING (public.es_admin_atril());

DROP POLICY IF EXISTS "auditoria_moderacion_insert_admin" ON public.auditoria_moderacion;
CREATE POLICY "auditoria_moderacion_insert_admin"
  ON public.auditoria_moderacion
  FOR INSERT
  WITH CHECK (public.es_admin_atril());

CREATE OR REPLACE FUNCTION public.fn_proteger_columnas_criticas_usuario()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.es_admin_atril() THEN
    IF NEW.rol IS DISTINCT FROM OLD.rol THEN
      RAISE EXCEPTION 'Operación denegada: solo un administrador verificado puede cambiar el rol.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.estado_verificacion IS DISTINCT FROM OLD.estado_verificacion THEN
      RAISE EXCEPTION 'Operación denegada: solo un administrador verificado puede cambiar estado_verificacion.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Operación denegada: no es posible modificar el correo directamente.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Operación denegada: fecha de registro inmutable.'
        USING ERRCODE = '42501';
    END IF;

    -- Congelar identidad tras verificación o para cualquier cuenta de menor
    IF OLD.estado_verificacion = 'verificado' OR COALESCE(OLD.es_menor, FALSE) = TRUE THEN
      IF NEW.cedula_identidad IS DISTINCT FROM OLD.cedula_identidad
         OR NEW.nombre_completo IS DISTINCT FROM OLD.nombre_completo
         OR NEW.es_menor IS DISTINCT FROM OLD.es_menor
         OR NEW.fecha_nacimiento IS DISTINCT FROM OLD.fecha_nacimiento
         OR NEW.nombre_representante IS DISTINCT FROM OLD.nombre_representante
         OR NEW.cedula_representante IS DISTINCT FROM OLD.cedula_representante THEN
        RAISE EXCEPTION 'Operación denegada: los datos de identidad y protección LOPNNA no pueden alterarse tras validación.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_columnas_criticas_usuario ON public.usuarios;
CREATE TRIGGER trg_proteger_columnas_criticas_usuario
  BEFORE UPDATE ON public.usuarios
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_proteger_columnas_criticas_usuario();

CREATE OR REPLACE FUNCTION public.fn_registrar_auditoria_moderacion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.estado_verificacion IS DISTINCT FROM OLD.estado_verificacion
     OR NEW.rol IS DISTINCT FROM OLD.rol THEN
    INSERT INTO public.auditoria_moderacion (
      actor_id,
      usuario_objetivo_id,
      rol_anterior,
      rol_nuevo,
      estado_anterior,
      estado_nuevo,
      motivo
    )
    VALUES (
      auth.uid(),
      NEW.id,
      OLD.rol::TEXT,
      NEW.rol::TEXT,
      OLD.estado_verificacion,
      NEW.estado_verificacion,
      'Cambio administrativo registrado en public.usuarios'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auditoria_moderacion_usuarios ON public.usuarios;
CREATE TRIGGER trg_auditoria_moderacion_usuarios
  AFTER UPDATE ON public.usuarios
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_registrar_auditoria_moderacion();

-- ----------------------------------------------------------------------------
-- 3. A1 & S1: Endurecer conversaciones, bloqueos y denuncias de chat
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.es_estudiante_verificado_id_atril(target_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuarios
    WHERE id = target_id
      AND estado_verificacion = 'verificado'
      AND LOWER(TRIM(rol::TEXT)) IN ('estudiante', 'alumno_tutor', 'representante', 'tutor', 'alumno')
  );
$$;

REVOKE ALL ON FUNCTION public.es_estudiante_verificado_id_atril(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.es_estudiante_verificado_id_atril(UUID) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.bloqueos_chat (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bloqueador_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  bloqueado_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT bloqueos_chat_unico UNIQUE (bloqueador_id, bloqueado_id),
  CONSTRAINT bloqueos_chat_distintos CHECK (bloqueador_id <> bloqueado_id)
);

ALTER TABLE public.bloqueos_chat ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bloqueos_chat_select_own" ON public.bloqueos_chat;
CREATE POLICY "bloqueos_chat_select_own"
  ON public.bloqueos_chat
  FOR SELECT
  USING (auth.uid() = bloqueador_id OR public.es_admin_atril());

DROP POLICY IF EXISTS "bloqueos_chat_insert_own" ON public.bloqueos_chat;
CREATE POLICY "bloqueos_chat_insert_own"
  ON public.bloqueos_chat
  FOR INSERT
  WITH CHECK (auth.uid() = bloqueador_id AND bloqueador_id <> bloqueado_id);

DROP POLICY IF EXISTS "bloqueos_chat_delete_own" ON public.bloqueos_chat;
CREATE POLICY "bloqueos_chat_delete_own"
  ON public.bloqueos_chat
  FOR DELETE
  USING (auth.uid() = bloqueador_id OR public.es_admin_atril());

CREATE TABLE IF NOT EXISTS public.denuncias_chat (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversacion_id UUID NOT NULL REFERENCES public.conversaciones(id) ON DELETE CASCADE,
  denunciante_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  reportado_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  motivo TEXT NOT NULL CHECK (char_length(trim(motivo)) BETWEEN 3 AND 120),
  detalle TEXT CHECK (detalle IS NULL OR char_length(trim(detalle)) <= 1000),
  estado TEXT NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'en_revision', 'resuelta')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT denuncias_chat_distintos CHECK (denunciante_id <> reportado_id)
);

CREATE INDEX IF NOT EXISTS idx_denuncias_chat_conversacion
  ON public.denuncias_chat(conversacion_id, created_at DESC);

ALTER TABLE public.denuncias_chat ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "denuncias_chat_select_own_or_admin" ON public.denuncias_chat;
CREATE POLICY "denuncias_chat_select_own_or_admin"
  ON public.denuncias_chat
  FOR SELECT
  USING (auth.uid() = denunciante_id OR public.es_admin_atril());

DROP POLICY IF EXISTS "denuncias_chat_insert_participante" ON public.denuncias_chat;
CREATE POLICY "denuncias_chat_insert_participante"
  ON public.denuncias_chat
  FOR INSERT
  WITH CHECK (
    auth.uid() = denunciante_id
    AND EXISTS (
      SELECT 1
      FROM public.conversaciones c
      WHERE c.id = denuncias_chat.conversacion_id
        AND (
          (c.alumno_id = auth.uid() AND c.profesor_id = denuncias_chat.reportado_id)
          OR (c.profesor_id = auth.uid() AND c.alumno_id = denuncias_chat.reportado_id)
        )
    )
  );

DROP POLICY IF EXISTS "denuncias_chat_update_admin" ON public.denuncias_chat;
CREATE POLICY "denuncias_chat_update_admin"
  ON public.denuncias_chat
  FOR UPDATE
  USING (public.es_admin_atril())
  WITH CHECK (public.es_admin_atril());

CREATE OR REPLACE FUNCTION public.fn_inmutabilidad_participantes_conversacion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.es_admin_atril() THEN
    IF NEW.alumno_id IS DISTINCT FROM OLD.alumno_id
       OR NEW.profesor_id IS DISTINCT FROM OLD.profesor_id THEN
      RAISE EXCEPTION 'Operación denegada: los participantes de una conversación son inmutables.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_inmutabilidad_participantes_conversacion ON public.conversaciones;
CREATE TRIGGER trg_inmutabilidad_participantes_conversacion
  BEFORE UPDATE ON public.conversaciones
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_inmutabilidad_participantes_conversacion();

DROP POLICY IF EXISTS "conversaciones_select_participantes" ON public.conversaciones;
CREATE POLICY "conversaciones_select_participantes"
  ON public.conversaciones
  FOR SELECT
  USING (
    auth.uid() = alumno_id
    OR auth.uid() = profesor_id
    OR (
      public.es_admin_atril()
      AND EXISTS (
        SELECT 1 FROM public.denuncias_chat d
        WHERE d.conversacion_id = conversaciones.id
      )
    )
  );

DROP POLICY IF EXISTS "conversaciones_insert_participantes" ON public.conversaciones;
CREATE POLICY "conversaciones_insert_participantes"
  ON public.conversaciones
  FOR INSERT
  WITH CHECK (
    (auth.uid() = alumno_id OR auth.uid() = profesor_id)
    AND alumno_id <> profesor_id
    AND public.es_estudiante_verificado_id_atril(alumno_id)
    AND public.es_docente_verificado_atril(profesor_id)
  );

DROP POLICY IF EXISTS "conversaciones_update_participantes" ON public.conversaciones;
CREATE POLICY "conversaciones_update_participantes"
  ON public.conversaciones
  FOR UPDATE
  USING (auth.uid() = alumno_id OR auth.uid() = profesor_id OR public.es_admin_atril())
  WITH CHECK (
    (auth.uid() = alumno_id OR auth.uid() = profesor_id OR public.es_admin_atril())
    AND public.es_estudiante_verificado_id_atril(alumno_id)
    AND public.es_docente_verificado_atril(profesor_id)
  );

DROP POLICY IF EXISTS "mensajes_select_participantes" ON public.mensajes;
CREATE POLICY "mensajes_select_participantes"
  ON public.mensajes
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.conversaciones c
      WHERE c.id = mensajes.conversacion_id
        AND (
          c.alumno_id = auth.uid()
          OR c.profesor_id = auth.uid()
          OR (
            public.es_admin_atril()
            AND EXISTS (
              SELECT 1 FROM public.denuncias_chat d
              WHERE d.conversacion_id = c.id
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "mensajes_insert_participantes" ON public.mensajes;
DROP POLICY IF EXISTS "mensajes_insert_remitente" ON public.mensajes;
CREATE POLICY "mensajes_insert_remitente"
  ON public.mensajes
  FOR INSERT
  WITH CHECK (
    auth.uid() = remitente_id
    AND char_length(trim(contenido)) BETWEEN 1 AND 2000
    AND EXISTS (
      SELECT 1
      FROM public.conversaciones c
      WHERE c.id = mensajes.conversacion_id
        AND (c.alumno_id = auth.uid() OR c.profesor_id = auth.uid())
        AND public.es_estudiante_verificado_id_atril(c.alumno_id)
        AND public.es_docente_verificado_atril(c.profesor_id)
        AND NOT EXISTS (
          SELECT 1 FROM public.bloqueos_chat b
          WHERE (b.bloqueador_id = c.alumno_id AND b.bloqueado_id = c.profesor_id)
             OR (b.bloqueador_id = c.profesor_id AND b.bloqueado_id = c.alumno_id)
        )
    )
  );

-- ----------------------------------------------------------------------------
-- 4. A3: Nombre de alumno calculado en BD y relación previa en reseñas
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_calcular_nombre_alumno_resena()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nombre TEXT;
  v_es_menor BOOLEAN;
  v_iniciales TEXT;
BEGIN
  SELECT u.nombre_completo, COALESCE(u.es_menor, FALSE)
  INTO v_nombre, v_es_menor
  FROM public.usuarios u
  WHERE u.id = NEW.alumno_id;

  IF v_nombre IS NULL OR trim(v_nombre) = '' THEN
    NEW.nombre_alumno := 'Estudiante Verificado';
  ELSIF v_es_menor THEN
    SELECT string_agg(upper(left(p, 1)) || '.', ' ')
    INTO v_iniciales
    FROM unnest(regexp_split_to_array(trim(v_nombre), '\s+')) AS p
    WHERE p <> '';
    NEW.nombre_alumno := COALESCE(NULLIF(v_iniciales, ''), 'E.') || ' (Menor verificado)';
  ELSE
    NEW.nombre_alumno := trim(v_nombre);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_calcular_nombre_alumno_resena ON public.resenas_profesores;
CREATE TRIGGER trg_calcular_nombre_alumno_resena
  BEFORE INSERT OR UPDATE ON public.resenas_profesores
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_calcular_nombre_alumno_resena();

DROP POLICY IF EXISTS "resenas_insert_estudiante_verificado" ON public.resenas_profesores;
CREATE POLICY "resenas_insert_estudiante_verificado"
  ON public.resenas_profesores
  FOR INSERT
  WITH CHECK (
    auth.uid() = alumno_id
    AND alumno_id <> profesor_id
    AND (public.es_estudiante_verificado_atril() OR public.es_admin_atril())
    AND (
      public.es_admin_atril()
      OR EXISTS (
        SELECT 1
        FROM public.conversaciones c
        WHERE c.alumno_id = auth.uid()
          AND c.profesor_id = resenas_profesores.profesor_id
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 5. A5 & A6: Privacidad del muro en RLS y bloqueo de credenciales docente
-- ----------------------------------------------------------------------------
ALTER TABLE public.perfiles_profesores
  ADD COLUMN IF NOT EXISTS areas_declaradas TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

DROP POLICY IF EXISTS "perfiles_profesores_select_public_or_own_or_admin" ON public.perfiles_profesores;
DROP POLICY IF EXISTS "profesores_select_public" ON public.perfiles_profesores;
CREATE POLICY "profesores_select_public"
  ON public.perfiles_profesores
  FOR SELECT
  USING (
    (verificado_fundaoboe = TRUE AND muro_publico = TRUE)
    OR auth.uid() = user_id
    OR public.es_admin_atril()
  );

CREATE OR REPLACE FUNCTION public.fn_proteger_verificado_profesor()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nombre_usuario TEXT;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.es_admin_atril() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.verificado_fundaoboe := FALSE;
      SELECT NULLIF(trim(nombre_completo), '') INTO v_nombre_usuario
      FROM public.usuarios
      WHERE id = NEW.user_id;
      NEW.nombre_publico := COALESCE(v_nombre_usuario, 'Docente en verificación');
      NEW.nivel_docente := 'Docente en verificación';
      NEW.areas_certificadas := ARRAY[]::TEXT[];
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.verificado_fundaoboe IS DISTINCT FROM OLD.verificado_fundaoboe
         OR NEW.nombre_publico IS DISTINCT FROM OLD.nombre_publico
         OR NEW.nivel_docente IS DISTINCT FROM OLD.nivel_docente
         OR NEW.areas_certificadas IS DISTINCT FROM OLD.areas_certificadas THEN
        RAISE EXCEPTION 'Operación denegada: solo un administrador verificado puede modificar credenciales institucionales.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_campos_sensibles_profesor ON public.perfiles_profesores;
DROP TRIGGER IF EXISTS trg_proteger_verificado_profesor ON public.perfiles_profesores;
CREATE TRIGGER trg_proteger_verificado_profesor
  BEFORE INSERT OR UPDATE ON public.perfiles_profesores
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_proteger_verificado_profesor();

-- ----------------------------------------------------------------------------
-- 6. A7: Eliminar RPCs legacy inseguras de pagos (escrow) si existen
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  fn RECORD;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS firma
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('rpc_bloquear_fondos_escrow', 'rpc_confirmar_asistencia_y_liberar')
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s;', fn.firma);
  END LOOP;
END
$$;

-- ----------------------------------------------------------------------------
-- 7. A4: Declaración explícita de GRANT / REVOKE por tabla y operación
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.usuarios FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.usuarios TO authenticated;
GRANT UPDATE (telefono, area_docente, nombre_completo, cedula_identidad, es_menor, fecha_nacimiento, nombre_representante, cedula_representante, updated_at) ON TABLE public.usuarios TO authenticated;
GRANT ALL ON TABLE public.usuarios TO service_role;

REVOKE ALL ON TABLE public.perfiles_profesores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.perfiles_profesores TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.perfiles_profesores TO authenticated;
GRANT ALL ON TABLE public.perfiles_profesores TO service_role;

REVOKE ALL ON TABLE public.docentes_publicos_v5 FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.docentes_publicos_v5 TO anon, authenticated;
GRANT ALL ON TABLE public.docentes_publicos_v5 TO service_role;

REVOKE ALL ON TABLE public.conversaciones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.conversaciones TO authenticated;
GRANT ALL ON TABLE public.conversaciones TO service_role;

REVOKE ALL ON TABLE public.mensajes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.mensajes TO authenticated;
GRANT ALL ON TABLE public.mensajes TO service_role;

REVOKE ALL ON TABLE public.resenas_profesores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.resenas_profesores TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.resenas_profesores TO authenticated;
GRANT ALL ON TABLE public.resenas_profesores TO service_role;

REVOKE ALL ON TABLE public.seguidores_profesores FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.seguidores_profesores TO authenticated;
GRANT ALL ON TABLE public.seguidores_profesores TO service_role;

REVOKE ALL ON TABLE public.bloqueos_chat FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.bloqueos_chat TO authenticated;
GRANT ALL ON TABLE public.bloqueos_chat TO service_role;

REVOKE ALL ON TABLE public.denuncias_chat FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.denuncias_chat TO authenticated;
GRANT ALL ON TABLE public.denuncias_chat TO service_role;

REVOKE ALL ON TABLE public.auditoria_moderacion FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.auditoria_moderacion TO authenticated;
GRANT ALL ON TABLE public.auditoria_moderacion TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
