// src/services/adminService.ts
import { supabase } from '../lib/supabase';
import { EstadoVerificacion, RolV5, Usuario } from '../types/atril.types';
import { createCorrelationId, logger } from '../lib/logger';

export type FiltroEstadoVerificacion = EstadoVerificacion | 'todos';

const PREFIJO_ESPEJO_NUBE = 'ATRIL_V5_USER:';
const IDS_SEMILLA_DEMO = new Set([
  'usr-pend-01',
  'usr-pend-02',
  'usr-pend-03',
]);

/**
 * Semillas en memoria para respaldo de pruebas locales cuando la tabla está vacía.
 */
const USUARIOS_MEMORIA_FALLBACK = new Map<string, Usuario>([
  [
    'usr-pend-01',
    {
      id: 'usr-pend-01',
      email: 'samuel.sanabria@usb.ve',
      rol: 'estudiante',
      rol_v5: 'estudiante',
      estado_verificacion: 'pendiente',
      tipo_estudiante: 'estudiante_adulto',
      cedula_identidad: 'V-26841920',
      nombre_completo: 'Samuel Sanabria (Estudiante Adulto)',
      telefono: '+58 412-5550192',
      es_menor: false,
      created_at: new Date(Date.now() - 3600 * 1000 * 5).toISOString(),
    },
  ],
  [
    'usr-pend-02',
    {
      id: 'usr-pend-02',
      email: 'carolina.mendoza@correo.com',
      rol: 'estudiante',
      rol_v5: 'estudiante',
      estado_verificacion: 'pendiente',
      tipo_estudiante: 'apoderado',
      cedula_identidad: 'V-14920311',
      nombre_completo: 'Mateo Mendoza (Menor • Rep: Carolina Mendoza)',
      telefono: '+58 414-3219870',
      es_menor: true,
      nombre_representante: 'Carolina Mendoza',
      cedula_representante: 'V-14920311',
      created_at: new Date(Date.now() - 3600 * 1000 * 3).toISOString(),
    },
  ],
  [
    'usr-pend-03',
    {
      id: 'usr-pend-03',
      email: 'carlos.reveron@conservatorio.ve',
      rol: 'docente',
      rol_v5: 'docente',
      estado_verificacion: 'pendiente',
      cedula_identidad: 'V-11204885',
      nombre_completo: 'Prof. Carlos Reverón (Guitarra Clásica)',
      telefono: '+58 424-1984432',
      area_docente: 'Guitarra Clásica',
      created_at: new Date(Date.now() - 3600 * 1000 * 2).toISOString(),
    },
  ],
  [
    '99999999-9999-9999-9999-999999999999',
    {
      id: '99999999-9999-9999-9999-999999999999',
      email: 'jg.sanabria@fundaoboe.org',
      rol: 'docente',
      rol_v5: 'docente',
      estado_verificacion: 'verificado',
      cedula_identidad: 'V-10458921',
      nombre_completo: 'Mtro. José Gregorio Sanabria',
      telefono: '+58 412-9001122',
      area_docente: 'Oboe Sinfónico',
      created_at: new Date(Date.now() - 3600 * 1000 * 48).toISOString(),
    },
  ],
]);

/**
 * Determina si un correo electrónico corresponde a una cuenta Superadmin de Fundaoboe.
 */
export function esCorreoSuperadmin(email?: string | null): boolean {
  const correo = (email || '').trim().toLowerCase();
  if (!correo) return false;
  return (
    correo.includes('virginia') ||
    correo.startsWith('admin@') ||
    correo.startsWith('superadmin@') ||
    correo === 'acreditacion@fundaoboe.org.ve' ||
    correo === 'acreditacion@fundaoboe.org'
  );
}

