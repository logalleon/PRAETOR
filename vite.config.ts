import { defineConfig } from 'vitest/config';
import { dataApiPlugin } from './sandbox/data-api.ts';

const port = Number(process.env.PORT) || 4747;

export default defineConfig({
  root: 'sandbox',
  // PRAETOR_DATA points the sandbox at a copy of the data, to try things without touching the real files.
  plugins: [dataApiPlugin(process.env.PRAETOR_DATA)],
  server: { port, strictPort: true },
  preview: { port, strictPort: true },
  build: { outDir: '../dist', emptyOutDir: true },
  test: { root: '.', include: ['test/**/*.test.ts'], testTimeout: 60_000 },
});
