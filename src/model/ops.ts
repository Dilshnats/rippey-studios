// Pure scene operations. Each returns a new Scene (immer keeps unchanged parts shared),
// which keeps undo/redo cheap and makes everything here easy to unit test.
import { produce, type Draft } from 'immer';
import { uid, clamp } from '@/lib/id';
import type { Easing, Keyframe, Layer, Scene, SceneObject, Transform, TransformKey } from './types';
import { TRANSFORM_KEYS } from './types';
import { pickTransform, transformAt } from './interpolate';
import { newLayer } from './defaults';
import { normalizeDrawing } from './strokes';

export interface Found<L = Layer, O = SceneObject> {
  layer: L;
  obj: O;
  layerIndex: number;
  objectIndex: number;
}

export function findObject<S extends Scene>(scene: S, id: string): Found | undefined {
  for (let li = 0; li < scene.layers.length; li++) {
    const layer = scene.layers[li];
    const oi = layer.objects.findIndex((o) => o.id === id);
    if (oi >= 0) return { layer, obj: layer.objects[oi], layerIndex: li, objectIndex: oi };
  }
  return undefined;
}

function findDraft(d: Draft<Scene>, id: string): Found<Draft<Layer>, Draft<SceneObject>> | undefined {
  for (let li = 0; li < d.layers.length; li++) {
    const layer = d.layers[li];
    const oi = layer.objects.findIndex((o) => o.id === id);
    if (oi >= 0) return { layer, obj: layer.objects[oi], layerIndex: li, objectIndex: oi };
  }
  return undefined;
}

function sortKeys(o: Draft<SceneObject>) {
  o.keyframes.sort((a, b) => a.frame - b.frame);
}

function makeKey(frame: number, t: Transform, easing: Easing): Keyframe {
  return { id: uid('kf'), frame, easing, ...pickTransform(t) };
}

const EPS = 1e-6;

/** immer produce that keeps the caller's concrete scene type (e.g. ProjectDoc). */
function edit<S extends Scene>(scene: S, fn: (d: Draft<Scene>) => void): S {
  return produce(scene as Scene, fn) as S;
}

/**
 * Applies a transform change made at `frame`.
 * - Auto-key ON: the change is recorded as a keyframe at this frame. If the
 *   object had no keyframes yet, its old pose is keyed at its first frame, so
 *   "place on the left at 0s, drag to the right at 3s" animates between them.
 * - Auto-key OFF: the change shifts the whole animation (every keyframe), which
 *   is handy for small adjustments without re-keying.
 */
export function applyTransformEdit<S extends Scene>(
  scene: S,
  objectId: string,
  patch: Partial<Transform>,
  frame: number,
  autoKey: boolean,
  easing: Easing = 'easeInOut',
): S {
  const found = findObject(scene, objectId);
  if (!found) return scene;
  const current = transformAt(found.obj, frame);
  const keys = (Object.keys(patch) as TransformKey[]).filter((k) => TRANSFORM_KEYS.includes(k));
  const next: Transform = { ...current };
  for (const k of keys) next[k] = k === 'opacity' ? clamp(patch[k] as number, 0, 1) : (patch[k] as number);
  if (keys.every((k) => Math.abs(next[k] - current[k]) < EPS)) return scene;

  return edit(scene, (d) => {
    const o = findDraft(d, objectId)!.obj;
    if (o.keyframes.length === 0) {
      const start = o.inFrame ?? 0;
      if (!autoKey || frame === start) {
        o.transform = next;
        return;
      }
      o.keyframes = [makeKey(start, current, easing), makeKey(frame, next, easing)];
      sortKeys(o);
      return;
    }
    if (autoKey) {
      const k = o.keyframes.find((kf) => kf.frame === frame);
      if (k) Object.assign(k, pickTransform(next));
      else {
        o.keyframes.push(makeKey(frame, next, easing));
        sortKeys(o);
      }
      return;
    }
    const shiftAll = (t: Draft<Transform>) => {
      for (const k of keys) {
        if (k === 'scaleX' || k === 'scaleY') {
          t[k] = Math.abs(current[k]) > EPS ? t[k] * (next[k] / current[k]) : next[k];
        } else if (k === 'opacity') {
          t.opacity = clamp(t.opacity + (next.opacity - current.opacity), 0, 1);
        } else {
          t[k] += next[k] - current[k];
        }
      }
    };
    o.keyframes.forEach(shiftAll);
    shiftAll(o.transform);
  });
}