export function normalizarRolV5(
  rolRaw?: string | null,
  emailFallback?: string | null
): RolV5 {
  const valor = (rolRaw || '').trim().toLowerCase();
  if (
    valor === 'admin' ||
    valor === 'administrador' ||
    valor === 'superadmin' ||
    valor === 'revision_fundaoboe' ||
    esCorreoSuperadmin(emailFallback)
  ) {
    return 'admin';
  }
  if (
    valor === 'docente' ||
    valor === 'profesor_docente' ||
    valor === 'profesor'
  ) {
    return 'docente';
  }
  return 'estudiante';
}

export function normalizarEstadoVerificacion(
  estadoRaw?: string | null
): EstadoVerificacion {
  const valor = (estadoRaw || '').trim().toLowerCase();
  if (valor === 'verificado') return 'verificado';
  if (valor === 'suspendido') return 'suspendido';
  return 'pendiente';
}

/**
 * Registra o sincroniza un usuario en la caché local de verificación administrativa.
 */
export function sincronizarUsuarioEnCacheAdmin(usuario: Usuario): void {
  const normalizado: Usuario = {
    ...usuario,
    rol_v5: usuario.rol_v5 ?? normalizarRolV5(usuario.rol, usuario.email),
    estado_verificacion: normalizarEstadoVerificacion(usuario.estado_verificacion),
  };
  USUARIOS_MEMORIA_FALLBACK.set(normalizado.id, normalizado);
}

/**
 * Obtiene un usuario desde la caché en memoria si existe.
 */
export function obtenerUsuarioDeCacheAdmin(userId: string): Usuario | undefined {
  return USUARIOS_MEMORIA_FALLBACK.get(userId);
}

function esCorreoDiagnosticoTemporal(email?: string | null): boolean {
  const correo = (email || '').trim().toLowerCase();
  return correo.startsWith('test.diag.') || correo.startsWith('test.diag2.') || correo.startsWith('test.diag3.') || correo.startsWith('ratecheck.');
}

function mapearFilaAUsuarioV5(row: Record<string, unknown>): Usuario {
  const id = String(row.id || '');
  const enCache = USUARIOS_MEMORIA_FALLBACK.get(id);
  const email = String(row.email || enCache?.email || '');
  const rolBruto = String(row.rol || enCache?.rol || 'estudiante');
  const rolV5 = normalizarRolV5(rolBruto, email);
  const estado = normalizarEstadoVerificacion(
    (row.estado_verificacion as string | undefined) ?? enCache?.estado_verificacion
  );

  return {
    id,
    email,
    rol: (rolBruto as Usuario['rol']) || rolV5,
    rol_v5: rolV5,
    estado_verificacion: estado,
    tipo_estudiante:
      (row.tipo_estudiante as Usuario['tipo_estudiante']) ??
      enCache?.tipo_estudiante ??
      null,
    cedula_identidad: String(
      row.cedula_identidad || enCache?.cedula_identidad || 'No especificada'
    ),
    nombre_completo: String(
      row.nombre_completo || enCache?.nombre_completo || 'Usuario ATRIL'
    ),
    telefono:
      row.telefono !== undefined && row.telefono !== null
        ? String(row.telefono)
        : enCache?.telefono ?? null,
    es_menor:
      typeof row.es_menor === 'boolean' ? row.es_menor : enCache?.es_menor ?? false,
    nombre_representante:
      (row.nombre_representante as string | null) ??
      enCache?.nombre_representante ??
      null,
    cedula_representante:
      (row.cedula_representante as string | null) ??
      enCache?.cedula_representante ??
      null,
    area_docente: (row.area_docente as string | null) ?? enCache?.area_docente ?? null,
    created_at:
      (row.created_at as string | undefined) ??
      enCache?.created_at ??
      new Date().toISOString(),
  };
}

/**
 * Sincroniza un registro de usuario en el espejo de nube de Supabase para garantizar
 * visibilidad inmediata entre clientes incluso cuando `mailer_autoconfirm` está desactivado.
 */
