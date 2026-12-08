import type { Scene, SceneObject, Transform } from './types';
import { isVisibleAt, transformAt } from './interpolate';

export interface Pt {
  x: number;
  y: number;
}

const RAD = Math.PI / 180;

/** Local point (top-left origin, unscaled) -> project/world coordinates. */
export function localToWorld(t: Transform, w: number, h: number, lx: number, ly: number): Pt {
  const px = (lx - w / 2) * t.scaleX;
  const py = (ly - h / 2) * t.scaleY;
  const c = Math.cos(t.rotation * RAD);
  const s = Math.sin(t.rotation * RAD);
  return { x: t.x + px * c - py * s, y: t.y + px * s + py * c };
}

/** World point -> local point (top-left origin, unscaled). */
export function worldToLocal(t: Transform, w: number, h: number, wx: number, wy: number): Pt {
  const dx = wx - t.x;
  const dy = wy - t.y;
  const c = Math.cos(-t.rotation * RAD);
  const s = Math.sin(-t.rotation * RAD);
  const rx = dx * c - dy * s;
  const ry = dx * s + dy * c;
  const sx = t.scaleX === 0 ? 1e-6 : t.scaleX;
  const sy = t.scaleY === 0 ? 1e-6 : t.scaleY;
  return { x: rx / sx + w / 2, y: ry / sy + h / 2 };
}

/** Rotate a vector by degrees. */
export function rotateVec(x: number, y: number, deg: number): Pt {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return { x: x * c - y * s, y: x * s + y * c };
}

export function corners(t: Transform, w: number, h: number): Pt[] {
  return [
    localToWorld(t, w, h, 0, 0),
    localToWorld(t, w, h, w, 0),
    localToWorld(t, w, h, w, h),
    localToWorld(t, w, h, 0, h),
  ];
}

export function worldBounds(t: Transform, w: number, h: number) {
  const cs = corners(t, w, h);
  const xs = cs.map((p) => p.x);
  const ys = cs.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

/** Does a world point touch this object at this frame? `tolerance` is in world pixels. */
export function hitObject(obj: SceneObject, frame: number, wx: number, wy: number, tolerance = 4): boolean {
  const t = transformAt(obj, frame);
  if (obj.type === 'shape' && obj.shape === 'line' && obj.line) {
    const [x1, y1, x2, y2] = obj.line;
    const a = localToWorld(t, obj.width, obj.height, x1, y1);
    const b = localToWorld(t, obj.width, obj.height, x2, y2);
    const scale = Math.max(Math.abs(t.scaleX), Math.abs(t.scaleY));
    return distToSegment({ x: wx, y: wy }, a, b) <= (obj.strokeWidth * scale) / 2 + tolerance;
  }
  const p = worldToLocal(t, obj.width, obj.height, wx, wy);
  const sx = Math.abs(t.scaleX) || 1;
  const sy = Math.abs(t.scaleY) || 1;
  const tx = tolerance / sx;
  const ty = tolerance / sy;
  const inside = p.x >= -tx && p.y >= -ty && p.x <= obj.width + tx && p.y <= obj.height + ty;
  if (obj.type !== 'camera') return inside;
  // A camera covers the whole frame, so only its edge picks it.
  const ex = (tolerance * 2) / sx;
  const ey = (tolerance * 2) / sy;
  return inside && !(p.x > ex && p.y > ey && p.x < obj.width - ex && p.y < obj.height - ey);
}

/** Topmost selectable object under a world point: visible, unlocked layer; visible at frame. */
export function hitTest(scene: Scene, frame: number, wx: number, wy: number, tolerance = 4): SceneObject | undefined {
  for (let li = scene.layers.length - 1; li >= 0; li--) {
    const layer = scene.layers[li];
    if (!layer.visible || layer.locked) continue;
    for (let oi = layer.objects.length - 1; oi >= 0; oi--) {
      const o = layer.objects[oi];
      if (!isVisibleAt(o, frame)) continue;
      if (transformAt(o, frame).opacity < 0.02) continue;
      if (hitObject(o, frame, wx, wy, tolerance)) return o;
    }
  }
  return undefined;
}
