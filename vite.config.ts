import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

/** Total download size, for the loading bar. Terrain tiles are fetched while flying and do not count. */
const bytes = (dir: string): number =>
  readdirSync(dir, { withFileTypes: true }).reduce(
    (n, e) =>
      n + (e.isDirectory() ? (e.name === 'tiles' ? 0 : bytes(join(dir, e.name))) : statSync(join(dir, e.name)).size),
    0,
  );

export default defineConfig({
  base: './',
  define: { __ASSET_BYTES__: ['scenery', 'textures', 'models'].reduce((n, d) => n + bytes(`public/${d}`), 0) },
  server: { port: 5173 },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1200 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