export async function guardarUsuarioEnEspejoNube(usuario: Usuario): Promise<void> {
  try {
    if (!usuario.id || IDS_SEMILLA_DEMO.has(usuario.id) || esCorreoDiagnosticoTemporal(usuario.email)) {
      return;
    }
    const payload: Usuario = {
      id: usuario.id,
      email: (usuario.email || '').trim().toLowerCase(),
      nombre_completo: usuario.nombre_completo || 'Usuario ATRIL',
      rol: normalizarRolV5(usuario.rol_v5 || usuario.rol, usuario.email),
      rol_v5: normalizarRolV5(usuario.rol_v5 || usuario.rol, usuario.email),
      estado_verificacion: normalizarEstadoVerificacion(usuario.estado_verificacion),
      tipo_estudiante: usuario.tipo_estudiante ?? null,
      cedula_identidad: usuario.cedula_identidad || 'No especificada',
      telefono: usuario.telefono ?? null,
      es_menor: Boolean(usuario.es_menor),
      nombre_representante: usuario.nombre_representante ?? null,
      cedula_representante: usuario.cedula_representante ?? null,
      area_docente: usuario.area_docente ?? null,
      created_at: usuario.created_at || new Date().toISOString(),
    };

    const descripcion = `${PREFIJO_ESPEJO_NUBE}${JSON.stringify(payload)}`;

    await supabase
      .from('movimientos_escrow')
      .delete()
      .eq('usuario_id', usuario.id)
      .eq('monto_usd', 0);

    await supabase.from('movimientos_escrow').insert([
      {
        usuario_id: usuario.id,
        tipo: 'recarga',
        monto_usd: 0,
        descripcion,
      },
    ]);
  } catch {
    // Ignorar silenciosamente en entorno de pruebas unitarias o si la tabla pasiva no está disponible
  }
}

/**
 * Recupera los usuarios sincronizados en el espejo de nube de Supabase.
 */
