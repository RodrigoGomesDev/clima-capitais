import react from '@vitejs/plugin-react';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const dataDir = fileURLToPath(new URL('./data', import.meta.url));
const publicData = fileURLToPath(new URL('./dashboard/public/data', import.meta.url));

/**
 * The dashboard queries the lake itself: the committed `data/` folder is copied next to the
 * app (dev server and build output alike), so Parquet files are served over plain HTTP with
 * range requests, exactly as GitHub Pages serves them.
 */
function lakeAsStaticFiles(): Plugin {
  return {
    name: 'lake-as-static-files',
    buildStart() {
      if (!existsSync(dataDir)) throw new Error('No data/ folder: run `npm run backfill` first');
      rmSync(publicData, { recursive: true, force: true });
      cpSync(dataDir, publicData, { recursive: true, filter: (src) => !src.endsWith('.tmp') });
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL('./dashboard', import.meta.url)),
  base: '/clima-capitais/',
  plugins: [react(), lakeAsStaticFiles()],
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
  server: { port: 5180 },
  preview: { port: 4180 },
});
