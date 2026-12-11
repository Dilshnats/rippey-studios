// Productions: films made with the local pipeline (pipeline/ in this repo). The files live on the studio PC in
// RIPPEY_STUDIO_HOME/productions/<name>/ and the dev server serves them read-only at /__rippey/productions/.

export type Decision = 'keep' | 'fix' | 'replace' | 'move' | 'cut';

export interface Shot {
  id: string;
  start: number;
  end: number;
  what: string;
  decision: Decision;
  fixes: string[];
  note?: string;
}

export interface ProductionTest {
  id: string;
  title: string;
  shot: string;
  method: string;
  status: 'pass' | 'review' | 'fail';
  video?: string;
  image?: string;
  stats?: string;
  /** First and last ply this test animates (1-based, as in game_states.json). */
  plies?: [number, number];
}

/** Where a piece of a cut comes from: the original as-is, the original with fixes, a 3D render, a physics render. */
export type SegmentKind = 'original' | 'fixed' | '3d' | 'physics';

export interface CutSegment {
  id: string;
  kind: SegmentKind;
  label?: string;
  /** Seconds into the cut. */
  start: number;
  end: number;
  /** "original" or a render folder; in/out are seconds of that source. */
  src: string;
  in: number;
  out: number;
  thumb?: string;
  /** Fix kinds done on this piece, and the ones still open. */
  done?: string[];
  left?: string[];
}

/** A new edit of the film, built by pipeline/assemble.py. */
export interface Cut {
  id: string;
  title: string;
  file: string;
  seconds: number;
  fps: number;
  segments: CutSegment[];
  todo?: string[];
}

export interface Production {
  name: string;
  title: string;
  original: string;
  thumbs?: string;
  info: { width: number; height: number; fps: number; duration: number };
  game?: string;
  characters?: Record<string, string[]>;
  fixes: Record<string, { label: string; method: string }>;
  methods: Record<string, string>;
  shots: Shot[];
  tests: ProductionTest[];
  cuts?: Cut[];
  /** Shots with keyframes/<shot>/keyframes.json (pipeline/keyframes.py). */
  keyframes?: string[];
}

/** A frame picked from the original by pipeline/keyframes.py, and its corrected version once one is made. */
export interface Keyframe {
  frame: number;
  time: number;
  sharpness: number;
  role: 'first' | 'last' | 'sharpest';
  file: string;
  fixed?: string;
}

/** keyframes/<shot>/keyframes.json */
export interface KeyframeSet {
  shot: string;
  fps: number;
  size: [number, number];
  frames: Keyframe[];
}

export interface Ply {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  from: string;
  to: string;
  fen: string;
  captured: string | null;
  check: boolean;
}

export interface GameStates {
  headers: Record<string, string>;
  plies: Ply[];
  positions: { ply: number; fen: string }[];
}

export interface ProductionSummary {
  name: string;
  title: string;
  shots: number;
  tests: number;
  cuts?: number;
  thumb?: string;
}

export const API = '/__rippey/productions';

export function fileUrl(name: string, rel: string): string {
  return `${API}/${encodeURIComponent(name)}/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

export function thumbFor(p: Pick<Production, 'thumbs'>, shot: Pick<Shot, 'id'>): string {
  return `${p.thumbs ?? 'analysis/shots'}/${shot.id}.jpg`;
}

export const DECISIONS: Decision[] = ['keep', 'fix', 'replace', 'move', 'cut'];

export function countDecisions(shots: Shot[]): Record<Decision, number> {
  const out: Record<Decision, number> = { keep: 0, fix: 0, replace: 0, move: 0, cut: 0 };
  for (const s of shots) out[s.decision] = (out[s.decision] ?? 0) + 1;
  return out;
}

/** Seconds of the original kept as-is, fixed in place, replaced, moved or cut. */
export function secondsByDecision(shots: Shot[]): Record<Decision, number> {
  const out: Record<Decision, number> = { keep: 0, fix: 0, replace: 0, move: 0, cut: 0 };
  for (const s of shots) out[s.decision] += Math.max(0, s.end - s.start);
  return out;
}

export const KINDS: SegmentKind[] = ['original', 'fixed', '3d', 'physics'];

export function secondsByKind(cut: Pick<Cut, 'segments'>): Record<SegmentKind, number> {
  const out: Record<SegmentKind, number> = { original: 0, fixed: 0, '3d': 0, physics: 0 };
  for (const s of cut.segments) out[s.kind] = (out[s.kind] ?? 0) + Math.max(0, s.end - s.start);
  return out;
}

/** The segment playing at `t` seconds into the cut (null before the start or past the end). */
export function segmentAt(cut: Pick<Cut, 'segments'>, t: number): CutSegment | null {
  return cut.segments.find((s) => t >= s.start && t < s.end) ?? null;
}

/** 64 squares from a FEN, a8 first (row by row as drawn from White's side). '' = empty. */
export function fenBoard(fen: string): string[] {
  const rows = fen.split(' ')[0].split('/');
  if (rows.length !== 8) throw new Error(`bad FEN: ${fen}`);
  const out: string[] = [];
  for (const row of rows) {
    for (const ch of row) {
      if (/[1-8]/.test(ch)) for (let i = 0; i < Number(ch); i++) out.push('');
      else if (/[prnbqkPRNBQK]/.test(ch)) out.push(ch);
      else throw new Error(`bad FEN: ${fen}`);
    }
  }
  if (out.length !== 64) throw new Error(`bad FEN: ${fen}`);
  return out;
}

export function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
}
