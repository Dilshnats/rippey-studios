import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { IndexedDbBackend } from './indexeddb';
import { MemoryBackend } from './memory';
import { deleteProject, duplicateProject, getProject, listProjects, listVersions, saveProject, saveVersion, setBackend, subscribe } from './repo';
import { exportBackup, importBackup } from './backup';
import { newImageObject, newProject } from '@/model/defaults';
import { addObject } from '@/model/ops';

let n = 0;
beforeEach(() => {
  setBackend(new IndexedDbBackend(`test-${n++}`));
});

describe('project storage (IndexedDB)', () => {
  it('saves, lists newest first, duplicates and deletes with versions', async () => {
    const a = newProject({ name: 'A', width: 100, height: 100, fps: 24, seconds: 1 });
    const b = newProject({ name: 'B', width: 100, height: 100, fps: 24, seconds: 1 });
    a.updatedAt = 1;
    b.updatedAt = 2;
    await saveProject(a);
    await saveProject(b);
    expect((await listProjects()).map((p) => p.name)).toEqual(['B', 'A']);
    const copy = await duplicateProject(a.id);
    expect(copy?.name).toContain('A');
    expect(copy?.id).not.toBe(a.id);
    await saveVersion(a, 'v1');
    expect(await listVersions(a.id)).toHaveLength(1);
    await deleteProject(a.id);
    expect(await getProject(a.id)).toBeUndefined();
    expect(await listVersions(a.id)).toHaveLength(0);
    expect(await listProjects()).toHaveLength(2);
  });

  it('notifies listeners on writes', async () => {
    let hits = 0;
    const off = subscribe('projectIndex', () => hits++);
    await saveProject(newProject({ name: 'C', width: 10, height: 10, fps: 12, seconds: 1 }));
    off();
    expect(hits).toBeGreaterThan(0);
  });
});

describe('backups', () => {
  it('round-trips projects and the images they use', async () => {
    const src = new MemoryBackend();
    setBackend(src);
    const p = newProject({ name: 'Ad', width: 200, height: 200, fps: 24, seconds: 2 });
    const doc = addObject(p, p.layers[1].id, newImageObject('as_1', 'pic', 10, 10, 50, 50));
    await saveProject(doc);
    await src.put('assets', { id: 'as_1', name: 'pic' });
    await src.putBlob('as_1', new Blob(['png-bytes'], { type: 'image/png' }));

    const zip = await exportBackup([doc.id]);

    const dest = new MemoryBackend();
    setBackend(dest);
    const summary = await importBackup(zip);
    expect(summary).toMatchObject({ projects: 1, assets: 1 });
    expect((await getProject(doc.id))?.layers[1].objects[0]).toMatchObject({ type: 'image', assetId: 'as_1' });
    expect((await listProjects()).map((x) => x.name)).toEqual(['Ad']);
    const blob = await dest.getBlob('as_1');
    expect(blob?.type).toBe('image/png');
    expect(await blob?.text()).toBe('png-bytes');
  });

  it('rejects files that are not backups', async () => {
    await expect(importBackup(new Blob(['nope']))).rejects.toThrow();
  });
});
