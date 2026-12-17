// tests/supabase-test-db.ts
/**
 * Base de datos relacional de pruebas para ATRIL v5.0 (tablas: usuarios, perfiles_profesores,
 * conversaciones, mensajes + Supabase Auth + canales Realtime).
 * Permite creación y limpieza automática en cada prueba (beforeEach / afterEach) sin exponer
 * datos reales ni credenciales externas.
 */

export interface AuthUserRecord {
  id: string;
  email: string;
  password: string;
  user_metadata: Record<string, unknown>;
}

class SupabaseTestDatabase {
  public authUsers = new Map<string, AuthUserRecord>();
  public currentSessionUser: AuthUserRecord | null = null;
  public tables: Record<string, Record<string, unknown>[]> = {
    usuarios: [],
    perfiles_profesores: [],
    conversaciones: [],
    mensajes: [],
    resenas_profesores: [],
    seguidores_profesores: [],
    bloqueos_chat: [],
    denuncias_chat: [],
    movimientos_escrow: [],
  };
  public realtimeListeners = new Map<string, Set<(payload: { new: Record<string, unknown> }) => void>>();
  public forceAuthError: string | null = null;
  public enforceRlsForTest = false;
  private lastTimestampMs = 0;

  public nextIsoTimestamp(): string {
    const now = Date.now();
    this.lastTimestampMs = now > this.lastTimestampMs ? now : this.lastTimestampMs + 1;
    return new Date(this.lastTimestampMs).toISOString();
  }

  public reset(): void {
    this.authUsers.clear();
    this.currentSessionUser = null;
    this.forceAuthError = null;
    this.enforceRlsForTest = false;
    this.lastTimestampMs = 0;
    this.realtimeListeners.clear();
    this.tables = {
      usuarios: [],
      perfiles_profesores: [
        {
          id: 'prof-verificado-01',
          user_id: '99999999-9999-9999-9999-999999999999',
          nombre_publico: 'Mtro. José Gregorio Sanabria',
          bio: 'Solista principal y formador titular Fundaoboe.',
          area_principal: 'Oboe Sinfónico',
          areas_certificadas: ['Oboe Sinfónico', 'Lenguaje Musical'],
          instrumentos: ['Oboe Sinfónico', 'Lenguaje Musical'],
          modalidades: ['online_en_vivo'],
          nivel_docente: 'Maestro Titular • Solista Fundaoboe',
          verificado_fundaoboe: true,
          muro_publico: true,
          usuarios: {
            id: '99999999-9999-9999-9999-999999999999',
            nombre_completo: 'Mtro. José Gregorio Sanabria',
            email: 'privado.docente@fundaoboe.org',
            telefono: '+58 412-9999999',
            cedula_identidad: 'V-10458921',
          },
        },
        {
          id: 'prof-no-verificado-02',
          user_id: '11111111-2222-3333-4444-555555555555',
          nombre_publico: 'Prof. No Verificado',
          bio: 'Docente en proceso de revisión.',
          area_principal: 'Guitarra Clásica',
          areas_certificadas: ['Guitarra Clásica'],
          instrumentos: ['Guitarra Clásica'],
          modalidades: ['online_en_vivo'],
          verificado_fundaoboe: false,
          usuarios: {
            id: '11111111-2222-3333-4444-555555555555',
            nombre_completo: 'Prof. No Verificado',
          },
        },
      ],
      conversaciones: [],
      mensajes: [],
      resenas_profesores: [],
      seguidores_profesores: [],
      bloqueos_chat: [],
      denuncias_chat: [],
      movimientos_escrow: [],
    };
  }
}

export const testDb = new SupabaseTestDatabase();
testDb.reset();

class QueryBuilder {
  private table: string;
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: unknown = null;
  private onConflictCols: string[] = ['id'];
  private filters: ((row: Record<string, unknown>) => boolean)[] = [];
  private orderField: string | null = null;
  private orderAsc = true;
  private selectedColumns = '*';
  private rangeBounds: [number, number] | null = null;

  constructor(table: string) {
    this.table = table;
  }

  select(cols = '*') {
    this.selectedColumns = cols;
    return this;
  }

  insert(rows: Record<string, unknown>[]) {
    this.op = 'insert';
    this.payload = rows;
    return this;
  }

  upsert(rows: Record<string, unknown>[], opts?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = rows;
    if (opts?.onConflict) {
      this.onConflictCols = opts.onConflict.split(',').map((c) => c.trim()).filter(Boolean);
    }
    return this;
  }

  update(values: Record<string, unknown>) {
    this.op = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((r) => r[col] === val);
    return this;
  }

