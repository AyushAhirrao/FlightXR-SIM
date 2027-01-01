import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

/** Total download size, for the loading bar. Terrain tiles and the country beyond the first map are
 * fetched later and do not count. */
const bytes = (dir: string): number =>
  readdirSync(dir, { withFileTypes: true }).reduce(
    (n, e) =>
      n +
      (e.isDirectory()
        ? ['tiles', 'ext', 'fields'].includes(e.name)
          ? 0
          : bytes(join(dir, e.name))
        : statSync(join(dir, e.name)).size),
    0,
  );

export default defineConfig({
  base: './',
  define: {
    __ASSET_BYTES__: Object.fromEntries([
      ['shared', bytes('public/textures') + bytes('public/models')],
      ...readdirSync('public/scenery').map((r) => [r, bytes(`public/scenery/${r}`)]),
    ]),
  },
  server: { port: 5173 },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1200 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
