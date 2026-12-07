import type { Easing, Keyframe, SceneObject, Scene, Transform } from './types';
import { TRANSFORM_KEYS } from './types';

/** Maps linear progress t (0..1) through an easing curve. */
export function ease(e: Easing, t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  switch (e) {
    case 'linear':
      return x;
    case 'easeIn':
      return x * x * x;
    case 'easeOut':
      return 1 - (1 - x) ** 3;
    case 'easeInOut':
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
    case 'hold':
      return 0;
  }
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function pickTransform(t: Transform): Transform {
  return { x: t.x, y: t.y, rotation: t.rotation, scaleX: t.scaleX, scaleY: t.scaleY, opacity: t.opacity };
}

/**
 * The object's transform at a frame. Between two keyframes every property is
 * interpolated with the easing of the earlier keyframe; before the first and
 * after the last keyframe the values hold.
 */
export function transformAt(obj: Pick<SceneObject, 'transform' | 'keyframes'>, frame: number): Transform {
  const kfs = obj.keyframes;
  if (kfs.length === 0) return pickTransform(obj.transform);
  if (frame <= kfs[0].frame) return pickTransform(kfs[0]);
  const last = kfs[kfs.length - 1];
  if (frame >= last.frame) return pickTransform(last);
  // Binary search for the segment [a, b) containing frame.
  let lo = 0;
  let hi = kfs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].frame <= frame) lo = mid;
    else hi = mid;
  }
  const a = kfs[lo];
  const b = kfs[hi];
  const t = ease(a.easing, (frame - a.frame) / (b.frame - a.frame));
  const out = {} as Transform;
  for (const k of TRANSFORM_KEYS) out[k] = lerp(a[k], b[k], t);
  return out;
}

export function isVisibleAt(obj: Pick<SceneObject, 'inFrame' | 'outFrame'>, frame: number): boolean {
  if (obj.inFrame !== undefined && frame < obj.inFrame) return false;
  if (obj.outFrame !== undefined && frame > obj.outFrame) return false;
  return true;
}

export function keyframeAt(obj: Pick<SceneObject, 'keyframes'>, frame: number): Keyframe | undefined {
  return obj.keyframes.find((k) => k.frame === frame);
}

/** All distinct keyframe frames in the scene (or for one object), sorted. */
export function keyframeFrames(scene: Scene, objectId?: string): number[] {
  const set = new Set<number>();
  for (const layer of scene.layers)
    for (const o of layer.objects) {
      if (objectId && o.id !== objectId) continue;
      for (const k of o.keyframes) set.add(k.frame);
    }
  return [...set].sort((a, b) => a - b);
}

export function nextKeyframeFrame(scene: Scene, frame: number, objectId?: string): number | undefined {
  return keyframeFrames(scene, objectId).find((f) => f > frame);
}

export function prevKeyframeFrame(scene: Scene, frame: number, objectId?: string): number | undefined {
  const frames = keyframeFrames(scene, objectId);
  for (let i = frames.length - 1; i >= 0; i--) if (frames[i] < frame) return frames[i];
  return undefined;
}
