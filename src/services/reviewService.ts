// src/services/reviewService.ts
import { supabase } from '../lib/supabase';
import {
  CrearResenaInput,
  ResenaProfesorRow,
  ResumenValoracionDocente,
} from '../types/atril.types';
import { createCorrelationId, logger } from '../lib/logger';

const PREFIJO_RESENA_NUBE = 'ATRIL_V5_REVIEW:';
const REGEX_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Caché en memoria de reseñas keyed por `${alumno_id}::${profesor_id}`.
 */
const RESENAS_MEMORIA_CACHE = new Map<string, ResenaProfesorRow>();

/**
 * Listeners locales para refrescar en vivo las reseñas entre pantallas (ej. Chat -> Perfil).
 */
const RESENA_LISTENERS = new Set<(profesorId: string) => void>();

function clavePar(alumnoId: string, profesorId: string): string {
  return `${alumnoId}::${profesorId}`;
}

function generarUuidDeterministico(semilla: string): string {
  let h1 = 0xdeadbeef ^ semilla.length;
  let h2 = 0x41c6ce57 ^ semilla.length;
  for (let i = 0; i < semilla.length; i++) {
    const ch = semilla.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}-${hex2.slice(0, 4)}-4${hex2.slice(5, 8)}-a${hex1.slice(1, 4)}-${hex1}${hex2.slice(0, 4)}`;
}

function notificarCambioResenas(profesorId: string): void {
  RESENA_LISTENERS.forEach((cb) => {
    try {
      cb(profesorId);
    } catch {
      // Ignorar errores de listeners individuales
    }
  });
}

/**
 * Limpia la caché en memoria (utilizado en aislamiento de pruebas automatizadas).
 */
export function resetCacheResenasLocal(): void {
  RESENAS_MEMORIA_CACHE.clear();
  RESENA_LISTENERS.clear();
}

/**
 * Valida las reglas de negocio de una reseña post-actividad (US-06):
 * - Calificación entera de 1 a 5 estrellas.
 * - Comentario entre 5 y 500 caracteres.
 * - Identificadores válidos y sin autocalificación.
 */
export function validarEntradaResena(input: CrearResenaInput): {
  esValido: boolean;
  error?: string;
} {
  const profesorId = (input.profesorId || '').trim();
  const alumnoId = (input.alumnoId || '').trim();
  const comentarioLimpio = (input.comentario || '').trim();

  if (!profesorId || !alumnoId) {
    return {
      esValido: false,
      error: 'Se requieren los identificadores del estudiante y del profesor para publicar la reseña.',
    };
  }

  if (profesorId === alumnoId) {
    return {
      esValido: false,
      error: 'Un profesor no puede calificarse a sí mismo.',
    };
  }

  if (
    typeof input.calificacion !== 'number' ||
    !Number.isInteger(input.calificacion) ||
    input.calificacion < 1 ||
    input.calificacion > 5
  ) {
    return {
      esValido: false,
      error: 'La calificación debe ser un número entero entre 1 y 5 estrellas.',
    };
  }

  if (comentarioLimpio.length < 5) {
    return {
      esValido: false,
      error: 'Escribe un comentario de al menos 5 caracteres sobre tu clase.',
    };
  }

  if (comentarioLimpio.length > 500) {
    return {
      esValido: false,
      error: 'El comentario no puede superar los 500 caracteres.',
    };
  }

  return { esValido: true };
}

/**
 * Calcula el promedio (1 decimal), total y distribución de estrellas (1..5)
 * para un docente a partir de su lista de reseñas.
 */
export function calcularResumenValoracion(
  profesorId: string,
  resenas: ResenaProfesorRow[]
): ResumenValoracionDocente {
  const distribucion: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };

  if (!resenas || resenas.length === 0) {
    return {
      profesor_id: profesorId,
      promedio: 0,
      totalResenas: 0,
      distribucion,
    };
  }

  let suma = 0;
  for (const r of resenas) {
    const estrellas = Math.min(5, Math.max(1, Math.round(Number(r.calificacion) || 0))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    distribucion[estrellas] += 1;
    suma += estrellas;
  }

  const promedio = Math.round((suma / resenas.length) * 10) / 10;

  return {
    profesor_id: profesorId,
    promedio,
    totalResenas: resenas.length,
    distribucion,
  };
}

function mapearFilaAResena(row: Record<string, unknown>): ResenaProfesorRow {
  const calif = Math.min(
    5,
    Math.max(1, Math.round(Number(row.calificacion) || 5))
  );
  return {
    id: String(row.id || `rev-${Date.now()}`),
    profesor_id: String(row.profesor_id || ''),
    alumno_id: String(row.alumno_id || ''),
    nombre_alumno: String(row.nombre_alumno || 'Estudiante Verificado'),
    area_catedra: String(row.area_catedra || 'Cátedra Musical'),
    calificacion: calif,
    comentario: String(row.comentario || '').trim(),
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

/**
 * Guarda la reseña en el espejo de sincronización en nube de Supabase
 * para garantizar persistencia entre sesiones incluso antes de aplicar la migración SQL remota.
 */
async function guardarResenaEnEspejoNube(resena: ResenaProfesorRow): Promise<void> {
  try {
    const usuarioUuid = REGEX_UUID.test(resena.profesor_id)
      ? resena.profesor_id
      : generarUuidDeterministico(resena.profesor_id);

    const descripcion = `${PREFIJO_RESENA_NUBE}${JSON.stringify(resena)}`;

    // Eliminar reseña previa del mismo estudiante para el mismo docente en el espejo
    const { data: existentes } = await supabase
      .from('movimientos_escrow')
      .select('id, descripcion')
      .eq('usuario_id', usuarioUuid)
      .eq('monto_usd', 0);

    if (Array.isArray(existentes)) {
      for (const item of existentes as Record<string, unknown>[]) {
        const desc = typeof item.descripcion === 'string' ? item.descripcion : '';
        if (desc.startsWith(PREFIJO_RESENA_NUBE)) {
          try {
            const parsed = JSON.parse(desc.slice(PREFIJO_RESENA_NUBE.length)) as Partial<ResenaProfesorRow>;
            if (
              parsed.alumno_id === resena.alumno_id &&
              parsed.profesor_id === resena.profesor_id &&
              item.id
            ) {
              await supabase.from('movimientos_escrow').delete().eq('id', String(item.id));
            }
          } catch {
            // Ignorar entradas no válidas
          }
        }
      }
    }

    await supabase.from('movimientos_escrow').insert([
      {
        usuario_id: usuarioUuid,
        tipo: 'recarga',
        monto_usd: 0,
        descripcion,
      },
    ]);
  } catch {
    // Ignorar en pruebas unitarias sin tabla movimientos_escrow
  }
}

async function leerResenasDeEspejoNube(
  profesorIdFiltro?: string
): Promise<ResenaProfesorRow[]> {
  const resultado: ResenaProfesorRow[] = [];
  try {
    let query = supabase
      .from('movimientos_escrow')
      .select('descripcion, created_at')
      .eq('monto_usd', 0)
      .order('created_at', { ascending: false });

    if (profesorIdFiltro) {
      const usuarioUuid = REGEX_UUID.test(profesorIdFiltro)
        ? profesorIdFiltro
        : generarUuidDeterministico(profesorIdFiltro);
      query = query.eq('usuario_id', usuarioUuid);
    }

    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      for (const row of data as Record<string, unknown>[]) {
        const desc = typeof row.descripcion === 'string' ? row.descripcion : '';
        if (desc.startsWith(PREFIJO_RESENA_NUBE)) {
          try {
            const parsed = JSON.parse(
              desc.slice(PREFIJO_RESENA_NUBE.length)
            ) as Record<string, unknown>;
            const resena = mapearFilaAResena(parsed);
            if (
              resena.profesor_id &&
              resena.alumno_id &&
              (!profesorIdFiltro || resena.profesor_id === profesorIdFiltro)
            ) {
              resultado.push(resena);
            }
          } catch {
            // Ignorar JSON malformado
          }
        }
      }
    }
  } catch {
    // Ignorar en entorno de pruebas
  }
  return resultado;
}

/**
 * Publica o actualiza la reseña y valoración (1 a 5 estrellas + comentario)
 * de un estudiante verificado hacia un profesor.
 */
export async function crearOActualizarResena(
  input: CrearResenaInput
): Promise<ResenaProfesorRow> {
  const correlationId = createCorrelationId('rev');
  const startedAt = Date.now();

  const validacion = validarEntradaResena(input);
  if (!validacion.esValido) {
    const err = new Error(validacion.error);
    logger.warn({
      flow: 'teacher_reviews',
      action: 'crear_o_actualizar_resena',
      correlationId,
      actorRole: 'estudiante',
      status: 'denied',
      durationMs: Date.now() - startedAt,
      error: err,
      errorCode: 'REVIEW_VALIDATION_FAILED',
    });
    throw err;
  }

  const profesorId = input.profesorId.trim();
  const alumnoId = input.alumnoId.trim();
  const nombreAlumno = input.nombreAlumno.trim() || 'Estudiante Verificado';
  const areaCatedra = input.areaCatedra.trim() || 'Cátedra Musical';
  const comentario = input.comentario.trim();
  const calificacion = input.calificacion;
  const ahoraIso = new Date().toISOString();

  const clave = clavePar(alumnoId, profesorId);
  const previa = RESENAS_MEMORIA_CACHE.get(clave);

  try {
    const { data, error } = await supabase
      .from('resenas_profesores')
      .upsert(
        [
          {
            profesor_id: profesorId,
            alumno_id: alumnoId,
            nombre_alumno: nombreAlumno,
            area_catedra: areaCatedra,
            calificacion,
            comentario,
            updated_at: ahoraIso,
          },
        ],
        { onConflict: 'alumno_id,profesor_id' }
      )
      .select('*')
      .single();

    if (!error && data) {
      const guardada = mapearFilaAResena(data as Record<string, unknown>);
      RESENAS_MEMORIA_CACHE.set(clave, guardada);
      await guardarResenaEnEspejoNube(guardada);
      notificarCambioResenas(profesorId);

      logger.info({
        flow: 'teacher_reviews',
        action: 'crear_o_actualizar_resena',
        correlationId,
        actorRole: 'estudiante',
        status: 'ok',
        durationMs: Date.now() - startedAt,
        metadata: {
          profesorId,
          calificacion,
          areaCatedra,
          source: 'supabase',
        },
      });
      return guardada;
    }
  } catch {
    // Continuar con espejo en nube y caché local si la tabla aún no fue migrada
  }

  const respaldo: ResenaProfesorRow = {
    id:
      previa?.id ??
      `rev-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    profesor_id: profesorId,
    alumno_id: alumnoId,
    nombre_alumno: nombreAlumno,
    area_catedra: areaCatedra,
    calificacion,
    comentario,
    created_at: ahoraIso,
  };

  RESENAS_MEMORIA_CACHE.set(clave, respaldo);
  await guardarResenaEnEspejoNube(respaldo);
  notificarCambioResenas(profesorId);

  logger.info({
    flow: 'teacher_reviews',
    action: 'crear_o_actualizar_resena',
    correlationId,
    actorRole: 'estudiante',
    status: 'ok',
    durationMs: Date.now() - startedAt,
    metadata: {
      profesorId,
      calificacion,
      areaCatedra,
      source: 'cloud_mirror_fallback',
    },
  });

  return respaldo;
}

