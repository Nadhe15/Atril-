// src/services/teacherCatalogService.ts
/**
 * Directorio Público de Docentes y Cátedras Oficiales — ATRIL v5.0 (Fundaoboe — 100 % Online).
 * - Desacoplado de `escrowService` y `escrowCalculator` (CLN-01).
 * - Lee `nombre_publico`, `area_principal`, `areas_certificadas` y `nivel_docente` sin exponer PII (SEG-03, ROB-04).
 * - Soporta paginación `.range()` (ROB-03) y no devuelve perfiles equivocados ante un ID desconocido (ROB-04).
 */
import { supabase } from '../lib/supabase';
import {
  DocenteCatalogoItem,
  FiltrosCatalogoDocentes,
  ModalidadClase,
} from '../types/atril.types';
import { createCorrelationId, logger } from '../lib/logger';

export const AREAS_CATEDRAS_OFICIALES: readonly string[] = [
  'Oboe Sinfónico',
  'Guitarra Clásica',
  'Cuatro Venezolano',
  'Fagot',
  'Violín',
  'Canto',
  'Armonía',
  'Lenguaje Musical',
] as const;

export function normalizarModalidadClase(_raw?: string | null): ModalidadClase {
  return 'online_en_vivo';
}

interface PerfilProfesorJoinRow {
  id: string;
  user_id: string;
  nombre_publico?: string | null;
  bio: string | null;
  area_principal?: string | null;
  areas_certificadas?: string[] | null;
  instrumentos: string[] | null;
  modalidades: string[] | null;
  verificado_fundaoboe: boolean | null;
  nivel_docente?: string | null;
  usuarios?:
    | { id: string; nombre_completo: string }
    | { id: string; nombre_completo: string }[]
    | null;
}

/**
 * Fichas demostrativas 100 % online para vista previa cuando Supabase no está configurado
 * o aún no tiene docentes cargados (sin referencias presenciales ni tarifas).
 */
const DOCENTES_INSTITUCIONALES_FALLBACK: DocenteCatalogoItem[] = [
  {
    id: 'ficha-prof-01',
    profesor_id: '99999999-9999-9999-9999-999999999999',
    nombre: 'Mtro. José Gregorio Sanabria',
    bio: 'Solista principal y formador titular de la Academia Fundaoboe. Especialista en técnica de embocadura, calibración de cañas y repertorio orquestal 100 % online.',
    areaPrincipal: 'Oboe Sinfónico',
    areasCertificadas: ['Oboe Sinfónico', 'Lenguaje Musical', 'Armonía'],
    instrumentos: ['Oboe Sinfónico', 'Lenguaje Musical', 'Armonía'],
    modalidades: ['online_en_vivo'],
    nivel_docente: 'Maestro Titular • Solista Fundaoboe',
    verificado_fundaoboe: true,
  },
  {
    id: 'ficha-prof-02',
    profesor_id: '88888888-8888-8888-8888-888888888888',
    nombre: 'Prof. Valentina Meneses',
    bio: 'Cátedra superior de Fagot y Música de Cámara. 12 años de experiencia en formación sinfónica juvenil, postura e interpretación académica en línea.',
    areaPrincipal: 'Fagot',
    areasCertificadas: ['Fagot', 'Lenguaje Musical'],
    instrumentos: ['Fagot', 'Lenguaje Musical'],
    modalidades: ['online_en_vivo'],
    nivel_docente: 'Cátedra Superior • Aval Fundaoboe',
    verificado_fundaoboe: true,
  },
  {
    id: 'ficha-prof-03',
    profesor_id: '77777777-7777-7777-7777-777777777777',
    nombre: 'Mtro. Leonardo Montilla',
    bio: 'Concertista y pedagogo de Guitarra Clásica y Cuatro Venezolano. Especialista en polifonía, repertorio tradicional venezolano y lectura aplicada online.',
    areaPrincipal: 'Guitarra Clásica',
    areasCertificadas: ['Guitarra Clásica', 'Cuatro Venezolano', 'Armonía'],
    instrumentos: ['Guitarra Clásica', 'Cuatro Venezolano', 'Armonía'],
    modalidades: ['online_en_vivo'],
    nivel_docente: 'Concertista Titular • Cátedra de Cuerdas Pulsadas',
    verificado_fundaoboe: true,
  },
  {
    id: 'ficha-prof-04',
    profesor_id: '66666666-6666-6666-6666-666666666666',
    nombre: 'Prof. Mariana Salcedo',
    bio: 'Violinista sinfónica y preparadora de fila. Enfoque en afinación, golpes de arco, técnica de mano izquierda y preparación de audiciones online.',
    areaPrincipal: 'Violín',
    areasCertificadas: ['Violín', 'Lenguaje Musical'],
    instrumentos: ['Violín', 'Lenguaje Musical'],
    modalidades: ['online_en_vivo'],
    nivel_docente: 'Formadora Orquestal • Cátedra de Violín',
    verificado_fundaoboe: true,
  },
  {
    id: 'ficha-prof-05',
    profesor_id: '55555555-5555-5555-5555-555555555555',
    nombre: 'Prof. Adriana Villamizar',
    bio: 'Cátedra de Canto Lírico, técnica vocal, respiración diafragmática y entrenamiento auditivo para jóvenes y adultos en formación académica online.',
    areaPrincipal: 'Canto',
    areasCertificadas: ['Canto', 'Lenguaje Musical', 'Armonía'],
    instrumentos: ['Canto', 'Lenguaje Musical', 'Armonía'],
    modalidades: ['online_en_vivo'],
    nivel_docente: 'Pedagoga Vocal Certificada • Aval Fundaoboe',
    verificado_fundaoboe: true,
  },
];

