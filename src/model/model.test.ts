import { describe, expect, it } from 'vitest';
import { ease, isAnimated, isVisibleAt, keyHas, keyProps, transformAt } from './interpolate';
import {
  addKeyframe,
  applyTransformEdit,
  clearKeyframes,
  duplicateObject,
  findObject,
  moveKeyframe,
  removeKeyframe,
  removeLayer,
  setFps,
  setKeyframeEasing,
  setObjectRange,
} from './ops';
import { newDrawing, newProject, newShape, newPanel, newImageObject } from './defaults';
import { normalizeDrawing } from './strokes';
import { localToWorld } from './geometry';
import { newStoryboard, storyboardToProject, totalSeconds } from './storyboard';
import { applyGeneratedFrames } from '@/ai/context';
import { addObject } from './ops';
import type { DrawingObject, ProjectDoc } from './types';

function sceneWithBox() {
  const p = newProject({ name: 'T', width: 1000, height: 500, fps: 24, seconds: 4 });
  const box = newShape('rect', 100, 250, 80, 80, '#f00', '#000');
  const layerId = p.layers[1].id;
  return { scene: addObject(p, layerId, box), id: box.id };
}

const obj = (s: ProjectDoc, id: string) => findObject(s, id)!.obj;

describe('easing', () => {
  it('starts at 0 and ends at 1 for every curve except hold', () => {
    for (const e of ['linear', 'easeIn', 'easeOut', 'easeInOut'] as const) {
      expect(ease(e, 0)).toBeCloseTo(0);
      expect(ease(e, 1)).toBeCloseTo(1);
    }
    expect(ease('hold', 0.99)).toBe(0);
  });
});

describe('keyframe interpolation', () => {
  it('auto-key: left at 0s, right at 3s animates in between', () => {
    let { scene, id } = sceneWithBox();
    // Move to the right at 3s (frame 72) with auto-key on, linear easing.
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true, 'linear');
    const o = obj(scene, id);
    expect(o.keyframes.map((k) => k.frame)).toEqual([0, 72]);
    expect(transformAt(o, 0).x).toBe(100);
    expect(transformAt(o, 36).x).toBeCloseTo(500);
    expect(transformAt(o, 72).x).toBe(900);
    // Holds after the last key and before the first.
    expect(transformAt(o, 90).x).toBe(900);
  });

  it('interpolates rotation, scale and opacity too', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { rotation: 90, scaleX: 3, opacity: 0 }, 10, true, 'linear');
    const t = transformAt(obj(scene, id), 5);
    expect(t.rotation).toBeCloseTo(45);
    expect(t.scaleX).toBeCloseTo(2);
    expect(t.opacity).toBeCloseTo(0.5);
  });

  it('auto-key off shifts the whole animation instead of keying', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true, 'linear');
    scene = applyTransformEdit(scene, id, { x: 520 }, 36, false); // was 500 at frame 36
    const o = obj(scene, id);
    expect(o.keyframes).toHaveLength(2);
    expect(transformAt(o, 0).x).toBeCloseTo(120);
    expect(transformAt(o, 72).x).toBeCloseTo(920);
  });

  it('auto-key off on a still object just moves it', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 300 }, 40, false);
    expect(obj(scene, id).keyframes).toHaveLength(0);
    expect(obj(scene, id).transform.x).toBe(300);
  });

  it('editing at an existing key updates it in place', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true);
    scene = applyTransformEdit(scene, id, { y: 10 }, 72, true);
    const o = obj(scene, id);
    expect(o.keyframes).toHaveLength(2);
    expect(o.keyframes[1]).toMatchObject({ frame: 72, x: 900, y: 10 });
  });

  it('moves, replaces and removes keyframes', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true);
    scene = addKeyframe(scene, id, 30);
    const k72 = obj(scene, id).keyframes.find((k) => k.frame === 72)!;
    // Moving onto frame 30 replaces the key that was there.
    scene = moveKeyframe(scene, id, k72.id, 30);
    expect(obj(scene, id).keyframes.map((k) => k.frame)).toEqual([0, 30]);
    expect(transformAt(obj(scene, id), 30).x).toBe(900);
    const [first, second] = obj(scene, id).keyframes;
    scene = removeKeyframe(scene, id, first.id);
    scene = removeKeyframe(scene, id, second.id);
    // Removing the last key keeps its pose.
    expect(obj(scene, id).keyframes).toHaveLength(0);
    expect(obj(scene, id).transform.x).toBe(900);
  });

  it('clearKeyframes keeps the pose at the playhead', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true, 'linear');
    scene = clearKeyframes(scene, id, 36);
    expect(obj(scene, id).keyframes).toHaveLength(0);
    expect(obj(scene, id).transform.x).toBeCloseTo(500);
  });

  it('changing fps keeps keys at the same time in seconds', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true);
    scene = setObjectRange(scene, id, 12, 84);
    scene = setFps(scene, 12);
    expect(scene.durationFrames).toBe(48);
    expect(obj(scene, id).keyframes.map((k) => k.frame)).toEqual([0, 36]);
    expect(obj(scene, id).inFrame).toBe(6);
    expect(obj(scene, id).outFrame).toBe(42);
  });

  it('respects visible ranges', () => {
    expect(isVisibleAt({ inFrame: 5, outFrame: 10 }, 4)).toBe(false);
    expect(isVisibleAt({ inFrame: 5, outFrame: 10 }, 10)).toBe(true);
    expect(isVisibleAt({}, 999)).toBe(true);
  });

  it('immutability: edits never change the previous scene (cheap undo)', () => {
    const { scene, id } = sceneWithBox();
    const before = JSON.stringify(scene);
    applyTransformEdit(scene, id, { x: 900 }, 72, true);
    duplicateObject(scene, id);
    removeLayer(scene, scene.layers[0].id);
    expect(JSON.stringify(scene)).toBe(before);
  });
});

