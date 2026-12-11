// Local video generation: a ComfyUI server on the studio PC runs Wan VACE for pipeline/genvideo. The dev server
// passes a few read-only ComfyUI endpoints through at /__rippey/comfy/; the public site has no local server.

export const COMFY_API = '/__rippey/comfy';

/** Model files pipeline/genvideo/comfy_vace.py needs, by ComfyUI model folder. */
export const VACE_MODELS = [
  { folder: 'diffusion_models', file: 'wan2.1_vace_1.3B_fp16.safetensors', label: 'Wan 2.1 VACE 1.3B' },
  { folder: 'text_encoders', file: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', label: 'UMT5 text encoder' },
  { folder: 'vae', file: 'wan_2.1_vae.safetensors', label: 'Wan 2.1 VAE' },
] as const;

export type ComfyState = 'running' | 'offline' | 'unavailable';

export interface ComfyStatus {
  /** running = ComfyUI answers; offline = the studio server is up but ComfyUI is not; unavailable = no studio server. */
  state: ComfyState;
  version?: string;
  gpu?: string;
  vramTotalGb?: number;
  vramFreeGb?: number;
  models: { label: string; file: string; present: boolean }[];
  running: number;
  pending: number;
}

interface SystemStats {
  system?: { comfyui_version?: string };
  devices?: { name?: string; vram_total?: number; vram_free?: number }[];
}

interface Queue {
  queue_running?: unknown[];
  queue_pending?: unknown[];
}

const GB = 2 ** 30;

/** "cuda:0 NVIDIA GeForce GTX 1660 Ti : cudaMallocAsync" -> "NVIDIA GeForce GTX 1660 Ti" */
export function gpuName(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return raw.replace(/^\S+:\d+\s+/, '').replace(/\s*:\s*\S+$/, '').trim() || undefined;
}

export function summarize(stats: SystemStats, queue: Queue, folders: Record<string, string[]>): ComfyStatus {
  const dev = stats.devices?.[0];
  return {
    state: 'running',
    version: stats.system?.comfyui_version,
    gpu: gpuName(dev?.name),
    vramTotalGb: dev?.vram_total ? Math.round((dev.vram_total / GB) * 10) / 10 : undefined,
    vramFreeGb: dev?.vram_free !== undefined ? Math.round((dev.vram_free / GB) * 10) / 10 : undefined,
    models: VACE_MODELS.map((m) => ({ label: m.label, file: m.file, present: (folders[m.folder] ?? []).includes(m.file) })),
    running: queue.queue_running?.length ?? 0,
    pending: queue.queue_pending?.length ?? 0,
  };
}

const empty = (state: ComfyState): ComfyStatus => ({
  state,
  models: VACE_MODELS.map((m) => ({ label: m.label, file: m.file, present: false })),
  running: 0,
  pending: 0,
});

async function get<T>(path: string, signal?: AbortSignal): Promise<{ status: number; data?: T }> {
  const r = await fetch(`${COMFY_API}/${path}`, { cache: 'no-store', signal });
  if (!(r.headers.get('content-type') ?? '').includes('json')) return { status: r.ok ? 415 : r.status };
  return { status: r.status, data: r.ok ? ((await r.json()) as T) : undefined };
}

export async function fetchComfyStatus(signal?: AbortSignal): Promise<ComfyStatus> {
  try {
    const stats = await get<SystemStats>('system_stats', signal);
    if (stats.status === 503) return empty('offline');
    if (!stats.data) return empty('unavailable');
    const [queue, ...lists] = await Promise.all([
      get<Queue>('queue', signal),
      ...VACE_MODELS.map((m) => get<string[]>(`models/${m.folder}`, signal)),
    ]);
    const folders: Record<string, string[]> = {};
    VACE_MODELS.forEach((m, i) => (folders[m.folder] = lists[i].data ?? []));
    return summarize(stats.data, queue.data ?? {}, folders);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return empty('unavailable');
  }
}
