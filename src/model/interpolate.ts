import type { AnimProp, Easing, Keyframe, SceneObject, Scene, Transform, TransformKey } from './types';
import { ANIM_PROPS, PROP_FIELDS } from './types';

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

/** Does this key set the given property group? Keys without `props` set all of them. */
export function keyHas(k: Pick<Keyframe, 'props'>, p: AnimProp): boolean {
  return !k.props || k.props.includes(p);
}

export function keyProps(k: Pick<Keyframe, 'props'>): AnimProp[] {
  return k.props ? ANIM_PROPS.filter((p) => k.props!.includes(p)) : [...ANIM_PROPS];
}

/** The easing this key uses for one property group. */
export function keyEasing(k: Pick<Keyframe, 'easing' | 'eases'>, p: AnimProp): Easing {
  return k.eases?.[p] ?? k.easing;
}

export function propOfField(f: TransformKey): AnimProp {
  return f === 'x' || f === 'y' ? 'position' : f === 'scaleX' || f === 'scaleY' ? 'scale' : f === 'rotation' ? 'rotation' : 'opacity';
}

/** Does any key of the object set this property group? */
export function isAnimated(obj: Pick<SceneObject, 'keyframes'>, p: AnimProp): boolean {
  return obj.keyframes.some((k) => keyHas(k, p));
}

/**
 * The object's transform at a frame. Each property group (position, rotation,
 * scale, opacity) follows only the keys that set it: between two of them it is
 * interpolated with the easing of the earlier key; before the first and after
 * the last it holds. Groups with no keys use `obj.transform`.
 */
export function transformAt(obj: Pick<SceneObject, 'transform' | 'keyframes'>, frame: number): Transform {
  const out = pickTransform(obj.transform);
  const kfs = obj.keyframes;
  if (kfs.length === 0) return out;
  for (const p of ANIM_PROPS) {
    let a: Keyframe | undefined;
    let b: Keyframe | undefined;
    for (const k of kfs) {
      if (!keyHas(k, p)) continue;
      if (k.frame <= frame) a = k;
      else {
        b = k;
        break;
      }
    }
    const fields = PROP_FIELDS[p];
    if (!a && !b) continue;
    if (!a || !b) {
      const src = (a ?? b)!;
      for (const f of fields) out[f] = src[f];
      continue;
    }
    const t = ease(keyEasing(a, p), (frame - a.frame) / (b.frame - a.frame));
    for (const f of fields) out[f] = lerp(a[f], b[f], t);
  }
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
