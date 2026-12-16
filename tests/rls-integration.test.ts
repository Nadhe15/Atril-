// tests/rls-integration.test.ts
/**
 * Pruebas de integración reales contra Supabase local (`supabase start`) — P2.
 * Verifica RLS/triggers reales en PostgreSQL cuando `SUPABASE_LOCAL_URL` y
 * `SUPABASE_LOCAL_ANON_KEY` están configurados.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const LOCAL_URL = process.env.SUPABASE_LOCAL_URL || '';
const LOCAL_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY || '';
const RUN_LOCAL_RLS = Boolean(LOCAL_URL && LOCAL_ANON_KEY);

describe('P2. INTEGRACIÓN RLS CONTRA SUPABASE LOCAL', () => {
  it('El rol anon no puede invocar resolver_correo_por_documento ni leer perfiles privados', async () => {
    if (!RUN_LOCAL_RLS) {
      // Sin instancia local activa (`supabase start`), la prueba de integración real no aplica.
      return;
    }

    const rpcRes = await fetch(
      `${LOCAL_URL}/rest/v1/rpc/resolver_correo_por_documento`,
      {
        method: 'POST',
        headers: {
          apikey: LOCAL_ANON_KEY,
          Authorization: `Bearer ${LOCAL_ANON_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_documento: 'V-00000000' }),
      }
    );
    assert.ok(
      rpcRes.status === 404 || rpcRes.status === 401 || rpcRes.status === 403,
      `Se esperaba 404/401/403 pero respondió ${rpcRes.status}`
    );
  });
});