  in(col: string, vals: unknown[]) {
    const allowed = new Set(vals);
    this.filters.push((r) => allowed.has(r[col]));
    return this;
  }

  range(from: number, to: number) {
    this.rangeBounds = [from, to];
    return this;
  }

  or(expr: string) {
    const parts = expr.split(',').map((p) => p.trim());
    this.filters.push((r) =>
      parts.some((part) => {
        const [col, , val] = part.split('.');
        return String(r[col]) === val;
      })
    );
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orderField = col;
    this.orderAsc = opts?.ascending ?? true;
    return this;
  }

  private projectRow(row: Record<string, unknown>): Record<string, unknown> {
    if (this.table === 'perfiles_profesores' && this.selectedColumns.includes('usuarios')) {
      const u = row.usuarios as Record<string, unknown> | undefined;
      return {
        id: row.id,
        user_id: row.user_id,
        nombre_publico: row.nombre_publico,
        bio: row.bio,
        trayectoria: row.trayectoria,
        area_principal: row.area_principal,
        areas_certificadas: row.areas_certificadas,
        instrumentos: row.instrumentos,
        modalidades: row.modalidades,
        nivel_docente: row.nivel_docente,
        muestras_multimedia: row.muestras_multimedia,
        verificado_fundaoboe: row.verificado_fundaoboe,
        muro_publico: row.muro_publico,
        usuarios: u ? { id: u.id, nombre_completo: u.nombre_completo } : null,
      };
    }
    return { ...row };
  }

  private isCurrentActorAdmin(): boolean {
    const uid = testDb.currentSessionUser?.id;
    if (!uid) return false;
    const u = testDb.tables.usuarios.find((row) => row.id === uid);
    return (
      u?.estado_verificacion === 'verificado' &&
      ['admin', 'administrador', 'superadmin'].includes(String(u?.rol ?? '').toLowerCase())
    );
  }

  private getSourceList(): Record<string, unknown>[] {
    if (this.table === 'docentes_publicos_v5') {
      return (testDb.tables.perfiles_profesores ?? []).filter(
        (r) => r.verificado_fundaoboe === true && r.muro_publico !== false
      );
    }
    return testDb.tables[this.table] ?? [];
  }

