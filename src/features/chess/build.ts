// Builds the studio scene for a chess edit from the plan: board, pieces, move
// effects, badges, titles and a camera that pushes in, shakes and pulses on the beat.
// Everything is ordinary studio objects and keyframes, so the result can be edited.
import { uid } from '@/lib/id';
import { identityTransform, newLayer } from '@/model/defaults';
import { ease, lerp } from '@/model/interpolate';
import type { BlendMode, CameraObject, Easing, ImageObject, Layer, Marker, Scene, ShapeObject } from '@/model/types';
import { Track } from './keys';
import { beatFrame, squareXY, type EditPlan, type GamePlan, type PieceType, type PlyPlan, type Side } from './plan';

export const W = 1080;
export const H = 1920;
/** Square size and the board's top-left corner, in scene pixels. */
export const SQ = 120;
export const BX = 60;
export const BY = 432;

export type SfxKind = 'whoosh' | 'tap' | 'zap' | 'warpOut' | 'warpIn' | 'clash' | 'slam' | 'chime' | 'check' | 'fall' | 'thud';

export interface SfxEvent {
  frame: number;
  kind: SfxKind;
  /** -1 left .. 1 right */
  pan: number;
  gain: number;
}

export interface ArtRef {
  id: string;
  w: number;
  h: number;
}
export type ArtMap = Record<string, ArtRef>;

const PIECE_NAMES: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export const sq = (square: string) => squareXY(square, BX, BY, SQ);

/** Where big banners sit on screen: above or below the action. */
const BANNER_HIGH = 560;
const BANNER_LOW = 1430;
/** With White's portrait under the board, the low banner moves up over the board's bottom rows instead. */
const BANNER_LOW_PHOTO = 1250;

/** Height of a player portrait (with its glow), and the title's size once portraits show. */
const PORTRAIT_H = 330;
const TITLE_SMALL = 0.62;
/** Portraits' right edge: clear of the like and share buttons phone apps draw down the right side. */
const PORTRAIT_RIGHT = 975;

interface Portrait {
  o: ImageObject;
  tr: Track;
  x: number;
  y: number;
  pw: number;
  /** Frame it pops in. */
  fIn: number;
}

