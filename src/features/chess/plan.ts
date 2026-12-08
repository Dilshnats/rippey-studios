// Turns chess games into a beat-timed plan: which piece moves where, how it
// moves, and on which beat it lands. The scene, the music and the sound
// effects are all built from this one plan, so they stay in sync.
import { Chess } from 'chess.js';
import { answerDef, type BookPuzzle, type ChessGameDef } from './games';

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type Side = 'w' | 'b';
/** hop = pawn, spin = knight, snipe = bishop, dash = rook, teleport = queen, step = king. */
export type MoveStyle = 'hop' | 'spin' | 'snipe' | 'dash' | 'teleport' | 'step' | 'castle';

export const BPM = 130;
export const FPS = 30;

const STYLE: Record<PieceType, MoveStyle> = { p: 'hop', n: 'spin', b: 'snipe', r: 'dash', q: 'teleport', k: 'step' };

export interface PiecePlan {
  id: string;
  type: PieceType;
  color: Side;
  /** Starting square. */
  square: string;
}

export interface PlyPlan {
  index: number;
  /** "16. Qb8+" or "15... Nxd7" */
  label: string;
  san: string;
  color: Side;
  piece: PieceType;
  pieceId: string;
  from: string;
  to: string;
  style: MoveStyle;
  /** Beat (counted from the start of the video) when the piece lands, or when a capture hits. */
  beat: number;
  /** Played at double speed. */
  fast: boolean;
  capture?: { id: string; square: string; piece: PieceType };
  castle?: { rookId: string; from: string; to: string };
  check: boolean;
  mate: boolean;
  brilliant: boolean;
  /** The king left in check by this move. */
  checked?: { id: string; square: string };
}

export interface GamePlan {
  def: ChessGameDef;
  index: number;
  startBeat: number;
  pieces: PiecePlan[];
  plies: PlyPlan[];
  /** Before a brilliant move the beat drops out and the camera pushes in. */
  builds: { start: number; end: number; ply: number }[];
  /** One quiet beat before the mating move. */
  matePause: { start: number; end: number };
  mateBeat: number;
  /** CHECKMATE text lands. */
  slamBeat: number;
  /** Picture and music freeze. */
  freezeBeat: number;
  /** Next game starts here (or the video ends). */
  endBeat: number;
  mated: { id: string; square: string };
}

/** A book puzzle shown before the games ("find the mate before the end"); its answer is the last game. */
export interface IntroPlan {
  puzzle: BookPuzzle;
  toMove: Side;
  startBeat: number;
  endBeat: number;
  pieces: PiecePlan[];
}

export interface EditPlan {
  bpm: number;
  fps: number;
  intro?: IntroPlan;
  games: GamePlan[];
  totalBeats: number;
  totalFrames: number;
}

/** How long the puzzle question stays up before the first game (two bars). */
export const INTRO_BEATS = 8;

function piecesOf(chess: Chess): PiecePlan[] {
  const pieces: PiecePlan[] = [];
  for (const row of chess.board())
    for (const c of row) if (c) pieces.push({ id: `${c.color}${c.type}-${c.square}`, type: c.type, color: c.color, square: c.square });
  return pieces;
}

export function beatFrame(beat: number, bpm = BPM, fps = FPS): number {
  return Math.round((beat * 60 * fps) / bpm);
}

export function beatSeconds(beat: number, bpm = BPM): number {
  return (beat * 60) / bpm;
}

