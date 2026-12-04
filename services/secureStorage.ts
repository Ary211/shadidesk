/**
 * Where the login session is kept: expo-secure-store (Android Keystore / iOS Keychain).
 * SecureStore values should stay under ~2 KB and a Supabase session is bigger, so each value is split
 * into chunks: `<key>.n` holds the chunk count, `<key>.0..n-1` the pieces. Web has no SecureStore:
 * it uses AsyncStorage (only for the browser preview).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export interface KV {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const CHUNK = 1800;

/** SecureStore keys may only use letters, digits, '.', '-' and '_'. */
export const safeKey = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

/** Chunked storage on top of any key-value store (exported for tests). */
export function chunked(kv: KV): KV {
  const remove = async (key: string) => {
    const k = safeKey(key);
    const n = Number(await kv.getItem(`${k}.n`)) || 0;
    for (let i = 0; i < n; i++) await kv.removeItem(`${k}.${i}`);
    await kv.removeItem(`${k}.n`);
  };
  return {
    async getItem(key) {
      const k = safeKey(key);
      const nRaw = await kv.getItem(`${k}.n`);
      if (nRaw == null) return null;
      const n = Number(nRaw);
      let out = '';
      for (let i = 0; i < n; i++) {
        const part = await kv.getItem(`${k}.${i}`);
        if (part == null) return null; // half-written: treat as logged out rather than a broken session
        out += part;
      }
      return out;
    },
    async setItem(key, value) {
      await remove(key);
      const k = safeKey(key);
      const n = Math.max(1, Math.ceil(value.length / CHUNK));
      for (let i = 0; i < n; i++) await kv.setItem(`${k}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
      await kv.setItem(`${k}.n`, String(n)); // written last: a crash mid-way leaves no half session
    },
    removeItem: remove,
  };
}

function nativeSecureStore(): KV {
  // Required lazily so tests and the web preview never load the native module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SecureStore = require('expo-secure-store') as typeof import('expo-secure-store');
  return {
    getItem: (k) => SecureStore.getItemAsync(k),
    setItem: (k, v) => SecureStore.setItemAsync(k, v),
    removeItem: (k) => SecureStore.deleteItemAsync(k),
  };
}

export const sessionStorage: KV = Platform.OS === 'web' ? AsyncStorage : chunked(nativeSecureStore());