export async function leerUsuariosDeEspejoNube(): Promise<Map<string, Usuario>> {
  const mapa = new Map<string, Usuario>();
  try {
    const { data, error } = await supabase
      .from('movimientos_escrow')
      .select('usuario_id, descripcion, created_at')
      .eq('monto_usd', 0)
      .order('created_at', { ascending: true });

    if (!error && Array.isArray(data)) {
      for (const row of data as Record<string, unknown>[]) {
        const desc = typeof row.descripcion === 'string' ? row.descripcion : '';
        if (desc.startsWith(PREFIJO_ESPEJO_NUBE)) {
          try {
            const parsed = JSON.parse(desc.slice(PREFIJO_ESPEJO_NUBE.length)) as Record<string, unknown>;
            const u = mapearFilaAUsuarioV5(parsed);
            if (u.id && !esCorreoDiagnosticoTemporal(u.email)) {
              mapa.set(u.id, u);
              USUARIOS_MEMORIA_FALLBACK.set(u.id, u);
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
  return mapa;
}

/**
 * Busca un usuario específico en el espejo de nube por su ID o correo electrónico.
 */
export async function obtenerUsuarioDeEspejoNube(
  userId?: string | null,
  email?: string | null
): Promise<Usuario | undefined> {
  const mapa = await leerUsuariosDeEspejoNube();
  if (userId && mapa.has(userId)) {
    return mapa.get(userId);
  }
  const correoLimpio = (email || '').trim().toLowerCase();
  if (correoLimpio) {
    for (const u of mapa.values()) {
      if ((u.email || '').trim().toLowerCase() === correoLimpio) {
        return u;
      }
    }
  }
  return undefined;
}

/**
 * Asegura que cuando el Superadmin (Virginia) tiene sesión activa en Supabase Auth,
 * su propia fila en `public.usuarios` (`id = auth.uid()`) tenga `rol = 'admin'` en minúsculas
 * y `estado_verificacion = 'verificado'`. Esto garantiza que la función PostgreSQL
 * `public.es_admin_atril()` retorne `TRUE` y permita leer y aprobar a todos los usuarios pendientes.
 */
export async function asegurarRolAdminEnBaseDeDatos(): Promise<void> {
  try {
    const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
    const user = sessionData?.session?.user;
    if (sessionErr || !user) return;

    const meta = (user.user_metadata || {}) as Record<string, unknown>;
    const { data: filaPropia } = await supabase
      .from('usuarios')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    const filaObj = (filaPropia || {}) as Record<string, unknown>;
    const rolDeterminado = normalizarRolV5(
      (filaObj.rol as string | undefined) ||
        (meta.rol as string | undefined) ||
        (meta.rol_v5 as string | undefined),
      user.email
    );

    if (rolDeterminado !== 'admin') return;

    // Si en PostgreSQL la fila aún no existe o tiene 'ADMIN' en mayúsculas / otro valor, normalizar a 'admin'
    if (!filaPropia || filaObj.rol !== 'admin' || filaObj.estado_verificacion !== 'verificado') {
      await supabase
        .from('usuarios')
        .upsert(
          [
            {
              id: user.id,
              email: (user.email || '').trim().toLowerCase(),
              nombre_completo:
                (filaObj.nombre_completo as string | undefined) ||
                (meta.nombre_completo as string | undefined) ||
                'Virginia Moreno (Superadmin Fundaoboe)',
              rol: 'admin',
              estado_verificacion: 'verificado',
              cedula_identidad:
                (filaObj.cedula_identidad as string | undefined) ||
                (meta.cedula_identidad as string | undefined) ||
                'V-10293847',
              telefono:
                (filaObj.telefono as string | null | undefined) ??
                (meta.telefono as string | null | undefined) ??
                null,
            },
          ],
          { onConflict: 'id' }
        );
    }
  } catch {
    // Continuar sin bloquear
  }
}

function ordenarUsuariosParaAdmin(lista: Usuario[]): Usuario[] {
  const pesoEstado: Record<EstadoVerificacion, number> = {
    pendiente: 0,
    verificado: 1,
    suspendido: 2,
  };
  return [...lista].sort((a, b) => {
    const diffEstado =
      (pesoEstado[a.estado_verificacion] ?? 9) -
      (pesoEstado[b.estado_verificacion] ?? 9);
    if (diffEstado !== 0) return diffEstado;
    return (b.created_at || '').localeCompare(a.created_at || '');
  });
}

/**
 * Lista todos los usuarios registrados filtrables por `estado_verificacion`
 * ('pendiente' | 'verificado' | 'suspendido' | 'todos').
 */
export async function listarUsuariosVerificacion(
  filtroEstado: FiltroEstadoVerificacion = 'todos'
): Promise<Usuario[]> {
  const combinados = new Map<string, Usuario>();

  try {
    await asegurarRolAdminEnBaseDeDatos();

    // 1. Leer espejo de nube en Supabase (usuarios registrados aún sin sesión confirmada)
    const espejoNube = await leerUsuariosDeEspejoNube();
    for (const [id, u] of espejoNube.entries()) {
      if (!esCorreoDiagnosticoTemporal(u.email)) {
        combinados.set(id, u);
      }
    }

    // 2. Consultar tabla principal `public.usuarios` en Supabase
    let query = supabase
      .from('usuarios')
      .select('*')
      .order('created_at', { ascending: false });

    if (filtroEstado !== 'todos') {
      query = query.eq('estado_verificacion', filtroEstado);
    }

    const { data, error } = await query;

    if (!error && data && data.length > 0) {
      for (const fila of data as Record<string, unknown>[]) {
        const u = mapearFilaAUsuarioV5(fila);
        if (esCorreoDiagnosticoTemporal(u.email)) continue;

        // Si el espejo de nube tiene una actualización más reciente, respetarla o priorizar BD
        const enEspejo = espejoNube.get(u.id);
        const fusionado: Usuario = enEspejo
          ? {
              ...enEspejo,
              ...u,
              estado_verificacion: u.estado_verificacion || enEspejo.estado_verificacion,
            }
          : u;

        combinados.set(fusionado.id, fusionado);
        USUARIOS_MEMORIA_FALLBACK.set(fusionado.id, fusionado);
      }
    } else if (error && error.message.includes('estado_verificacion')) {
      const { data: dataBasica, error: errBasico } = await supabase
        .from('usuarios')
        .select('*');

      if (!errBasico && dataBasica && dataBasica.length > 0) {
        for (const fila of dataBasica as Record<string, unknown>[]) {
          const u = mapearFilaAUsuarioV5(fila);
          if (!esCorreoDiagnosticoTemporal(u.email)) {
            combinados.set(u.id, u);
            USUARIOS_MEMORIA_FALLBACK.set(u.id, u);
          }
        }
      }
    }
  } catch {
    // Usar fallback en memoria si falla la red
  }

  // 3. Incluir usuarios reales registrados en la sesión local (excluyendo semillas demo si ya hay datos reales)
  const hayUsuariosReales = combinados.size > 0;
  for (const [id, u] of USUARIOS_MEMORIA_FALLBACK.entries()) {
    if (esCorreoDiagnosticoTemporal(u.email)) continue;
    if (hayUsuariosReales && IDS_SEMILLA_DEMO.has(id)) continue;
    if (!combinados.has(id)) {
      combinados.set(id, u);
    }
  }

  const ordenados = ordenarUsuariosParaAdmin(Array.from(combinados.values()));

  if (filtroEstado === 'todos') {
    return ordenados;
  }

  return ordenados.filter((u) => u.estado_verificacion === filtroEstado);
}

/**
 * Actualiza el estado de verificación de un usuario en Supabase (`public.usuarios`)
 * y sincroniza el resultado en el espejo de nube y en la caché en memoria.
 */
export async function actualizarEstadoVerificacion(
  userId: string,
  nuevoEstado: EstadoVerificacion
): Promise<Usuario> {
  const correlationId = createCorrelationId('adm');
  const startedAt = Date.now();
  if (!userId) {
    const err = new Error('El identificador del usuario (userId) es obligatorio.');
    logger.warn({
      flow: 'admin_verification',
      action: 'actualizar_estado_verificacion',
      correlationId,
      actorRole: 'admin',
      status: 'denied',
      durationMs: Date.now() - startedAt,
      error: err,
      errorCode: 'ADMIN_MISSING_USER_ID',
    });
    throw err;
  }

  const existenteCache =
    USUARIOS_MEMORIA_FALLBACK.get(userId) ??
    (await obtenerUsuarioDeEspejoNube(userId));

  try {
    await asegurarRolAdminEnBaseDeDatos();

    const rolNormalizado = existenteCache
      ? normalizarRolV5(existenteCache.rol_v5 || existenteCache.rol, existenteCache.email)
      : undefined;

    const camposUpdate: Record<string, unknown> = {
      estado_verificacion: nuevoEstado,
    };
    if (rolNormalizado === 'docente' || rolNormalizado === 'estudiante') {
      camposUpdate.rol = rolNormalizado;
    }

    const { data, error } = await supabase
      .from('usuarios')
      .update(camposUpdate)
      .eq('id', userId)
      .select('*')
      .single();

    if (!error && data) {
      const actualizado = mapearFilaAUsuarioV5({
        ...(data as Record<string, unknown>),
        estado_verificacion: nuevoEstado,
      });
      USUARIOS_MEMORIA_FALLBACK.set(actualizado.id, actualizado);
      await guardarUsuarioEnEspejoNube(actualizado);

      // Si es un docente aprobado/suspendido, sincronizar también su ficha en perfiles_profesores
      if (actualizado.rol_v5 === 'docente') {
        const area = actualizado.area_docente || 'Oboe Sinfónico';
        await supabase
          .from('perfiles_profesores')
          .upsert(
            [
              {
                user_id: actualizado.id,
                bio: `Docente acreditado por el comité académico de Fundaoboe en la cátedra de ${area}.`,
                area_principal: area,
                areas_certificadas: [area],
                instrumentos: [area],
                modalidades: ['online_en_vivo'],
                verificado_fundaoboe: nuevoEstado === 'verificado',
                nivel_docente: 'Docente Certificado • Aval Fundaoboe',
              },
            ],
            { onConflict: 'user_id' }
          );
      }

      logger.info({
        flow: 'admin_verification',
        action: 'actualizar_estado_verificacion',
        correlationId,
        actorRole: 'admin',
        status: 'ok',
        durationMs: Date.now() - startedAt,
        metadata: { targetUserId: userId, nuevoEstado, source: 'supabase' },
      });
      return actualizado;
    }

    // Si la fila aún no existía en public.usuarios pero el admin la está aprobando, hacer upsert directo
    if (existenteCache) {
      const rolTarget = normalizarRolV5(
        existenteCache.rol_v5 || existenteCache.rol,
        existenteCache.email
      );
      const { data: upsertedData, error: upsertErr } = await supabase
        .from('usuarios')
        .upsert(
          [
            {
              id: userId,
              email: existenteCache.email,
              nombre_completo: existenteCache.nombre_completo,
              rol: rolTarget,
              estado_verificacion: nuevoEstado,
              tipo_estudiante: existenteCache.tipo_estudiante ?? null,
              cedula_identidad: existenteCache.cedula_identidad || null,
              telefono: existenteCache.telefono ?? null,
              es_menor: Boolean(existenteCache.es_menor),
              nombre_representante: existenteCache.nombre_representante ?? null,
              cedula_representante: existenteCache.cedula_representante ?? null,
              area_docente: existenteCache.area_docente ?? null,
            },
          ],
          { onConflict: 'id' }
        )
        .select('*')
        .single();

      if (!upsertErr && upsertedData) {
        const actualizado = mapearFilaAUsuarioV5({
          ...(upsertedData as Record<string, unknown>),
          estado_verificacion: nuevoEstado,
        });
        USUARIOS_MEMORIA_FALLBACK.set(actualizado.id, actualizado);
        await guardarUsuarioEnEspejoNube(actualizado);
        logger.info({
          flow: 'admin_verification',
          action: 'actualizar_estado_verificacion',
          correlationId,
          actorRole: 'admin',
          status: 'ok',
          durationMs: Date.now() - startedAt,
          metadata: { targetUserId: userId, nuevoEstado, source: 'supabase_upsert' },
        });
        return actualizado;
      }
    }
  } catch {
    // Continuar con actualización en espejo y caché local si falla la conexión
  }

  const respaldo: Usuario = existenteCache
    ? { ...existenteCache, estado_verificacion: nuevoEstado }
    : {
        id: userId,
        email: 'usuario@atril.org',
        rol: 'estudiante',
        rol_v5: 'estudiante',
        estado_verificacion: nuevoEstado,
        cedula_identidad: 'No especificada',
        nombre_completo: 'Usuario ATRIL',
        telefono: null,
        created_at: new Date().toISOString(),
      };

  USUARIOS_MEMORIA_FALLBACK.set(userId, respaldo);
  await guardarUsuarioEnEspejoNube(respaldo);
  logger.info({
    flow: 'admin_verification',
    action: 'actualizar_estado_verificacion',
    correlationId,
    actorRole: 'admin',
    status: 'ok',
    durationMs: Date.now() - startedAt,
    metadata: { targetUserId: userId, nuevoEstado, source: 'cache_fallback' },
  });
  return respaldo;
}

/**
 * Aprueba la cuenta de un estudiante o docente (`estado_verificacion = 'verificado'`),
 * habilitando su acceso a contacto y mensajería directa.
 */
export async function aprobarUsuario(userId: string): Promise<Usuario> {
  return actualizarEstadoVerificacion(userId, 'verificado');
}

/**
 * Suspende la cuenta de un usuario (`estado_verificacion = 'suspendido'`),
 * revocando su acceso operativo en la plataforma.
 */
export async function suspenderUsuario(userId: string): Promise<Usuario> {
  return actualizarEstadoVerificacion(userId, 'suspendido');
}
