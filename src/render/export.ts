// Exports: PNG frame, PNG sequence (zip), GIF and MP4 (H.264 via WebCodecs).
import { zipSync, type Zippable } from 'fflate';
// The GIF and MP4 encoders load only when an export starts (keeps the app bundle small).
import type { Scene } from '@/model/types';
import { drawScene } from './renderer';
import { assetIdsInScene, ensureImages } from './imageCache';
import { canvasToBlob } from '@/lib/media';
import { mixAudio } from './audio';

export interface ExportRange {
  start: number;
  end: number;
}

export interface ExportOptions extends ExportRange {
  scale: number;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

function makeCanvas(scene: Scene, scale: number, even = false) {
  const c = document.createElement('canvas');
  let w = Math.max(2, Math.round(scene.width * scale));
  let h = Math.max(2, Math.round(scene.height * scale));
  if (even) {
    w -= w % 2;
    h -= h % 2;
  }
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: !even })!;
  return { c, ctx, w, h };
}

function paint(ctx: CanvasRenderingContext2D, scene: Scene, frame: number, w: number, h: number) {
  ctx.setTransform(w / scene.width, 0, 0, h / scene.height, 0, 0);
  drawScene(ctx, scene, frame, { placeholders: false });
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
}

export async function exportPngFrame(scene: Scene, frame: number, scale = 1): Promise<Blob> {
  await ensureImages(assetIdsInScene(scene));
  const { c, ctx, w, h } = makeCanvas(scene, scale);
  paint(ctx, scene, frame, w, h);
  return canvasToBlob(c, 'image/png');
}

export async function exportPngSequence(scene: Scene, o: ExportOptions): Promise<Blob> {
  await ensureImages(assetIdsInScene(scene));
  const { c, ctx, w, h } = makeCanvas(scene, o.scale);
  const files: Zippable = {};
  const n = o.end - o.start + 1;
  const pad = String(o.end).length < 4 ? 4 : String(o.end).length;
  for (let f = o.start; f <= o.end; f++) {
    checkAbort(o.signal);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    paint(ctx, scene, f, w, h);
    const blob = await canvasToBlob(c, 'image/png');
    files[`frame_${String(f).padStart(pad, '0')}.png`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
    o.onProgress?.((f - o.start + 1) / n);
    if ((f - o.start) % 4 === 0) await tick();
  }
  return new Blob([zipSync(files) as BlobPart], { type: 'application/zip' });
}

export async function exportGif(scene: Scene, o: ExportOptions): Promise<Blob> {
  const { GIFEncoder, applyPalette, quantize } = await import('gifenc');
  await ensureImages(assetIdsInScene(scene));
  const { ctx, w, h } = makeCanvas(scene, o.scale);
  const gif = GIFEncoder();
  const delay = Math.round(1000 / scene.fps);
  const n = o.end - o.start + 1;
  for (let f = o.start; f <= o.end; f++) {
    checkAbort(o.signal);
    paint(ctx, scene, f, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const palette = quantize(data, 256);
    const index = applyPalette(data, palette);
    gif.writeFrame(index, w, h, { palette, delay, repeat: 0 });
    o.onProgress?.((f - o.start + 1) / n);
    await tick();
  }
  gif.finish();
  return new Blob([gif.bytes() as BlobPart], { type: 'image/gif' });
}

export function mp4Available(): boolean {
  return typeof VideoEncoder !== 'undefined';
}

export async function exportMp4(scene: Scene, o: ExportOptions): Promise<Blob> {
  if (!mp4Available()) throw new Error('This browser cannot encode video (WebCodecs missing). Use Chrome or Edge.');
  const { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeAudio, canEncodeVideo } =
    await import('mediabunny');
  await ensureImages(assetIdsInScene(scene));
  const sound = await mixAudio(scene, o.start, o.end);
  const { c, ctx, w, h } = makeCanvas(scene, o.scale, true);
  const codec = (await canEncodeVideo('avc', { width: w, height: h })) ? 'avc' : (await canEncodeVideo('vp9', { width: w, height: h })) ? 'vp9' : null;
  if (!codec) throw new Error('No supported video encoder for this size. Try a smaller scale.');
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(c, { codec, bitrate: QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: scene.fps });
  let audio: InstanceType<typeof AudioBufferSource> | null = null;
  if (sound) {
    const cfg = { numberOfChannels: sound.numberOfChannels, sampleRate: sound.sampleRate, bitrate: 192_000 };
    const audioCodec = (await canEncodeAudio('aac', cfg)) ? 'aac' : (await canEncodeAudio('opus', cfg)) ? 'opus' : null;
    if (!audioCodec) throw new Error('This browser cannot encode sound for MP4. Mute the sound to export the picture only.');
    audio = new AudioBufferSource({ codec: audioCodec, bitrate: 192_000 });
    output.addAudioTrack(audio);
  }
  await output.start();
  if (audio && sound) await audio.add(sound);
  const n = o.end - o.start + 1;
  try {
    for (let f = o.start; f <= o.end; f++) {
      checkAbort(o.signal);
      paint(ctx, scene, f, w, h);
      await source.add((f - o.start) / scene.fps, 1 / scene.fps);
      o.onProgress?.((f - o.start + 1) / n);
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e;
  }
  const buf = output.target.buffer;
  if (!buf) throw new Error('Video encoding produced no data');
  return new Blob([buf], { type: 'video/mp4' });
}