function planGame(def: ChessGameDef, index: number, startBeat: number, last: boolean): GamePlan {
  let chess: Chess;
  try {
    chess = def.fen ? new Chess(def.fen) : new Chess();
  } catch {
    throw new Error(`${def.title}: the start position is not valid`);
  }
  const pieces = piecesOf(chess);
  const at = new Map<string, string>(pieces.map((p) => [p.square, p.id]));

  const sans = def.moves.trim().split(/\s+/);
  const plies: PlyPlan[] = [];
  const builds: GamePlan['builds'] = [];
  let matePause = { start: 0, end: 0 };
  let prev = startBeat;
  let prevBrilliant = false;

  sans.forEach((san, i) => {
    const moveNo = chess.moveNumber();
    let m;
    try {
      m = chess.move(san);
    } catch {
      throw new Error(`${def.title}: move ${i + 1} (${san}) is not legal`);
    }
    if (m.isPromotion()) throw new Error(`${def.title}: promotions are not supported yet`);
    const pieceId = at.get(m.from)!;
    let capture: PlyPlan['capture'];
    if (m.isCapture()) {
      const sq = m.isEnPassant() ? m.to[0] + m.from[1] : m.to;
      capture = { id: at.get(sq)!, square: sq, piece: m.captured as PieceType };
      at.delete(sq);
    }
    at.delete(m.from);
    at.set(m.to, pieceId);
    let castle: PlyPlan['castle'];
    if (m.isKingsideCastle() || m.isQueensideCastle()) {
      const rank = m.from[1];
      const from = (m.isKingsideCastle() ? 'h' : 'a') + rank;
      const to = (m.isKingsideCastle() ? 'f' : 'd') + rank;
      const rookId = at.get(from)!;
      at.delete(from);
      at.set(to, rookId);
      castle = { rookId, from, to };
    }
    const check = chess.inCheck();
    const mate = chess.isCheckmate();
    let checked: PlyPlan['checked'];
    if (check) {
      const sq = chess.findPiece({ type: 'k', color: chess.turn() })[0];
      checked = { id: at.get(sq)!, square: sq };
    }
    const brilliant = def.brilliant.includes(i);
    const fast = i < def.fastUntil && !capture && !check && !castle && !brilliant;

    // When it lands: quiet opening moves every half beat, the rest every beat,
    // two beats of build-up before a brilliant move and two to enjoy it after.
    const p = Math.ceil(prev);
    // A puzzle answer waits a little longer, so the position can be seen again first.
    let beat = i === 0 ? startBeat + (def.answer ? 5 : 3) : fast ? prev + 0.5 : p + 1;
    if (prevBrilliant) beat = Math.max(beat, p + 3);
    if (brilliant && i > 0) {
      builds.push({ start: p + 1, end: p + 3, ply: i });
      beat = Math.max(beat, p + 3);
    }
    if (mate) {
      beat = Math.max(beat, p + 2);
      matePause = { start: beat - 1, end: beat };
    }

    plies.push({
      index: i,
      label: m.color === 'w' ? `${moveNo}. ${m.san}` : `${moveNo}... ${m.san}`,
      san: m.san,
      color: m.color,
      piece: m.piece as PieceType,
      pieceId,
      from: m.from,
      to: m.to,
      style: castle ? 'castle' : STYLE[m.piece as PieceType],
      beat,
      fast,
      capture,
      castle,
      check,
      mate,
      brilliant,
      checked,
    });
    prev = beat;
    prevBrilliant = brilliant;
  });

  const lastPly = plies[plies.length - 1];
  if (!lastPly?.mate || !lastPly.checked) throw new Error(`${def.title} must end in checkmate`);
  const mateBeat = lastPly.beat;
  const freezeBeat = mateBeat + 2;
  return {
    def,
    index,
    startBeat,
    pieces,
    plies,
    builds,
    matePause,
    mateBeat,
    slamBeat: mateBeat + 1,
    freezeBeat,
    endBeat: freezeBeat + (last ? 6 : 4),
    mated: lastPly.checked,
  };
}

/**
 * Plans the games back to back. With a book puzzle, its position opens the video and its answer
 * closes it. Throws if a game has an illegal move or does not end in mate.
 */
export function planEdit(defs: ChessGameDef[], puzzle?: BookPuzzle, bpm = BPM, fps = FPS): EditPlan {
  if (!defs.length && !puzzle) throw new Error('Pick at least one game');
  let start = 0;
  let intro: IntroPlan | undefined;
  if (puzzle) {
    let chess: Chess;
    try {
      chess = new Chess(puzzle.fen);
    } catch {
      throw new Error(`Puzzle ${puzzle.no}: the position is not valid`);
    }
    intro = { puzzle, toMove: chess.turn(), startBeat: 0, endBeat: INTRO_BEATS, pieces: piecesOf(chess) };
    start = INTRO_BEATS;
  }
  const all = puzzle ? [...defs, answerDef(puzzle)] : defs;
  const games = all.map((d, i) => {
    const g = planGame(d, i, start, i === all.length - 1);
    start = g.endBeat;
    return g;
  });
  if (puzzle && games[games.length - 1].plies.length !== 1) throw new Error(`Puzzle ${puzzle.no} must be a mate in one`);
  return { bpm, fps, intro, games, totalBeats: start, totalFrames: beatFrame(start, bpm, fps) };
}

/** Centre of a square in scene pixels for a board whose top-left corner is (left, top). */
export function squareXY(square: string, left: number, top: number, size: number): { x: number; y: number } {
  const f = square.charCodeAt(0) - 97;
  const r = +square[1] - 1;
  return { x: left + size * (f + 0.5), y: top + size * (7 - r + 0.5) };
}
