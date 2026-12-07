import { uid } from '@/lib/id';
import type { Asset, ProjectDoc, SceneObject, Storyboard, StoryboardPanel } from './types';
import { CAMERA_LABELS, SHOT_LABELS, newImageObject, newLayer, newPanel, newProject } from './defaults';

export function newStoryboard(name: string, width: number, height: number): Storyboard {
  const now = Date.now();
  return { id: uid('sb'), name, width, height, panels: [newPanel(width, height)], createdAt: now, updatedAt: now };
}

export function totalSeconds(sb: Storyboard): number {
  return sb.panels.reduce((s, p) => s + p.duration, 0);
}

/** A panel whose Photo layer holds the given picture, fitted inside the frame. */
export function panelWithPhoto(asset: Asset, width: number, height: number): StoryboardPanel {
  const p = newPanel(width, height);
  if (asset.width && asset.height) {
    const scale = Math.min(width / asset.width, height / asset.height);
    p.scene.layers[0].objects.push(newImageObject(asset.id, asset.name, asset.width, asset.height, width / 2, height / 2, scale));
  }
  return p;
}

export function clonePanel(p: StoryboardPanel): StoryboardPanel {
  const copy = structuredClone(p);
  copy.id = uid('pn');
  for (const l of copy.scene.layers) {
    l.id = uid('ly');
    for (const o of l.objects) {
      o.id = uid('ob');
      o.keyframes = o.keyframes.map((k) => ({ ...k, id: uid('kf') }));
    }
  }
  return copy;
}

export function panelLabel(p: StoryboardPanel, i: number): string {
  const parts = [`P${i + 1}`, SHOT_LABELS[p.shot]];
  if (p.camera !== 'static') parts.push(CAMERA_LABELS[p.camera]);
  if (p.dialogue.trim()) parts.push(`“${p.dialogue.trim().slice(0, 40)}”`);
  return parts.join(' · ');
}

/**
 * Builds an animation project from a storyboard: each panel becomes a layer
 * visible for the panel's time, and a timeline marker carries its shot,
 * camera direction and dialogue.
 */
export function storyboardToProject(sb: Storyboard, fps = 24): ProjectDoc {
  const total = Math.max(1, Math.round(totalSeconds(sb) * fps));
  const p = newProject({ name: `${sb.name} · animatic`, width: sb.width, height: sb.height, fps, seconds: total / fps });
  p.layers = [];
  p.storyboardId = sb.id;
  p.durationFrames = total;
  p.background = sb.panels[0]?.scene.background ?? '#ffffff';
  let start = 0;
  sb.panels.forEach((panel, i) => {
    const n = Math.max(1, Math.round(panel.duration * fps));
    const layer = newLayer(`P${i + 1} · ${SHOT_LABELS[panel.shot]}`);
    for (const src of panel.scene.layers) {
      if (!src.visible) continue;
      for (const o of src.objects) {
        const copy = structuredClone(o) as SceneObject;
        copy.id = uid('ob');
        copy.keyframes = [];
        copy.inFrame = start;
        copy.outFrame = start + n - 1;
        layer.objects.push(copy);
      }
    }
    p.layers.push(layer);
    p.markers.push({ id: uid('mk'), frame: start, label: panelLabel(panel, i) });
    start += n;
  });
  if (!p.layers.length) p.layers.push(newLayer('Layer 1'));
  return p;
}
