import type { DrawingObject, Stroke } from './types';
import { rotateVec } from './geometry';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Bounds of the visible (non-eraser) ink, padded by half the brush size. */
export function strokeBounds(strokes: Stroke[], includeErasers = false): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    if (s.tool === 'eraser' && !includeErasers) continue;
    const pad = s.size / 2 + 1;
    for (let i = 0; i < s.points.length; i += 3) {
      const x = s.points[i];
      const y = s.points[i + 1];
      if (x - pad < minX) minX = x - pad;
      if (y - pad < minY) minY = y - pad;
      if (x + pad > maxX) maxX = x + pad;
      if (y + pad > maxY) maxY = y + pad;
    }
  }
  if (minX === Infinity) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * Shrinks a drawing's box to fit its ink so selection, rotation and scaling
 * work around the sketch itself. The ink stays exactly where it was on screen
 * at every keyframe (the offset is pushed into each keyframe's position).
 */
export function normalizeDrawing(obj: DrawingObject): DrawingObject {
  const b = strokeBounds(obj.strokes);
  if (!b) return obj;
  const w = Math.max(1, b.maxX - b.minX);
  const h = Math.max(1, b.maxY - b.minY);
  const ox = b.minX;
  const oy = b.minY;
  if (Math.abs(ox) < 0.01 && Math.abs(oy) < 0.01 && Math.abs(w - obj.width) < 0.01 && Math.abs(h - obj.height) < 0.01)
    return obj;
  // Local delta of the centre: new centre (in old local coords) minus old centre.
  const dx = ox + w / 2 - obj.width / 2;
  const dy = oy + h / 2 - obj.height / 2;
  const shift = <T extends { x: number; y: number; rotation: number; scaleX: number; scaleY: number }>(t: T): T => {
    const v = rotateVec(dx * t.scaleX, dy * t.scaleY, t.rotation);
    return { ...t, x: t.x + v.x, y: t.y + v.y };
  };
  const strokes = obj.strokes.map((s) => {
    const pts = s.points.slice();
    for (let i = 0; i < pts.length; i += 3) {
      pts[i] -= ox;
      pts[i + 1] -= oy;
    }
    return { ...s, points: pts };
  });
  return {
    ...obj,
    width: w,
    height: h,
    strokes,
    transform: shift(obj.transform),
    keyframes: obj.keyframes.map(shift),
  };
}
