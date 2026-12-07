import type { StoreApi } from 'zustand';
import type { EditorState } from '@/state/editor';
import { addAsset, get } from '@/storage/repo';
import { cleanPaperSketch } from '@/lib/media';
import { fitScale, newImageObject } from '@/model/defaults';
import { addLayer, addObject, duplicateObject, findObject, removeObject } from '@/model/ops';
import type { Asset, Character, Scene } from '@/model/types';
import { toast } from '@/components/ui/overlays';

type Api = StoreApi<EditorState>;

/** The active layer if it can take new objects, else a new layer on top. */
function writableLayer(api: Api): { scene: Scene; layerId: string } {
  const s = api.getState();
  const layer = s.scene.layers.find((l) => l.id === s.activeLayerId);
  if (layer && layer.visible && !layer.locked) return { scene: s.scene, layerId: layer.id };
  const r = addLayer(s.scene);
  return { scene: r.scene, layerId: r.id };
}

export function addAssetToScene(api: Api, asset: Asset, opts: { characterId?: string; name?: string } = {}): boolean {
  if (asset.kind !== 'image' || !asset.width || !asset.height) {
    toast('Only images can be placed on the canvas for now', 'info');
    return false;
  }
  const s = api.getState();
  const { scene, layerId } = writableLayer(api);
  const scale = fitScale(asset.width, asset.height, scene.width, scene.height, 0.7);
  const obj = newImageObject(asset.id, opts.name ?? asset.name, asset.width, asset.height, scene.width / 2, scene.height / 2, scale);
  if (opts.characterId) obj.characterId = opts.characterId;
  s.apply(() => addObject(scene, layerId, obj));
  api.setState({ selectedId: obj.id, activeLayerId: layerId, tool: 'select' });
  return true;
}

export async function importImageFiles(api: Api, files: File[], opts: { clean?: boolean } = {}) {
  let added = 0;
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue;
    try {
      const blob = opts.clean ? await cleanPaperSketch(file) : file;
      const name = file.name.replace(/\.[^.]+$/, '') + (opts.clean ? ' (clean)' : '');
      const asset = await addAsset(blob, `${name}.png`, { category: 'images', tags: opts.clean ? ['sketch'] : [] });
      if (addAssetToScene(api, asset)) added++;
    } catch (e) {
      console.error(e);
      toast(`Could not import ${file.name}`, 'error');
    }
  }
  if (added) toast(`${added} image${added > 1 ? 's' : ''} added · saved to Asset Library`);
}

export async function addCharacterToScene(api: Api, ch: Character, assetId?: string) {
  const id = assetId ?? ch.coverAssetId ?? ch.views.front ?? ch.references[0]?.assetId;
  if (!id) {
    toast(`${ch.name} has no images yet`, 'info');
    return;
  }
  const asset = await get<Asset>('assets', id);
  if (!asset) {
    toast('Image missing from library', 'error');
    return;
  }
  if (addAssetToScene(api, asset, { characterId: ch.id, name: ch.name })) {
    const s = api.getState();
    const doc = s.scene as Scene & { characterIds?: string[] };
    if (doc.characterIds && !doc.characterIds.includes(ch.id))
      api.setState({ scene: { ...doc, characterIds: [...doc.characterIds, ch.id] } as Scene });
  }
}

export function deleteSelected(api: Api) {
  const { selectedId, scene } = api.getState();
  if (!selectedId) return;
  const f = findObject(scene, selectedId);
  if (f?.layer.locked) {
    toast('Layer is locked', 'info');
    return;
  }
  api.getState().apply((sc) => removeObject(sc, selectedId));
}

export function duplicateSelected(api: Api) {
  const { selectedId } = api.getState();
  if (!selectedId) return;
  let newId: string | undefined;
  api.getState().apply((sc) => {
    const r = duplicateObject(sc, selectedId);
    newId = r.id;
    return r.scene;
  });
  if (newId) api.getState().select(newId);
}
