// Draws every picture a chess edit needs (board, pieces, glows, beams, badges,
// titles) on canvases in the browser. The player portraits (public/chess/players) and
// the book cover (public/chess/book) ship with the app; nothing is fetched from other sites.
import { loadImageElement } from '@/lib/media';
import type { AssetCategory } from '@/model/types';
import { BOOK, PLAYER_PHOTOS, type PlayerPhotoId } from './games';
import { pieceSvg } from './pieces';
import type { EditPlan, PieceType, Side } from './plan';

export interface ArtPiece {
  key: string;
  name: string;
  category: AssetCategory;
  canvas: HTMLCanvasElement;
}

export const BOARD_LIGHT = '#EAE9D2';
export const BOARD_DARK = '#4B7399';
const TEAL = '#1fbfa9';
const HEAVY = '"Segoe UI Black", "Segoe UI", "Arial Black", Impact, sans-serif';
const UI = '"Segoe UI", system-ui, Arial, sans-serif';

const COLORS: Record<string, string> = {
  white: '#ffffff',
  cyan: '#3fe0ff',
  gold: '#ffc94a',
  purple: '#b46bff',
  red: '#ff2a2a',
  teal: '#22d3b8',
};

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, x: c.getContext('2d')! };
}

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Largest font size (up to max) at which the text fits in `width`. */
function fit(x: CanvasRenderingContext2D, text: string, font: (px: number) => string, max: number, width: number): number {
  let px = max;
  for (; px > 12; px -= 2) {
    x.font = font(px);
    if (x.measureText(text).width <= width) break;
  }
  x.font = font(px);
  return px;
}

function glowText(x: CanvasRenderingContext2D, text: string, cx: number, cy: number, fill: string, glow: string, blur = 26, stroke?: string) {
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.save();
  x.shadowColor = glow;
  x.shadowBlur = blur;
  x.fillStyle = glow;
  x.fillText(text, cx, cy);
  x.fillText(text, cx, cy);
  x.restore();
  if (stroke) {
    x.lineJoin = 'round';
    x.lineWidth = 7;
    x.strokeStyle = stroke;
    x.strokeText(text, cx, cy);
  }
  x.fillStyle = fill;
  x.fillText(text, cx, cy);
}

async function rasterize(svg: string, size: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await loadImageElement(url);
    const { c, x } = canvas(size, size);
    x.shadowColor = 'rgba(0, 0, 0, 0.38)';
    x.shadowBlur = size * 0.035;
    x.shadowOffsetY = size * 0.018;
    x.drawImage(img, 0, 0, size, size);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function board(): HTMLCanvasElement {
  const { c, x } = canvas(1000, 1000);
  const S = 120;
  x.save();
  x.shadowColor = 'rgba(0, 0, 0, 0.65)';
  x.shadowBlur = 34;
  x.shadowOffsetY = 12;
  x.fillStyle = BOARD_DARK;
  x.fillRect(20, 20, 960, 960);
  x.restore();
  for (let r = 0; r < 8; r++)
    for (let f = 0; f < 8; f++) {
      const dark = (f + r) % 2 === 0;
      const px = 20 + f * S;
      const py = 20 + (7 - r) * S;
      x.fillStyle = dark ? BOARD_DARK : BOARD_LIGHT;
      x.fillRect(px, py, S, S);
      x.font = `700 21px ${UI}`;
      x.fillStyle = dark ? BOARD_LIGHT : BOARD_DARK;
      if (f === 0) {
        x.textAlign = 'left';
        x.textBaseline = 'top';
        x.fillText(String(r + 1), px + 7, py + 6);
      }
      if (r === 0) {
        x.textAlign = 'right';
        x.textBaseline = 'bottom';
        x.fillText('abcdefgh'[f], px + S - 7, py + S - 5);
      }
    }
  return c;
}

function backdrop(): HTMLCanvasElement {
  const { c, x } = canvas(1080, 1920);
  const g = x.createLinearGradient(0, 0, 0, 1920);
  g.addColorStop(0, '#111a2e');
  g.addColorStop(0.5, '#0a1020');
  g.addColorStop(1, '#04060b');
  x.fillStyle = g;
  x.fillRect(0, 0, 1080, 1920);
  const r = x.createRadialGradient(540, 912, 60, 540, 912, 980);
  r.addColorStop(0, 'rgba(75, 115, 153, 0.34)');
  r.addColorStop(1, 'rgba(75, 115, 153, 0)');
  x.fillStyle = r;
  x.fillRect(0, 0, 1080, 1920);
  // Faint diagonal light bands.
  x.save();
  x.globalAlpha = 0.05;
  x.fillStyle = '#9fc4ff';
  x.translate(540, 960);
  x.rotate(-0.5);
  for (let i = -6; i <= 6; i++) x.fillRect(i * 190 - 30, -1400, 46, 2800);
  x.restore();
  let s = 7;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    x.fillStyle = `rgba(255, 255, 255, ${0.02 + rand() * 0.06})`;
    x.fillRect(rand() * 1080, rand() * 1920, 2, 2);
  }
  return c;
}

