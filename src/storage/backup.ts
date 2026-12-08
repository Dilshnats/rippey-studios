// Backups are zip files: rippey-backup.json (all records) + blobs/<id> (asset files).
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { StoreName } from './backend';
import { getBackend, metaOf, notify } from './repo';
import type { Asset, ProjectDoc, Storyboard } from '@/model/types';

const FORMAT = 'rippey-studios-backup';
const VERSION = 1;

const RECORD_STORES: StoreName[] = [
  'projects',
  'versions',
  'assets',
  'folders',
  'characters',
  'storyboards',
  'academyTopics',
  'academyItems',
  'marketing',
];

interface BackupFile {
  format: string;
  version: number;
  exportedAt: string;
  records: Partial<Record<StoreName, unknown[]>>;
  blobTypes: Record<string, string>;
}

function assetIdsInDoc(doc: { layers: ProjectDoc['layers']; audio?: ProjectDoc['audio'] }): string[] {
  const ids: string[] = [];
  for (const l of doc.layers) for (const o of l.objects) if (o.type === 'image') ids.push(o.assetId);
  for (const c of doc.audio ?? []) ids.push(c.assetId);
  return ids;
}

/** Everything, or only the listed projects (with the assets they use). */
export async function exportBackup(projectIds?: string[]): Promise<Blob> {
  const b = getBackend();
  const records: BackupFile['records'] = {};
  let assetIds: Set<string>;
  if (projectIds) {
    const projects = (await Promise.all(projectIds.map((id) => b.get<ProjectDoc>('projects', id)))).filter(Boolean) as ProjectDoc[];
    records.projects = projects;
    assetIds = new Set(projects.flatMap(assetIdsInDoc));
    const assets = (await b.getAll<Asset>('assets')).filter((a) => assetIds.has(a.id));
    records.assets = assets;
  } else {
    for (const s of RECORD_STORES) records[s] = await b.getAll(s);
    assetIds = new Set((records.assets as Asset[]).map((a) => a.id));
    // Storyboard panels can hold images too.
    for (const sb of records.storyboards as Storyboard[]) for (const p of sb.panels) assetIdsInDoc(p.scene).forEach((id) => assetIds.add(id));
  }
  const files: Zippable = {};
  const blobTypes: Record<string, string> = {};
  for (const id of assetIds) {
    const blob = await b.getBlob(id);
    if (!blob) continue;
    blobTypes[id] = blob.type;
    files[`blobs/${id}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
  }
  const manifest: BackupFile = { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), records, blobTypes };
  files['rippey-backup.json'] = strToU8(JSON.stringify(manifest));
  const zipped = zipSync(files, { level: 6 });
  return new Blob([zipped as BlobPart], { type: 'application/zip' });
}

export interface ImportSummary {
  projects: number;
  assets: number;
  characters: number;
  storyboards: number;
}

/** Merges a backup into this browser. Records with the same id are replaced. */
export async function importBackup(file: Blob): Promise<ImportSummary> {
  const data = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const manifestBytes = data['rippey-backup.json'];
  if (!manifestBytes) throw new Error('Not a Rippey Studios backup');
  const manifest = JSON.parse(strFromU8(manifestBytes)) as BackupFile;
  if (manifest.format !== FORMAT) throw new Error('Not a Rippey Studios backup');
  const b = getBackend();
  for (const [name, bytes] of Object.entries(data)) {
    if (!name.startsWith('blobs/')) continue;
    const id = name.slice(6);
    await b.putBlob(id, new Blob([bytes as BlobPart], { type: manifest.blobTypes[id] ?? '' }));
  }
  for (const s of RECORD_STORES) {
    const list = manifest.records[s] as { id: string }[] | undefined;
    if (!list?.length) continue;
    await b.putMany(s, list);
    if (s === 'projects') await b.putMany('projectIndex', (list as ProjectDoc[]).map(metaOf));
    notify(s);
  }
  notify('projectIndex');
  return {
    projects: manifest.records.projects?.length ?? 0,
    assets: manifest.records.assets?.length ?? 0,
    characters: manifest.records.characters?.length ?? 0,
    storyboards: manifest.records.storyboards?.length ?? 0,
  };
}
