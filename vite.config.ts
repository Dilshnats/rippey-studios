/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Dev server only: lets the running app save a finished export into ./exports
 * (POST /__rippey/save?name=file.mp4). Used to check exports without a browser
 * download. Only same-origin requests are accepted; it is not part of builds.
 */
function devSave(): Plugin {
  return {
    name: 'rippey-dev-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__rippey/save', (req, res) => {
        const origin = req.headers.origin;
        const host = req.headers.host ?? '';
        if (req.method !== 'POST' || (origin && origin !== `http://${host}`) || req.headers['x-rippey-save'] !== '1') {
          res.statusCode = 403;
          res.end('forbidden');
          return;
        }
        const name = (new URL(req.url ?? '/', 'http://local').searchParams.get('name') ?? 'export.bin').replace(/[^\w.-]+/g, '_').slice(0, 80);
        const dir = path.resolve(server.config.root, 'exports');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, name.startsWith('.') ? `_${name}` : name);
        const out = fs.createWriteStream(file);
        req.pipe(out);
        out.on('finish', () => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ file }));
        });
        out.on('error', (e) => {
          res.statusCode = 500;
          res.end(String(e));
        });
      });
    },
  };
}

export default defineConfig({
  // GitHub Pages serves the site under /rippey-studios/; local dev and preview stay at /.
  base: process.env.PAGES_BASE ?? '/',
  plugins: [react(), devSave()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5230, strictPort: true, host: '127.0.0.1' },
  preview: { port: 5231, strictPort: true, host: '127.0.0.1' },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    maxWorkers: 2,
  },
});
