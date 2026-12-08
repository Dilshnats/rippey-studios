// An original phonk-style beat (cowbell riff, distorted 808, hard drums) and the
// move sound effects, synthesized sample by sample. No recordings or samples are
// used, so the result is ours to publish. Pure functions: they run in tests too.
import { beatSeconds, type EditPlan } from './plan';
import type { SfxEvent, SfxKind } from './build';

export const SR = 48000;
const TAU = Math.PI * 2;

export interface Stereo {
  L: Float32Array;
  R: Float32Array;
}

// ---------- building blocks ----------

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

class Bus implements Stereo {
  L: Float32Array;
  R: Float32Array;
  constructor(public length: number) {
    this.L = new Float32Array(length);
    this.R = new Float32Array(length);
  }
  /** Adds a mono sound at `t` seconds with gain and equal-power pan (-1..1). */
  add(sig: Float32Array, t: number, gain = 1, pan = 0) {
    const start = Math.round(t * SR);
    const a = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
    const gl = gain * Math.cos(a) * Math.SQRT2;
    const gr = gain * Math.sin(a) * Math.SQRT2;
    for (let i = 0; i < sig.length; i++) {
      const j = start + i;
      if (j < 0) continue;
      if (j >= this.length) break;
      this.L[j] += sig[i] * gl;
      this.R[j] += sig[i] * gr;
    }
  }
}

type FilterType = 'lp' | 'hp' | 'bp';

/** RBJ biquad filter (new buffer). */
function biquad(x: Float32Array, type: FilterType, f: number, q = 0.707): Float32Array {
  const w = (TAU * Math.min(f, SR * 0.45)) / SR;
  const cs = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number;
  if (type === 'lp') [b0, b1, b2] = [(1 - cs) / 2, 1 - cs, (1 - cs) / 2];
  else if (type === 'hp') [b0, b1, b2] = [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2];
  else [b0, b1, b2] = [al, 0, -al];
  const a0 = 1 + al;
  const a1 = -2 * cs;
  const a2 = 1 - al;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** State-variable filter whose cutoff glides exponentially from f0 to f1. */
function sweep(x: Float32Array, f0: number, f1: number, q: number, mode: FilterType): Float32Array {
  const y = new Float32Array(x.length);
  const k = 1 / q;
  let ic1 = 0, ic2 = 0;
  for (let i = 0; i < x.length; i++) {
    const f = f0 * (f1 / f0) ** (i / x.length);
    const g = Math.tan((Math.PI * Math.min(f, SR * 0.45)) / SR);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const v3 = x[i] - ic2;
    const v1 = a1 * ic1 + a2 * v3;
    const v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1;
    ic2 = 2 * v2 - ic2;
    y[i] = mode === 'lp' ? v2 : mode === 'bp' ? v1 : x[i] - k * v1 - v2;
  }
  return y;
}

function gen(seconds: number, fn: (t: number, i: number) => number): Float32Array {
  const n = Math.max(1, Math.round(seconds * SR));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / SR, i);
  return out;
}

function noiseBuf(seconds: number, seed: number): Float32Array {
  const r = rng(seed);
  return gen(seconds, () => r() * 2 - 1);
}

function scale(x: Float32Array, g: number): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return x;
}

function mixInto(a: Float32Array, b: Float32Array, g = 1): Float32Array {
  for (let i = 0; i < Math.min(a.length, b.length); i++) a[i] += b[i] * g;
  return a;
}

function envelope(x: Float32Array, fn: (t: number) => number): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] *= fn(i / SR);
  return x;
}

// ---------- drums and instruments ----------

function kick(): Float32Array {
  const r = rng(11);
  let ph = 0;
  return gen(0.42, (t) => {
    const f = 46 + 150 * Math.exp(-t / 0.03);
    ph += (TAU * f) / SR;
    let v = Math.sin(ph) * Math.exp(-t / 0.2);
    if (t < 0.003) v += (r() * 2 - 1) * (1 - t / 0.003) * 0.6;
    return Math.tanh(v * 2.4) * 0.92;
  });
}