describe('separate keys per property', () => {
  /** Box keyed linearly: x 100 -> 900 over frames 0..72, then rotated to 90 at frame 36. */
  function moveThenSpin() {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true, 'linear');
    scene = applyTransformEdit(scene, id, { rotation: 90 }, 36, true, 'linear');
    return { scene, id };
  }
  const rotKey = (s: ProjectDoc, id: string, frame: number) => obj(s, id).keyframes.find((k) => k.frame === frame && keyHas(k, 'rotation'))!;

  it('auto-key keys only the property that changed', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true, 'linear');
    expect(obj(scene, id).keyframes.map((k) => k.props)).toEqual([['position'], ['position']]);
    expect(isAnimated(obj(scene, id), 'rotation')).toBe(false);
  });

  it('rotation keeps its own timing while position keeps going', () => {
    const { scene, id } = moveThenSpin();
    const o = obj(scene, id);
    expect(o.keyframes.map((k) => [k.frame, keyProps(k)])).toEqual([
      [0, ['position', 'rotation']],
      [36, ['rotation']],
      [72, ['position']],
    ]);
    // The rotation key at 36 does not stop the slide: x is still halfway there.
    expect(transformAt(o, 36).x).toBeCloseTo(500);
    expect(transformAt(o, 18).rotation).toBeCloseTo(45);
    expect(transformAt(o, 60).rotation).toBe(90);
  });

  it('dragging one property moves only that property', () => {
    let { scene, id } = moveThenSpin();
    const k0 = rotKey(scene, id, 0);
    scene = moveKeyframe(scene, id, k0.id, 12, 'rotation', 'kf_new');
    const o = obj(scene, id);
    expect(o.keyframes.map((k) => [k.frame, keyProps(k)])).toEqual([
      [0, ['position']],
      [12, ['rotation']],
      [36, ['rotation']],
      [72, ['position']],
    ]);
    expect(o.keyframes[1].id).toBe('kf_new');
    // The spin now starts at 12 and ends at 36; the slide is unchanged.
    expect(transformAt(o, 12).rotation).toBe(0);
    expect(transformAt(o, 24).rotation).toBeCloseTo(45);
    expect(transformAt(o, 36).x).toBeCloseTo(500);
  });

  it('dropping a property on another key merges into it', () => {
    let { scene, id } = moveThenSpin();
    scene = moveKeyframe(scene, id, rotKey(scene, id, 36).id, 72, 'rotation');
    const o = obj(scene, id);
    expect(o.keyframes.map((k) => [k.frame, keyProps(k)])).toEqual([
      [0, ['position', 'rotation']],
      [72, ['position', 'rotation']],
    ]);
    expect(transformAt(o, 36).rotation).toBeCloseTo(45);
  });

  it('easing can differ per property on the same key', () => {
    let { scene, id } = moveThenSpin();
    const k0 = obj(scene, id).keyframes[0];
    scene = setKeyframeEasing(scene, id, k0.id, 'hold', 'rotation');
    const o = obj(scene, id);
    expect(o.keyframes[0].eases).toEqual({ rotation: 'hold' });
    expect(transformAt(o, 18).rotation).toBe(0); // held
    expect(transformAt(o, 18).x).toBeCloseTo(300); // still linear
    // Setting the whole key's easing clears the override.
    scene = setKeyframeEasing(scene, id, k0.id, 'linear');
    expect(obj(scene, id).keyframes[0].eases).toBeUndefined();
  });

  it('removing a property key keeps the rest; the last one keeps its value', () => {
    let { scene, id } = moveThenSpin();
    scene = removeKeyframe(scene, id, rotKey(scene, id, 0).id, 'rotation');
    expect(keyProps(obj(scene, id).keyframes[0])).toEqual(['position']);
    scene = removeKeyframe(scene, id, rotKey(scene, id, 36).id, 'rotation');
    const o = obj(scene, id);
    expect(o.keyframes.map((k) => k.frame)).toEqual([0, 72]);
    expect(isAnimated(o, 'rotation')).toBe(false);
    expect(transformAt(o, 10).rotation).toBe(90);
    expect(transformAt(o, 36).x).toBeCloseTo(500);
  });

  it('clearing one property keeps the pose at the playhead and the other keys', () => {
    let { scene, id } = moveThenSpin();
    scene = clearKeyframes(scene, id, 18, 'rotation');
    const o = obj(scene, id);
    expect(isAnimated(o, 'rotation')).toBe(false);
    expect(o.transform.rotation).toBeCloseTo(45);
    expect(transformAt(o, 72).x).toBe(900);
  });

  it('adding a property to an existing key fills in its current value', () => {
    let { scene, id } = moveThenSpin();
    scene = addKeyframe(scene, id, 72, 'linear', ['scale']);
    expect(keyProps(obj(scene, id).keyframes[2])).toEqual(['position', 'scale']);
    scene = addKeyframe(scene, id, 72);
    expect(obj(scene, id).keyframes[2].props).toBeUndefined();
    expect(obj(scene, id).keyframes[2].rotation).toBe(90);
  });

  it('keys saved before this change still animate every property', () => {
    const { scene, id } = sceneWithBox();
    const o = { ...obj(scene, id) };
    o.keyframes = [
      { id: 'a', frame: 0, easing: 'linear', ...o.transform },
      { id: 'b', frame: 10, easing: 'linear', ...o.transform, x: 200, rotation: 40, opacity: 0 },
    ];
    const t = transformAt(o, 5);
    expect([t.x, t.rotation, t.opacity]).toEqual([150, 20, 0.5]);
  });

  it('changing fps merges property keys that land on one frame', () => {
    let { scene, id } = sceneWithBox();
    scene = applyTransformEdit(scene, id, { x: 900 }, 72, true, 'linear');
    scene = applyTransformEdit(scene, id, { rotation: 90 }, 73, true, 'linear');
    scene = setFps(scene, 12); // 72 -> 36, 73 -> 37
    scene = setFps(scene, 6); // 36 -> 18, 37 -> 19 (rounds 18.5 up)
    scene = setFps(scene, 1); // both land on 3
    const o = obj(scene, id);
    expect(o.keyframes.map((k) => [k.frame, keyProps(k)])).toEqual([
      [0, ['position', 'rotation']],
      [3, ['position', 'rotation']],
    ]);
    expect(transformAt(o, 3)).toMatchObject({ x: 900, rotation: 90 });
  });
});