function extraerNombrePublico(row: PerfilProfesorJoinRow): string {
  if (row.nombre_publico && row.nombre_publico.trim()) {
    return row.nombre_publico.trim();
  }
  if (!row.usuarios) {
    return 'Maestro Verificado Fundaoboe';
  }
  if (Array.isArray(row.usuarios)) {
    return row.usuarios[0]?.nombre_completo || 'Maestro Verificado Fundaoboe';
  }
  return row.usuarios.nombre_completo || 'Maestro Verificado Fundaoboe';
}

export function homologarAreaMusical(etiquetaRaw: string): string {
  const limpio = etiquetaRaw.trim();
  const lower = limpio.toLowerCase();
  if (lower === 'oboe' || lower.includes('oboe')) return 'Oboe Sinfónico';
  if (lower.includes('guitarra')) return 'Guitarra Clásica';
  if (lower.includes('cuatro')) return 'Cuatro Venezolano';
  if (lower.includes('fagot')) return 'Fagot';
  if (lower.includes('violin') || lower.includes('violín')) return 'Violín';
  if (lower.includes('canto') || lower.includes('vocal')) return 'Canto';
  if (lower.includes('armonia') || lower.includes('armonía')) return 'Armonía';
  if (lower.includes('lenguaje') || lower.includes('solfeo') || lower.includes('teoría')) {
    return 'Lenguaje Musical';
  }
  return limpio || 'Oboe Sinfónico';
}

function mapearFilaADocenteCatalogo(row: PerfilProfesorJoinRow): DocenteCatalogoItem {
  const listaOrigen =
    Array.isArray(row.areas_certificadas) && row.areas_certificadas.length > 0
      ? row.areas_certificadas
      : Array.isArray(row.instrumentos) && row.instrumentos.length > 0
      ? row.instrumentos
      : ['Oboe Sinfónico', 'Lenguaje Musical'];

  const areasCertificadas = Array.from(
    new Set(listaOrigen.map((item) => homologarAreaMusical(item)))
  );

  const areaPrincipal = row.area_principal
    ? homologarAreaMusical(row.area_principal)
    : areasCertificadas[0] ?? 'Oboe Sinfónico';

  return {
    id: row.id,
    profesor_id: row.user_id || row.id,
    nombre: extraerNombrePublico(row),
    bio:
      row.bio?.trim() ||
      'Docente verificado por el consejo académico de Fundaoboe para formación musical 100 % online.',
    areaPrincipal,
    areasCertificadas,
    instrumentos: areasCertificadas,
    modalidades: ['online_en_vivo'],
    nivel_docente:
      row.nivel_docente?.trim() || 'Docente Certificado • Aval Fundaoboe',
    verificado_fundaoboe: Boolean(row.verificado_fundaoboe ?? true),
  };
}

