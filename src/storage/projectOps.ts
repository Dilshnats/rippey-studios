// Changes to stored projects made from outside the Studio (library pages, storyboards).
import { getProject, saveProject, listProjects } from './repo';
import type { Asset, ProjectDoc, Scene } from '@/model/types';
import { fitScale, newImageObject } from '@/model/defaults';
import { addLayer, addObject } from '@/model/ops';

export async function addImageAssetToProject(projectId: string, asset: Asset, characterId?: string): Promise<ProjectDoc | undefined> {
  const doc = await getProject(projectId);
  if (!doc || asset.kind !== 'image' || !asset.width || !asset.height) return undefined;
  let scene: ProjectDoc = doc;
  let layer = [...scene.layers].reverse().find((l) => l.visible && !l.locked);
  if (!layer) {
    const r = addLayer(scene);
    scene = r.scene;
    layer = scene.layers.find((l) => l.id === r.id)!;
  }
  const obj = newImageObject(asset.id, asset.name, asset.width, asset.height, scene.width / 2, scene.height / 2, fitScale(asset.width, asset.height, scene.width, scene.height, 0.7));
  if (characterId) obj.characterId = characterId;
  scene = addObject(scene, layer.id, obj);
  if (characterId && !scene.characterIds.includes(characterId)) scene = { ...scene, characterIds: [...scene.characterIds, characterId] };
  const next = { ...scene, updatedAt: Date.now() };
  await saveProject(next);
  return next;
}

function sceneUsesAsset(s: Scene, assetId: string): boolean {
  return s.layers.some((l) => l.objects.some((o) => o.type === 'image' && o.assetId === assetId)) || !!s.audio?.some((c) => c.assetId === assetId);
}

/** Names of projects that place this asset on their canvas. */
export async function projectsUsingAsset(assetId: string): Promise<string[]> {
  const metas = await listProjects();
  const names: string[] = [];
  for (const m of metas) {
    const d = await getProject(m.id);
    if (d && sceneUsesAsset(d, assetId)) names.push(d.name);
  }
  return names;
}
