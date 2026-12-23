import type { Manifest } from './model';

export interface LocalFile { key: string; workspaceId: string; path: string; bytes: Uint8Array; pending: boolean }
export interface LocalWriteFile { path: string; bytes: Uint8Array; pending: boolean; replaces?: string }

let cachedDb: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  if (cachedDb) return cachedDb;
  cachedDb = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ivory-personal-v1', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('files', { keyPath: 'key' }).createIndex('workspace', 'workspaceId');
      request.result.createObjectStore('preferences');
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => { cachedDb = null; };
      db.onversionchange = () => { db.close(); cachedDb = null; };
      resolve(db);
    };
    request.onerror = () => {
      cachedDb = null;
      reject(request.error || new Error('Yerel depo açılamadı.'));
    };
  });
  return cachedDb;
}

async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore, tx: IDBTransaction) => void,
  resultOf?: () => T,
): Promise<T> {
  let db = await database();
  let tx: IDBTransaction;
  try {
    tx = db.transaction(store, mode);
  } catch {
    cachedDb = null;
    db = await database();
    tx = db.transaction(store, mode);
  }
  return new Promise<T>((resolve, reject) => {
    const objectStore = tx.objectStore(store);
    let request: IDBRequest<T> | undefined;
    try {
      const maybeReq = run(objectStore, tx) as unknown as IDBRequest<T> | undefined;
      if (maybeReq && 'result' in maybeReq) request = maybeReq;
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(resultOf ? resultOf() : (request ? request.result : undefined as T));
    tx.onabort = tx.onerror = () => reject(tx.error || request?.error || new Error('Cihaza kaydedilemedi.'));
  });
}

export const readPreference = <T>(key: string) => withStore<T | undefined>('preferences', 'readonly', s => s.get(key));
export async function writePreference(key: string, value: unknown) { await withStore('preferences', 'readwrite', s => s.put(value, key)); }

const workspaceFilesCache = new Map<string, Map<string, LocalFile>>();
const workspaceVersions = new Map<string, number>();

function bumpVersion(workspaceId: string) {
  workspaceVersions.set(workspaceId, (workspaceVersions.get(workspaceId) || 0) + 1);
}

export class LocalStore {
  constructor(readonly workspaceId: string) {}
  version(): number {
    return workspaceVersions.get(this.workspaceId) || 0;
  }
  async files(): Promise<LocalFile[]> {
    const cached = workspaceFilesCache.get(this.workspaceId);
    if (cached) return [...cached.values()];
    const all = await withStore<LocalFile[]>('files', 'readonly', s => s.index('workspace').getAll(this.workspaceId));
    const map = new Map<string, LocalFile>();
    for (const file of all) map.set(file.path, file);
    workspaceFilesCache.set(this.workspaceId, map);
    return [...map.values()];
  }
  async get(path: string): Promise<LocalFile | undefined> {
    const cached = workspaceFilesCache.get(this.workspaceId);
    if (cached) return cached.get(path);
    return withStore<LocalFile | undefined>('files', 'readonly', s => s.get(`${this.workspaceId}/${path}`));
  }
  /** The content, optional superseded revision removal, and publication queue flag are committed in the SAME transaction. */
  async put(files: LocalWriteFile[]): Promise<void> {
    if (!files.length) return;
    await withStore<void>('files', 'readwrite', s => {
      for (const file of files) {
        if (file.replaces && file.replaces !== file.path) {
          s.delete(`${this.workspaceId}/${file.replaces}`);
        }
        const { replaces: _, ...entry } = file;
        s.put({ ...entry, key: `${this.workspaceId}/${file.path}`, workspaceId: this.workspaceId } satisfies LocalFile);
      }
    });
    const cached = workspaceFilesCache.get(this.workspaceId);
    if (cached) {
      for (const file of files) {
        if (file.replaces && file.replaces !== file.path) {
          cached.delete(file.replaces);
        }
        const { replaces: _, ...entry } = file;
        cached.set(file.path, { ...entry, key: `${this.workspaceId}/${file.path}`, workspaceId: this.workspaceId });
      }
    }
    bumpVersion(this.workspaceId);
  }
  async remember(manifest: Manifest) { await writePreference('last-workspace', manifest); }
}
