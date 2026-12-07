import { openDB, type IDBPDatabase } from 'idb';
import { STORES, type StorageBackend, type StoreName } from './backend';

const DB_NAME = 'rippey-studios';
const DB_VERSION = 1;

export class IndexedDbBackend implements StorageBackend {
  readonly id = 'indexeddb';
  private dbp: Promise<IDBPDatabase>;

  constructor(name = DB_NAME) {
    this.dbp = openDB(name, DB_VERSION, {
      upgrade(db) {
        for (const s of STORES) {
          if (db.objectStoreNames.contains(s)) continue;
          const store = db.createObjectStore(s, { keyPath: 'id' });
          if (s === 'versions') store.createIndex('projectId', 'projectId');
          if (s === 'academyItems') store.createIndex('topicId', 'topicId');
        }
      },
    });
  }

  async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    return (await this.dbp).get(store, id) as Promise<T | undefined>;
  }

  async getAll<T>(store: StoreName): Promise<T[]> {
    return (await this.dbp).getAll(store) as Promise<T[]>;
  }

  async put<T extends { id: string }>(store: StoreName, value: T): Promise<void> {
    await (await this.dbp).put(store, value);
  }

  async putMany<T extends { id: string }>(store: StoreName, values: T[]): Promise<void> {
    const tx = (await this.dbp).transaction(store, 'readwrite');
    await Promise.all([...values.map((v) => tx.store.put(v)), tx.done]);
  }

  async delete(store: StoreName, id: string): Promise<void> {
    await (await this.dbp).delete(store, id);
  }

  async getAllByIndex<T>(store: StoreName, index: string, key: string): Promise<T[]> {
    return (await this.dbp).getAllFromIndex(store, index, key) as Promise<T[]>;
  }

  async putBlob(id: string, blob: Blob): Promise<void> {
    await (await this.dbp).put('blobs', { id, blob });
  }

  async getBlob(id: string): Promise<Blob | undefined> {
    const rec = (await (await this.dbp).get('blobs', id)) as { id: string; blob: Blob } | undefined;
    return rec?.blob;
  }

  async deleteBlob(id: string): Promise<void> {
    await (await this.dbp).delete('blobs', id);
  }
}
