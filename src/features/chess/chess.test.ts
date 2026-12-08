import { describe, expect, it } from 'vitest';
import { isVisibleAt, transformAt } from '@/model/interpolate';
import type { ImageObject } from '@/model/types';
import { CHESS_GAMES } from './games';
import { beatFrame, planEdit } from './plan';
import { buildChessScene, sq, type ArtMap } from './build';
import { editSeconds, renderMusic, renderSfx, SR, wavBlob } from './music';

const fakeArt = new Proxy({}, { get: (_t, k) => ({ id: `as_${String(k)}`, w: 200, h: 80 }) }) as ArtMap;

describe('chess plan', () => {
  const plan = planEdit(CHESS_GAMES);

  it('plays all three games legally and ends each in mate', () => {
    expect(plan.games.map((g) => g.plies.length)).toEqual([33, 21, 35]);
    expect(plan.games.map((g) => g.plies.find((p) => p.brilliant)!.label)).toEqual(['16. Qb8+', '9. Qd8+', '11. Qxh7+']);
    expect(plan.games.map((g) => g.plies[g.plies.length - 1].label)).toEqual(['17. Rd8#', '11. Bd8#', '18. Kd2#']);
    for (const g of plan.games) {
      for (let i = 1; i < g.plies.length; i++) expect(g.plies[i].beat).toBeGreaterThan(g.plies[i - 1].beat);
      expect(g.freezeBeat).toBeGreaterThan(g.mateBeat);
      expect(g.endBeat).toBeGreaterThan(g.freezeBeat);
    }
    expect(plan.games[1].startBeat).toBe(plan.games[0].endBeat);
    expect(plan.totalFrames).toBe(beatFrame(plan.totalBeats));
  });

  it('tracks captures and castling', () => {
    const opera = plan.games[0];
    const rxd7 = opera.plies[24];
    expect(rxd7.san).toBe('Rxd7');
    expect(rxd7.capture?.id).toBe('bn-b8');
    const castle = opera.plies[22];
    expect(castle.style).toBe('castle');
    expect(castle.castle).toEqual({ rookId: 'wr-a1', from: 'a1', to: 'd1' });
    expect(opera.mated).toEqual({ id: 'bk-e8', square: 'e8' });
  });

  it('rejects illegal moves and games without mate', () => {
    expect(() => planEdit([{ ...CHESS_GAMES[0], moves: 'e4 e4' }])).toThrow(/not legal/);
    expect(() => planEdit([{ ...CHESS_GAMES[0], moves: 'e4 e5' }])).toThrow(/checkmate/);
  });
});

describe('chess scene', () => {
  const plan = planEdit(CHESS_GAMES);
  const { scene, sfx } = buildChessScene(plan, fakeArt);
  const objects = scene.layers.flatMap((l) => l.objects);

  it('keeps every key sorted, unique and inside the video', () => {
    for (const o of objects) {
      for (let i = 0; i < o.keyframes.length; i++) {
        const k = o.keyframes[i];
        expect(k.frame).toBeGreaterThanOrEqual(0);
        expect(k.frame).toBeLessThan(scene.durationFrames + 30);
        if (i) expect(k.frame).toBeGreaterThan(o.keyframes[i - 1].frame);
        for (const v of [k.x, k.y, k.rotation, k.scaleX, k.scaleY, k.opacity]) expect(Number.isFinite(v)).toBe(true);
      }
      if (o.inFrame !== undefined && o.outFrame !== undefined) expect(o.outFrame).toBeGreaterThanOrEqual(o.inFrame);
    }
  });

  it('has one camera on top and screen layers for titles', () => {
    const cams = objects.filter((o) => o.type === 'camera');
    expect(cams).toHaveLength(1);
    expect(scene.layers[scene.layers.length - 1].objects[0].type).toBe('camera');
    expect(scene.layers.find((l) => l.name === 'Text')?.screen).toBe(true);
  });

  it('leaves the right pieces on the board at checkmate', () => {
    const pieces = scene.layers.find((l) => l.name === 'Pieces')!.objects as ImageObject[];
    plan.games.forEach((g) => {
      const f = beatFrame(g.freezeBeat);
      const onBoard = pieces.filter((o) => isVisibleAt(o, f) && transformAt(o, f).opacity > 0.5);
      const captured = g.plies.filter((p) => p.capture).length;
      expect(onBoard).toHaveLength(32 - captured);
      // The mating piece sits on its square.
      const last = g.plies[g.plies.length - 1];
      const mover = onBoard.find((o) => o.name.endsWith(` ${last.pieceId.slice(3)}`) && o.name.startsWith(last.color === 'w' ? 'White' : 'Black'));
      const t = transformAt(mover!, f);
      expect(Math.round(t.x)).toBe(Math.round(sq(last.to).x));
      expect(Math.round(t.y)).toBe(Math.round(sq(last.to).y));
    });
  });

  it('times sounds inside the video', () => {
    expect(sfx.length).toBeGreaterThan(80);
    for (const e of sfx) {
      expect(e.frame).toBeGreaterThanOrEqual(0);
      expect(e.frame).toBeLessThan(scene.durationFrames + 30);
    }
  });
});

describe('chess sound', () => {
  const plan = planEdit([CHESS_GAMES[1]]);
  const seconds = editSeconds(plan);

  it('renders an even, loud-enough beat that stops at the freeze', () => {
    const m = renderMusic(plan);
    expect(m.L.length).toBe(Math.ceil(seconds * SR));
    let peak = 0;
    for (let i = 0; i < m.L.length; i++) {
      expect(Number.isFinite(m.L[i]) && Number.isFinite(m.R[i])).toBe(true);
      peak = Math.max(peak, Math.abs(m.L[i]), Math.abs(m.R[i]));
    }
    expect(peak).toBeLessThanOrEqual(0.73);
    const rms = (a: number, b: number) => {
      let s = 0;
      for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) s += m.L[i] ** 2;
      return Math.sqrt(s / (Math.round(b * SR) - Math.round(a * SR)));
    };
    const g = plan.games[0];
    const beat = 60 / plan.bpm;
    const playing = rms(2 * beat, 6 * beat);
    expect(playing).toBeGreaterThan(0.05);
    // Once the tape has stopped only the fading boom is left.
    expect(rms(g.freezeBeat * beat + 1.5, seconds - 0.05)).toBeLessThan(playing * 0.5);
  });

  it('renders move sounds and writes a WAV', async () => {
    const { sfx } = buildChessScene(plan, fakeArt);
    const s = renderSfx(sfx, plan.fps, seconds);
    expect(s.L.length).toBe(Math.ceil(seconds * SR));
    const wav = wavBlob(s);
    expect(wav.size).toBe(44 + s.L.length * 4);
    const head = new Uint8Array(await wav.slice(0, 4).arrayBuffer());
    expect(String.fromCharCode(...head)).toBe('RIFF');
  });
});
