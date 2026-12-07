import type { Character, ProjectDoc } from '@/model/types';
import { addLayer, addObject, allObjects } from '@/model/ops';
import { newImageObject } from '@/model/defaults';
import type { AiCapability, CharacterBrief, GenerationRequest, GenerationResult, GenerationScope } from './types';

export function characterBrief(c: Character): CharacterBrief {
  const refs = [c.coverAssetId, c.views.front, c.views.side, c.views.back, ...c.references.map((r) => r.assetId)].filter(Boolean) as string[];
  return {
    id: c.id,
    name: c.name,
    description: c.description,
    rules: c.rules.map((r) => r.text),
    palette: c.palette.map((p) => ({ name: p.name, hex: p.hex })),
    referenceAssetIds: [...new Set(refs)],
  };
}

/** Plain-text block for prompts (also used by the "Copy AI rules" button). */
export function characterPromptText(c: Character): string {
  const lines = [`Character: ${c.name}`];
  if (c.description) lines.push(c.description);
  if (c.rules.length) {
    lines.push('Permanent design rules (never break):');
    for (const r of c.rules) lines.push(`- ${r.text}`);
  }
  if (c.palette.length) lines.push(`Colors: ${c.palette.map((p) => `${p.name} ${p.hex}`).join(', ')}`);
  return lines.join('\n');
}

export function buildRequest(opts: {
  capability: AiCapability;
  prompt: string;
  project: ProjectDoc;
  scope: GenerationScope;
  characters: Character[];
  knowledge?: string[];
  baseVersionId?: string;
}): GenerationRequest {
  const { project, scope } = opts;
  const targeted = allObjects(project).filter((o) => !scope.objectIds.length || scope.objectIds.includes(o.id));
  const charIds = new Set([...project.characterIds, ...targeted.map((o) => o.characterId).filter(Boolean)]);
  return {
    capability: opts.capability,
    prompt: opts.prompt,
    scope,
    preserveOriginal: true,
    baseVersionId: opts.baseVersionId,
    context: {
      canvas: { width: project.width, height: project.height, fps: project.fps },
      keyframes: targeted
        .filter((o) => o.keyframes.length)
        .map((o) => ({
          objectId: o.id,
          name: o.name,
          keys: o.keyframes,
        })),
      characters: opts.characters.filter((c) => charIds.has(c.id)).map(characterBrief),
      knowledge: opts.knowledge ?? [],
    },
  };
}

/**
 * Places generated frames on a NEW layer, each visible only on its own frame.
 * Existing layers are untouched, so a targeted fix never regenerates or
 * overwrites the rest of the animation. `assetIds` are the stored images, in the
 * same order as result.frames.
 */
export function applyGeneratedFrames(project: ProjectDoc, result: GenerationResult, assetIds: string[]): ProjectDoc {
  const r = addLayer(project, `AI · ${result.label}`);
  let doc = r.scene;
  result.frames.forEach((g, i) => {
    const w = g.width ?? project.width;
    const h = g.height ?? project.height;
    const obj = newImageObject(assetIds[i], `${result.label} f${g.frame}`, w, h, g.x ?? project.width / 2, g.y ?? project.height / 2);
    obj.inFrame = g.frame;
    obj.outFrame = g.frame;
    doc = addObject(doc, r.id, obj);
  });
  return doc;
}