function vignette(): HTMLCanvasElement {
  const { c, x } = canvas(1080, 1920);
  const g = x.createRadialGradient(540, 960, 380, 540, 960, 1180);
  g.addColorStop(0, 'rgba(0, 0, 0, 0)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.8)');
  x.fillStyle = g;
  x.fillRect(0, 0, 1080, 1920);
  return c;
}

function glow(color: string): HTMLCanvasElement {
  const { c, x } = canvas(256, 256);
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  if (color === 'red') {
    g.addColorStop(0, 'rgba(255, 30, 30, 1)');
    g.addColorStop(0.45, 'rgba(235, 20, 20, 0.85)');
    g.addColorStop(1, 'rgba(200, 0, 0, 0)');
  } else {
    const hex = COLORS[color];
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.18, rgba(hex, 0.95));
    g.addColorStop(0.5, rgba(hex, 0.35));
    g.addColorStop(1, rgba(hex, 0));
  }
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 256);
  return c;
}

function ring(color: string): HTMLCanvasElement {
  const { c, x } = canvas(512, 512);
  const hex = COLORS[color];
  x.shadowColor = hex;
  x.shadowBlur = 26;
  x.strokeStyle = rgba(hex, 0.95);
  x.lineWidth = 16;
  x.beginPath();
  x.arc(256, 256, 214, 0, Math.PI * 2);
  x.stroke();
  x.shadowBlur = 0;
  x.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  x.lineWidth = 5;
  x.stroke();
  return c;
}

/** A horizontal beam: white core, coloured glow, soft ends. */
function laser(color: string): HTMLCanvasElement {
  const { c, x } = canvas(1024, 64);
  const hex = COLORS[color];
  const v = x.createLinearGradient(0, 0, 0, 64);
  v.addColorStop(0, rgba(hex, 0));
  v.addColorStop(0.32, rgba(hex, 0.55));
  v.addColorStop(0.44, 'rgba(255, 255, 255, 1)');
  v.addColorStop(0.56, 'rgba(255, 255, 255, 1)');
  v.addColorStop(0.68, rgba(hex, 0.55));
  v.addColorStop(1, rgba(hex, 0));
  x.fillStyle = v;
  x.fillRect(0, 0, 1024, 64);
  x.globalCompositeOperation = 'destination-in';
  const h = x.createLinearGradient(0, 0, 1024, 0);
  h.addColorStop(0, 'rgba(0, 0, 0, 0)');
  h.addColorStop(0.05, 'rgba(0, 0, 0, 1)');
  h.addColorStop(0.95, 'rgba(0, 0, 0, 1)');
  h.addColorStop(1, 'rgba(0, 0, 0, 0)');
  x.fillStyle = h;
  x.fillRect(0, 0, 1024, 64);
  return c;
}

