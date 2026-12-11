/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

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

/**
 * Dev server and local preview only: serves the local pipeline's productions read-only at
 * /__rippey/productions (list) and /__rippey/productions/<name>/<file>. Files stay on this PC in
 * RIPPEY_STUDIO_HOME/productions (default ~/RippeyStudio/productions); nothing is copied into builds.
 */
function productions(): Plugin {
  const root = path.resolve(process.env.RIPPEY_STUDIO_HOME ?? path.join(os.homedir(), 'RippeyStudio'), 'productions');
  const types: Record<string, string> = {
    '.json': 'application/json; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.pgn': 'text/plain; charset=utf-8',
  };
  const fail = (res: ServerResponse, code: number) => {
    res.statusCode = code;
    res.end();
  };
  const list = () => {
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root, { withFileTypes: true }).flatMap((d) => {
      if (!d.isDirectory() || d.name.startsWith('.')) return [];
      try {
        const p = JSON.parse(fs.readFileSync(path.join(root, d.name, 'production.json'), 'utf8'));
        const first = p.shots?.[0]?.id;
        return [
          {
            name: d.name,
            title: p.title ?? d.name,
            shots: p.shots?.length ?? 0,
            tests: p.tests?.length ?? 0,
            cuts: p.cuts?.length ?? 0,
            thumb: first ? `${p.thumbs ?? 'analysis/shots'}/${first}.jpg` : undefined,
          },
        ];
      } catch {
        return [];
      }
    });
  };
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405);
    if (req.headers['sec-fetch-site'] === 'cross-site') return fail(res, 403);
    let rel: string;
    try {
      rel = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/+/, '');
    } catch {
      return fail(res, 400);
    }
    res.setHeader('cache-control', 'no-cache');
    if (!rel) {
      res.setHeader('content-type', types['.json']);
      res.end(JSON.stringify(list()));
      return;
    }
    const file = path.resolve(root, rel);
    const type = types[path.extname(file).toLowerCase()];
    if (!type || !file.startsWith(root + path.sep) || rel.split(/[\\/]/).some((s) => !s || s.startsWith('.'))) return fail(res, 403);
    let size: number;
    try {
      const st = fs.statSync(file);
      if (!st.isFile() || !fs.realpathSync(file).startsWith(fs.realpathSync(root) + path.sep)) return fail(res, 404);
      size = st.size;
    } catch {
      return fail(res, 404);
    }
    res.setHeader('content-type', type);
    res.setHeader('accept-ranges', 'bytes');
    let start = 0;
    let end = size - 1;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (m && (m[1] || m[2])) {
      start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start > end || start >= size) {
        res.setHeader('content-range', `bytes */${size}`);
        return fail(res, 416);
      }
      res.statusCode = 206;
      res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
    }
    res.setHeader('content-length', String(Math.max(0, end - start + 1)));
    if (req.method === 'HEAD' || size === 0) {
      res.end();
      return;
    }
    fs.createReadStream(file, { start, end })
      .on('error', () => res.destroy())
      .pipe(res);
  };
  return {
    name: 'rippey-productions',
    configureServer(server) {
      server.middlewares.use('/__rippey/productions', handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/__rippey/productions', handle);
    },
  };
}

/**
 * Dev server and local preview only: a read-only view of the local ComfyUI server that pipeline/genvideo uses
 * (RIPPEY_COMFY_URL, default http://127.0.0.1:8188) at /__rippey/comfy/<endpoint>, so the studio can show whether
 * local generation is ready. Only status, queue and model-list endpoints are passed through; 503 = not running.
 */
function comfy(): Plugin {
  const base = (process.env.RIPPEY_COMFY_URL ?? 'http://127.0.0.1:8188').replace(/\/+$/, '');
  const allowed = /^(system_stats|queue|models\/(diffusion_models|text_encoders|vae|loras))$/;
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const rel = (req.url ?? '/').split('?')[0].replace(/^\/+/, '');
    res.setHeader('cache-control', 'no-store');
    if (req.method !== 'GET' || req.headers['sec-fetch-site'] === 'cross-site' || !allowed.test(rel)) {
      res.statusCode = req.method !== 'GET' ? 405 : 403;
      res.end();
      return;
    }
    res.setHeader('content-type', 'application/json; charset=utf-8');
    try {
      const r = await fetch(`${base}/${rel}`, { signal: AbortSignal.timeout(3000) });
      const body = await r.json();
      if (rel === 'system_stats' && body?.system) delete body.system.argv; // local folder paths
      res.statusCode = r.status;
      res.end(JSON.stringify(body));
    } catch {
      res.statusCode = 503;
      res.end(JSON.stringify({ error: 'ComfyUI is not running' }));
    }
  };
  return {
    name: 'rippey-comfy',
    configureServer(server) {
      server.middlewares.use('/__rippey/comfy', (req, res) => void handle(req, res));
    },
    configurePreviewServer(server) {
      server.middlewares.use('/__rippey/comfy', (req, res) => void handle(req, res));
    },
  };
}

export default defineConfig({
  // GitHub Pages serves the site under /rippey-studios/; local dev and preview stay at /.
  base: process.env.PAGES_BASE ?? '/',
  plugins: [react(), devSave(), productions(), comfy()],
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
