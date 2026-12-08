// Original chess piece drawings (our own shapes, flat with a soft gradient and
// a dark outline), as SVG in a 100 x 100 box.
import type { PieceType, Side } from './plan';

const BASE = (w: number) => {
  const l = 50 - w / 2;
  const r = 50 + w / 2;
  return `<path d="M${l},90 H${r} V85 C${r},82 ${r - 2},80 ${r - 5},80 H${l + 5} C${l + 2},80 ${l},82 ${l},85 Z"/>`;
};

const SHAPES: Record<PieceType, (detail: string) => string> = {
  p: () =>
    BASE(52) +
    '<path d="M31,80 C33,71 39,65 42,60 H58 C61,65 67,71 69,80 Z"/>' +
    '<ellipse cx="50" cy="59" rx="13" ry="4.5"/>' +
    '<circle cx="50" cy="43" r="13"/>',
  r: () =>
    '<path d="M31,72 L34,38 H66 L69,72 Z"/>' +
    BASE(60) +
    '<rect x="25" y="72" width="50" height="8" rx="2"/>' +
    '<path d="M27,31 V16 H36 V22 H45 V16 H55 V22 H64 V16 H73 V31 Z"/>' +
    '<rect x="27" y="31" width="46" height="8" rx="2"/>',
  b: (d) =>
    BASE(56) +
    '<path d="M33,80 C36,74 40,71 42,68 H58 C60,71 64,74 67,80 Z"/>' +
    '<circle cx="50" cy="15" r="5"/>' +
    '<path d="M50,21 C64,30 68,46 62,58 C60,62 56,64 50,64 C44,64 40,62 38,58 C32,46 36,30 50,21 Z"/>' +
    '<ellipse cx="50" cy="67" rx="13" ry="4"/>' +
    `<path d="M56,33 L46,46" fill="none" stroke="${d}" stroke-width="3.4"/>`,
  n: (d) =>
    BASE(56) +
    '<path d="M71,80 C74,62 72,40 62,26 L61,12 L54,20 C46,20 38,24 32,32 C26,40 22,48 23,55 C23,59 27,61 31,60 C35,59 39,56 43,53 C45,52 47,53 46,56 C42,62 35,70 33,80 Z"/>' +
    `<path d="M63,28 C68,40 70,54 68,68" fill="none" stroke="${d}" stroke-width="2.4"/>` +
    `<ellipse cx="41" cy="35" rx="3" ry="2.4" fill="${d}" stroke="none"/>` +
    `<circle cx="27" cy="52" r="1.7" fill="${d}" stroke="none"/>`,
  q: () =>
    BASE(56) +
    '<path d="M30,72 L20,32 L34,50 L36,26 L45,48 L50,22 L55,48 L64,26 L66,50 L80,32 L70,72 Z"/>' +
    '<path d="M28,80 H72 L70,72 H30 Z"/>' +
    '<circle cx="20" cy="30" r="4.5"/><circle cx="36" cy="24" r="4.5"/><circle cx="50" cy="19" r="5"/><circle cx="64" cy="24" r="4.5"/><circle cx="80" cy="30" r="4.5"/>',
  k: () =>
    BASE(56) +
    '<path d="M46,8 H54 V15 H61 V22 H54 V44 H46 V22 H39 V15 H46 Z"/>' +
    '<path d="M30,72 C22,58 22,44 33,40 C40,37 46,40 50,47 C54,40 60,37 67,40 C78,44 78,58 70,72 Z"/>' +
    '<path d="M28,80 H72 L70,72 H30 Z"/>',
};

export function pieceSvg(type: PieceType, color: Side, px = 256): string {
  const white = color === 'w';
  const [top, bottom] = white ? ['#ffffff', '#d3d3d3'] : ['#68645f', '#2a2927'];
  const stroke = white ? '#4b4b4b' : '#141312';
  const detail = white ? '#4b4b4b' : '#d9d9d9';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${px}" height="${px}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>` +
    `<g fill="url(#g)" stroke="${stroke}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${SHAPES[type](detail)}</g></svg>`
  );
}
