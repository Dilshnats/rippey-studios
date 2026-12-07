import { useSyncExternalStore } from 'react';
import { getAssetBlob } from '@/storage/repo';
import { decodeImage } from '@/lib/media';
import type { Scene } from '@/model/types';

interface Entry {
  img?: CanvasImageSource;
  promise: Promise<void>;
  failed?: boolean;
}

const entries = new Map<string, Entry>();
let version = 0;
const subs = new Set<() => void>();

function bump() {
  version++;
  subs.forEach((f) => f());
}

function load(id: string): Entry {
  const entry: Entry = { promise: Promise.resolve() };
  entry.promise = (async () => {
    try {
      const blob = await getAssetBlob(id);
      if (!blob) throw new Error('missing');
      entry.img = await decodeImage(blob);
    } catch {
      entry.failed = true;
    }
    bump();
  })();
  entries.set(id, entry);
  return entry;
}

/** Returns the decoded image if ready; otherwise starts loading and returns undefined. */
export function getImage(assetId: string): CanvasImageSource | undefined {
  const e = entries.get(assetId) ?? load(assetId);
  return e.img;
}

export function isMissing(assetId: string): boolean {
  return !!entries.get(assetId)?.failed;
}

export async function ensureImages(ids: Iterable<string>): Promise<void> {
  await Promise.all([...ids].map((id) => (entries.get(id) ?? load(id)).promise));
}

export function assetIdsInScene(scene: Scene): string[] {
  const ids = new Set<string>();
  for (const l of scene.layers) for (const o of l.objects) if (o.type === 'image') ids.add(o.assetId);
  return [...ids];
}

export function forgetImage(id: string) {
  entries.delete(id);
  bump();
}

export function subscribeImages(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** Re-renders the caller whenever an image finishes loading. */
export function useImageVersion(): number {
  return useSyncExternalStore(subscribeImages, () => version);
}
