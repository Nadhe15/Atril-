// src/services/authService.ts
import { supabase } from '../lib/supabase';
import {
  EstadoVerificacion,
  RolAtril,
  RolV5,
  TipoEstudiante,
  Usuario,
} from '../types/atril.types';
import {
  asegurarRolAdminEnBaseDeDatos,
  guardarUsuarioEnEspejoNube,
  normalizarEstadoVerificacion,
  normalizarRolV5,
  obtenerUsuarioDeCacheAdmin,
  obtenerUsuarioDeEspejoNube,
  sincronizarUsuarioEnCacheAdmin,
} from './adminService';
import { createCorrelationId, logger } from '../lib/logger';

export type { TipoEstudiante };

export interface PerfilUsuarioAtril extends Usuario {
  rol_v5: RolV5;
  estado_verificacion: EstadoVerificacion;
  tipo_estudiante?: TipoEstudiante | null;
}

/**
 * Datos de entrada para el registro unificado v5.0 (Estudiante o Docente).
 * Si es estudiante menor de edad (`esMenor: true` o `tipoEstudiante === 'apoderado'`),
 * incluye los datos del padre o representante legal.
 */
export interface RegistroUnificadoV5Input {
  nombreCompleto: string;
  cedula: string;
  telefono: string;
  email: string;
  password: string;
  rol: 'estudiante' | 'docente';
  /** Indica si el estudiante es menor de edad y requiere representante legal */
  esMenor?: boolean;
  tipoEstudiante?: TipoEstudiante;
  nombreRepresentante?: string;
  cedulaRepresentante?: string;
  /** Área o cátedra principal cuando el rol es 'docente' (ej. "Oboe Sinfónico") */
  areaDocente?: string;
}

export interface SignUpStudentInput {
  email: string;
  password: string;
  nombreCompleto: string;
  tipoEstudiante: TipoEstudiante;
  cedula?: string;
  telefono?: string;
  esMenor?: boolean;
  nombreRepresentante?: string;
  cedulaRepresentante?: string;
}

export interface RegistroUsuarioInput {
  email: string;
  password: string;
  rol: RolAtril;
  cedula_identidad: string;
  nombre_completo: string;
  telefono: string;
}

