import appConfig from '../../app.config';
import { BRAND } from '@/src/config/brand';

test('app.config reads the name from src/config/brand.ts', () => {
  const c = appConfig({ config: { name: 'x', slug: 'shaadidesk' } } as never);
  expect(c.name).toBe(BRAND.name);
  expect(c.slug).toBe('shaadidesk'); // never renamed: changing it breaks updates over the installed app
  expect(c.description).toContain(BRAND.tagline);
});