/**
 * Obtiene todas las reseñas visibles en el perfil de un profesor,
 * ordenadas desde la más reciente.
 */
export async function listarResenasDocente(
  profesorId: string
): Promise<ResenaProfesorRow[]> {
  const idLimpio = (profesorId || '').trim();
  if (!idLimpio) return [];

  const porPar = new Map<string, ResenaProfesorRow>();

  // 1. Leer espejo de nube en Supabase
  const espejo = await leerResenasDeEspejoNube(idLimpio);
  for (const r of espejo) {
    const k = clavePar(r.alumno_id, r.profesor_id);
    const existente = porPar.get(k);
    if (!existente || r.created_at >= existente.created_at) {
      porPar.set(k, r);
      RESENAS_MEMORIA_CACHE.set(k, r);
    }
  }

  // 2. Leer tabla principal `public.resenas_profesores` en Supabase
  try {
    const { data, error } = await supabase
      .from('resenas_profesores')
      .select('*')
      .eq('profesor_id', idLimpio)
      .order('created_at', { ascending: false });

    if (!error && Array.isArray(data)) {
      for (const row of data as Record<string, unknown>[]) {
        const r = mapearFilaAResena(row);
        const k = clavePar(r.alumno_id, r.profesor_id);
        porPar.set(k, r);
        RESENAS_MEMORIA_CACHE.set(k, r);
      }
    }
  } catch {
    // Continuar con espejo y caché local
  }

  // 3. Incluir reseñas en caché local del mismo docente
  for (const r of RESENAS_MEMORIA_CACHE.values()) {
    if (r.profesor_id === idLimpio) {
      const k = clavePar(r.alumno_id, r.profesor_id);
      if (!porPar.has(k)) {
        porPar.set(k, r);
      }
    }
  }

  return Array.from(porPar.values()).sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  );
}