/** Motion trail: fades in from the tail (left) to the head (right). */
function streak(): HTMLCanvasElement {
  const { c, x } = canvas(512, 64);
  const h = x.createLinearGradient(0, 0, 512, 0);
  h.addColorStop(0, 'rgba(160, 210, 255, 0)');
  h.addColorStop(0.85, 'rgba(200, 230, 255, 0.75)');
  h.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
  x.fillStyle = h;
  x.fillRect(0, 0, 512, 64);
  x.globalCompositeOperation = 'destination-in';
  const v = x.createLinearGradient(0, 0, 0, 64);
  v.addColorStop(0, 'rgba(0, 0, 0, 0)');
  v.addColorStop(0.5, 'rgba(0, 0, 0, 1)');
  v.addColorStop(1, 'rgba(0, 0, 0, 0)');
  x.fillStyle = v;
  x.fillRect(0, 0, 512, 64);
  return c;
}

function spark(): HTMLCanvasElement {
  const { c, x } = canvas(512, 512);
  x.translate(256, 256);
  x.shadowColor = '#ffd84a';
  x.shadowBlur = 22;
  x.fillStyle = '#fffbe8';
  for (let i = 0; i < 12; i++) {
    const len = i % 2 ? 150 : 235;
    const w = i % 2 ? 9 : 14;
    x.save();
    x.rotate((i * Math.PI) / 6 + (i % 3) * 0.08);
    x.beginPath();
    x.moveTo(0, -w);
    x.lineTo(len, 0);
    x.lineTo(0, w);
    x.closePath();
    x.fill();
    x.restore();
  }
  x.beginPath();
  x.arc(0, 0, 34, 0, Math.PI * 2);
  x.fill();
  return c;
}

function dust(): HTMLCanvasElement {
  const { c, x } = canvas(512, 512);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const px = 256 + Math.cos(a) * 175;
    const py = 256 + Math.sin(a) * 175 * 0.55;
    const r = 52 + (i % 3) * 12;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(235, 235, 245, 0.55)');
    g.addColorStop(1, 'rgba(235, 235, 245, 0)');
    x.fillStyle = g;
    x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  return c;
}

