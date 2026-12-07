import type { AssetCategory, AssetKind } from '@/model/types';

export function kindOf(mime: string, name = ''): AssetKind {
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(name)) return 'image';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(name)) return 'audio';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(name)) return 'video';
  return 'other';
}

export function defaultCategory(kind: AssetKind, duration?: number): AssetCategory {
  if (kind === 'audio') return duration && duration > 30 ? 'music' : 'sfx';
  if (kind === 'video') return 'clips';
  return 'images';
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image failed to load'));
    img.src = src;
  });
}

/** Decodes an image blob; falls back to an <img> for formats createImageBitmap can't read (e.g. SVG). */
export async function decodeImage(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(blob);
  } catch {
    const url = URL.createObjectURL(blob);
    try {
      return await loadImageElement(url);
    } finally {
      // Keep the URL alive for the element: revoking after decode is fine in Chromium.
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  }
}

export function sourceSize(src: CanvasImageSource): { w: number; h: number } {
  if (src instanceof HTMLImageElement) return { w: src.naturalWidth, h: src.naturalHeight };
  if (src instanceof HTMLVideoElement) return { w: src.videoWidth, h: src.videoHeight };
  const s = src as { width: number; height: number };
  return { w: Number(s.width), h: Number(s.height) };
}

/** Draws a source scaled to fit `max` px and returns a WebP data URL. */
export function thumbnailFrom(src: CanvasImageSource, max = 320, bg?: string): string {
  const { w, h } = sourceSize(src);
  const s = Math.min(1, max / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, cw, ch);
  return c.toDataURL('image/webp', 0.82);
}

export interface Probe {
  kind: AssetKind;
  width?: number;
  height?: number;
  duration?: number;
  thumbnail?: string;
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

export async function probeFile(file: Blob, name: string): Promise<Probe> {
  const kind = kindOf(file.type, name);
  if (kind === 'image') {
    const img = await decodeImage(file);
    const { w, h } = sourceSize(img);
    return { kind, width: w, height: h, thumbnail: thumbnailFrom(img) };
  }
  if (kind === 'video') {
    const url = URL.createObjectURL(file);
    try {
      return await withTimeout(
        new Promise<Probe>((resolve) => {
          const v = document.createElement('video');
          v.muted = true;
          v.preload = 'auto';
          v.onloadeddata = () => {
            v.currentTime = Math.min(0.5, (v.duration || 1) / 3);
          };
          v.onseeked = () =>
            resolve({ kind, width: v.videoWidth, height: v.videoHeight, duration: v.duration, thumbnail: thumbnailFrom(v) });
          v.onerror = () => resolve({ kind });
          v.src = url;
        }),
        8000,
        { kind },
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (kind === 'audio') {
    const url = URL.createObjectURL(file);
    try {
      return await withTimeout(
        new Promise<Probe>((resolve) => {
          const a = document.createElement('audio');
          a.preload = 'metadata';
          a.onloadedmetadata = () => resolve({ kind, duration: a.duration });
          a.onerror = () => resolve({ kind });
          a.src = url;
        }),
        5000,
        { kind },
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return { kind };
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'application/octet-stream';
  const bin = atob(body);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export function canvasToBlob(c: HTMLCanvasElement | OffscreenCanvas, type = 'image/png', quality?: number): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    (c as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))), type, quality),
  );
}

/**
 * Turns a photo of a pencil/pen drawing on paper into clean ink on a
 * transparent background: paper (light) becomes transparent, lines stay dark.
 */
export async function cleanPaperSketch(blob: Blob, ink: string | null = null, strength = 0.5): Promise<Blob> {
  const img = await decodeImage(blob);
  const { w, h } = sourceSize(img);
  const scale = Math.min(1, 2400 / Math.max(w, h));
  const cw = Math.round(w * scale);
  const ch = Math.round(h * scale);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch);
  const px = data.data;
  // Estimate paper brightness from the image's bright pixels so shadows on the paper don't become ink.
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) hist[(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0]++;
  let count = 0;
  let paper = 255;
  const target = (px.length / 4) * 0.4;
  for (let v = 255; v >= 0; v--) {
    count += hist[v];
    if (count >= target) {
      paper = v;
      break;
    }
  }
  const white = paper * (0.92 - strength * 0.1);
  const black = paper * (0.35 + strength * 0.15);
  let ir = 0;
  let ig = 0;
  let ib = 0;
  if (ink) {
    ir = parseInt(ink.slice(1, 3), 16);
    ig = parseInt(ink.slice(3, 5), 16);
    ib = parseInt(ink.slice(5, 7), 16);
  }
  for (let i = 0; i < px.length; i += 4) {
    const lum = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;
    const a = lum >= white ? 0 : lum <= black ? 1 : (white - lum) / (white - black);
    if (ink) {
      px[i] = ir;
      px[i + 1] = ig;
      px[i + 2] = ib;
    } else {
      px[i] = px[i] * 0.6;
      px[i + 1] = px[i + 1] * 0.6;
      px[i + 2] = px[i + 2] * 0.6;
    }
    px[i + 3] = Math.round(a * 255);
  }
  ctx.putImageData(data, 0, 0);
  return canvasToBlob(c, 'image/png');
}
