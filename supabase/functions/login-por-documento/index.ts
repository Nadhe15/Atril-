// supabase/functions/login-por-documento/index.ts
/**
 * Edge Function de inicio de sesión por documento (cédula V-/E- o pasaporte P-).
 * - Resuelve el correo en el servidor usando SERVICE_ROLE_KEY sin exponer jamás
 *   el email ni la existencia de la cédula al cliente.
 * - Aplica limitación básica de intentos por ventana temporal (HTTP 429).
 * - Devuelve únicamente la sesión JWT si las credenciales son válidas.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const attemptStore = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = attemptStore.get(key);
  if (!entry || entry.resetAt <= now) {
    attemptStore.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_ATTEMPTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

function normalizarDocumento(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

function esFormatoDocumentoValido(doc: string): boolean {
  return /^(V|E)-\d{5,10}$/.test(doc) || /^P-[A-Z0-9]{5,15}$/.test(doc);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Método no permitido.' }), {
      status: 405,
      headers: CORS_HEADERS,
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: 'Servicio de autenticación no disponible.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return new Response(
      JSON.stringify({ error: 'Solicitud inválida.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const documento = normalizarDocumento(body.documento);
  const password = String(body.password ?? '');

  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const rateKey = `${ip}:${documento || 'empty'}`;

  if (!checkRateLimit(rateKey)) {
    return new Response(
      JSON.stringify({
        error: 'Demasiados intentos fallidos. Espera 15 minutos e intenta nuevamente.',
      }),
      { status: 429, headers: CORS_HEADERS }
    );
  }

  if (!esFormatoDocumentoValido(documento) || password.length < 6) {
    return new Response(
      JSON.stringify({
        error: 'Documento o contraseña incorrectos. Verifica tus datos e intenta de nuevo.',
      }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: usuarioRow, error: lookupErr } = await adminClient
    .from('usuarios')
    .select('email')
    .ilike('cedula_identidad', documento)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lookupErr || !usuarioRow?.email) {
    return new Response(
      JSON.stringify({
        error: 'Documento o contraseña incorrectos. Verifica tus datos e intenta de nuevo.',
      }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const { data: signInData, error: signInErr } =
    await authClient.auth.signInWithPassword({
      email: String(usuarioRow.email).trim().toLowerCase(),
      password,
    });

  if (signInErr || !signInData.session || !signInData.user) {
    const msgLower = (signInErr?.message || '').toLowerCase();
    const isUnconfirmed = msgLower.includes('email not confirmed');
    return new Response(
      JSON.stringify({
        error: isUnconfirmed
          ? 'Debes confirmar tu correo electrónico antes de iniciar sesión. Revisa tu bandeja de entrada.'
          : 'Documento o contraseña incorrectos. Verifica tus datos e intenta de nuevo.',
      }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  return new Response(
    JSON.stringify({
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
      user: {
        id: signInData.user.id,
        user_metadata: signInData.user.user_metadata,
      },
    }),
    { status: 200, headers: CORS_HEADERS }
  );
});
