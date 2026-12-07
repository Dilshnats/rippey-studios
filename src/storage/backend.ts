// Storage is accessed only through this interface. Today the app uses the
// IndexedDB backend (data stays in this browser). A cloud backend can implement
// the same interface later without touching the pages.

export const STORES = [
  'projects',
  'projectIndex',
  'versions',
  'assets',
  'folders',
  'blobs',
  'characters',
  'storyboards',
  'academyTopics',
  'academyItems',
  'marketing',
  'settings',
] as const;

export type StoreName = (typeof STORES)[number];

export interface StorageBackend {
  readonly id: string;
  get<T>(store: StoreName, id: string): Promise<T | undefined>;
  getAll<T>(store: StoreName): Promise<T[]>;
  /** Value must have an `id` field. */
  put<T extends { id: string }>(store: StoreName, value: T): Promise<void>;
  putMany<T extends { id: string }>(store: StoreName, values: T[]): Promise<void>;
  delete(store: StoreName, id: string): Promise<void>;
  getAllByIndex<T>(store: StoreName, index: string, key: string): Promise<T[]>;
  putBlob(id: string, blob: Blob): Promise<void>;
  getBlob(id: string): Promise<Blob | undefined>;
  deleteBlob(id: string): Promise<void>;
}
