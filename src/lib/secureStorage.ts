// src/lib/secureStorage.ts
/**
 * Adaptador de almacenamiento seguro de sesión para Supabase Auth (SEG-07 / Medio #1).
 * - En móvil nativo (iOS/Android): cifra con `expo-secure-store` soportando fragmentación
 *   automática en bloques de 1800 bytes para sesiones JWT > 2 KB (límite nativo de SecureStore).
 * - En Expo Web / Node: utiliza AsyncStorage / memoria en SSR sin romper pruebas ni web.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

interface SecureStoreLike {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

const CHUNK_SIZE = 1800;
const chunkCountKey = (key: string) => `${key}.__chunk_count`;
const chunkPartKey = (key: string, idx: number) => `${key}.__chunk_${idx}`;
const memoryFallback = new Map<string, string>();

function isWebOrNodeRuntime(): boolean {
  if (typeof process !== 'undefined' && process.env?.ATRIL_TEST_MODE === '1') {
    return true;
  }
  return typeof window !== 'undefined' && typeof window.document !== 'undefined';
}

function getNativeSecureStore(): SecureStoreLike | null {
  if (isWebOrNodeRuntime()) return null;
  try {
    // Carga dinámica para no romper Expo Web ni Node Test Runner
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-secure-store') as Partial<SecureStoreLike>;
    if (
      typeof mod?.getItemAsync === 'function' &&
      typeof mod?.setItemAsync === 'function' &&
      typeof mod?.deleteItemAsync === 'function'
    ) {
      return mod as SecureStoreLike;
    }
  } catch {
    // Fallback controlado si el runtime no incluye el módulo nativo
  }
  return null;
}

async function clearNativeChunks(store: SecureStoreLike, key: string): Promise<void> {
  const countRaw = await store.getItemAsync(chunkCountKey(key));
  const count = Number(countRaw || '0');
  if (Number.isFinite(count) && count > 0) {
    for (let i = 0; i < count; i += 1) {
      await store.deleteItemAsync(chunkPartKey(key, i)).catch(() => {});
    }
  }
  await store.deleteItemAsync(chunkCountKey(key)).catch(() => {});
  await store.deleteItemAsync(key).catch(() => {});
}

export const secureAuthStorage = {
  async getItem(key: string): Promise<string | null> {
    const nativeStore = getNativeSecureStore();
    if (nativeStore) {
      try {
        const direct = await nativeStore.getItemAsync(key);
        if (direct !== null) return direct;

        const countRaw = await nativeStore.getItemAsync(chunkCountKey(key));
        const count = Number(countRaw || '0');
        if (Number.isFinite(count) && count > 0) {
          const parts: string[] = [];
          for (let i = 0; i < count; i += 1) {
            const chunk = await nativeStore.getItemAsync(chunkPartKey(key, i));
            if (chunk === null) return null;
            parts.push(chunk);
          }
          return parts.join('');
        }
      } catch {
        // Fallback abajo
      }
    }
    try {
      return await AsyncStorage.getItem(key);
    } catch {
      return memoryFallback.get(key) ?? null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    const nativeStore = getNativeSecureStore();
    if (nativeStore) {
      try {
        await clearNativeChunks(nativeStore, key);
        if (value.length <= CHUNK_SIZE) {
          await nativeStore.setItemAsync(key, value);
        } else {
          const totalChunks = Math.ceil(value.length / CHUNK_SIZE);
          for (let i = 0; i < totalChunks; i += 1) {
            const slice = value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
            await nativeStore.setItemAsync(chunkPartKey(key, i), slice);
          }
          await nativeStore.setItemAsync(chunkCountKey(key), String(totalChunks));
        }
        await AsyncStorage.removeItem(key).catch(() => {});
        return;
      } catch {
        // Fallback abajo
      }
    }
    try {
      await AsyncStorage.setItem(key, value);
    } catch {
      memoryFallback.set(key, value);
    }
  },

  async removeItem(key: string): Promise<void> {
    const nativeStore = getNativeSecureStore();
    if (nativeStore) {
      await clearNativeChunks(nativeStore, key).catch(() => {});
    }
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      memoryFallback.delete(key);
    }
  },
};