function bass808(freq: number, dur: number, slideTo?: number): Float32Array {
  let ph = 0;
  return gen(dur + 0.05, (t) => {
    let f = freq;
    if (slideTo) {
      const k = Math.max(0, Math.min(1, (t - dur * 0.55) / (dur * 0.4)));
      f = freq * (slideTo / freq) ** (k * k * (3 - 2 * k));
    }
    f *= 1 + 0.5 * Math.exp(-t / 0.012);
    ph += (TAU * f) / SR;
    const att = Math.min(1, t / 0.004);
    const rel = t > dur ? Math.max(0, 1 - (t - dur) / 0.05) : 1;
    const env = att * rel * (0.6 + 0.4 * Math.exp(-t / 0.3));
    return Math.tanh(Math.sin(ph) * 2.8) * env * 0.78;
  });
}

function clap(seed: number): Float32Array {
  const n = noiseBuf(0.32, seed);
  envelope(n, (t) => {
    let e = 0;
    for (const b of [0, 0.011, 0.022]) if (t >= b) e = Math.max(e, Math.exp(-(t - b) / 0.0065));
    if (t >= 0.03) e = Math.max(e, 0.62 * Math.exp(-(t - 0.03) / 0.085));
    return e;
  });
  const body = biquad(biquad(n, 'bp', 1350, 0.8), 'hp', 500);
  let ph = 0;
  const tone = gen(0.12, (t) => {
    ph += (TAU * (190 + 40 * Math.exp(-t / 0.01))) / SR;
    return Math.sin(ph) * Math.exp(-t / 0.045) * 0.5;
  });
  return scale(mixInto(scale(body, 2.2), tone), 0.9);
}

function hat(open: boolean, seed: number): Float32Array {
  const n = noiseBuf(open ? 0.32 : 0.06, seed);
  const y = biquad(biquad(n, 'hp', 7200, 0.9), 'bp', 10500, 0.6);
  return scale(envelope(y, (t) => Math.exp(-t / (open ? 0.12 : 0.022))), 2.4);
}

function cowbell(freq: number, dark: boolean): Float32Array {
  const f2 = freq * 1.4815;
  let p1 = 0, p2 = 0;
  const raw = gen(0.34, (t) => {
    p1 = (p1 + freq / SR) % 1;
    p2 = (p2 + f2 / SR) % 1;
    const sq = (p1 < 0.5 ? 1 : -1) + (p2 < 0.5 ? 1 : -1);
    const env = Math.min(1, t / 0.0015) * (0.72 * Math.exp(-t / 0.05) + 0.28 * Math.exp(-t / 0.2));
    return sq * 0.5 * env;
  });
  let y = biquad(raw, 'bp', freq * 1.9, 1.05);
  y = biquad(y, 'lp', dark ? 1500 : 7000);
  let ph = 0;
  const fund = gen(0.34, (t) => {
    ph += (TAU * freq) / SR;
    return Math.sin(ph) * Math.exp(-t / 0.08) * 0.35;
  });
  mixInto(y, fund);
  for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * 3) * 0.55;
  return y;
}

function crash(seconds: number, seed: number): Float32Array {
  const n = noiseBuf(seconds, seed);
  const y = biquad(biquad(n, 'hp', 4200, 0.7), 'bp', 7800, 0.45);
  return scale(envelope(y, (t) => Math.exp(-t / (seconds * 0.38))), 1.6);
}

function riser(seconds: number, seed: number): Float32Array {
  const y = sweep(noiseBuf(seconds, seed), 260, 7200, 2.2, 'bp');
  let ph = 0;
  const tone = gen(seconds, (t) => {
    ph += (TAU * (140 * (1100 / 140) ** (t / seconds))) / SR;
    return Math.sin(ph) * 0.18;
  });
  mixInto(scale(y, 2.2), tone);
  return envelope(y, (t) => (t / seconds) ** 2.1);
}

function impact(seconds: number, f0: number, seed: number): Float32Array {
  let ph = 0;
  const sub = gen(seconds, (t) => {
    ph += (TAU * (f0 * Math.exp(-t / 0.35) + 26)) / SR;
    return Math.tanh(Math.sin(ph) * 2.2) * Math.exp(-t / (seconds * 0.45));
  });
  const hit = biquad(noiseBuf(0.4, seed), 'lp', 2600);
  envelope(hit, (t) => Math.exp(-t / 0.09));
  mixInto(sub, hit, 0.8);
  return mixInto(sub, crash(Math.min(seconds, 1.6), seed + 1), 0.35);
}

function reverse(x: Float32Array): Float32Array {
  return x.slice().reverse();
}