export function addKeyframe<S extends Scene>(scene: S, objectId: string, frame: number, easing: Easing = 'easeInOut'): S {
  const found = findObject(scene, objectId);
  if (!found || found.obj.keyframes.some((k) => k.frame === frame)) return scene;
  const t = transformAt(found.obj, frame);
  return edit(scene, (d) => {
    const o = findDraft(d, objectId)!.obj;
    o.keyframes.push(makeKey(frame, t, easing));
    sortKeys(o);
  });
}

export function removeKeyframe<S extends Scene>(scene: S, objectId: string, keyId: string): S {
  return edit(scene, (d) => {
    const f = findDraft(d, objectId);
    if (!f) return;
    const o = f.obj;
    const k = o.keyframes.find((kf) => kf.id === keyId);
    if (!k) return;
    if (o.keyframes.length === 1) o.transform = pickTransform(k);
    o.keyframes = o.keyframes.filter((kf) => kf.id !== keyId);
  });
}

export function moveKeyframe<S extends Scene>(scene: S, objectId: string, keyId: string, toFrame: number): S {
  const target = Math.max(0, Math.round(toFrame));
  return edit(scene, (d) => {
    const f = findDraft(d, objectId);
    if (!f) return;
    const o = f.obj;
    const k = o.keyframes.find((kf) => kf.id === keyId);
    if (!k || k.frame === target) return;
    o.keyframes = o.keyframes.filter((kf) => kf.id === keyId || kf.frame !== target);
    const moved = o.keyframes.find((kf) => kf.id === keyId)!;
    moved.frame = target;
    sortKeys(o);
  });
}

export function setKeyframeEasing<S extends Scene>(scene: S, objectId: string, keyId: string, easing: Easing): S {
  return edit(scene, (d) => {
    const k = findDraft(d, objectId)?.obj.keyframes.find((kf) => kf.id === keyId);
    if (k) k.easing = easing;
  });
}

/** Clear all keyframes, keeping the pose at `frame`. */
export function clearKeyframes<S extends Scene>(scene: S, objectId: string, frame: number): S {
  const found = findObject(scene, objectId);
  if (!found || found.obj.keyframes.length === 0) return scene;
  const t = transformAt(found.obj, frame);
  return edit(scene, (d) => {
    const o = findDraft(d, objectId)!.obj;
    o.transform = t;
    o.keyframes = [];
  });
}

// ---------- objects ----------

export function addObject<S extends Scene>(scene: S, layerId: string, obj: SceneObject): S {
  return edit(scene, (d) => {
    const layer = d.layers.find((l) => l.id === layerId) ?? d.layers[d.layers.length - 1];
    layer.objects.push(obj as Draft<SceneObject>);
  });
}

/** Replace any non-transform fields of an object (name, colours, strokes, in/out...). */
export function updateObject<S extends Scene>(scene: S, objectId: string, patch: Partial<SceneObject>): S {
  return edit(scene, (d) => {
    const f = findDraft(d, objectId);
    if (f) Object.assign(f.obj, patch);
  });
}

export function replaceObject<S extends Scene>(scene: S, obj: SceneObject): S {
  return edit(scene, (d) => {
    const f = findDraft(d, obj.id);
    if (f) f.layer.objects[f.objectIndex] = obj as Draft<SceneObject>;
  });
}

