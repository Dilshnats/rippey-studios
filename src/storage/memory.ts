import type { StorageBackend, StoreName } from './backend';

/** In-memory backend: used by tests, and a template for a future cloud backend. */
export class MemoryBackend implements StorageBackend {
  readonly id = 'memory';
  private data = new Map<StoreName, Map<string, unknown>>();
  private blobs = new Map<string, Blob>();

  private table(store: StoreName) {
    let t = this.data.get(store);
    if (!t) this.data.set(store, (t = new Map()));
    return t;
  }

  async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    const v = this.table(store).get(id);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }

  async getAll<T>(store: StoreName): Promise<T[]> {
    return [...this.table(store).values()].map((v) => structuredClone(v) as T);
  }

  async put<T extends { id: string }>(store: StoreName, value: T): Promise<void> {
    this.table(store).set(value.id, structuredClone(value));
  }

  async putMany<T extends { id: string }>(store: StoreName, values: T[]): Promise<void> {
    for (const v of values) await this.put(store, v);
  }

  async delete(store: StoreName, id: string): Promise<void> {
    this.table(store).delete(id);
  }

  async getAllByIndex<T>(store: StoreName, index: string, key: string): Promise<T[]> {
    return (await this.getAll<Record<string, unknown>>(store)).filter((v) => v[index] === key) as T[];
  }

  async putBlob(id: string, blob: Blob): Promise<void> {
    this.blobs.set(id, blob);
  }

  async getBlob(id: string): Promise<Blob | undefined> {
    return this.blobs.get(id);
  }

  async deleteBlob(id: string): Promise<void> {
    this.blobs.delete(id);
  }
}
