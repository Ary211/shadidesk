jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-secure-store', () => ({}));

import { CHUNK, chunked, type KV, safeKey } from '@/services/secureStorage';

function memKV(): KV & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
  };
}

describe('chunked session storage', () => {
  it('stores big values in pieces under the SecureStore size limit and reads them back', async () => {
    const kv = memKV();
    const s = chunked(kv);
    const big = 'x'.repeat(CHUNK * 2 + 17);
    await s.setItem('sb-abc-auth-token', big);
    expect(await s.getItem('sb-abc-auth-token')).toBe(big);
    expect([...kv.map.values()].every((v) => v.length <= CHUNK)).toBe(true);
    expect(kv.map.get('sb-abc-auth-token.n')).toBe('3');
  });
  it('overwriting with a smaller value removes old pieces', async () => {
    const kv = memKV();
    const s = chunked(kv);
    await s.setItem('k', 'y'.repeat(CHUNK * 3));
    await s.setItem('k', 'small');
    expect(await s.getItem('k')).toBe('small');
    expect(kv.map.size).toBe(2);
  });
  it('remove clears everything; missing key reads null', async () => {
    const kv = memKV();
    const s = chunked(kv);
    await s.setItem('k', 'v');
    await s.removeItem('k');
    expect(kv.map.size).toBe(0);
    expect(await s.getItem('k')).toBeNull();
  });
  it('a half-written value reads as logged out', async () => {
    const kv = memKV();
    const s = chunked(kv);
    await s.setItem('k', 'z'.repeat(CHUNK + 1));
    kv.map.delete('k.1');
    expect(await s.getItem('k')).toBeNull();
  });
  it('makes keys SecureStore-safe', () => expect(safeKey('sb:a/b c')).toBe('sb_a_b_c'));
});