export function removeObject<S extends Scene>(scene: S, objectId: string): S {
  return edit(scene, (d) => {
    const f = findDraft(d, objectId);
    if (f) f.layer.objects.splice(f.objectIndex, 1);
  });
}

export function cloneObject(o: SceneObject, offset = 24): SceneObject {
  const copy = structuredClone(o) as SceneObject;
  copy.id = uid('ob');
  copy.name = `${o.name} copy`;
  copy.transform = { ...copy.transform, x: copy.transform.x + offset, y: copy.transform.y + offset };
  copy.keyframes = copy.keyframes.map((k) => ({ ...k, id: uid('kf'), x: k.x + offset, y: k.y + offset }));
  if (copy.type === 'drawing') copy.strokes = copy.strokes.map((s) => ({ ...s, id: uid('st') }));
  return copy;
}

export function duplicateObject<S extends Scene>(scene: S, objectId: string): { scene: S; id?: string } {
  const f = findObject(scene, objectId);
  if (!f) return { scene };
  const copy = cloneObject(f.obj);
  const next = edit(scene, (d) => {
    d.layers[f.layerIndex].objects.splice(f.objectIndex + 1, 0, copy as Draft<SceneObject>);
  });
  return { scene: next, id: copy.id };
}

export type OrderMove = 'up' | 'down' | 'top' | 'bottom';

export function reorderObject<S extends Scene>(scene: S, objectId: string, move: OrderMove): S {
  return edit(scene, (d) => {
    const f = findDraft(d, objectId);
    if (!f) return;
    const arr = f.layer.objects;
    const [o] = arr.splice(f.objectIndex, 1);
    const i = f.objectIndex;
    const to = move === 'up' ? Math.min(arr.length, i + 1) : move === 'down' ? Math.max(0, i - 1) : move === 'top' ? arr.length : 0;
    arr.splice(to, 0, o);
  });
}

export function moveObjectToLayer<S extends Scene>(scene: S, objectId: string, layerId: string): S {
  return edit(scene, (d) => {
    const f = findDraft(d, objectId);
    const target = d.layers.find((l) => l.id === layerId);
    if (!f || !target || f.layer.id === layerId) return;
    const [o] = f.layer.objects.splice(f.objectIndex, 1);
    target.objects.push(o);
  });
}

/** Sets the visible frame range; undefined clears that end. */
export function setObjectRange<S extends Scene>(scene: S, objectId: string, inFrame?: number, outFrame?: number): S {
  return edit(scene, (d) => {
    const o = findDraft(d, objectId)?.obj;
    if (!o) return;
    let a = inFrame === undefined ? undefined : Math.max(0, Math.round(inFrame));
    let b = outFrame === undefined ? undefined : Math.max(0, Math.round(outFrame));
    if (a !== undefined && b !== undefined && b < a) [a, b] = [b, a];
    if (a === 0) a = undefined;
    if (b !== undefined && b >= d.durationFrames - 1) b = undefined;
    o.inFrame = a;
    o.outFrame = b;
  });
}

/** Slide an object's keyframes and visible range in time. */
export function shiftObjectTime<S extends Scene>(scene: S, objectId: string, delta: number): S {
  const dt = Math.round(delta);
  if (!dt) return scene;
  return edit(scene, (d) => {
    const o = findDraft(d, objectId)?.obj;
    if (!o) return;
    const minFrame = Math.min(o.inFrame ?? 0, ...o.keyframes.map((k) => k.frame));
    const step = Math.max(dt, -minFrame);
    o.keyframes.forEach((k) => (k.frame += step));
    if (o.inFrame !== undefined || step > 0) o.inFrame = (o.inFrame ?? 0) + step || undefined;
    if (o.outFrame !== undefined) o.outFrame += step;
  });
}

