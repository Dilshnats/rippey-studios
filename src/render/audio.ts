// Sound on the timeline: decoding, live playback in step with the playhead, and
// mixing every clip into one buffer for MP4 export.
import type { AudioClip, Scene } from '@/model/types';
import { getAssetBlob } from '@/storage/repo';

const decoded = new Map<string, Promise<AudioBuffer>>();
let decoder: OfflineAudioContext | null = null;

/** Decoded sound of an asset (cached). */
export function decodeAudio(assetId: string): Promise<AudioBuffer> {
  let p = decoded.get(assetId);
  if (!p) {
    p = (async () => {
      const blob = await getAssetBlob(assetId);
      if (!blob) throw new Error('Sound file missing');
      decoder ??= new OfflineAudioContext(2, 1, 48000);
      return decoder.decodeAudioData(await blob.arrayBuffer());
    })();
    p.catch(() => decoded.delete(assetId));
    decoded.set(assetId, p);
  }
  return p;
}

/** Start decoding every clip so playback can start at once. */
export function preloadSceneAudio(scene: Scene) {
  for (const c of scene.audio ?? []) decodeAudio(c.assetId).catch(() => undefined);
}

function audible(scene: Scene): AudioClip[] {
  return (scene.audio ?? []).filter((c) => !c.muted && c.volume > 0 && c.duration > 0);
}

/** Seconds of a clip that actually play (the sound may be shorter than the clip says). */
function playLength(c: AudioClip, buf: AudioBuffer): number {
  return Math.max(0, Math.min(c.duration, buf.duration - c.offset));
}

/** Mixes every clip that sounds between frames `start` and `end` (inclusive). Null when nothing does. */
export async function mixAudio(scene: Scene, start: number, end: number, sampleRate = 48000): Promise<AudioBuffer | null> {
  const clips = audible(scene);
  if (!clips.length) return null;
  const t0 = start / scene.fps;
  const t1 = (end + 1) / scene.fps;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil((t1 - t0) * sampleRate)), sampleRate);
  let any = false;
  for (const c of clips) {
    let buf: AudioBuffer;
    try {
      buf = await decodeAudio(c.assetId);
    } catch {
      continue;
    }
    const cs = c.startFrame / scene.fps;
    const ce = cs + playLength(c, buf);
    if (ce <= t0 || cs >= t1) continue;
    const from = Math.max(cs, t0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = c.volume;
    src.connect(g).connect(ctx.destination);
    src.start(from - t0, c.offset + (from - cs), Math.min(ce, t1) - from);
    any = true;
  }
  return any ? ctx.startRendering() : null;
}

// ---------- live playback ----------

let live: AudioContext | null = null;
let playing: AudioBufferSourceNode[] = [];
let token = 0;

export function stopSceneAudio() {
  token++;
  for (const s of playing) {
    try {
      s.stop();
    } catch {
      /* already stopped */
    }
  }
  playing = [];
}

/**
 * Plays the scene's sound from `frame`, stopping at frame `until` (inclusive).
 * Call it again after a loop jump; stopSceneAudio() on pause.
 */
export async function playSceneAudio(scene: Scene, frame: number, until: number) {
  stopSceneAudio();
  const clips = audible(scene);
  if (!clips.length) return;
  const my = token;
  const began = performance.now();
  live ??= new AudioContext();
  if (live.state === 'suspended') await live.resume().catch(() => undefined);
  const bufs = await Promise.all(clips.map((c) => decodeAudio(c.assetId).catch(() => null)));
  if (my !== token || !live) return;
  // Decoding may have taken a moment while the picture kept going.
  const t = frame / scene.fps + (performance.now() - began) / 1000;
  const stopAt = (until + 1) / scene.fps;
  const now = live.currentTime + 0.02;
  clips.forEach((c, i) => {
    const buf = bufs[i];
    if (!buf || !live) return;
    const cs = c.startFrame / scene.fps;
    const ce = Math.min(cs + playLength(c, buf), stopAt);
    if (ce <= t) return;
    const from = Math.max(cs, t);
    const src = live.createBufferSource();
    src.buffer = buf;
    const g = live.createGain();
    g.gain.value = c.volume;
    src.connect(g).connect(live.destination);
    src.start(now + (from - t), c.offset + (from - cs), ce - from);
    playing.push(src);
  });
}

// ---------- files ----------

/** 16-bit PCM WAV of a buffer. */
export function encodeWav(buf: AudioBuffer): Blob {
  const ch = Math.min(2, buf.numberOfChannels);
  const n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  out.setUint32(4, 36 + n * ch * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  str(36, 'data');
  out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

/** Min/max peaks for drawing a waveform, `columns` wide. */
export function peaks(buf: AudioBuffer, offset: number, duration: number, columns: number): Float32Array {
  const d = buf.getChannelData(0);
  const a = Math.floor(offset * buf.sampleRate);
  const len = Math.max(1, Math.floor(duration * buf.sampleRate));
  const out = new Float32Array(columns * 2);
  for (let x = 0; x < columns; x++) {
    let lo = 0;
    let hi = 0;
    const s = a + Math.floor((x / columns) * len);
    const e = Math.min(d.length, a + Math.floor(((x + 1) / columns) * len));
    for (let i = s; i < e; i += 4) {
      const v = d[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    out[x * 2] = lo;
    out[x * 2 + 1] = hi;
  }
  return out;
}