/** Small room reverb (Schroeder): four combs into two all-passes. Returns only the wet sound. */
function reverb(bus: Stereo): Stereo {
  const mono = new Float32Array(bus.L.length);
  for (let i = 0; i < mono.length; i++) mono[i] = (bus.L[i] + bus.R[i]) * 0.5;
  const combs = [1687, 1601, 2053, 2251];
  const out = new Float32Array(mono.length);
  for (const d of combs) {
    const buf = new Float32Array(d);
    let idx = 0;
    let lp = 0;
    for (let i = 0; i < mono.length; i++) {
      const y = buf[idx];
      lp = y * 0.7 + lp * 0.3;
      buf[idx] = mono[i] + lp * 0.8;
      idx = (idx + 1) % d;
      out[i] += y * 0.25;
    }
  }
  for (const d of [556, 225]) {
    const buf = new Float32Array(d);
    let idx = 0;
    for (let i = 0; i < out.length; i++) {
      const b = buf[idx];
      const y = -out[i] + b;
      buf[idx] = out[i] + b * 0.5;
      idx = (idx + 1) % d;
      out[i] = y;
    }
  }
  const R = new Float32Array(out.length);
  for (let i = 23; i < out.length; i++) R[i] = out[i - 23];
  return { L: out, R };
}

function tapeStop(ch: Float32Array, start: number, len: number) {
  const src = ch.slice(start, start + len);
  let pos = 0;
  for (let i = 0; i < len && start + i < ch.length; i++) {
    const k = i / len;
    const i0 = Math.floor(pos);
    const fr = pos - i0;
    const v = (src[i0] ?? 0) * (1 - fr) + (src[i0 + 1] ?? 0) * fr;
    ch[start + i] = v * (1 - k * k);
    pos += 1 - k;
  }
}

function normalize(s: Stereo, peak: number) {
  let m = 0;
  for (const ch of [s.L, s.R]) for (let i = 0; i < ch.length; i++) m = Math.max(m, Math.abs(ch[i]));
  if (m > 0) for (const ch of [s.L, s.R]) for (let i = 0; i < ch.length; i++) ch[i] *= peak / m;
}

// ---------- the beat ----------

const _ = null;
/** Original 4-bar cowbell riff in F minor (Fm, Db, Bbm, C), MIDI notes per 16th. */
const MELODY: (number | null)[] = [
  77, _, _, 72, _, _, 68, _, 77, _, 75, 73, 72, _, 68, _,
  73, _, _, 68, _, _, 65, _, 73, _, 72, 70, 68, _, 65, _,
  77, _, _, 73, _, _, 70, _, 77, _, 75, 73, 70, _, 65, _,
  76, _, _, 72, _, _, 67, _, 76, _, 77, 76, 72, _, 67, 64,
];
/** 808 roots per bar: F2, Db2, Bb1, C2. */
const ROOTS = [41, 37, 34, 36];

/** Seconds of audio for the whole edit. */
export function editSeconds(plan: EditPlan): number {
  return plan.totalFrames / plan.fps;
}