function badge(text: string, fill: string, edge: string): HTMLCanvasElement {
  const { c, x } = canvas(128, 128);
  x.shadowColor = 'rgba(0, 0, 0, 0.45)';
  x.shadowBlur = 8;
  x.shadowOffsetY = 3;
  x.fillStyle = edge;
  x.beginPath();
  x.arc(64, 66, 56, 0, Math.PI * 2);
  x.fill();
  x.shadowColor = 'transparent';
  x.fillStyle = fill;
  x.beginPath();
  x.arc(64, 62, 54, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#ffffff';
  x.font = `900 ${text.length > 1 ? 58 : 66}px ${HEAVY}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, 64, 66);
  return c;
}

function titleBlock(kicker: string, title: string, place: string): HTMLCanvasElement {
  const { c, x } = canvas(1000, 200);
  x.font = `800 26px ${UI}`;
  x.letterSpacing = '6px';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = TEAL;
  x.fillText(kicker, 500, 26);
  x.letterSpacing = '0px';
  fit(x, title, (px) => `italic 900 ${px}px ${HEAVY}`, 92, 940);
  glowText(x, title, 500, 100, '#ffffff', 'rgba(80, 160, 255, 0.9)', 30, '#0b1222');
  fit(x, place, (px) => `600 ${px}px ${UI}`, 30, 960);
  x.fillStyle = '#9fb0c8';
  x.fillText(place, 500, 170);
  return c;
}

/** "From the book" tag with a small cover, shown under the board while the puzzle is up. */
function bookTag(cover: HTMLImageElement | null): HTMLCanvasElement {
  const { c, x } = canvas(760, 128);
  x.fillStyle = 'rgba(8, 14, 28, 0.82)';
  x.strokeStyle = 'rgba(120, 180, 255, 0.55)';
  x.lineWidth = 3;
  x.beginPath();
  x.roundRect(2, 2, 756, 124, 22);
  x.fill();
  x.stroke();
  let left = 30;
  if (cover) {
    const h = 104;
    const w = Math.round((cover.naturalWidth * h) / cover.naturalHeight);
    x.save();
    x.shadowColor = 'rgba(0, 0, 0, 0.6)';
    x.shadowBlur = 10;
    x.drawImage(cover, 14, 12, w, h);
    x.restore();
    left = 14 + w + 22;
  }
  const width = 740 - left;
  x.textAlign = 'left';
  x.textBaseline = 'middle';
  x.font = `800 22px ${UI}`;
  x.letterSpacing = '4px';
  x.fillStyle = TEAL;
  x.fillText('FROM THE BOOK', left, 40);
  x.letterSpacing = '0px';
  fit(x, BOOK.title, (px) => `italic 900 ${px}px ${HEAVY}`, 50, width);
  x.fillStyle = '#ffd34d';
  x.fillText(BOOK.title, left, 86);
  return c;
}

function playerBar(name: string, king: HTMLCanvasElement, color: Side): HTMLCanvasElement {
  const { c, x } = canvas(960, 56);
  x.fillStyle = color === 'w' ? '#e9edf3' : '#2c3444';
  x.beginPath();
  x.roundRect(2, 4, 48, 48, 6);
  x.fill();
  x.drawImage(king, 4, 6, 44, 44);
  fit(x, name, (px) => `700 ${px}px ${UI}`, 30, 880);
  x.textAlign = 'left';
  x.textBaseline = 'middle';
  x.fillStyle = '#ffffff';
  x.fillText(name, 64, 29);
  return c;
}

function brilliantBanner(label: string, badgeArt: HTMLCanvasElement): HTMLCanvasElement {
  const { c, x } = canvas(1000, 320);
  const word = 'BRILLIANT';
  fit(x, word, (px) => `italic 900 ${px}px ${HEAVY}`, 118, 760);
  const tw = x.measureText(word).width;
  const bs = 150;
  const left = 500 - (bs + 24 + tw) / 2;
  x.drawImage(badgeArt, left, 115 - bs / 2, bs, bs);
  x.save();
  x.translate(left + bs + 24 + tw / 2, 115);
  glowText(x, word, 0, 0, '#ffffff', TEAL, 34, '#063b35');
  x.restore();
  x.font = `800 50px ${UI}`;
  glowText(x, `${label}!!`, 500, 255, '#ffffff', 'rgba(31, 191, 169, 0.9)', 18);
  return c;
}

function mateBanner(line: string): HTMLCanvasElement {
  const { c, x } = canvas(1000, 320);
  fit(x, 'CHECKMATE', (px) => `italic 900 ${px}px ${HEAVY}`, 150, 960);
  glowText(x, 'CHECKMATE', 500, 120, '#ffffff', 'rgba(255, 40, 40, 0.95)', 40, '#2a0505');
  fit(x, line, (px) => `800 ${px}px ${UI}`, 44, 940);
  glowText(x, line, 500, 258, '#ffffff', 'rgba(255, 60, 60, 0.7)', 14);
  return c;
}

/** A player's cut-out as a sticker: white outline, soft glow in the side's colour. */
function sticker(img: HTMLImageElement, side: Side): HTMLCanvasElement {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const ol = Math.round(h * 0.018);
  const pad = ol + Math.round(h * 0.05);
  const sil = canvas(w, h);
  sil.x.drawImage(img, 0, 0);
  sil.x.globalCompositeOperation = 'source-in';
  sil.x.fillStyle = '#ffffff';
  sil.x.fillRect(0, 0, w, h);
  const edge = canvas(w + pad * 2, h + pad * 2);
  for (let a = 0; a < 24; a++) {
    const t = (a / 24) * Math.PI * 2;
    edge.x.drawImage(sil.c, pad + Math.cos(t) * ol, pad + Math.sin(t) * ol);
  }
  const { c, x } = canvas(w + pad * 2, h + pad * 2);
  x.save();
  x.shadowColor = side === 'w' ? 'rgba(120, 190, 255, 0.95)' : 'rgba(186, 120, 255, 0.95)';
  x.shadowBlur = pad * 0.9;
  x.drawImage(edge.c, 0, 0);
  x.restore();
  x.drawImage(img, pad, pad);
  return c;
}

async function playerSticker(id: PlayerPhotoId, side: Side): Promise<HTMLCanvasElement | null> {
  try {
    const img = await loadImageElement(`${import.meta.env.BASE_URL}chess/players/${PLAYER_PHOTOS[id].file}`);
    return sticker(img, side);
  } catch {
    return null; // the video still works without the portraits
  }
}

/** Every picture the plan needs, keyed the way build.ts asks for them. */
export async function drawChessArt(plan: EditPlan): Promise<ArtPiece[]> {
  const out: ArtPiece[] = [];
  const add = (key: string, name: string, category: AssetCategory, c: HTMLCanvasElement) => out.push({ key, name, category, canvas: c });
  add('board', 'Chess board (blue)', 'backgrounds', board());
  add('backdrop', 'Chess backdrop', 'backgrounds', backdrop());
  add('vignette', 'Freeze vignette', 'textures', vignette());
  const pieces = new Map<string, HTMLCanvasElement>();
  const NAMES: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  for (const color of ['w', 'b'] as Side[])
    for (const type of ['p', 'n', 'b', 'r', 'q', 'k'] as PieceType[]) {
      const cv = await rasterize(pieceSvg(type, color), 256);
      pieces.set(color + type, cv);
      add(`piece-${color}${type}`, `${color === 'w' ? 'White' : 'Black'} ${NAMES[type]}`, 'props', cv);
    }
  for (const col of Object.keys(COLORS)) add(`glow-${col}`, `Glow ${col}`, 'textures', glow(col));
  for (const col of ['white', 'gold', 'purple', 'teal']) add(`ring-${col}`, `Ring ${col}`, 'textures', ring(col));
  add('laser-cyan', 'Laser cyan', 'textures', laser('cyan'));
  add('laser-purple', 'Laser purple', 'textures', laser('purple'));
  add('streak', 'Speed streak', 'textures', streak());
  add('spark', 'Clash spark', 'textures', spark());
  add('dust', 'Landing dust', 'textures', dust());
  const brilliant = badge('!!', TEAL, '#13806f');
  add('badge-brilliant', 'Brilliant badge', 'images', brilliant);
  add('badge-mate', 'Checkmate badge', 'images', badge('#', '#e2403a', '#9c201b'));
  if (plan.intro) {
    const it = plan.intro;
    const toMove = it.toMove === 'w' ? 'White' : 'Black';
    add('title-intro', `Puzzle ${it.puzzle.no} title`, 'images', titleBlock(`PUZZLE ${it.puzzle.no}`, 'MATE IN ONE', `${toMove} to move · answer at the end`));
    const cover = await loadImageElement(`${import.meta.env.BASE_URL}chess/book/cover.webp`).catch(() => null);
    add('tag-intro', `${BOOK.title} tag`, 'images', bookTag(cover));
  }
  const count = plan.games.filter((g) => !g.def.answer).length;
  for (const g of plan.games) {
    const n = g.index;
    const kicker = g.def.answer ? 'THE ANSWER' : count > 1 ? `GAME ${n + 1} / ${count}` : 'CHESS';
    add(`title-${n}`, `${g.def.title} title`, 'images', titleBlock(kicker, g.def.title, g.def.place));
    add(`white-${n}`, `${g.def.white} name`, 'images', playerBar(g.def.white, pieces.get('wk')!, 'w'));
    add(`black-${n}`, `${g.def.black} name`, 'images', playerBar(g.def.black, pieces.get('bk')!, 'b'));
    const bp = g.plies.find((p) => p.brilliant);
    add(`brilliant-${n}`, `${g.def.title} brilliant`, 'images', brilliantBanner(bp?.label ?? '', brilliant));
    const mp = g.plies[g.plies.length - 1];
    const line = g.def.answer ? `${mp.san}  ·  ${g.def.answer.words}` : `${mp.label}  ·  ${mp.color === 'w' ? g.def.white : g.def.black} wins`;
    add(`mate-${n}`, `${g.def.title} checkmate`, 'images', mateBanner(line));
    for (const [side, id] of [['w', g.def.whitePhoto], ['b', g.def.blackPhoto]] as [Side, PlayerPhotoId | undefined][]) {
      if (!id) continue;
      const card = await playerSticker(id, side);
      if (card) add(`photo-${side}-${n}`, `${PLAYER_PHOTOS[id].name} portrait`, 'characters', card);
    }
  }
  return out;
}