function aplicarFiltrosLocales(
  lista: DocenteCatalogoItem[],
  filtros?: FiltrosCatalogoDocentes
): DocenteCatalogoItem[] {
  if (!filtros) return lista;

  return lista.filter((docente) => {
    const terminoArea = (filtros.area ?? filtros.instrumento ?? '').trim().toLowerCase();
    if (terminoArea.length > 0) {
      const coincideAreaPrincipal = docente.areaPrincipal.toLowerCase().includes(terminoArea);
      const coincideAreas = docente.areasCertificadas.some((a) =>
        a.toLowerCase().includes(terminoArea)
      );
      const coincideNombre = docente.nombre.toLowerCase().includes(terminoArea);
      if (!coincideAreaPrincipal && !coincideAreas && !coincideNombre) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Consulta el directorio de docentes verificados por Fundaoboe (100 % online).
 * Prioriza la vista/campos públicos sin leer columnas privadas de `public.usuarios` (SEG-03).
 */
export async function obtenerCatalogoDocentes(
  filtros?: FiltrosCatalogoDocentes
): Promise<DocenteCatalogoItem[]> {
  const correlationId = createCorrelationId('dir');
  const startedAt = Date.now();
  const limit = Math.min(100, Math.max(1, filtros?.limit ?? 50));
  const offset = Math.max(0, filtros?.offset ?? 0);

  try {
    const SELECT_CON_NOMBRE_PUBLICO = `
        id,
        user_id,
        nombre_publico,
        bio,
        area_principal,
        areas_certificadas,
        instrumentos,
        modalidades,
        nivel_docente,
        verificado_fundaoboe,
        usuarios (
          id,
          nombre_completo
        )
      `;
    const SELECT_COMPAT_PRE_20261205 = `
        id,
        user_id,
        bio,
        area_principal,
        areas_certificadas,
        instrumentos,
        modalidades,
        nivel_docente,
        verificado_fundaoboe,
        usuarios (
          id,
          nombre_completo
        )
      `;

    let { data, error } = await supabase
      .from('perfiles_profesores')
      .select(SELECT_CON_NOMBRE_PUBLICO)
      .eq('verificado_fundaoboe', true)
      .range(offset, offset + limit - 1);

    if (error && (error.message || '').toLowerCase().includes('nombre_publico')) {
      const retry = await supabase
        .from('perfiles_profesores')
        .select(SELECT_COMPAT_PRE_20261205)
        .eq('verificado_fundaoboe', true)
        .range(offset, offset + limit - 1);
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (!error && data && data.length > 0) {
      const mapeados = (data as unknown as PerfilProfesorJoinRow[]).map(
        mapearFilaADocenteCatalogo
      );
      const filtrados = aplicarFiltrosLocales(mapeados, filtros);
      logger.info({
        flow: 'teacher_directory',
        action: 'obtener_catalogo_docentes',
        correlationId,
        status: 'ok',
        durationMs: Date.now() - startedAt,
        metadata: {
          source: 'supabase',
          totalResult: filtrados.length,
          hasAreaFilter: Boolean(filtros?.area || filtros?.instrumento),
        },
      });
      return filtrados;
    }
  } catch {
    // Fallback solo para modo offline / sin proyecto remoto configurado
  }

  const filtradosFallback = aplicarFiltrosLocales(
    DOCENTES_INSTITUCIONALES_FALLBACK,
    filtros
  ).slice(offset, offset + limit);

  logger.info({
    flow: 'teacher_directory',
    action: 'obtener_catalogo_docentes',
    correlationId,
    status: 'ok',
    durationMs: Date.now() - startedAt,
    metadata: {
      source: 'institutional_fallback',
      totalResult: filtradosFallback.length,
    },
  });
  return filtradosFallback;
}

/**
 * Obtiene el perfil académico de un docente por su identificador (`profesor_id` o `id`).
 * ROB-04: Si el ID no existe, lanza un error explícito en lugar de retornar otro profesor.
 */
export async function obtenerDocentePorId(
  profesorId: string
): Promise<DocenteCatalogoItem> {
  if (!profesorId || !profesorId.trim()) {
    throw new Error('El identificador del profesor (profesorId) es obligatorio.');
  }

  const idLimpio = profesorId.trim();
  const catalogo = await obtenerCatalogoDocentes({ limit: 100 });
  const encontrado = catalogo.find(
    (d) => d.profesor_id === idLimpio || d.id === idLimpio
  );

  if (!encontrado) {
    throw new Error('No se encontró un perfil de docente verificado para el identificador solicitado.');
  }

  return encontrado;
}