export function renderMusic(plan: EditPlan): Stereo {
  const bus = new Bus(Math.ceil(editSeconds(plan) * SR));
  const send = new Bus(bus.length);
  const beat = 60 / plan.bpm;
  const at = (b: number) => beatSeconds(b, plan.bpm);
  const K = kick();
  const hats = [0, 1, 2, 3].map((i) => hat(false, 100 + i));
  const openHat = hat(true, 200);
  const claps = [clap(300), clap(301)];
  const bells = new Map<string, Float32Array>();
  const bell = (m: number, dark: boolean) => {
    const key = `${m}${dark}`;
    let b = bells.get(key);
    if (!b) bells.set(key, (b = cowbell(midiHz(m), dark)));
    return b;
  };
  let seed = 1000;

  if (plan.intro) {
    // The puzzle question: dark cowbell, a soft kick, hats that speed up and a snare roll
    // into the first game's crash ("think fast").
    const i0 = plan.intro.startBeat;
    const i1 = plan.intro.endBeat;
    bus.add(impact(1.2, 80, seed++), at(i0), 0.45);
    for (let st = i0 * 4; st < i1 * 4; st++) {
      const b = st / 4;
      const idx = Math.round((b - i0) * 4) % 64;
      const note = MELODY[idx];
      const t = at(b);
      const left = i1 - b;
      const ramp = 1 - left / (i1 - i0);
      if (note !== null) {
        bus.add(bell(note, true), t, 0.55, -0.1);
        send.add(bell(note, true), t, 0.25);
      }
      if (st % 4 === 0) bus.add(K, t, 0.55);
      if (st % 2 === 0 || ramp > 0.5) bus.add(hats[st % 4], t, 0.12 + 0.28 * ramp, 0.25);
      if (left <= 1) bus.add(claps[st % 2], t, 0.25 + 0.5 * (1 - left), 0);
    }
    bus.add(riser(at(i1) - at(i1 - 2), seed++), at(i1 - 2), 0.5, 0);
  }

  for (const g of plan.games) {
    // Every 16th from the game's start until shortly after the freeze (the tape stop needs material).
    let phase0 = g.startBeat;
    const drops = new Set(g.builds.map((b) => b.end));
    const hypeFrom = g.builds[0]?.end ?? Infinity;
    const stop = g.freezeBeat + 1;
    bus.add(crash(1.8, seed++), at(g.startBeat), 0.55, 0.2);
    if (g.startBeat === 0) bus.add(impact(1.2, 80, seed++), 0, 0.45);
    for (let st = g.startBeat * 4; st < stop * 4; st++) {
      const b = st / 4;
      if (drops.has(b)) phase0 = b;
      const build = g.builds.find((x) => b >= x.start && b < x.end);
      const pause = b >= g.matePause.start && b < g.matePause.end;
      const idx = Math.round((b - phase0) * 4) % 64;
      const bar = Math.floor(idx / 16);
      const s16 = idx % 16;
      const t = at(b);
      const hype = b >= hypeFrom;
      const note = MELODY[idx];

      if (build || pause) {
        // Drums drop out: cowbell goes dark, hats speed up, a snare roll and a riser.
        if (note !== null) bus.add(bell(note, true), t, 0.5, -0.1);
        const end = build ? build.end : g.matePause.end;
        const left = end - b;
        bus.add(hats[st % 4], t, 0.18 + 0.35 * (1 - left / 3), 0.25);
        if (left <= 1) bus.add(claps[st % 2], t, 0.25 + 0.5 * (1 - left), 0);
        if (left <= 1 && st % 2 === 0) bus.add(claps[(st + 1) % 2], t + beat / 8, 0.2 + 0.4 * (1 - left), 0);
        continue;
      }

      if (note !== null) {
        const accent = s16 === 0 || s16 === 8 ? 1 : 0.78;
        bus.add(bell(note, false), t, 0.62 * accent, -0.08);
        send.add(bell(note, false), t, 0.35 * accent);
        bus.add(bell(note, true), t + beat * 0.75, 0.2, -0.55);
        bus.add(bell(note, true), t + beat * 1.5, 0.09, 0.55);
      }
      if (s16 === 0 || s16 === 7 || s16 === 10 || (bar === 3 && s16 === 14)) bus.add(K, t, 0.95);
      if (s16 === 0 || s16 === 7 || s16 === 10 || (hype && s16 === 14)) {
        const root = midiHz(ROOTS[bar]);
        const len = s16 === 7 ? 3 : s16 === 14 ? 2 : 6;
        const slide = bar === 3 && s16 === 10 ? midiHz(ROOTS[0]) : undefined;
        bus.add(bass808(root, (len * beat) / 4, slide), t, 0.62);
      }
      if (s16 === 4 || s16 === 12) {
        bus.add(claps[(st / 4) % 2 | 0], t, 0.62, 0.05);
        send.add(claps[0], t, 0.3);
      }
      if (s16 % 2 === 0) bus.add(hats[st % 4], t, s16 % 4 === 0 ? 0.3 : 0.2, 0.3);
      if ((bar === 1 || bar === 3) && (s16 === 13 || s16 === 15)) bus.add(hats[st % 4], t, 0.16, 0.3);
      if (bar === 3 && s16 >= 12)
        for (let k = 1; k < 3; k++) bus.add(hats[(st + k) % 4], t + (k * beat) / 12, 0.12 + 0.03 * k, 0.3);
      if ((bar === 0 || bar === 2) && s16 === 14) bus.add(openHat, t, 0.16, -0.3);
      if (hype && s16 % 4 === 2) bus.add(openHat, t, 0.12, -0.25);
    }
    for (const bb of g.builds) {
      bus.add(riser(at(bb.end) - at(bb.start), seed++), at(bb.start), 0.55, 0);
      bus.add(impact(1.6, 90, seed++), at(bb.end), 0.85);
    }
    bus.add(riser(at(g.matePause.end) - at(g.matePause.start), seed++), at(g.matePause.start), 0.4, 0);
    bus.add(impact(1.2, 85, seed++), at(g.mateBeat), 0.6);
    bus.add(impact(1.5, 70, seed++), at(g.slamBeat), 0.9);
  }

  const wet = reverb(send);
  for (let i = 0; i < bus.length; i++) {
    bus.L[i] += wet.L[i] * 0.3;
    bus.R[i] += wet.R[i] * 0.3;
  }

  // Freeze: the beat winds down like a stopped tape, a deep boom, then silence
  // until a reversed cymbal pulls into the next game.
  for (const g of plan.games) {
    const s = Math.round(at(g.freezeBeat) * SR);
    const len = Math.round(0.42 * SR);
    const end = Math.min(bus.length, Math.round(at(g.endBeat) * SR));
    for (const ch of [bus.L, bus.R]) {
      tapeStop(ch, s, len);
      ch.fill(0, Math.min(end, s + len), end);
    }
    bus.add(impact(2.2, 60, seed++), at(g.freezeBeat) + 0.36, 0.7);
    if (g.index < plan.games.length - 1) {
      const rc = reverse(crash(beat * 1.5, seed++));
      bus.add(rc, at(g.endBeat) - rc.length / SR, 0.6, 0);
    }
  }
  for (let i = 0; i < bus.length; i++) {
    bus.L[i] = Math.tanh(bus.L[i] * 0.9);
    bus.R[i] = Math.tanh(bus.R[i] * 0.9);
  }
  normalize(bus, 0.72);
  return bus;
}