describe('drawings', () => {
  it('normalizing a drawing keeps the ink in the same place on screen', () => {
    const d: DrawingObject = {
      ...newDrawing(1000, 500),
      strokes: [{ id: 's', tool: 'pencil', color: '#000', size: 4, points: [200, 100, 0.5, 300, 180, 0.5] }],
    };
    d.transform = { ...d.transform, rotation: 30, scaleX: 1.5, scaleY: 0.5 };
    d.keyframes = [{ id: 'k', frame: 10, easing: 'linear', ...d.transform, x: 700, rotation: -20 }];
    const n = normalizeDrawing(d);
    expect(n.width).toBeLessThan(d.width);
    const before = localToWorld(d.transform, d.width, d.height, 300, 180);
    const after = localToWorld(n.transform, n.width, n.height, n.strokes[0].points[3], n.strokes[0].points[4]);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    const kb = localToWorld(d.keyframes[0], d.width, d.height, 200, 100);
    const ka = localToWorld(n.keyframes[0], n.width, n.height, n.strokes[0].points[0], n.strokes[0].points[1]);
    expect(ka.x).toBeCloseTo(kb.x, 6);
    expect(ka.y).toBeCloseTo(kb.y, 6);
  });
});

describe('storyboards', () => {
  it('turns panels into timed layers with markers', () => {
    const sb = newStoryboard('Intro', 1920, 1080);
    const a = newPanel(1920, 1080);
    a.duration = 2;
    a.dialogue = 'Hi!';
    a.scene = addObject(a.scene, a.scene.layers[1].id, newShape('ellipse', 500, 500, 100, 100, '#0f0', '#000'));
    const b = newPanel(1920, 1080);
    b.duration = 1.5;
    b.scene = addObject(b.scene, b.scene.layers[1].id, newShape('rect', 900, 500, 100, 100, '#00f', '#000'));
    sb.panels = [a, b];
    expect(totalSeconds(sb)).toBe(3.5);
    const p = storyboardToProject(sb, 24);
    expect(p.durationFrames).toBe(84);
    expect(p.layers).toHaveLength(2);
    expect(p.markers.map((m) => m.frame)).toEqual([0, 48]);
    const [o1] = p.layers[0].objects;
    const [o2] = p.layers[1].objects;
    expect([o1.inFrame, o1.outFrame]).toEqual([0, 47]);
    expect([o2.inFrame, o2.outFrame]).toEqual([48, 83]);
    expect(p.storyboardId).toBe(sb.id);
  });
});

