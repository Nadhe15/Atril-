// src/lib/validation.ts
/**
 * Validación centralizada de reglas de negocio y sanitización (SEG-05, SEG-06, ROB-05).
 * Compartida entre la interfaz (AuthLandingScreen), los servicios (authService, chatService,
 * reviewService) y las pruebas automatizadas para evitar divergencias cliente/servicio.
 */

export const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const REGEX_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Identificador seguro para filtros PostgREST (UUID o ID sintético de test, sin operadores DSL) */
export const REGEX_SAFE_ID = /^[a-zA-Z0-9_-]{3,64}$/;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export interface FormValidationInput {
  modoAuth: 'login' | 'registro';
  rolRegistro: 'estudiante' | 'docente';
  esMenorEdad: boolean;
  nombreCompleto: string;
  cedula: string;
  telefono: string;
  email: string;
  password: string;
  areaDocente?: string;
  nombreRepresentante?: string;
  cedulaRepresentante?: string;
  aceptoTerminos?: boolean;
}

export function esUuidValido(valor?: string | null): boolean {
  return typeof valor === 'string' && REGEX_UUID.test(valor.trim());
}

export function esIdentificadorSeguro(valor?: string | null): boolean {
  return typeof valor === 'string' && REGEX_SAFE_ID.test(valor.trim());
}

/**
 * Valida los campos de inicio de sesión o registro unificado v5.0 (incluyendo LOPNNA).
 */
export function validarFormularioAuthV5(input: FormValidationInput): {
  esValido: boolean;
  errores: Record<string, string>;
} {
  const errores: Record<string, string> = {};

  if (input.modoAuth === 'registro') {
    if (!input.nombreCompleto.trim() || input.nombreCompleto.trim().length < 3) {
      errores.nombreCompleto = 'Ingresa nombre y apellido completos (mínimo 3 caracteres).';
    }
    if (!input.cedula.trim() || input.cedula.trim().length < 5) {
      errores.cedula = 'Ingresa un número de cédula o documento válido (mínimo 5 caracteres).';
    }
    if (!input.telefono.trim() || input.telefono.trim().length < 7) {
      errores.telefono = 'Ingresa un teléfono de contacto válido (mínimo 7 dígitos).';
    }

    if (input.rolRegistro === 'docente') {
      if (!input.areaDocente || !input.areaDocente.trim()) {
        errores.areaDocente = 'Selecciona o indica tu cátedra principal.';
      }
    } else if (input.esMenorEdad) {
      if (!input.nombreRepresentante || input.nombreRepresentante.trim().length < 3) {
        errores.nombreRepresentante =
          'Ingresa el nombre y apellido del padre o representante legal (obligatorio LOPNNA).';
      }
      if (!input.cedulaRepresentante || input.cedulaRepresentante.trim().length < 5) {
        errores.cedulaRepresentante =
          'Ingresa la cédula de identidad del representante legal (obligatorio LOPNNA).';
      }
    }

    if (input.aceptoTerminos === false) {
      errores.terminos =
        'Debes aceptar los Términos de Uso y la Política de Privacidad de Fundaoboe.';
    }
  }

  if (!input.email.trim() || !REGEX_EMAIL.test(input.email.trim())) {
    errores.email = 'Ingresa un correo electrónico válido (ej. usuario@correo.com).';
  }

  if (input.modoAuth === 'registro') {
    if (!input.password || input.password.length < MIN_PASSWORD_LENGTH) {
      errores.password = `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
    }
  } else if (!input.password || !input.password.trim()) {
    errores.password = 'Ingresa tu contraseña.';
  }

  return {
    esValido: Object.keys(errores).length === 0,
    errores,
  };
}

/**
 * Protege la identidad de estudiantes menores de edad en reseñas públicas (SEG-05 / LOPNNA).
 * Si `esMenor` es true, jamás expone el nombre completo del menor; devuelve iniciales + etiqueta.
 */
export function formatearNombrePublicoResena(
  nombreRaw: string,
  esMenor?: boolean
): string {
  const limpio = (nombreRaw || '').trim();
  if (!esMenor) {
    return limpio || 'Estudiante Verificado';
  }
  const primeraLetra = limpio ? limpio[0].toUpperCase() : 'E';
  return `${primeraLetra}. (Estudiante Verificado • Representante)`;
}