/** Pseudo-random -1..1, the same every time for the same input. */
function rnd(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

interface Anim {
  o: ImageObject;
  tr: Track;
  x: number;
  y: number;
  rot: number;
}

interface CamPoint {
  f: number;
  x: number;
  y: number;
  s: number;
  ease: Easing;
}

/** How long the approach of a move takes, in frames. */
export function moveFrames(p: PlyPlan): number {
  return p.fast ? 6 : p.brilliant || p.mate ? 12 : 10;
}

export function buildChessScene(plan: EditPlan, art: ArtMap): { scene: Scene; sfx: SfxEvent[] } {
  const F = (b: number) => beatFrame(b, plan.bpm, plan.fps);
  const total = plan.totalFrames;
  const sfx: SfxEvent[] = [];
  const markers: Marker[] = [];
  const pan = (x: number) => clamp(((x - W / 2) / (W / 2)) * 0.7, -0.8, 0.8);
  const sound = (frame: number, kind: SfxKind, x = W / 2, gain = 1) => sfx.push({ frame: Math.max(0, frame), kind, pan: pan(x), gain });

  const L = {
    backdrop: newLayer('Backdrop'),
    board: newLayer('Board'),
    players: newLayer('Players'),
    squares: newLayer('Squares'),
    under: newLayer('Glow'),
    pieces: newLayer('Pieces'),
    over: newLayer('Effects'),
    freeze: newLayer('Freeze'),
    badges: newLayer('Badges'),
    text: newLayer('Text'),
    flash: newLayer('Flash'),
    camera: newLayer('Camera'),
  };
  // Portraits stay put on screen while the camera pushes in, so the players watch every big moment.
  for (const l of [L.backdrop, L.players, L.freeze, L.text, L.flash]) l.screen = true;

  const ref = (key: string): ArtRef => {
    const r = art[key];
    if (!r) throw new Error(`Missing picture: ${key}`);
    return r;
  };

  function image(layer: Layer, key: string, name: string, w: number, h: number, x: number, y: number, f0?: number, f1?: number, blend?: BlendMode): ImageObject {
    const o: ImageObject = {
      id: uid('ob'),
      type: 'image',
      name,
      assetId: ref(key).id,
      width: w,
      height: h,
      transform: identityTransform(x, y),
      keyframes: [],
    };
    if (f0 !== undefined) o.inFrame = Math.max(0, f0);
    if (f1 !== undefined) o.outFrame = Math.min(total - 1, f1);
    if (blend) o.blend = blend;
    layer.objects.push(o);
    return o;
  }

  function rect(layer: Layer, name: string, w: number, h: number, x: number, y: number, fill: string, f0?: number, f1?: number, blend?: BlendMode): ShapeObject {
    const o: ShapeObject = {
      id: uid('ob'),
      type: 'shape',
      name,
      shape: 'rect',
      width: w,
      height: h,
      transform: identityTransform(x, y),
      keyframes: [],
      fill,
      stroke: null,
      strokeWidth: 0,
    };
    if (f0 !== undefined) o.inFrame = Math.max(0, f0);
    if (f1 !== undefined) o.outFrame = Math.min(total - 1, f1);
    if (blend) o.blend = blend;
    layer.objects.push(o);
    return o;
  }

  /** An effect picture that lives from f0 to f1 and is animated by `keys`. */
  function effect(
    layer: Layer,
    key: string,
    name: string,
    w: number,
    h: number,
    x: number,
    y: number,
    f0: number,
    f1: number,
    keys: (t: Track) => void,
    opts: { rot?: number; blend?: BlendMode } = {},
  ) {
    const o = image(layer, key, name, w, h, x, y, f0, f1, opts.blend ?? 'add');
    o.transform.rotation = opts.rot ?? 0;
    const t = new Track(o.transform);
    keys(t);
    o.keyframes = t.build();
    return o;
  }

  const ring = (color: string, x: number, y: number, f: number, name: string, size = SQ * 1.7, dur = 11) =>
    effect(L.under, `ring-${color}`, `${name} ring`, size, size, x, y, f, f + dur, (t) => {
      t.scale(f, 0.25, 0.25, 'easeOut').scale(f + dur, 1.1);
      t.alpha(f, 1, 'easeIn').alpha(f + dur, 0);
    });

  const glow = (color: string, x: number, y: number, f: number, name: string, size = SQ * 1.8, dur = 8, peak = 1, layer = L.under) =>
    effect(layer, `glow-${color}`, `${name} glow`, size, size, x, y, f, f + dur, (t) => {
      t.scale(f, 0.45, 0.45, 'easeOut').scale(f + dur, 1);
      t.alpha(f, peak, 'easeIn').alpha(f + dur, 0);
    });

  const spark = (x: number, y: number, f: number, name: string, size = SQ * 2.2) => {
    effect(L.over, 'spark', `${name} clash`, size, size, x, y, f, f + 9, (t) => {
      t.scale(f, 0.3, 0.3, 'easeOut').scale(f + 8, 1.25);
      t.rot(f, 0, 'easeOut').rot(f + 9, 38);
      t.alpha(f + 3, 1, 'easeIn').alpha(f + 9, 0);
    });
    glow('white', x, y, f, `${name} flash`, SQ * 2.6, 7, 1, L.over);
  };

  /** A beam that grows from A to B between f0 and fHit, then fades out by fEnd. */
  const beam = (key: string, name: string, ax: number, ay: number, bx: number, by: number, f0: number, fHit: number, fEnd: number, thick = 46) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) + 30;
    const rot = (Math.atan2(dy, dx) * 180) / Math.PI;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    effect(L.over, key, name, len, thick, ax, ay, f0, fEnd, (t) => {
      t.pos(f0, ax, ay, 'easeOut').pos(fHit, mx, my);
      t.scale(f0, 0.02, 1, 'easeOut').scale(fHit, 1, 1).scale(fEnd - 5, 1, 1, 'easeIn').scale(fEnd, 1, 0.1);
      t.alpha(fEnd - 5, 1, 'easeIn').alpha(fEnd, 0);
    }, { rot });
  };

  const pillar = (x: number, y: number, f: number, dur: number, name: string) =>
    effect(L.over, 'laser-purple', `${name} beam`, 380, 74, x, y - 40, f, f + dur, (t) => {
      t.scale(f, 0.2, 0.4, 'easeOut').scale(f + 3, 1, 1).scale(f + dur - 3, 1, 1, 'easeIn').scale(f + dur, 1, 0.1);
      t.alpha(f + dur - 4, 1, 'easeIn').alpha(f + dur, 0);
    }, { rot: 90 });

  const dust = (x: number, y: number, f: number, name: string) =>
    effect(L.under, 'dust', `${name} dust`, SQ * 1.9, SQ * 1.9, x, y + 18, f, f + 12, (t) => {
      t.scale(f, 0.4, 0.4, 'easeOut').scale(f + 12, 1.35);
      t.alpha(f, 0.9, 'easeIn').alpha(f + 12, 0);
    }, { blend: 'normal' });

  const flash = (f: number, peak: number, dur: number, name: string) => {
    const o = rect(L.flash, name, W, H, W / 2, H / 2, '#ffffff', f, f + dur);
    const t = new Track(o.transform);
    t.alpha(f, peak, 'easeOut').alpha(f + dur, 0);
    o.keyframes = t.build();
  };

  // ---------- camera ----------
  const cam: CamPoint[] = [];
  const camTo = (f: number, x: number, y: number, s: number, e: Easing = 'linear') => cam.push({ f: Math.max(0, Math.round(f)), x, y, s, ease: e });
  const shakes: { f: number; amp: number; n: number }[] = [];
  const shake = (f: number, amp: number, n: number) => shakes.push({ f, amp, n });
  const pulses: number[] = [];
  const HOME = { x: W / 2, y: H / 2 };
  /** Zoom that still shows both squares with a square to spare. */
  const fitZoom = (ax: number, ay: number, bx: number, by: number, min: number) =>
    clamp(Math.max((Math.abs(bx - ax) + SQ * 2.4) / W, (Math.abs(by - ay) + SQ * 2.4) / H), min, 1);
  const camCenter = (x: number, y: number, s: number) => ({
    x: clamp(x, BX + (W * s) / 2 - 40, BX + SQ * 8 - (W * s) / 2 + 40),
    y,
  });

  // ---------- backdrop and board (whole video) ----------
  image(L.backdrop, 'backdrop', 'Backdrop', W, H, W / 2, H / 2);
  const bd = ref('board');
  image(L.board, 'board', 'Board', bd.w, bd.h, BX + SQ * 4, BY + SQ * 4);

  // ---------- book puzzle: the question opens the video, the answer is the last "game" ----------
  if (plan.intro) {
    const it = plan.intro;
    const i0 = F(it.startBeat);
    const iOut = F(it.endBeat) - 1;
    markers.push({ id: uid('mk'), frame: i0, label: `Puzzle ${it.puzzle.no}: mate in one` });
    for (const p of it.pieces) {
      const { x, y } = sq(p.square);
      const o = image(L.pieces, `piece-${p.color}${p.type}`, `Puzzle ${p.color === 'w' ? 'white' : 'black'} ${PIECE_NAMES[p.type]} ${p.square}`, SQ, SQ, x, y, i0, iOut);
      const tr = new Track(o.transform);
      const d = i0 + 1 + Math.round(Math.abs(p.square.charCodeAt(0) - 97 - 3.5) * 1.4);
      tr.alpha(d, 0, 'easeOut').alpha(d + 3, 1);
      tr.scale(d, 1.7, 1.7, 'easeOut').scale(d + 6, 1);
      tr.pos(d, x, y - 60, 'easeOut').pos(d + 6, x, y);
      o.keyframes = tr.build();
    }
    sound(i0, 'whoosh', W / 2, 0.8);
    sound(i0 + 5, 'tap', W / 2, 0.5);
    sound(i0 + 9, 'tap', W / 2, 0.4);
    const qt = ref('title-intro');
    const title = image(L.text, 'title-intro', `Puzzle ${it.puzzle.no}: mate in one`, qt.w, qt.h, W / 2, 205, i0, iOut);
    const tt = new Track(title.transform);
    tt.scale(i0, 1.5, 1.5, 'easeOut').scale(i0 + 8, 1);
    tt.alpha(i0, 0, 'easeOut').alpha(i0 + 4, 1);
    // A nudge every other beat: "your move".
    for (let b = it.startBeat + 2; b < it.endBeat; b += 2) tt.scale(F(b), 1.07, 1.07, 'easeOut').scale(F(b) + 7, 1);
    title.keyframes = tt.build();
    const tg = ref('tag-intro');
    const ty = BY + SQ * 8 + 16 + tg.h / 2;
    const fTag = i0 + F(1);
    const tag = image(L.text, 'tag-intro', 'From the book tag', tg.w, tg.h, W / 2, ty, fTag, iOut);
    const tk = new Track(tag.transform);
    tk.alpha(fTag, 0, 'easeOut').alpha(fTag + 6, 1);
    tk.pos(fTag, W / 2, ty + 40, 'easeOut').pos(fTag + 8, W / 2, ty);
    tag.keyframes = tk.build();
    for (let b = it.startBeat + 1; b < it.endBeat; b++) pulses.push(F(b));
  }

  plan.games.forEach((g: GamePlan) => {
    const g0 = F(g.startBeat);
    const gOut = F(g.endBeat) - 1;
    const n = g.index;
    markers.push({ id: uid('mk'), frame: g0, label: g.def.answer ? `Answer: puzzle ${g.def.answer.no}` : `Game ${n + 1}: ${g.def.title}` });

    // Players and title.
    const bw = ref(`black-${n}`);
    const ww = ref(`white-${n}`);
    const fadeIn = (o: ImageObject | ShapeObject, f: number, from = 0) => {
      const t = new Track(o.transform);
      t.alpha(f, from, 'easeOut').alpha(f + 6, 1);
      o.keyframes = t.build();
    };
    fadeIn(image(L.board, `black-${n}`, `${g.def.black} (black)`, bw.w, bw.h, BX + bw.w / 2, BY - bw.h / 2 - 8, g0, gOut), g0);
    fadeIn(image(L.board, `white-${n}`, `${g.def.white} (white)`, ww.w, ww.h, BX + ww.w / 2, BY + SQ * 8 + ww.h / 2 + 8, g0, gOut), g0);
    const tt = ref(`title-${n}`);
    const title = image(L.text, `title-${n}`, g.def.title, tt.w, tt.h, W / 2, 205, g0, gOut);
    const hasPhotos = !!art[`photo-b-${n}`] || !!art[`photo-w-${n}`];
    const bannerLow = art[`photo-w-${n}`] ? BANNER_LOW_PHOTO : BANNER_LOW;
    {
      const t = new Track(title.transform);
      t.scale(g0, 1.5, 1.5, 'easeOut').scale(g0 + 8, 1);
      t.alpha(g0, 0, 'easeOut').alpha(g0 + 5, 1);
      if (hasPhotos) {
        // Shrink to the top left so the portrait above the board has room.
        const fs = g0 + F(2) - 4;
        t.scale(fs, 1, 1, 'easeInOut').scale(fs + 8, TITLE_SMALL);
        t.pos(fs, W / 2, 205, 'easeInOut').pos(fs + 8, 370, 200);
      }
      title.keyframes = t.build();
    }

    // Player portraits hover beside the board, facing it: Black above, White below.
    const portraits: Partial<Record<Side, Portrait>> = {};
    for (const side of ['b', 'w'] as Side[]) {
      const r = art[`photo-${side}-${n}`];
      if (!r) continue;
      const pw = (r.w * PORTRAIT_H) / r.h;
      const x = PORTRAIT_RIGHT - pw / 2;
      const y = side === 'b' ? BY + 16 - PORTRAIT_H / 2 : BY + SQ * 8 - 12 + PORTRAIT_H / 2;
      const fIn = g0 + F(side === 'b' ? 2 : 2.5);
      const who = side === 'w' ? g.def.white : g.def.black;
      const o = image(L.players, `photo-${side}-${n}`, `${who} portrait`, pw, PORTRAIT_H, x, y, fIn, gOut);
      const tr = new Track(o.transform);
      tr.alpha(fIn, 0, 'easeOut').alpha(fIn + 5, 1);
      tr.scale(fIn, 0.35, 0.35, 'easeOut').scale(fIn + 7, 1.08, 1.08, 'easeInOut').scale(fIn + 11, 1);
      tr.pos(fIn, x + 150, y, 'easeOut').pos(fIn + 8, x, y);
      tr.rot(fIn, 9, 'easeOut').rot(fIn + 9, 0);
      portraits[side] = { o, tr, x, y, pw, fIn };
      sound(fIn, 'whoosh', x, 0.3);
    }
    /** A burst of light behind a portrait (drawn under it); `hold` leaves a soft halo until the game ends. */
    const portraitGlow = (p: Portrait, color: string, f: number, dur: number, name: string, hold = 0) => {
      const end = hold ? gOut : f + dur;
      const o = effect(L.players, `glow-${color}`, `${name} glow`, PORTRAIT_H * 1.5, PORTRAIT_H * 1.5, p.x, p.y, f, end, (t) => {
        t.scale(f, 0.6, 0.6, 'easeOut').scale(f + dur, 1.25);
        t.alpha(f, 0.95, 'easeIn').alpha(f + dur, hold);
        if (hold && end > f + dur) t.alpha(end, hold);
      });
      L.players.objects.splice(L.players.objects.indexOf(o), 1);
      L.players.objects.unshift(o);
    };
    const flinch = (p: Portrait, f: number, amp: number) => {
      for (let j = 0; j < 6; j++) p.tr.rot(f + 1 + j, j % 2 ? -amp : amp);
      p.tr.rot(f + 7, 0);
    };
    const pop = (p: Portrait, f: number, peak: number, end: number) => {
      p.tr.scale(f, 1, 1, 'easeOut').scale(f + 5, peak, peak, 'easeInOut').scale(f + 12, end);
    };
    flash(g0, g0 === 0 ? 0.55 : 0.95, 9, `Game ${n + 1} flash`);
    sound(g0, 'whoosh', W / 2, 0.9);

    // Camera: punch out from a slight zoom at the start of every game.
    camTo(g0 - 1, cam.length ? cam[cam.length - 1].x : HOME.x, cam.length ? cam[cam.length - 1].y : HOME.y, cam.length ? cam[cam.length - 1].s : 1);
    camTo(g0, HOME.x, HOME.y, 0.84, 'easeOut');
    camTo(g0 + F(1.5), HOME.x, HOME.y, 1);

    // Pieces drop onto the board in a wave from the middle files outwards.
    const anims = new Map<string, Anim>();
    for (const p of g.pieces) {
      const { x, y } = sq(p.square);
      const o = image(L.pieces, `piece-${p.color}${p.type}`, `${p.color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[p.type]} ${p.square}`, SQ, SQ, x, y, g0, gOut, undefined);
      const tr = new Track(o.transform);
      const file = p.square.charCodeAt(0) - 97;
      const back = p.square[1] === '1' || p.square[1] === '8';
      const d = g0 + 4 + Math.round(Math.abs(file - 3.5) * 2.2 + (back ? 3 : 0));
      tr.alpha(d, 0, 'easeOut').alpha(d + 4, 1);
      tr.scale(d, 1.8, 1.8, 'easeOut').scale(d + 7, 1);
      tr.pos(d, x, y - 70, 'easeOut').pos(d + 7, x, y);
      anims.set(p.id, { o, tr, x, y, rot: 0 });
    }
    sound(g0 + 8, 'tap', W / 2, 0.5);
    sound(g0 + 12, 'tap', W / 2, 0.45);

    // Last-move highlight squares and the board dimmer.
    const hiFrom = rect(L.squares, 'Last move (from)', SQ, SQ, -500, -500, 'rgba(246, 246, 105, 0.5)', g0, gOut);
    const hiTo = rect(L.squares, 'Last move (to)', SQ, SQ, -500, -500, 'rgba(246, 246, 105, 0.5)', g0, gOut);
    const tFrom = new Track(hiFrom.transform);
    const tTo = new Track(hiTo.transform);
    const dim = rect(L.squares, 'Board dimmer', SQ * 8, SQ * 8, BX + SQ * 4, BY + SQ * 4, '#000000', g0, gOut);
    const tDim = new Track(dim.transform);
    tDim.alpha(g0, 0);

    // Beat pulses while the music plays.
    for (let b = Math.ceil(g.startBeat + 1); b < g.freezeBeat; b++) {
      const inBuild = g.builds.some((x) => b >= x.start && b < x.end) || (b >= g.matePause.start && b < g.matePause.end);
      if (!inBuild) pulses.push(F(b));
    }

    const plies = g.plies;
    plies.forEach((ply, i) => {
      const a = anims.get(ply.pieceId)!;
      const A = sq(ply.from);
      const B = sq(ply.to);
      const impact = F(ply.beat);
      const d = moveFrames(ply);
      const s = impact - d;
      const victim = ply.capture ? anims.get(ply.capture.id) : undefined;
      const V = ply.capture ? sq(ply.capture.square) : B;
      const dx = V.x - A.x;
      const dy = V.y - A.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const C = victim ? { x: V.x - ux * SQ * 0.58, y: V.y - uy * SQ * 0.58 } : B;
      const name = ply.label;
      const side = dx === 0 ? (ply.color === 'w' ? 1 : -1) : Math.sign(dx);
      const next = plies[i + 1];
      const nextStart = next ? F(next.beat) - moveFrames(next) : gOut;
      const settle = victim ? impact + 8 : impact;

      // Highlights jump to the new move as it starts.
      if (i === 0) {
        tFrom.alpha(g0, 0, 'hold').alpha(s, 1, 'hold');
        tTo.alpha(g0, 0, 'hold').alpha(s, 1, 'hold');
      }
      tFrom.pos(s, A.x, A.y, 'hold');
      tTo.pos(s, B.x, B.y, 'hold');

      // Brilliant build-up: board dims, teal aura, the piece trembles, camera pushes in.
      const build = g.builds.find((x) => x.ply === ply.index);
      let focus = { x: HOME.x, y: HOME.y, s: 1 };
      if (build) {
        const fb = F(build.start);
        tDim.alpha(fb, 0, 'easeInOut').alpha(s, 0.55, 'hold').alpha(impact, 0.55, 'easeOut').alpha(impact + 14, 0);
        effect(L.under, 'glow-teal', `${name} aura`, SQ * 2.2, SQ * 2.2, A.x, A.y, fb, s + 4, (t) => {
          t.scale(fb, 0.5, 0.5, 'easeInOut').scale(s, 1.25);
          t.alpha(fb, 0, 'easeIn').alpha(s - 2, 0.95).alpha(s + 4, 0);
        });
        for (let k = 8; k >= 1; k--) a.tr.rot(s - k, a.rot + (k % 2 ? 4 : -4));
        a.tr.rot(s, a.rot);
        const z = fitZoom(A.x, A.y, V.x, V.y, 0.62);
        const c = camCenter((A.x + V.x) / 2, (A.y + V.y) / 2, z);
        focus = { x: c.x, y: c.y, s: z };
        camTo(fb, HOME.x, HOME.y, 1, 'easeInOut');
        camTo(s, c.x, c.y, z);
        camTo(impact + 3, c.x, c.y, z, 'easeInOut');
        camTo(impact + F(2), HOME.x, HOME.y, 1);
      }
      if (ply.mate) {
        const fp = F(g.matePause.start);
        const K = sq(g.mated.square);
        const z = fitZoom(B.x, B.y, K.x, K.y, 0.68);
        const c = camCenter((B.x + K.x) / 2, (B.y + K.y) / 2, z);
        camTo(fp, HOME.x, HOME.y, 1, 'easeInOut');
        camTo(s, c.x, c.y, z);
        tDim.alpha(fp, 0, 'easeInOut').alpha(s, 0.4);
      }

      // ---- the move itself ----
      const go = (f0: number, f1: number, x: number, y: number, e: Easing = 'easeInOut') => {
        a.tr.pos(f0, a.x, a.y, e).pos(f1, x, y);
        a.x = x;
        a.y = y;
      };
      const land = (f: number, horizontal: boolean) => {
        if (victim) return;
        a.tr.scale(f, horizontal ? 0.86 : 1.12, horizontal ? 1.12 : 0.86, 'easeOut').scale(f + 5, 1);
      };

      switch (ply.style) {
        case 'hop': {
          go(s, impact, C.x, C.y);
          a.tr.scale(s, 1, 1, 'easeOut').scale(s + Math.round(d / 2), 1.28, 1.28, 'easeIn');
          if (!victim) land(impact, false);
          else a.tr.scale(impact, 1, 1);
          if (victim) {
            a.tr.rot(s, a.rot, 'easeInOut');
            a.rot += 360 * side;
            a.tr.rot(impact, a.rot);
          }
          sound(s, 'whoosh', A.x, 0.35);
          if (!victim) sound(impact, 'tap', B.x, 0.7);
          break;
        }
        case 'spin': {
          go(s, impact, C.x, C.y);
          a.tr.scale(s, 1, 1, 'easeOut').scale(s + Math.round(d * 0.45), 1.5, 1.5, 'easeIn');
          if (!victim) land(impact, false);
          else a.tr.scale(impact, 1, 1);
          a.tr.rot(s, a.rot, 'easeInOut');
          a.rot += 360 * side;
          a.tr.rot(impact, a.rot);
          if (!victim) {
            dust(B.x, B.y, impact, name);
            shake(impact, 7, 5);
            sound(impact, 'thud', B.x, 0.8);
          }
          sound(s, 'whoosh', A.x, 0.6);
          break;
        }
        case 'snipe': {
          const hit = s + Math.max(3, Math.round(d * 0.4));
          const zip = d >= 10 ? 3 : 2;
          beam('laser-cyan', `${name} laser`, A.x, A.y, V.x, V.y, s, hit, impact + 5);
          glow('cyan', A.x, A.y, s, `${name} shot`, SQ * 1.5, 7, 1, L.over);
          glow('cyan', V.x, V.y, hit, `${name} hit`, SQ * 1.6, 7, 1, L.over);
          if (victim) for (let k = 0; k < 4; k++) victim.tr.rot(hit + k, victim.rot + (k % 2 ? -7 : 7));
          if (victim) victim.tr.rot(hit + 4, victim.rot);
          a.tr.scale(s, 1, 1, 'easeOut').scale(hit, 1.12, 1.12);
          a.tr.pos(impact - zip, a.x, a.y, 'easeIn').pos(impact, C.x, C.y);
          a.x = C.x;
          a.y = C.y;
          a.tr.scale(impact - zip, 1.12, 1.12, 'easeOut');
          if (!victim) land(impact, false);
          else a.tr.scale(impact, 1, 1);
          sound(s, 'zap', A.x, 0.8);
          sound(impact - zip, 'whoosh', A.x, 0.4);
          if (!victim) sound(impact, 'tap', B.x, 0.7);
          break;
        }
        case 'dash': {
          const pb = Math.max(2, Math.round(d * 0.4));
          go(s, s + pb, a.x - ux * 16, a.y - uy * 16, 'easeOut');
          go(s + pb, impact, C.x, C.y, 'easeIn');
          beam('streak', `${name} trail`, A.x, A.y, C.x, C.y, s + pb, impact, impact + 7, 70);
          land(impact, Math.abs(ux) > Math.abs(uy));
          if (!victim) {
            ring('white', B.x, B.y, impact, name);
            shake(impact, 10, 6);
            sound(impact, 'thud', B.x, 1);
          }
          sound(s + pb, 'whoosh', A.x, 0.7);
          break;
        }
        case 'teleport': {
          const out = Math.max(2, Math.round(d * 0.35));
          const inn = Math.max(3, Math.round(d * 0.45));
          a.tr.scale(s, 1, 1, 'easeIn').scale(s + out, 0.08, 1.6, 'hold').scale(impact - inn, 0.08, 1.6, 'easeOut');
          a.tr.alpha(s, 1, 'easeIn').alpha(s + out, 0, 'hold').alpha(impact - inn, 0, 'easeOut').alpha(impact - 1, 1);
          a.tr.pos(s + out, a.x, a.y, 'hold').pos(s + out + 1, C.x, C.y);
          a.x = C.x;
          a.y = C.y;
          if (!victim) land(impact, false);
          else a.tr.scale(impact, 1, 1);
          if (victim) a.tr.scale(impact, 1, 1);
          pillar(A.x, A.y, s, out + 7, `${name} out`);
          ring('purple', A.x, A.y, s + 1, `${name} out`);
          pillar(C.x, C.y, impact - inn - 1, inn + 6, `${name} in`);
          ring('purple', C.x, C.y, impact, `${name} in`);
          glow('purple', C.x, C.y, impact - 2, `${name} in`, SQ * 2, 9);
          sound(s, 'warpOut', A.x, 0.8);
          sound(impact - inn, 'warpIn', C.x, 0.8);
          if (!victim) sound(impact, 'tap', B.x, 0.6);
          break;
        }
        case 'step': {
          go(s, impact, C.x, C.y);
          a.tr.scale(s, 1, 1, 'easeOut').scale(s + Math.round(d / 2), 1.16, 1.16, 'easeIn').scale(impact, 1, 1);
          a.tr.rot(s, a.rot).rot(s + Math.round(d / 3), a.rot - 9).rot(s + Math.round((2 * d) / 3), a.rot + 9).rot(impact, a.rot);
          if (!victim) glow('gold', B.x, B.y, impact, name, SQ * 1.6, 8, 0.9);
          sound(s, 'whoosh', A.x, 0.3);
          if (!victim) sound(impact, 'tap', B.x, 0.7);
          break;
        }
        case 'castle': {
          const r = anims.get(ply.castle!.rookId)!;
          const RA = sq(ply.castle!.from);
          const RB = sq(ply.castle!.to);
          const mid = s + Math.round(d / 2);
          go(s, impact, B.x, B.y);
          a.tr.scale(s, 1, 1, 'easeOut').scale(mid, 1.4, 1.4, 'easeIn').scale(impact, 1, 1);
          a.tr.rot(s, a.rot, 'easeInOut');
          a.rot += 360;
          a.tr.rot(impact, a.rot);
          r.tr.pos(s, RA.x, RA.y, 'easeInOut').pos(impact, RB.x, RB.y);
          r.x = RB.x;
          r.y = RB.y;
          r.tr.scale(s, 1, 1, 'easeOut').scale(mid, 0.75, 0.75, 'easeIn').scale(impact, 1, 1);
          r.tr.rot(s, r.rot, 'easeInOut');
          r.rot -= 360;
          r.tr.rot(impact, r.rot);
          ring('gold', B.x, B.y, impact, `${name} king`);
          ring('gold', RB.x, RB.y, impact, `${name} rook`);
          glow('gold', (B.x + RB.x) / 2, B.y, impact, name, SQ * 3, 10, 0.9);
          shake(impact, 8, 5);
          sound(s, 'whoosh', B.x, 0.7);
          sound(s + 2, 'whoosh', RB.x, 0.5);
          sound(impact, 'chime', B.x, 0.45);
          break;
        }
      }

      // ---- the clash ----
      if (victim) {
        const v = victim;
        const wig = [12, -9, 6, -3];
        wig.forEach((w, k) => {
          a.tr.rot(impact + 1 + k, a.rot + w);
          v.tr.rot(impact + 1 + k, v.rot - w);
        });
        a.tr.rot(impact + 5, a.rot);
        v.tr.pos(impact, v.x, v.y, 'easeOut').pos(impact + 4, v.x + ux * 10, v.y + uy * 10, 'easeOut');
        const fx = v.x + ux * 320;
        const fy = v.y + uy * 320 - 210;
        v.tr.pos(impact + 5, v.x + ux * 10, v.y + uy * 10, 'easeOut').pos(impact + 17, fx, fy);
        v.tr.rot(impact + 5, v.rot, 'easeOut').rot(impact + 17, v.rot + 540 * side);
        v.tr.scale(impact + 5, 1, 1, 'easeIn').scale(impact + 17, 0.5, 0.5);
        v.tr.alpha(impact + 9, 1, 'easeIn').alpha(impact + 17, 0);
        v.o.outFrame = Math.min(v.o.outFrame ?? gOut, impact + 17);
        go(impact + 4, impact + 8, B.x, B.y, 'easeOut');
        a.tr.scale(impact + 8, 1.1, 0.9, 'easeOut').scale(impact + 12, 1);
        spark((C.x + V.x) / 2, (C.y + V.y) / 2, impact, name);
        shake(impact, ply.brilliant ? 22 : 16, 8);
        sound(impact, 'clash', V.x, 1);
        sound(impact + 5, 'whoosh', V.x, 0.45);
        sound(impact + 8, 'tap', B.x, 0.5);
      }

      // ---- checks, brilliant, mate ----
      if (ply.checked) {
        const K = sq(ply.checked.square);
        const from = victim ? impact + 4 : impact;
        const kingRuns = next?.pieceId === ply.checked.id;
        const until = ply.mate ? gOut : Math.max(from + 6, kingRuns ? nextStart + 3 : F(next!.beat));
        effect(L.under, 'glow-red', `${name} check`, SQ * 1.35, SQ * 1.35, K.x, K.y, from, until, (t) => {
          t.scale(from, 0.4, 0.4, 'easeOut').scale(from + 5, 1);
          t.alpha(from, 0.95);
        }, { blend: 'normal' });
        // The king flinches, unless it has to run before it could finish.
        if (!kingRuns || nextStart > from + 7) {
          const k = anims.get(ply.checked.id)!;
          for (let j = 0; j < 5; j++) k.tr.rot(from + 1 + j, k.rot + (j % 2 ? -5 : 5));
          k.tr.rot(from + 6, k.rot);
        }
        if (!ply.mate) sound(from + 1, 'check', K.x, 0.6);
        // The checked player flinches too.
        const hit = portraits[ply.color === 'w' ? 'b' : 'w'];
        if (hit && !ply.mate && from > hit.fIn + 11) flinch(hit, from, 4);
      }

      if (ply.brilliant) {
        const badge = image(L.badges, 'badge-brilliant', `${name}!! badge`, 58, 58, B.x + SQ * 0.4, B.y - SQ * 0.4, settle, nextStart);
        const bt = new Track(badge.transform);
        bt.scale(settle, 0, 0, 'easeOut').scale(settle + 5, 1.3, 1.3, 'easeInOut').scale(settle + 9, 1);
        badge.keyframes = bt.build();
        const bb = ref(`brilliant-${n}`);
        const by = (B.y - focus.y) / focus.s + H / 2 < H / 2 ? bannerLow : BANNER_HIGH;
        const banner = image(L.text, `brilliant-${n}`, `${name}!! banner`, bb.w, bb.h, W / 2, by, impact, impact + F(2) + 4);
        const tb = new Track(banner.transform);
        tb.scale(impact, 2.3, 2.3, 'easeOut').scale(impact + 6, 1);
        tb.alpha(impact, 0, 'easeOut').alpha(impact + 4, 1).alpha(impact + F(2) - 4, 1, 'easeIn').alpha(impact + F(2) + 4, 0);
        tb.pos(impact + 6, W / 2, by, 'easeInOut').pos(impact + F(2) + 4, W / 2, by - 40);
        banner.keyframes = tb.build();
        ring('teal', B.x, B.y, settle, `${name} brilliant`, SQ * 3.2, 14);
        glow('teal', B.x, B.y, settle, `${name} brilliant`, SQ * 3.6, 14);
        flash(impact, 0.8, 7, `${name} flash`);
        shake(impact, 20, 10);
        sound(settle + 1, 'chime', B.x, 0.9);
        markers.push({ id: uid('mk'), frame: impact, label: `${name}!!` });
        const me = portraits[ply.color];
        if (me) {
          pop(me, impact, 1.16, 1);
          portraitGlow(me, 'teal', impact, 18, `${name} player`);
        }
      }

      if (ply.mate) {
        const K = sq(g.mated.square);
        const k = anims.get(g.mated.id)!;
        const badge = image(L.badges, 'badge-mate', `${name} badge`, 58, 58, K.x + SQ * 0.4, K.y - SQ * 0.4, settle, gOut);
        const bt = new Track(badge.transform);
        bt.scale(settle, 0, 0, 'easeOut').scale(settle + 5, 1.3, 1.3, 'easeInOut').scale(settle + 9, 1);
        badge.keyframes = bt.build();
        // The king topples over.
        const fall = settle + 7;
        const dir = K.x < BX + SQ * 4 ? -1 : 1;
        k.tr.rot(fall, k.rot, 'easeIn').rot(fall + 8, k.rot + 90 * dir);
        k.tr.pos(fall, k.x, k.y, 'easeIn').pos(fall + 8, k.x + dir * SQ * 0.22, k.y + SQ * 0.12);
        k.x += dir * SQ * 0.22;
        k.y += SQ * 0.12;
        sound(fall + 8, 'fall', K.x, 0.9);
        flash(impact, 0.55, 6, `${name} flash`);
        shake(impact, 18, 9);
        // The winner lights up; the loser shakes and slumps as the king falls.
        const win = portraits[ply.color];
        const lose = portraits[ply.color === 'w' ? 'b' : 'w'];
        if (win) {
          pop(win, impact, 1.14, 1.04);
          portraitGlow(win, 'gold', impact, 20, `${name} winner`, 0.45);
        }
        if (lose) {
          flinch(lose, fall, 7);
          lose.tr.rot(fall + 7, 0, 'easeOut').rot(fall + 15, 10);
          lose.tr.pos(fall + 6, lose.x, lose.y, 'easeIn').pos(fall + 15, lose.x + 14, lose.y + 30);
        }
        // CHECKMATE slams in, then everything freezes.
        const fs = F(g.slamBeat);
        const mb = ref(`mate-${n}`);
        const my = (B.y - k.y) / 0.6 + H / 2 < H / 2 - SQ ? bannerLow : BANNER_HIGH;
        const banner = image(L.text, `mate-${n}`, `${name} banner`, mb.w, mb.h, W / 2, my, fs, gOut);
        const tb = new Track(banner.transform);
        tb.scale(fs, 2.6, 2.6, 'easeOut').scale(fs + 6, 1);
        tb.alpha(fs, 0, 'easeOut').alpha(fs + 3, 1);
        banner.keyframes = tb.build();
        flash(fs, 0.7, 6, `${name} slam flash`);
        shake(fs, 16, 8);
        sound(fs, 'slam', W / 2, 1);
        const ff = F(g.freezeBeat);
        // The winner leans in a little while everything else holds still.
        if (win) win.tr.scale(Math.max(ff, impact + 12), 1.04, 1.04, 'easeInOut').scale(gOut, 1.1);
        const desat = rect(L.freeze, 'Freeze (gray)', W, H, W / 2, H / 2, '#808080', ff, gOut, 'saturation');
        fadeIn(desat, ff);
        const vig = image(L.freeze, 'vignette', 'Freeze vignette', W, H, W / 2, H / 2, ff, gOut);
        fadeIn(vig, ff);
        const z = 0.6;
        const c = camCenter(k.x, k.y, z);
        const last = cam[cam.length - 1];
        camTo(ff - 1, last.x, last.y, last.s);
        camTo(ff, last.x, last.y, last.s, 'easeOut');
        camTo(ff + 8, c.x, c.y, z * 1.06);
        camTo(gOut, c.x, c.y, z * 0.97);
        markers.push({ id: uid('mk'), frame: impact, label: name });
        if (g.index === plan.games.length - 1) {
          const end = rect(L.flash, 'Fade out', W, H, W / 2, H / 2, '#000000', total - 14, total - 1);
          const te = new Track(end.transform);
          te.alpha(total - 14, 0, 'easeIn').alpha(total - 2, 1);
          end.keyframes = te.build();
        }
      }
    });

    // Portraits bob on the beat (in opposite steps) until the mating move starts.
    const bobEnd = F(g.mateBeat) - moveFrames(plies[plies.length - 1]) - 2;
    for (const side of ['b', 'w'] as Side[]) {
      const p = portraits[side];
      if (!p) continue;
      for (let b = Math.ceil(g.startBeat); b < g.mateBeat; b++) {
        const f = F(b);
        if (f <= p.fIn + 11 || f >= bobEnd) continue;
        const up = (b + (side === 'b' ? 0 : 1)) % 2 === 0;
        p.tr.pos(f, p.x, p.y + (up ? -7 : 7), 'easeInOut');
      }
      if (bobEnd > p.fIn + 11) p.tr.pos(bobEnd, p.x, p.y);
      p.o.keyframes = p.tr.build();
    }

    tFrom.alpha(gOut, 1);
    hiFrom.keyframes = tFrom.build();
    hiTo.keyframes = tTo.build();
    dim.keyframes = tDim.build();
    for (const a of anims.values()) a.o.keyframes = a.tr.build();
  });

  // ---------- camera keys: base path + shakes + beat pulses ----------
  cam.sort((a, b) => a.f - b.f);
  const base: CamPoint[] = [];
  for (const p of cam) {
    if (base.length && base[base.length - 1].f === p.f) base[base.length - 1] = p;
    else base.push(p);
  }
  const baseAt = (f: number) => {
    if (!base.length) return { x: HOME.x, y: HOME.y, s: 1 };
    if (f <= base[0].f) return base[0];
    for (let i = 0; i < base.length - 1; i++) {
      const a = base[i];
      const b = base[i + 1];
      if (f >= a.f && f < b.f) {
        const t = ease(a.ease, (f - a.f) / (b.f - a.f));
        return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), s: lerp(a.s, b.s, t) };
      }
    }
    return base[base.length - 1];
  };
  const frames = new Set<number>([0, total - 1]);
  base.forEach((p, i) => {
    frames.add(p.f);
    const nx = base[i + 1];
    if (nx && p.ease !== 'linear') for (let f = p.f + 2; f < nx.f; f += 2) frames.add(f);
  });
  for (const s of shakes) for (let k = -1; k <= s.n; k++) frames.add(s.f + k);
  for (const p of pulses) for (const k of [-1, 0, 2, 4, 6]) frames.add(p + k);

  const camera: CameraObject = {
    id: uid('ob'),
    type: 'camera',
    name: 'Camera',
    width: W,
    height: H,
    transform: identityTransform(HOME.x, HOME.y),
    keyframes: [],
  };
  const ct = new Track(camera.transform);
  for (const f of [...frames].filter((f) => f >= 0 && f < total).sort((a, b) => a - b)) {
    const b = baseAt(f);
    let sx = 0;
    let sy = 0;
    let sr = 0;
    for (const s of shakes) {
      const k = f - s.f;
      if (k < 0 || k >= s.n) continue;
      const decay = (1 - k / s.n) ** 2;
      sx += s.amp * decay * rnd(f * 3 + 1);
      sy += s.amp * decay * rnd(f * 3 + 2);
      sr += s.amp * 0.06 * decay * rnd(f * 3 + 3);
    }
    let pulse = 1;
    for (const p of pulses) {
      const k = f - p;
      if (k >= 0 && k < 6) pulse = Math.min(pulse, 1 - 0.035 * (1 - k / 6) ** 2);
    }
    ct.pos(f, b.x + sx, b.y + sy).rot(f, sr).scale(f, b.s * pulse);
  }
  camera.keyframes = ct.build();
  L.camera.objects.push(camera);

  // Players sit above the frozen, grayed board so the winner keeps their glow.
  const layers = [L.backdrop, L.board, L.squares, L.under, L.pieces, L.over, L.freeze, L.players, L.badges, L.text, L.flash, L.camera];
  return {
    scene: {
      width: W,
      height: H,
      fps: plan.fps,
      durationFrames: total,
      background: '#06080d',
      layers,
      markers,
      audio: [],
    },
    sfx: sfx.sort((a, b) => a.frame - b.frame),
  };
}