// ---------- sound effects ----------

function sfxVoice(kind: SfxKind, seed: number): Float32Array {
  switch (kind) {
    case 'whoosh': {
      const y = sweep(noiseBuf(0.3, seed), 450, 2800, 1.4, 'bp');
      return scale(envelope(y, (t) => Math.sin((Math.PI * t) / 0.3) ** 1.6), 2.2);
    }
    case 'tap': {
      let ph = 0;
      const y = gen(0.1, (t) => {
        ph += (TAU * (330 - 140 * Math.min(1, t / 0.03))) / SR;
        return Math.sin(ph) * Math.exp(-t / 0.028);
      });
      const click = biquad(noiseBuf(0.02, seed), 'bp', 2200, 1);
      return mixInto(y, envelope(click, (t) => Math.exp(-t / 0.004)), 0.8);
    }
    case 'thud': {
      let ph = 0;
      const y = gen(0.3, (t) => {
        ph += (TAU * (55 + 90 * Math.exp(-t / 0.04))) / SR;
        return Math.tanh(Math.sin(ph) * 1.8) * Math.exp(-t / 0.09);
      });
      const n = biquad(noiseBuf(0.08, seed), 'lp', 900);
      return mixInto(y, envelope(n, (t) => Math.exp(-t / 0.02)), 0.7);
    }
    case 'zap': {
      let ph = 0;
      const y = gen(0.24, (t) => {
        const f = 2400 * Math.exp(-t / 0.045) + 160 + 30 * Math.sin(TAU * 38 * t);
        ph = (ph + f / SR) % 1;
        return (ph * 2 - 1) * Math.exp(-t / 0.09);
      });
      return scale(biquad(y, 'lp', 6500), 0.8);
    }
    case 'warpOut':
    case 'warpIn': {
      let p1 = 0, p2 = 0, p3 = 0;
      const y = gen(0.32, (t) => {
        const f = 260 * (1600 / 260) ** (t / 0.32);
        p1 += (TAU * f) / SR;
        p2 += (TAU * f * 1.5) / SR;
        p3 += (TAU * f * 2.01) / SR;
        const trem = 0.6 + 0.4 * Math.sin(TAU * 26 * t);
        return (Math.sin(p1) + 0.5 * Math.sin(p2) + 0.3 * Math.sin(p3)) * trem * Math.sin((Math.PI * t) / 0.32) * 0.5;
      });
      mixInto(y, scale(sweep(noiseBuf(0.32, seed), 600, 6000, 2, 'bp'), 0.6));
      return kind === 'warpIn' ? reverse(y) : y;
    }
    case 'clash': {
      const parts = [1, 2.32, 3.87, 5.43, 7.12, 9.6];
      const decays = [0.5, 0.36, 0.26, 0.18, 0.12, 0.08];
      const amps = [1, 0.7, 0.55, 0.4, 0.3, 0.2];
      const y = gen(0.7, (t) => {
        let v = 0;
        for (let k = 0; k < parts.length; k++) v += Math.sin(TAU * 470 * parts[k] * t) * amps[k] * Math.exp(-t / decays[k]);
        v += Math.sin(TAU * 82 * t) * Math.exp(-t / 0.07) * 1.2;
        return Math.tanh(v * 0.7);
      });
      const n = biquad(noiseBuf(0.05, seed), 'hp', 2500);
      return scale(mixInto(y, envelope(n, (t) => Math.exp(-t / 0.012)), 1.2), 0.8);
    }
    case 'slam':
      return impact(1.3, 75, seed);
    case 'chime': {
      const notes = [1046.5, 1318.5, 1568, 2093];
      const y = new Float32Array(Math.round(1.3 * SR));
      notes.forEach((f, k) => {
        const off = Math.round(k * 0.06 * SR);
        const bellv = gen(1.1, (t) => (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t / 0.2) + 0.12 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t / 0.08)) * Math.exp(-t / 0.42));
        for (let i = 0; i < bellv.length && off + i < y.length; i++) y[off + i] += bellv[i] * 0.4;
      });
      return y;
    }
    case 'check': {
      return gen(0.2, (t) => {
        const f = t < 0.08 ? 1320 : 990;
        const local = t < 0.08 ? t : t - 0.09;
        if (t >= 0.08 && t < 0.09) return 0;
        return Math.tanh(Math.sin(TAU * f * t) * 2) * Math.exp(-local / 0.04) * 0.5;
      });
    }
    case 'fall': {
      const y = new Float32Array(Math.round(0.4 * SR));
      [0, 0.09, 0.15].forEach((d, k) => {
        let ph = 0;
        const c = gen(0.12, (t) => {
          ph += (TAU * (210 - 60 * k) * (1 - 0.3 * Math.min(1, t / 0.04))) / SR;
          return Math.sin(ph) * Math.exp(-t / 0.035) * (1 - k * 0.35);
        });
        const off = Math.round(d * SR);
        for (let i = 0; i < c.length && off + i < y.length; i++) y[off + i] += c[i];
      });
      return y;
    }
  }
}

