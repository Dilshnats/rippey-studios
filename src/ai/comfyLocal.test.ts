import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchComfyStatus, gpuName, summarize, VACE_MODELS } from './comfyLocal';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const STATS = {
  system: { comfyui_version: '0.48.0' },
  devices: [{ name: 'cuda:0 NVIDIA GeForce GTX 1660 Ti : cudaMallocAsync', vram_total: 6442450944, vram_free: 5153960755 }],
};

afterEach(() => vi.unstubAllGlobals());

describe('gpuName', () => {
  it('drops the device index and allocator', () => {
    expect(gpuName('cuda:0 NVIDIA GeForce GTX 1660 Ti : cudaMallocAsync')).toBe('NVIDIA GeForce GTX 1660 Ti');
    expect(gpuName('NVIDIA GeForce RTX 3060')).toBe('NVIDIA GeForce RTX 3060');
    expect(gpuName(undefined)).toBeUndefined();
  });
});

describe('summarize', () => {
  it('reports models present or missing, VRAM and the queue', () => {
    const s = summarize(STATS, { queue_running: [1], queue_pending: [2, 3] }, {
      diffusion_models: ['wan2.1_vace_1.3B_fp16.safetensors'],
      text_encoders: [],
      vae: ['wan_2.1_vae.safetensors', 'other.safetensors'],
    });
    expect(s.state).toBe('running');
    expect(s.version).toBe('0.48.0');
    expect(s.vramTotalGb).toBe(6);
    expect(s.vramFreeGb).toBe(4.8);
    expect(s.models.map((m) => m.present)).toEqual([true, false, true]);
    expect([s.running, s.pending]).toEqual([1, 2]);
  });
});

describe('fetchComfyStatus', () => {
  it('is running when ComfyUI answers through the studio server', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/system_stats')) return json(STATS);
      if (url.endsWith('/queue')) return json({ queue_running: [], queue_pending: [] });
      const folder = url.split('/models/')[1];
      return json(VACE_MODELS.filter((m) => m.folder === folder).map((m) => m.file));
    });
    vi.stubGlobal('fetch', fetch);
    const s = await fetchComfyStatus();
    expect(s.state).toBe('running');
    expect(s.models.every((m) => m.present)).toBe(true);
    expect(fetch).toHaveBeenCalledWith('/__rippey/comfy/system_stats', expect.anything());
  });

  it('is offline when the studio server says ComfyUI is not running', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'ComfyUI is not running' }, 503)));
    const s = await fetchComfyStatus();
    expect(s.state).toBe('offline');
    expect(s.models.some((m) => m.present)).toBe(false);
  });

  it('is unavailable on the public site (no studio server)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 404, headers: { 'content-type': 'text/html' } })));
    expect((await fetchComfyStatus()).state).toBe('unavailable');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } })));
    expect((await fetchComfyStatus()).state).toBe('unavailable');
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('network'))));
    expect((await fetchComfyStatus()).state).toBe('unavailable');
  });
});