describe('AI results', () => {
  it('land on a new layer, one image per frame, leaving existing work alone', () => {
    const { scene } = sceneWithBox();
    const layersBefore = scene.layers.length;
    const doc = applyGeneratedFrames(
      scene,
      { label: 'In-betweens', frames: [{ frame: 3, image: new Blob() }, { frame: 4, image: new Blob() }] },
      ['as_a', 'as_b'],
    );
    expect(doc.layers).toHaveLength(layersBefore + 1);
    const ai = doc.layers.find((l) => l.name === 'AI · In-betweens')!;
    expect(ai.objects.map((o) => [o.inFrame, o.outFrame])).toEqual([
      [3, 3],
      [4, 4],
    ]);
    expect(doc.layers.filter((l) => l !== ai)).toEqual(scene.layers);
  });

  it('image objects keep their asset id', () => {
    expect(newImageObject('as_x', 'x', 10, 10, 5, 5).assetId).toBe('as_x');
  });
});

describe('sound and camera', () => {
  it('places, edits and removes sound clips; fps changes keep them in time', async () => {
    const { addAudioClip, updateAudioClip, removeAudioClip } = await import('./ops');
    let s = newProject({ name: 'S', width: 100, height: 100, fps: 24, seconds: 4 });
    s = addAudioClip(s, { id: 'au_1', assetId: 'as_1', name: 'Beat', startFrame: 12, offset: 0, duration: 3, volume: 1 });
    s = updateAudioClip(s, 'au_1', { startFrame: -5.4, volume: 1.7 });
    expect(s.audio![0]).toMatchObject({ startFrame: 0, volume: 1 });
    s = updateAudioClip(s, 'au_1', { startFrame: 24 });
    expect(setFps(s, 48).audio![0].startFrame).toBe(48);
    expect(removeAudioClip(s, 'au_1').audio).toEqual([]);
  });

  it('adds one camera on its own top layer, and finds it again', async () => {
    const { addCamera, findCamera } = await import('./ops');
    const p = newProject({ name: 'C', width: 1080, height: 1920, fps: 30, seconds: 2 });
    const a = addCamera(p);
    const found = findCamera(a.scene)!;
    expect(found.obj).toMatchObject({ id: a.id, type: 'camera', width: 1080, height: 1920 });
    expect(found.layerIndex).toBe(a.scene.layers.length - 1);
    expect(addCamera(a.scene).id).toBe(a.id);
    expect(addCamera(a.scene).scene).toBe(a.scene);
  });
});
