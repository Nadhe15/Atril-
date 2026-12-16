-- Reversión de migración base P3 (solo usar en entornos de prueba limpios)
BEGIN;

DROP TABLE IF EXISTS public.usuarios CASCADE;

COMMIT;