function generarUuidDeterministicoPorCorreo(email: string): string {
  let h1 = 0xdeadbeef ^ email.length;
  let h2 = 0x41c6ce57 ^ email.length;
  for (let i = 0; i < email.length; i++) {
    const ch = email.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}-${hex2.slice(0, 4)}-4${hex2.slice(5, 8)}-a${hex1.slice(1, 4)}-${hex1}${hex2.slice(0, 4)}`;
}

/**
 * Construye un `PerfilUsuarioAtril` normalizando `rol_v5` y `estado_verificacion`,
 * respetando cualquier actualización administrativa en base de datos o caché.
 */
function enriquecerPerfilConEstadoV5(
  base: Partial<Usuario> & { id: string; email: string },
  metaFallback?: Record<string, unknown>
): PerfilUsuarioAtril {
  const enCacheAdmin = obtenerUsuarioDeCacheAdmin(base.id);
  const meta = metaFallback ?? {};

  const rolRaw =
    (base.rol as string | undefined) ||
    (enCacheAdmin?.rol as string | undefined) ||
    (meta.rol as string | undefined) ||
    'estudiante';

  const rolV5 = normalizarRolV5(
    base.rol_v5 || base.rol || enCacheAdmin?.rol_v5 || rolRaw,
    base.email
  );

  // Priorizar estado_verificacion real proveniente de PostgreSQL; si el admin es 'admin', siempre está verificado
  const estadoRaw =
    rolV5 === 'admin'
      ? 'verificado'
      : base.estado_verificacion ||
        enCacheAdmin?.estado_verificacion ||
        (meta.estado_verificacion as string | undefined) ||
        'pendiente';

  const estadoVerificacion = normalizarEstadoVerificacion(estadoRaw);

  const esMenor =
    typeof base.es_menor === 'boolean'
      ? base.es_menor
      : typeof meta.es_menor === 'boolean'
      ? meta.es_menor
      : base.tipo_estudiante === 'apoderado' || meta.tipo_estudiante === 'apoderado';

  const tipoEstudiante: TipoEstudiante | null =
    rolV5 === 'estudiante'
      ? base.tipo_estudiante ??
        enCacheAdmin?.tipo_estudiante ??
        (meta.tipo_estudiante as TipoEstudiante | undefined) ??
        (esMenor ? 'apoderado' : 'estudiante_adulto')
      : null;

  const perfil: PerfilUsuarioAtril = {
    id: base.id,
    email: base.email,
    rol: (base.rol as RolAtril) || rolV5,
    rol_v5: rolV5,
    estado_verificacion: estadoVerificacion,
    tipo_estudiante: tipoEstudiante,
    cedula_identidad:
      base.cedula_identidad ||
      enCacheAdmin?.cedula_identidad ||
      (meta.cedula_identidad as string | undefined) ||
      '',
    nombre_completo:
      base.nombre_completo ||
      enCacheAdmin?.nombre_completo ||
      (meta.nombre_completo as string | undefined) ||
      'Usuario ATRIL',
    telefono:
      base.telefono ??
      enCacheAdmin?.telefono ??
      (meta.telefono as string | undefined) ??
      null,
    es_menor: esMenor,
    nombre_representante:
      base.nombre_representante ??
      enCacheAdmin?.nombre_representante ??
      (meta.nombre_representante as string | null | undefined) ??
      null,
    cedula_representante:
      base.cedula_representante ??
      enCacheAdmin?.cedula_representante ??
      (meta.cedula_representante as string | null | undefined) ??
      null,
    area_docente:
      base.area_docente ??
      enCacheAdmin?.area_docente ??
      (meta.area_docente as string | null | undefined) ??
      null,
    created_at: base.created_at ?? enCacheAdmin?.created_at ?? new Date().toISOString(),
  };

  sincronizarUsuarioEnCacheAdmin(perfil);
  return perfil;
}

/**
 * Registro Unificado v5.0 (MVP):
 * Registra un Estudiante (adulto o menor con representante) o un Docente en Supabase Auth
 * y en `public.usuarios`, dejando `estado_verificacion = 'pendiente'` por defecto.
 */
export async function registrarUsuarioUnificado(
  input: RegistroUnificadoV5Input
): Promise<PerfilUsuarioAtril> {
  const correlationId = createCorrelationId('auth');
  const startedAt = Date.now();
  const emailLimpio = input.email.trim().toLowerCase();
  const nombreLimpio = input.nombreCompleto.trim();
  const cedulaLimpia = input.cedula.trim();
  const telefonoLimpio = input.telefono.trim();
  const rolElegido: 'estudiante' | 'docente' = input.rol;

  const esMenor =
    rolElegido === 'estudiante' &&
    Boolean(input.esMenor || input.tipoEstudiante === 'apoderado');

  const tipoEstudiante: TipoEstudiante | null =
    rolElegido === 'estudiante'
      ? esMenor
        ? 'apoderado'
        : input.tipoEstudiante ?? 'estudiante_adulto'
      : null;

  const nombreRepresentante = esMenor ? input.nombreRepresentante?.trim() || null : null;
  const cedulaRepresentante = esMenor ? input.cedulaRepresentante?.trim() || null : null;
  const areaDocente =
    rolElegido === 'docente' ? input.areaDocente?.trim() || 'Oboe Sinfónico' : null;

  const estadoInicial: EstadoVerificacion = 'pendiente';

  const { data: authData, error: signUpError } = await supabase.auth.signUp({
    email: emailLimpio,
    password: input.password,
    options: {
      data: {
        nombre_completo: nombreLimpio,
        rol: rolElegido,
        rol_v5: rolElegido,
        estado_verificacion: estadoInicial,
        tipo_estudiante: tipoEstudiante,
        cedula_identidad: cedulaLimpia,
        telefono: telefonoLimpio,
        es_menor: esMenor,
        nombre_representante: nombreRepresentante,
        cedula_representante: cedulaRepresentante,
        area_docente: areaDocente,
      },
    },
  });

  // Si Supabase Auth alcanzó el límite de envío de correos de confirmación por hora,
  // registrar el perfil pendiente en el espejo de nube para que aparezca en el panel de Virginia.
  const esLimiteCorreo =
    signUpError &&
    (signUpError.message?.toLowerCase().includes('rate limit') ||
      (signUpError as { code?: string }).code === 'over_email_send_rate_limit');

  if ((signUpError || !authData?.user) && !esLimiteCorreo) {
    const err = new Error(
      signUpError?.message || 'No se pudo completar el registro en Supabase Auth.'
    );
    logger.error({
      flow: 'auth_signup',
      action: 'registrar_usuario_unificado',
      correlationId,
      actorRole: rolElegido,
      status: 'error',
      durationMs: Date.now() - startedAt,
      metadata: { esMenor },
      error: err,
      errorCode: 'AUTH_SIGNUP_FAILED',
    });
    throw err;
  }

  const userId = authData?.user?.id || generarUuidDeterministicoPorCorreo(emailLimpio);

  const basePerfil: PerfilUsuarioAtril = {
    id: userId,
    email: emailLimpio,
    nombre_completo: nombreLimpio,
    rol: rolElegido,
    rol_v5: rolElegido,
    estado_verificacion: estadoInicial,
    tipo_estudiante: tipoEstudiante,
    cedula_identidad: cedulaLimpia,
    telefono: telefonoLimpio,
    es_menor: esMenor,
    nombre_representante: nombreRepresentante,
    cedula_representante: cedulaRepresentante,
    area_docente: areaDocente,
    created_at: new Date().toISOString(),
  };

  sincronizarUsuarioEnCacheAdmin(basePerfil);
  await guardarUsuarioEnEspejoNube(basePerfil);

  // Intentar upsert con columnas v5 completas en public.usuarios
  const { data: perfilData, error: perfilError } = await supabase
    .from('usuarios')
    .upsert(
      [
        {
          id: userId,
          email: emailLimpio,
          nombre_completo: nombreLimpio,
          rol: rolElegido,
          estado_verificacion: estadoInicial,
          tipo_estudiante: tipoEstudiante,
          cedula_identidad: cedulaLimpia || null,
          telefono: telefonoLimpio || null,
          es_menor: esMenor,
          nombre_representante: nombreRepresentante,
          cedula_representante: cedulaRepresentante,
          area_docente: areaDocente,
        },
      ],
      { onConflict: 'id' }
    )
    .select('*')
    .single();

  if (!perfilError && perfilData) {
    logger.info({
      flow: 'auth_signup',
      action: 'registrar_usuario_unificado',
      correlationId,
      actorRole: rolElegido,
      status: 'ok',
      durationMs: Date.now() - startedAt,
      metadata: {
        userId,
        esMenor,
        estadoInicial,
      },
    });
    const enriquecido = enriquecerPerfilConEstadoV5(
      {
        ...(perfilData as Partial<Usuario>),
        id: userId,
        email: emailLimpio,
        rol: rolElegido,
        rol_v5: rolElegido,
        estado_verificacion:
          (perfilData as Partial<Usuario>).estado_verificacion ?? estadoInicial,
        telefono: (perfilData as Partial<Usuario>).telefono ?? telefonoLimpio,
        es_menor: esMenor,
        nombre_representante: nombreRepresentante,
        cedula_representante: cedulaRepresentante,
        area_docente: areaDocente,
      },
      authData?.user?.user_metadata
    );
    await guardarUsuarioEnEspejoNube(enriquecido);
    return enriquecido;
  }

  // Fallback si la tabla remota aún no migró alguna columna opcional
  await supabase
    .from('usuarios')
    .upsert(
      [
        {
          id: userId,
          email: emailLimpio,
          nombre_completo: nombreLimpio,
          tipo_estudiante: tipoEstudiante,
          cedula_identidad: cedulaLimpia || null,
          telefono: telefonoLimpio || null,
        },
      ],
      { onConflict: 'id' }
    )
    .select('*')
    .maybeSingle();

  logger.warn({
    flow: 'auth_signup',
    action: 'registrar_usuario_unificado_fallback',
    correlationId,
    actorRole: rolElegido,
    status: 'ok',
    durationMs: Date.now() - startedAt,
    metadata: { userId, esMenor, estadoInicial },
  });
  return basePerfil;
}

export const signUpUnified = registrarUsuarioUnificado;

/**
 * Inicio de sesión unificado v5.0:
 * Autentica contra Supabase Auth y retorna el perfil con su `rol` ('estudiante' | 'docente' | 'admin')
 * y su `estado_verificacion` ('pendiente' | 'verificado' | 'suspendido') actualizado desde la base de datos.
 */
export async function iniciarSesionUnificado(
  email: string,
  password: string
): Promise<PerfilUsuarioAtril> {
  const correlationId = createCorrelationId('auth');
  const startedAt = Date.now();
  const emailLimpio = email.trim().toLowerCase();

  const { data: signInData, error: signInError } =
    await supabase.auth.signInWithPassword({
      email: emailLimpio,
      password,
    });

  // Si Supabase Auth devuelve "Email not confirmed" (cuando mailer_autoconfirm=false)
  // o si el usuario fue registrado durante límite de correo y ya existe en la BD / espejo de nube:
  if (signInError || !signInData?.user) {
    const msgError = (signInError?.message || '').toLowerCase();
    const codeError = (signInError as { code?: string } | null)?.code || '';
    const esEmailNoConfirmado =
      msgError.includes('email not confirmed') || codeError === 'email_not_confirmed';

    const enEspejo = await obtenerUsuarioDeEspejoNube(undefined, emailLimpio);

    // También consultar public.usuarios por correo si es accesible
    let filaPorCorreo: Record<string, unknown> | null = null;
    try {
      const { data: dataCorreo } = await supabase
        .from('usuarios')
        .select('*')
        .eq('email', emailLimpio)
        .maybeSingle();
      if (dataCorreo) {
        filaPorCorreo = dataCorreo as Record<string, unknown>;
      }
    } catch {
      // Ignorar si RLS restringe consulta anónima
    }

    if (esEmailNoConfirmado && (filaPorCorreo || enEspejo)) {
      const fuente = filaPorCorreo
        ? {
            ...(enEspejo ?? {}),
            ...(filaPorCorreo as Partial<Usuario>),
            id: String(filaPorCorreo.id || enEspejo?.id || generarUuidDeterministicoPorCorreo(emailLimpio)),
            email: emailLimpio,
          }
        : {
            ...enEspejo!,
            id: enEspejo!.id,
            email: emailLimpio,
          };

      const perfilNoConfirmado = enriquecerPerfilConEstadoV5(fuente);
      logger.info({
        flow: 'auth_login',
        action: 'iniciar_sesion_unificado',
        correlationId,
        actorRole: perfilNoConfirmado.rol_v5,
        status: 'ok',
        durationMs: Date.now() - startedAt,
        metadata: {
          userId: perfilNoConfirmado.id,
          estadoVerificacion: perfilNoConfirmado.estado_verificacion,
          source: 'db_verified_unconfirmed_email',
        },
      });
      return perfilNoConfirmado;
    }

    const err = new Error(
      signInError?.message || 'Correo o contraseña incorrectos. Verifica tus datos.'
    );
    logger.warn({
      flow: 'auth_login',
      action: 'iniciar_sesion_unificado',
      correlationId,
      status: 'denied',
      durationMs: Date.now() - startedAt,
      error: err,
      errorCode: 'AUTH_INVALID_CREDENTIALS',
    });
    throw err;
  }

  const user = signInData.user;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;

  // Si quien inicia sesión es el Superadmin (Virginia), asegurar su rol 'admin' en public.usuarios
  await asegurarRolAdminEnBaseDeDatos();

  const { data: usuarioData } = await supabase
    .from('usuarios')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  const enEspejo = await obtenerUsuarioDeEspejoNube(user.id, user.email || emailLimpio);

  // Combinar fila de public.usuarios con el espejo de nube (si fue aprobado recientemente)
  const estadoDb = (usuarioData as Partial<Usuario> | null)?.estado_verificacion;
  const estadoEspejo = enEspejo?.estado_verificacion;
  const estadoFinal: EstadoVerificacion | undefined =
    estadoDb === 'verificado' || estadoEspejo === 'verificado'
      ? 'verificado'
      : estadoDb === 'suspendido' || estadoEspejo === 'suspendido'
      ? 'suspendido'
      : estadoDb ?? estadoEspejo;

  const perfil = usuarioData
    ? enriquecerPerfilConEstadoV5(
        {
          ...(enEspejo ?? {}),
          ...(usuarioData as Partial<Usuario>),
          id: user.id,
          email: user.email || emailLimpio,
          estado_verificacion: estadoFinal,
        },
        meta
      )
    : enriquecerPerfilConEstadoV5(
        {
          ...(enEspejo ?? {}),
          id: user.id,
          email: user.email || emailLimpio,
          estado_verificacion: estadoFinal,
        },
        meta
      );

  // Si la cuenta no existía en public.usuarios al hacer login (ej. si el trigger falló o había rate limit),
  // ahora que tiene sesión autenticada (`auth.uid() = user.id`), sincronizarla en public.usuarios
  if (!usuarioData || (estadoFinal && (usuarioData as Partial<Usuario>).estado_verificacion !== estadoFinal)) {
    try {
      await supabase
        .from('usuarios')
        .upsert(
          [
            {
              id: perfil.id,
              email: perfil.email,
              nombre_completo: perfil.nombre_completo,
              rol: perfil.rol_v5,
              estado_verificacion: perfil.estado_verificacion,
              tipo_estudiante: perfil.tipo_estudiante ?? null,
              cedula_identidad: perfil.cedula_identidad || null,
              telefono: perfil.telefono ?? null,
              es_menor: Boolean(perfil.es_menor),
              nombre_representante: perfil.nombre_representante ?? null,
              cedula_representante: perfil.cedula_representante ?? null,
              area_docente: perfil.area_docente ?? null,
            },
          ],
          { onConflict: 'id' }
        );
    } catch {
      // Continuar sin bloquear el inicio de sesión
    }
  }

  logger.info({
    flow: 'auth_login',
    action: 'iniciar_sesion_unificado',
    correlationId,
    actorRole: perfil.rol_v5,
    status: 'ok',
    durationMs: Date.now() - startedAt,
    metadata: {
      userId: perfil.id,
      estadoVerificacion: perfil.estado_verificacion,
    },
  });

  return perfil;
}

export const signInUnified = iniciarSesionUnificado;

/**
 * Consulta en tiempo real el estado de verificación de un usuario en Supabase (`public.usuarios`
 * y espejo de nube), permitiendo a `PendingVerificationScreen` detectar de inmediato cuando
 * el Superadmin aprueba la cuenta.
 */
export async function consultarEstadoVerificacionActual(
  usuario: PerfilUsuarioAtril
): Promise<PerfilUsuarioAtril> {
  const sesionRemota = await getCurrentSessionUser();
  const enEspejo = await obtenerUsuarioDeEspejoNube(usuario.id, usuario.email);

  let filaDirecta: Partial<Usuario> | null = null;
  try {
    const { data } = await supabase
      .from('usuarios')
      .select('*')
      .eq('id', usuario.id)
      .maybeSingle();
    if (data) {
      filaDirecta = data as Partial<Usuario>;
    }
  } catch {
    // Continuar con espejo o caché
  }

  const enCache = obtenerUsuarioDeCacheAdmin(usuario.id);

  const candidatosEstado = [
    filaDirecta?.estado_verificacion,
    sesionRemota?.id === usuario.id ? sesionRemota.estado_verificacion : undefined,
    enEspejo?.estado_verificacion,
    enCache?.estado_verificacion,
    usuario.estado_verificacion,
  ].filter(Boolean) as EstadoVerificacion[];

  const estadoActual: EstadoVerificacion = candidatosEstado.includes('verificado')
    ? 'verificado'
    : candidatosEstado.includes('suspendido')
    ? 'suspendido'
    : candidatosEstado[0] ?? 'pendiente';

  const actualizado = enriquecerPerfilConEstadoV5({
    ...usuario,
    ...(enEspejo ?? {}),
    ...(filaDirecta ?? {}),
    ...(sesionRemota?.id === usuario.id ? sesionRemota : {}),
    id: usuario.id,
    email: usuario.email,
    estado_verificacion: estadoActual,
  });

  return actualizado;
}

/**
 * Wrapper compatible para registro de estudiante (Apoderado o Estudiante Adulto).
 * Deja `estado_verificacion = 'pendiente'` por defecto.
 */
export async function signUpStudent(
  input: SignUpStudentInput
): Promise<PerfilUsuarioAtril> {
  return registrarUsuarioUnificado({
    email: input.email,
    password: input.password,
    nombreCompleto: input.nombreCompleto,
    cedula: input.cedula || '',
    telefono: input.telefono || '',
    rol: 'estudiante',
    tipoEstudiante: input.tipoEstudiante,
    esMenor: input.esMenor ?? input.tipoEstudiante === 'apoderado',
    nombreRepresentante: input.nombreRepresentante,
    cedulaRepresentante: input.cedulaRepresentante,
  });
}

/**
 * Wrapper compatible para inicio de sesión que retorna el perfil enriquecido
 * con `rol`, `rol_v5` y `estado_verificacion`.
 */
export async function signInStudent(
  email: string,
  password: string
): Promise<PerfilUsuarioAtril> {
  return iniciarSesionUnificado(email, password);
}

/**
 * Recupera la sesión actual almacenada en AsyncStorage / Supabase Auth
 * y retorna el perfil enriquecido con `rol`, `rol_v5` y `estado_verificacion`.
 */
export async function getCurrentSessionUser(): Promise<PerfilUsuarioAtril | null> {
  try {
    const { data: sessionData, error: sessionError } =
      await supabase.auth.getSession();

    if (sessionError || !sessionData.session?.user) {
      return null;
    }

    const user = sessionData.session.user;
    const meta = (user.user_metadata || {}) as Record<string, unknown>;

    await asegurarRolAdminEnBaseDeDatos();

    const { data: usuarioData } = await supabase
      .from('usuarios')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    const enEspejo = await obtenerUsuarioDeEspejoNube(user.id, user.email);

    if (usuarioData) {
      const estadoDb = (usuarioData as Partial<Usuario>).estado_verificacion;
      const estadoEspejo = enEspejo?.estado_verificacion;
      const estadoFinal =
        estadoDb === 'verificado' || estadoEspejo === 'verificado'
          ? 'verificado'
          : estadoDb ?? estadoEspejo;

      return enriquecerPerfilConEstadoV5(
        {
          ...(enEspejo ?? {}),
          ...(usuarioData as Partial<Usuario>),
          id: user.id,
          email: user.email || '',
          estado_verificacion: estadoFinal,
        },
        meta
      );
    }

    return enriquecerPerfilConEstadoV5(
      {
        ...(enEspejo ?? {}),
        id: user.id,
        email: user.email || '',
      },
      meta
    );
  } catch {
    return null;
  }
}

/**
 * Cierra la sesión activa en Supabase Auth y limpia el almacenamiento seguro.
 */
export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw new Error(`Error al cerrar sesión: ${error.message}`);
  }
}

export async function registrarUsuarioConRol(
  input: RegistroUsuarioInput
): Promise<Usuario> {
  const rolV5 = normalizarRolV5(input.rol, input.email);
  return registrarUsuarioUnificado({
    email: input.email,
    password: input.password,
    nombreCompleto: input.nombre_completo,
    cedula: input.cedula_identidad,
    telefono: input.telefono,
    rol: rolV5 === 'docente' ? 'docente' : 'estudiante',
  });
}

export async function iniciarSesionConRol(
  email: string,
  password: string
): Promise<Usuario> {
  return iniciarSesionUnificado(email, password);
}
