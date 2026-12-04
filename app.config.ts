/// <reference types="node" />
import { readFileSync } from 'fs';
import { join } from 'path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json holds the static config (and the EAS project id that `eas build` writes there).
 * The visible name comes from src/config/brand.ts, so renaming is a one-file change.
 * brand.ts is read as text (not imported) so this works on any Node version on the build server;
 * lib/__tests__/brand.test.ts checks the values match.
 */
function brandValue(key: string): string {
  const src = readFileSync(join(__dirname, 'src', 'config', 'brand.ts'), 'utf8');
  const m = src.match(new RegExp(`\\b${key}:\\s*'([^']*)'`));
  if (!m) throw new Error(`src/config/brand.ts: '${key}' not found`);
  return m[1]!;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const name = brandValue('name');
  return {
    ...config,
    name,
    slug: config.slug ?? 'shaadidesk',
    description: `${name}: ${brandValue('tagline')}. Bookings and payments for wedding photographers.`,
  };
};