  private execute(): { data: Record<string, unknown>[]; error: { message: string; code?: string } | null } {
    const list = this.getSourceList();

    if (this.op === 'insert') {
      const rows: Record<string, unknown>[] = (
        this.payload as Record<string, unknown>[]
      ).map((r): Record<string, unknown> => {
        const now = testDb.nextIsoTimestamp();
        return {
          id:
            (r.id as string) ||
            `${this.table}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
          created_at: (r.created_at as string) || now,
          updated_at: (r.updated_at as string) || now,
          ...r,
        };
      });

      if (this.table === 'conversaciones') {
        for (const r of rows) {
          if (testDb.enforceRlsForTest) {
            const alum = testDb.tables.usuarios.find((u) => u.id === r.alumno_id);
            const prof = testDb.tables.perfiles_profesores.find((p) => p.user_id === r.profesor_id);
            if (!alum || alum.estado_verificacion !== 'verificado' || !prof || prof.verificado_fundaoboe !== true) {
              return { data: [], error: { code: '42501', message: 'RLS violation on conversaciones' } };
            }
          }
          const dup = list.find(
            (c) => c.alumno_id === r.alumno_id && c.profesor_id === r.profesor_id
          );
          if (dup) {
            return {
              data: [],
              error: { message: 'duplicate key value violates unique constraint UNIQUE(alumno_id, profesor_id)' },
            };
          }
        }
      }

      if (this.table === 'mensajes') {
        for (const msg of rows) {
          const conv = testDb.tables.conversaciones.find((c) => c.id === msg.conversacion_id);
          if (conv) {
            const blocked = (testDb.tables.bloqueos_chat ?? []).some(
              (b) =>
                (b.bloqueador_id === conv.alumno_id && b.bloqueado_id === conv.profesor_id) ||
                (b.bloqueador_id === conv.profesor_id && b.bloqueado_id === conv.alumno_id)
            );
            if (blocked) {
              return { data: [], error: { code: '42501', message: 'Usuario bloqueado en esta conversación.' } };
            }
            if (testDb.enforceRlsForTest && msg.remitente_id !== testDb.currentSessionUser?.id) {
              return { data: [], error: { code: '42501', message: 'RLS violation: remitente_id != auth.uid()' } };
            }
          }
        }
      }

      list.push(...rows);

      if (this.table === 'mensajes') {
        for (const msg of rows) {
          const convId = String(msg.conversacion_id);
          const conv = testDb.tables.conversaciones.find((c) => c.id === convId);
          if (conv) {
            conv.ultimo_mensaje = msg.contenido;
            conv.updated_at = msg.created_at;
          }
        }
      }

      return { data: rows, error: null };
    }

    if (this.op === 'upsert') {
      const rows = this.payload as Record<string, unknown>[];
      const result: Record<string, unknown>[] = [];
      for (const r of rows) {
        if (this.table === 'perfiles_profesores' && testDb.enforceRlsForTest && !this.isCurrentActorAdmin()) {
          if ('verificado_fundaoboe' in r || 'nivel_docente' in r) {
            return { data: [], error: { code: '42501', message: 'Forbidden institutional field update' } };
          }
        }
        const idx = list.findIndex((item) =>
          this.onConflictCols.every(
            (col) => item[col] !== undefined && item[col] === r[col]
          )
        );
        const now = new Date().toISOString();
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...r, updated_at: now };
          result.push(list[idx]);
        } else {
          const created = {
            id:
              (r.id as string) ||
              `${this.table}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
            created_at: now,
            ...r,
          };
          list.push(created);
          result.push(created);
        }
      }
      return { data: result, error: null };
    }

    if (this.op === 'delete') {
      const remaining: Record<string, unknown>[] = [];
      const removed: Record<string, unknown>[] = [];
      for (const row of list) {
        if (this.filters.every((fn) => fn(row))) {
          removed.push(row);
        } else {
          remaining.push(row);
        }
      }
      testDb.tables[this.table] = remaining;
      return { data: removed, error: null };
    }

    if (this.op === 'update') {
      const patch = this.payload as Record<string, unknown>;
      const matched: Record<string, unknown>[] = [];
      for (let i = 0; i < list.length; i++) {
        if (this.filters.every((fn) => fn(list[i]))) {
          if (this.table === 'usuarios' && testDb.enforceRlsForTest && !this.isCurrentActorAdmin()) {
            const cur = list[i];
            if (
              ('estado_verificacion' in patch && patch.estado_verificacion !== cur.estado_verificacion) ||
              ('rol' in patch && patch.rol !== cur.rol) ||
              (cur.estado_verificacion === 'verificado' &&
                ('cedula_identidad' in patch || 'es_menor' in patch || 'nombre_completo' in patch))
            ) {
              return { data: [], error: { code: '42501', message: 'Operación denegada por trigger de seguridad.' } };
            }
          }
          if (this.table === 'conversaciones' && testDb.enforceRlsForTest && !this.isCurrentActorAdmin()) {
            const cur = list[i];
            if (
              ('profesor_id' in patch && patch.profesor_id !== cur.profesor_id) ||
              ('alumno_id' in patch && patch.alumno_id !== cur.alumno_id)
            ) {
              return { data: [], error: { code: '42501', message: 'Participantes de conversación inmutables.' } };
            }
          }
          list[i] = { ...list[i], ...patch };
          matched.push(list[i]);
        }
      }
      if (matched.length === 0) {
        return { data: [], error: { message: 'Row not found' } };
      }
      return { data: matched, error: null };
    }

    // SELECT
    let filtered = list.filter((r) => this.filters.every((fn) => fn(r))).map((r) => this.projectRow(r));
    if (this.orderField) {
      const col = this.orderField;
      const asc = this.orderAsc;
      filtered.sort((a, b) => {
        const va = String(a[col] ?? '');
        const vb = String(b[col] ?? '');
        return asc ? va.localeCompare(vb) : vb.localeCompare(va);
      });
    }
    if (this.rangeBounds) {
      filtered = filtered.slice(this.rangeBounds[0], this.rangeBounds[1] + 1);
    }
    return { data: filtered, error: null };
  }

  async single() {
    const res = this.execute();
    if (res.error) return { data: null, error: res.error };
    if (res.data.length === 0) return { data: null, error: { message: 'No rows found' } };
    return { data: res.data[0], error: null };
  }

  async maybeSingle() {
    const res = this.execute();
    if (res.error) return { data: null, error: res.error };
    return { data: res.data[0] ?? null, error: null };
  }

