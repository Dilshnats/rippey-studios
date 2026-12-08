import { describe, expect, it } from 'vitest';
import { isVisibleAt, transformAt } from '@/model/interpolate';
import type { ImageObject } from '@/model/types';
import { BOOK_PUZZLES, CHESS_GAMES } from './games';
import { beatFrame, INTRO_BEATS, planEdit } from './plan';
import { buildChessScene, BY, SQ, sq, type ArtMap } from './build';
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
    expect(() => planEdit([])).toThrow(/at least one/);
  });

  it('opens with a book puzzle and answers it at the end', () => {
    const q = BOOK_PUZZLES[0];
    const p = planEdit([CHESS_GAMES[0]], q);
    expect(p.intro).toMatchObject({ startBeat: 0, endBeat: INTRO_BEATS, toMove: 'w' });
    expect(p.intro!.pieces.length).toBeGreaterThan(5);
    expect(p.games[0].startBeat).toBe(INTRO_BEATS);
    const ans = p.games[p.games.length - 1];
    expect(ans.def.answer?.no).toBe(q.no);
    expect(ans.plies).toHaveLength(1);
    expect(ans.plies[0]).toMatchObject({ san: q.san, mate: true, label: `34. ${q.san}` });
    expect(p.totalBeats).toBe(ans.endBeat);
    // Every listed puzzle is a legal mate in one, alone or after games.
    for (const b of BOOK_PUZZLES) expect(planEdit([], b).games[0].plies[0]).toMatchObject({ san: b.san, mate: true });
    expect(() => planEdit([], { ...q, san: 'Qa7' })).toThrow(/checkmate/);
    expect(() => planEdit([], { ...q, fen: 'not a position' })).toThrow(/not valid/);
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

  it('floats both players beside the board, facing it, and slumps the loser at mate', () => {
    const players = scene.layers.find((l) => l.name === 'Players')!.objects as ImageObject[];
    plan.games.forEach((g) => {
      const portraits = players.filter((o) => o.name.endsWith(' portrait') && isVisibleAt(o, beatFrame(g.startBeat + 6)));
      expect(portraits.map((o) => o.name).sort()).toEqual([`${g.def.black} portrait`, `${g.def.white} portrait`].sort());
      const black = portraits.find((o) => o.name === `${g.def.black} portrait`)!;
      const white = portraits.find((o) => o.name === `${g.def.white} portrait`)!;
      const mid = beatFrame(g.startBeat + 6);
      // Black hovers above the board, White below; neither covers a square.
      expect(transformAt(black, mid).y + black.height / 2).toBeLessThanOrEqual(sq('a8').y - 60 + 48);
      expect(transformAt(white, mid).y - white.height / 2).toBeGreaterThanOrEqual(sq('a1').y + 60 - 48);
      // Both stay clear of the buttons phone apps draw down the right edge.
      for (const p of portraits) expect(transformAt(p, mid).x + p.width / 2).toBeLessThanOrEqual(980);
      // At the freeze the loser has dropped and tilted; the winner glows.
      const f = beatFrame(g.freezeBeat);
      const lastPly = g.plies[g.plies.length - 1];
      const loser = lastPly.color === 'w' ? black : white;
      const winner = lastPly.color === 'w' ? white : black;
      expect(transformAt(loser, f).rotation).toBeGreaterThan(5);
      expect(transformAt(winner, f + 10).scaleX).toBeGreaterThan(1);
      expect(players.some((o) => o.name.endsWith('winner glow') && isVisibleAt(o, f + 10) && transformAt(o, f + 10).opacity > 0.3)).toBe(true);
      // Big banners under the board stop above White's face (real banner text reaches ~120 px below its middle).
      const whiteTop = transformAt(white, mid).y - white.height / 2;
      const banners = scene.layers.find((l) => l.name === 'Text')!.objects.filter((o) => o.name.endsWith(' banner') && o.inFrame! >= beatFrame(g.startBeat) && o.inFrame! < beatFrame(g.endBeat));
      expect(banners.length).toBe(2);
      for (const b of banners) if (b.transform.y > 960) expect(b.transform.y + 120).toBeLessThanOrEqual(whiteTop + 20);
    });
  });

  it('shows the book puzzle first and plays its answer last', () => {
    const q = BOOK_PUZZLES[1];
    const p = planEdit([CHESS_GAMES[1]], q);
    const built = buildChessScene(p, fakeArt).scene;
    const all = built.layers.flatMap((l) => l.objects);
    const end = beatFrame(INTRO_BEATS) - 1;
    const pieces = all.filter((o) => /^Puzzle (white|black) /.test(o.name));
    expect(pieces).toHaveLength(p.intro!.pieces.length);
    for (const o of pieces) {
      expect(isVisibleAt(o, 20)).toBe(true);
      expect(isVisibleAt(o, end + 1)).toBe(false);
    }
    const title = all.find((o) => o.name === `Puzzle ${q.no}: mate in one`)!;
    expect(isVisibleAt(title, 0)).toBe(true);
    expect(isVisibleAt(title, end + 1)).toBe(false);
    // The book tag sits under the board, above the area apps cover with the caption.
    const tag = all.find((o) => o.name === 'From the book tag')!;
    expect(isVisibleAt(tag, beatFrame(4))).toBe(true);
    expect(tag.transform.y - tag.height / 2).toBeGreaterThan(BY + SQ * 8);
    expect(tag.transform.y + 64).toBeLessThan(1560);
    expect(built.markers.map((m) => m.label)).toContain(`Answer: puzzle ${q.no}`);
    expect(built.durationFrames).toBe(p.totalFrames);
  });

  it('pins the players to the screen above the frozen board', () => {
    const names = scene.layers.map((l) => l.name);
    const players = scene.layers.find((l) => l.name === 'Players')!;
    expect(players.screen).toBe(true);
    expect(names.indexOf('Players')).toBeGreaterThan(names.indexOf('Pieces'));
    expect(names.indexOf('Players')).toBeGreaterThan(names.indexOf('Freeze'));
    expect(names.indexOf('Players')).toBeLessThan(names.indexOf('Text'));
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

  it('plays a beat under the puzzle question', () => {
    const p = planEdit([], BOOK_PUZZLES[2]);
    const m = renderMusic(p);
    const beat = 60 / p.bpm;
    let s = 0;
    const n = Math.round(INTRO_BEATS * beat * SR);
    for (let i = 0; i < n; i++) s += m.L[i] ** 2;
    expect(Math.sqrt(s / n)).toBeGreaterThan(0.03);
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
