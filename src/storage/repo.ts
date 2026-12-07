// High-level data access used by the pages. All reads/writes go through the
// active StorageBackend, and every write notifies listeners so lists refresh.
import type { StorageBackend, StoreName } from './backend';
import { IndexedDbBackend } from './indexeddb';
import { uid } from '@/lib/id';
import { defaultCategory, probeFile } from '@/lib/media';
import type { Asset, AssetCategory, AssetFolder, ProjectDoc, ProjectMeta, ProjectVersion } from '@/model/types';

let backend: StorageBackend | null = null;

export function getBackend(): StorageBackend {
  if (!backend) backend = new IndexedDbBackend();
  return backend;
}

/** For tests or a future cloud backend. */
export function setBackend(b: StorageBackend) {
  backend = b;
}

type Listener = () => void;
const listeners = new Map<StoreName, Set<Listener>>();

export function subscribe(store: StoreName, fn: Listener): () => void {
  if (!listeners.has(store)) listeners.set(store, new Set());
  listeners.get(store)!.add(fn);
  return () => listeners.get(store)?.delete(fn);
}

export function notify(store: StoreName) {
  listeners.get(store)?.forEach((fn) => fn());
}

// ---------- generic collections ----------

export async function list<T>(store: StoreName): Promise<T[]> {
  return getBackend().getAll<T>(store);
}

export async function get<T>(store: StoreName, id: string): Promise<T | undefined> {
  return getBackend().get<T>(store, id);
}

export async function put<T extends { id: string }>(store: StoreName, value: T): Promise<void> {
  await getBackend().put(store, value);
  notify(store);
}

export async function remove(store: StoreName, id: string): Promise<void> {
  await getBackend().delete(store, id);
  notify(store);
}

// ---------- projects ----------

export function metaOf(doc: ProjectDoc): ProjectMeta {
  const { id, name, width, height, fps, durationFrames, createdAt, updatedAt, thumbnail, customThumbnail, tags, preset } = doc;
  return { id, name, width, height, fps, durationFrames, createdAt, updatedAt, thumbnail, customThumbnail, tags, preset };
}

export async function listProjects(): Promise<ProjectMeta[]> {
  const metas = await getBackend().getAll<ProjectMeta>('projectIndex');
  return metas.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<ProjectDoc | undefined> {
  return getBackend().get<ProjectDoc>('projects', id);
}

export async function saveProject(doc: ProjectDoc): Promise<void> {
  const b = getBackend();
  await b.put('projects', doc);
  await b.put('projectIndex', metaOf(doc));
  notify('projectIndex');
}

export async function patchProject(id: string, patch: Partial<ProjectDoc>): Promise<ProjectDoc | undefined> {
  const doc = await getProject(id);
  if (!doc) return undefined;
  const next = { ...doc, ...patch, updatedAt: Date.now() };
  await saveProject(next);
  return next;
}

export async function deleteProject(id: string): Promise<void> {
  const b = getBackend();
  await b.delete('projects', id);
  await b.delete('projectIndex', id);
  const versions = await b.getAllByIndex<ProjectVersion>('versions', 'projectId', id);
  for (const v of versions) await b.delete('versions', v.id);
  notify('projectIndex');
  notify('versions');
}

export async function duplicateProject(id: string): Promise<ProjectDoc | undefined> {
  const doc = await getProject(id);
  if (!doc) return undefined;
  const now = Date.now();
  const copy: ProjectDoc = { ...structuredClone(doc), id: uid('pj'), name: `${doc.name} copy`, createdAt: now, updatedAt: now };
  await saveProject(copy);
  return copy;
}

// ---------- versions ----------

export async function listVersions(projectId: string): Promise<ProjectVersion[]> {
  const v = await getBackend().getAllByIndex<ProjectVersion>('versions', 'projectId', projectId);
  return v.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveVersion(doc: ProjectDoc, label: string): Promise<ProjectVersion> {
  const v: ProjectVersion = {
    id: uid('vr'),
    projectId: doc.id,
    label,
    createdAt: Date.now(),
    thumbnail: doc.thumbnail,
    doc: structuredClone(doc),
  };
  await put('versions', v);
  return v;
}

// ---------- assets ----------

export async function listAssets(): Promise<Asset[]> {
  const a = await getBackend().getAll<Asset>('assets');
  return a.sort((x, y) => y.createdAt - x.createdAt);
}

export async function getAssetBlob(id: string): Promise<Blob | undefined> {
  return getBackend().getBlob(id);
}

export interface AddAssetOptions {
  category?: AssetCategory;
  folderId?: string | null;
  tags?: string[];
  name?: string;
}

export async function addAsset(blob: Blob, fileName: string, opts: AddAssetOptions = {}): Promise<Asset> {
  const probe = await probeFile(blob, fileName);
  const now = Date.now();
  const asset: Asset = {
    id: uid('as'),
    name: opts.name ?? fileName.replace(/\.[^.]+$/, ''),
    category: opts.category ?? defaultCategory(probe.kind, probe.duration),
    kind: probe.kind,
    mime: blob.type || 'application/octet-stream',
    size: blob.size,
    width: probe.width,
    height: probe.height,
    duration: probe.duration,
    thumbnail: probe.thumbnail,
    folderId: opts.folderId ?? null,
    tags: opts.tags ?? [],
    createdAt: now,
    updatedAt: now,
  };
  const b = getBackend();
  await b.putBlob(asset.id, blob);
  await b.put('assets', asset);
  notify('assets');
  return asset;
}

export async function updateAsset(id: string, patch: Partial<Asset>): Promise<void> {
  const a = await get<Asset>('assets', id);
  if (!a) return;
  await put('assets', { ...a, ...patch, updatedAt: Date.now() });
}

export async function deleteAsset(id: string): Promise<void> {
  const b = getBackend();
  await b.delete('assets', id);
  await b.deleteBlob(id);
  notify('assets');
}

export async function listFolders(): Promise<AssetFolder[]> {
  const f = await getBackend().getAll<AssetFolder>('folders');
  return f.sort((a, b) => a.name.localeCompare(b.name));
}

export async function deleteFolder(id: string): Promise<void> {
  const assets = await listAssets();
  const b = getBackend();
  for (const a of assets) if (a.folderId === id) await b.put('assets', { ...a, folderId: null });
  await b.delete('folders', id);
  notify('folders');
  notify('assets');
}

// ---------- settings (small key/value records) ----------

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const rec = await getBackend().get<{ id: string; value: T }>('settings', key);
  return rec ? rec.value : fallback;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await put('settings', { id: key, value });
}