  then<TResult1 = { data: Record<string, unknown>[]; error: { message: string } | null }>(
    onfulfilled?: ((value: { data: Record<string, unknown>[]; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null
  ) {
    const res = this.execute();
    return Promise.resolve(res).then(onfulfilled);
  }
}

export const supabase = {
  auth: {
    async signUp({
      email,
      password,
      options,
    }: {
      email: string;
      password: string;
      options?: { data?: Record<string, unknown> };
    }) {
      if (testDb.forceAuthError) {
        return { data: { user: null }, error: { message: testDb.forceAuthError } };
      }
      if (testDb.authUsers.has(email)) {
        return { data: { user: null }, error: { message: 'User already registered' } };
      }
      const user: AuthUserRecord = {
        id: `usr-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        email,
        password,
        user_metadata: options?.data ?? {},
      };
      testDb.authUsers.set(email, user);
      testDb.currentSessionUser = user;
      return { data: { user }, error: null };
    },

    async signInWithPassword({ email, password }: { email: string; password: string }) {
      const user = testDb.authUsers.get(email);
      if (!user || user.password !== password) {
        return {
          data: { user: null, session: null },
          error: { message: 'Invalid login credentials' },
        };
      }
      testDb.currentSessionUser = user;
      return { data: { user, session: { user } }, error: null };
    },

    async getSession() {
      if (!testDb.currentSessionUser) {
        return { data: { session: null }, error: null };
      }
      return { data: { session: { user: testDb.currentSessionUser } }, error: null };
    },

    async signOut(_opts?: { scope?: 'global' | 'local' | 'others' }) {
      testDb.currentSessionUser = null;
      return { error: null };
    },

    async setSession({ access_token }: { access_token: string; refresh_token: string }) {
      const email = access_token.replace(/^tok:/, '');
      const user = testDb.authUsers.get(email);
      if (!user) {
        return { data: { user: null, session: null }, error: { message: 'Invalid token' } };
      }
      testDb.currentSessionUser = user;
      return { data: { user, session: { user } }, error: null };
    },

    async resetPasswordForEmail(_email: string) {
      return { data: {}, error: null };
    },

    async updateUser({ password }: { password?: string }) {
      if (!testDb.currentSessionUser) {
        return { data: { user: null }, error: { message: 'Auth session missing' } };
      }
      if (password) {
        if (testDb.currentSessionUser.password === password) {
          return {
            data: { user: null },
            error: { message: 'New password should be different from the old password.' },
          };
        }
        testDb.currentSessionUser.password = password;
        testDb.authUsers.set(testDb.currentSessionUser.email, testDb.currentSessionUser);
      }
      return { data: { user: testDb.currentSessionUser }, error: null };
    },

    onAuthStateChange(_cb: (event: string, session: unknown) => void) {
      return {
        data: {
          subscription: {
            unsubscribe() {},
          },
        },
      };
    },
  },

  from(table: string) {
    return new QueryBuilder(table);
  },

  functions: {
    async invoke<T = Record<string, unknown>>(
      fnName: string,
      opts?: { body?: Record<string, unknown> }
    ): Promise<{ data: T | null; error: { message: string } | null }> {
      if (fnName === 'login-por-documento') {
        const docNormalizado = String(opts?.body?.documento ?? '')
          .replace(/\s+/g, '')
          .toUpperCase();
        const password = String(opts?.body?.password ?? '');
        const usuario = testDb.tables.usuarios.find(
          (u) =>
            String(u.cedula_identidad ?? '')
              .replace(/\s+/g, '')
              .toUpperCase() === docNormalizado
        );
        const authUser = usuario ? testDb.authUsers.get(String(usuario.email)) : undefined;
        if (!authUser || authUser.password !== password) {
          return {
            data: null,
            error: { message: 'Documento o contraseña incorrectos.' },
          };
        }
        return {
          data: {
            access_token: `tok:${authUser.email}`,
            refresh_token: `ref:${authUser.email}`,
            user: { id: authUser.id, user_metadata: authUser.user_metadata },
          } as unknown as T,
          error: null,
        };
      }
      return { data: null, error: { message: `Function ${fnName} not found` } };
    },
  },

  async rpc(fnName: string, _params?: Record<string, unknown>) {
    return {
      data: null,
      error: {
        code: '42883',
        message: `Could not find the function public.${fnName} in the schema cache`,
      },
    };
  },

  channel(name: string) {
    const chan = {
      name,
      on(
        _type: string,
        filterObj: { filter?: string },
        callback: (payload: { new: Record<string, unknown> }) => void
      ) {
        const filterKey = filterObj?.filter || name;
        const set = testDb.realtimeListeners.get(filterKey) ?? new Set();
        set.add(callback);
        testDb.realtimeListeners.set(filterKey, set);
        return chan;
      },
      subscribe() {
        return chan;
      },
    };
    return chan;
  },

  removeChannel(_chan: unknown) {
    return Promise.resolve();
  },
};