export function finishDrawing<S extends Scene>(scene: S, objectId: string): S {
  const f = findObject(scene, objectId);
  if (!f || f.obj.type !== 'drawing') return scene;
  const n = normalizeDrawing(f.obj);
  return n === f.obj ? scene : replaceObject(scene, n);
}

// ---------- layers ----------

export function addLayer<S extends Scene>(scene: S, name?: string, aboveLayerId?: string): { scene: S; id: string } {
  const layer = newLayer(name ?? `Layer ${scene.layers.length + 1}`);
  const next = edit(scene, (d) => {
    const i = aboveLayerId ? d.layers.findIndex((l) => l.id === aboveLayerId) : -1;
    if (i >= 0) d.layers.splice(i + 1, 0, layer);
    else d.layers.push(layer);
  });
  return { scene: next, id: layer.id };
}

export function updateLayer<S extends Scene>(scene: S, layerId: string, patch: Partial<Pick<Layer, 'name' | 'visible' | 'locked'>>): S {
  return edit(scene, (d) => {
    const l = d.layers.find((x) => x.id === layerId);
    if (l) Object.assign(l, patch);
  });
}

export function removeLayer<S extends Scene>(scene: S, layerId: string): S {
  if (scene.layers.length <= 1) return scene;
  return edit(scene, (d) => {
    d.layers = d.layers.filter((l) => l.id !== layerId);
  });
}

/** 'up' = toward the top of the stack (drawn later). */
export function moveLayer<S extends Scene>(scene: S, layerId: string, dir: 'up' | 'down'): S {
  return edit(scene, (d) => {
    const i = d.layers.findIndex((l) => l.id === layerId);
    const j = dir === 'up' ? i + 1 : i - 1;
    if (i < 0 || j < 0 || j >= d.layers.length) return;
    const [l] = d.layers.splice(i, 1);
    d.layers.splice(j, 0, l);
  });
}

// ---------- timing ----------

export function setDuration<S extends Scene>(scene: S, frames: number): S {
  const n = Math.max(1, Math.round(frames));
  if (n === scene.durationFrames) return scene;
  return edit(scene, (d) => {
    d.durationFrames = n;
  });
}

/** Change frame rate, keeping every keyframe and range at the same time in seconds. */
export function setFps<S extends Scene>(scene: S, fps: number): S {
  if (fps === scene.fps || fps <= 0) return scene;
  const r = fps / scene.fps;
  const f = (x: number) => Math.round(x * r);
  return edit(scene, (d) => {
    d.durationFrames = Math.max(1, f(d.durationFrames));
    d.fps = fps;
    d.markers.forEach((m) => (m.frame = f(m.frame)));
    for (const l of d.layers)
      for (const o of l.objects) {
        o.keyframes.forEach((k) => (k.frame = f(k.frame)));
        // Two keys can land on one frame after rounding; keep the later one.
        const seen = new Map<number, Draft<Keyframe>>();
        o.keyframes.forEach((k) => seen.set(k.frame, k));
        o.keyframes = [...seen.values()].sort((a, b) => a.frame - b.frame);
        if (o.inFrame !== undefined) o.inFrame = f(o.inFrame);
        if (o.outFrame !== undefined) o.outFrame = f(o.outFrame);
      }
  });
}

export function addMarker<S extends Scene>(scene: S, frame: number, label: string): S {
  return edit(scene, (d) => {
    d.markers.push({ id: uid('mk'), frame, label });
    d.markers.sort((a, b) => a.frame - b.frame);
  });
}

export function removeMarker<S extends Scene>(scene: S, id: string): S {
  return edit(scene, (d) => {
    d.markers = d.markers.filter((m) => m.id !== id);
  });
}

export function allObjects<S extends Scene>(scene: S): SceneObject[] {
  return scene.layers.flatMap((l) => l.objects);
}

export function layerOf<S extends Scene>(scene: S, objectId: string): Layer | undefined {
  return findObject(scene, objectId)?.layer;
}