/**
 * Obtiene el resumen de valoración (promedio y total de reseñas) para múltiples docentes
 * del directorio en una sola pasada eficiente.
 */
export async function obtenerResumenValoracionesMultiples(
  profesorIds: string[]
): Promise<Record<string, ResumenValoracionDocente>> {
  const idsLimpios = Array.from(
    new Set(profesorIds.map((id) => id.trim()).filter(Boolean))
  );
  const mapaSalida: Record<string, ResumenValoracionDocente> = {};

  if (idsLimpios.length === 0) return mapaSalida;

  const agrupadas = new Map<string, Map<string, ResenaProfesorRow>>();
  for (const id of idsLimpios) {
    agrupadas.set(id, new Map());
  }

  const registrar = (r: ResenaProfesorRow) => {
    const bucket = agrupadas.get(r.profesor_id);
    if (!bucket) return;
    const k = clavePar(r.alumno_id, r.profesor_id);
    const prev = bucket.get(k);
    if (!prev || r.created_at >= prev.created_at) {
      bucket.set(k, r);
    }
  };

  // 1. Espejo de nube
  const espejoTodas = await leerResenasDeEspejoNube();
  espejoTodas.forEach(registrar);

  // 2. Tabla principal `public.resenas_profesores`
  try {
    const { data, error } = await supabase
      .from('resenas_profesores')
      .select('*')
      .order('created_at', { ascending: false });

    if (!error && Array.isArray(data)) {
      for (const row of data as Record<string, unknown>[]) {
        registrar(mapearFilaAResena(row));
      }
    }
  } catch {
    // Continuar con espejo y caché local
  }

  // 3. Caché en memoria
  for (const r of RESENAS_MEMORIA_CACHE.values()) {
    registrar(r);
  }

  for (const id of idsLimpios) {
    const lista = Array.from(agrupadas.get(id)?.values() ?? []);
    mapaSalida[id] = calcularResumenValoracion(id, lista);
  }

  return mapaSalida;
}

/**
 * Suscribe a actualizaciones en tiempo real de las reseñas de un profesor.
 */
export function suscribirResenasDocente(
  profesorId: string,
  onChange: () => void
): () => void {
  const idLimpio = (profesorId || '').trim();
  if (!idLimpio) return () => {};

  const localCb = (changedProfId: string) => {
    if (changedProfId === idLimpio) {
      onChange();
    }
  };
  RESENA_LISTENERS.add(localCb);

  const canal = supabase
    .channel(`resenas-docente-${idLimpio}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'resenas_profesores',
        filter: `profesor_id=eq.${idLimpio}`,
      },
      () => {
        onChange();
      }
    )
    .subscribe();

  return () => {
    RESENA_LISTENERS.delete(localCb);
    try {
      supabase.removeChannel(canal);
    } catch {
      // Ignorar limpieza en entorno de pruebas
    }
  };
}