const SFX_LEVEL: Record<SfxKind, number> = {
  whoosh: 0.45,
  tap: 0.55,
  thud: 0.85,
  zap: 0.5,
  warpOut: 0.5,
  warpIn: 0.5,
  clash: 0.9,
  slam: 1,
  chime: 0.55,
  check: 0.45,
  fall: 0.7,
};

export function renderSfx(events: SfxEvent[], fps: number, seconds: number): Stereo {
  const bus = new Bus(Math.ceil(seconds * SR));
  const cache = new Map<string, Float32Array>();
  events.forEach((e, i) => {
    // Two takes of each sound so repeats are not identical.
    const key = `${e.kind}${i % 2}`;
    let v = cache.get(key);
    if (!v) cache.set(key, (v = sfxVoice(e.kind, 5000 + (i % 2) * 17 + e.kind.length)));
    bus.add(v, e.frame / fps, e.gain * SFX_LEVEL[e.kind], e.pan);
  });
  normalize(bus, 0.62);
  return bus;
}

/** 16-bit PCM stereo WAV. */
export function wavBlob(s: Stereo, sampleRate = SR): Blob {
  const n = s.L.length;
  const buf = new ArrayBuffer(44 + n * 4);
  const v = new DataView(buf);
  const str = (o: number, t: string) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 4, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (const ch of [s.L, s.R]) {
      const x = Math.max(-1, Math.min(1, ch[i]));
      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/** Largest sample when both tracks play at the given volumes. */
export function combinedPeak(a: Stereo, va: number, b: Stereo, vb: number): number {
  let m = 0;
  const n = Math.min(a.L.length, b.L.length);
  for (let i = 0; i < n; i++) {
    m = Math.max(m, Math.abs(a.L[i] * va + b.L[i] * vb), Math.abs(a.R[i] * va + b.R[i] * vb));
  }
  return m;
}
