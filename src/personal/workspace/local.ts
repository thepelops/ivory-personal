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
const workspaceRecordsCache = new Map<string, Map<string, LocalFile>>();
const workspaceVersions = new Map<string, number>();

function bumpVersion(workspaceId: string) {
  workspaceVersions.set(workspaceId, (workspaceVersions.get(workspaceId) || 0) + 1);
}

function pendingPrefKey(workspaceId: string): string {
  return `pending-paths:${workspaceId}`;
}

function prefixRange(workspaceId: string, prefix: string): IDBKeyRange {
  return IDBKeyRange.bound(`${workspaceId}/${prefix}`, `${workspaceId}/${prefix}\uffff`);
}

function readPendingPathsFromResult(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((p): p is string => typeof p === 'string') : undefined;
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
    const recordsMap = new Map<string, LocalFile>();
    for (const file of all) {
      map.set(file.path, file);
      if (file.path.startsWith('records/')) recordsMap.set(file.path, file);
    }
    workspaceFilesCache.set(this.workspaceId, map);
    workspaceRecordsCache.set(this.workspaceId, recordsMap);
    return [...map.values()];
  }
  async filesWithPrefix(prefix: string): Promise<LocalFile[]> {
    if (!prefix) return this.files();
    const cached = workspaceFilesCache.get(this.workspaceId);
    if (cached) {
      const result: LocalFile[] = [];
      for (const file of cached.values()) {
        if (file.path.startsWith(prefix)) result.push(file);
      }
      return result;
    }
    if (prefix === 'records/') {
      const cachedRecords = workspaceRecordsCache.get(this.workspaceId);
      if (cachedRecords) return [...cachedRecords.values()];
    }
    const matched = await withStore<LocalFile[]>('files', 'readonly', s => s.getAll(prefixRange(this.workspaceId, prefix)));
    if (prefix === 'records/') {
      const map = new Map<string, LocalFile>();
      for (const file of matched) map.set(file.path, file);
      workspaceRecordsCache.set(this.workspaceId, map);
      return [...map.values()];
    }
    return matched;
  }
  async cachedPendingCount(): Promise<number | undefined> {
    const cached = workspaceFilesCache.get(this.workspaceId);
    if (cached) {
      let count = 0;
      for (const file of cached.values()) if (file.pending) count++;
      return count;
    }
    const stored = await readPreference<unknown>(pendingPrefKey(this.workspaceId));
    const paths = readPendingPathsFromResult(stored);
    return paths ? paths.length : undefined;
  }
  private async seedPendingPaths(): Promise<LocalFile[]> {
    const pendingKey = pendingPrefKey(this.workspaceId);
    let db = await database();
    let tx: IDBTransaction;
    try {
      tx = db.transaction(['files', 'preferences'], 'readwrite');
    } catch {
      cachedDb = null;
      db = await database();
      tx = db.transaction(['files', 'preferences'], 'readwrite');
    }
    return new Promise<LocalFile[]>((resolve, reject) => {
      const filesStore = tx.objectStore('files');
      const prefsStore = tx.objectStore('preferences');
      let result: LocalFile[] = [];
      let seededFullMap: Map<string, LocalFile> | null = null;
      let seededRecordsMap: Map<string, LocalFile> | null = null;
      const req = filesStore.index('workspace').getAll(this.workspaceId);
      req.onsuccess = () => {
        const all = (req.result || []) as LocalFile[];
        const fullMap = new Map<string, LocalFile>();
        const recordsMap = new Map<string, LocalFile>();
        const paths: string[] = [];
        const pending: LocalFile[] = [];
        for (const file of all) {
          fullMap.set(file.path, file);
          if (file.path.startsWith('records/')) recordsMap.set(file.path, file);
          if (file.pending) {
            paths.push(file.path);
            pending.push(file);
          }
        }
        result = pending;
        seededFullMap = fullMap;
        seededRecordsMap = recordsMap;
        prefsStore.put(paths, pendingKey);
      };
      tx.oncomplete = () => {
        if (seededFullMap) workspaceFilesCache.set(this.workspaceId, seededFullMap);
        if (seededRecordsMap) workspaceRecordsCache.set(this.workspaceId, seededRecordsMap);
        resolve(result);
      };
      tx.onabort = tx.onerror = () => reject(tx.error || req.error || new Error('Cihaza kaydedilemedi.'));
    });
  }
  async pendingCount(): Promise<number> {
    const cached = await this.cachedPendingCount();
    if (cached !== undefined) return cached;
    return (await this.seedPendingPaths()).length;
  }
  async pendingFiles(): Promise<LocalFile[]> {
    const cached = workspaceFilesCache.get(this.workspaceId);
    if (cached) {
      const result: LocalFile[] = [];
      for (const file of cached.values()) if (file.pending) result.push(file);
      return result;
    }
    const stored = await readPreference<unknown>(pendingPrefKey(this.workspaceId));
    const paths = readPendingPathsFromResult(stored);
    if (!paths) return this.seedPendingPaths();
    if (!paths.length) return [];
    const recordsCache = workspaceRecordsCache.get(this.workspaceId);
    const result: LocalFile[] = [];
    const missingPaths: string[] = [];
    for (const path of paths) {
      if (path.startsWith('records/') && recordsCache?.has(path)) {
        const entry = recordsCache.get(path)!;
        if (entry.pending) result.push(entry);
      } else {
        missingPaths.push(path);
      }
    }
    if (missingPaths.length) {
      const fetched = await new Promise<LocalFile[]>((resolve, reject) => {
        void (async () => {
          let db = await database();
          let tx: IDBTransaction;
          try {
            tx = db.transaction('files', 'readonly');
          } catch {
            cachedDb = null;
            db = await database();
            tx = db.transaction('files', 'readonly');
          }
          const store = tx.objectStore('files');
          const found: LocalFile[] = [];
          for (const path of missingPaths) {
            const req = store.get(`${this.workspaceId}/${path}`);
            req.onsuccess = () => {
              const file = req.result as LocalFile | undefined;
              if (file?.pending) found.push(file);
            };
          }
          tx.oncomplete = () => resolve(found);
          tx.onabort = tx.onerror = () => reject(tx.error || new Error('Yerel depo okunamadı.'));
        })().catch(reject);
      });
      result.push(...fetched);
    }
    return result;
  }
  async get(path: string): Promise<LocalFile | undefined> {
    const cached = workspaceFilesCache.get(this.workspaceId);
    if (cached) return cached.get(path);
    if (path.startsWith('records/')) {
      const cachedRecords = workspaceRecordsCache.get(this.workspaceId);
      if (cachedRecords) return cachedRecords.get(path);
    }
    return withStore<LocalFile | undefined>('files', 'readonly', s => s.get(`${this.workspaceId}/${path}`));
  }
  /** The content, optional superseded revision removal, and publication queue flag are committed in the SAME transaction. */
  async put(files: LocalWriteFile[]): Promise<void> {
    if (!files.length) return;
    const pendingKey = pendingPrefKey(this.workspaceId);
    let db = await database();
    let tx: IDBTransaction;
    try {
      tx = db.transaction(['files', 'preferences'], 'readwrite');
    } catch {
      cachedDb = null;
      db = await database();
      tx = db.transaction(['files', 'preferences'], 'readwrite');
    }
    await new Promise<void>((resolve, reject) => {
      const filesStore = tx.objectStore('files');
      const prefsStore = tx.objectStore('preferences');
      for (const file of files) {
        if (file.replaces && file.replaces !== file.path) {
          filesStore.delete(`${this.workspaceId}/${file.replaces}`);
        }
        const { replaces: _, ...entry } = file;
        filesStore.put({ ...entry, key: `${this.workspaceId}/${file.path}`, workspaceId: this.workspaceId } satisfies LocalFile);
      }
      const pendingReq = prefsStore.get(pendingKey);
      pendingReq.onsuccess = () => {
        const currentPaths = readPendingPathsFromResult(pendingReq.result);
        if (!currentPaths) return;
        const next = new Set<string>(currentPaths);
        for (const file of files) {
          if (file.replaces && file.replaces !== file.path) {
            next.delete(file.replaces);
          }
          if (file.pending) next.add(file.path);
          else next.delete(file.path);
        }
        prefsStore.put([...next], pendingKey);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error || pendingReq.error || new Error('Cihaza kaydedilemedi.'));
    });
    const cached = workspaceFilesCache.get(this.workspaceId);
    const cachedRecords = workspaceRecordsCache.get(this.workspaceId);
    if (cached || cachedRecords) {
      for (const file of files) {
        if (file.replaces && file.replaces !== file.path) {
          cached?.delete(file.replaces);
          if (file.replaces.startsWith('records/')) cachedRecords?.delete(file.replaces);
        }
        const { replaces: _, ...entry } = file;
        const stored: LocalFile = { ...entry, key: `${this.workspaceId}/${file.path}`, workspaceId: this.workspaceId };
        cached?.set(file.path, stored);
        if (file.path.startsWith('records/')) cachedRecords?.set(file.path, stored);
      }
    }
    bumpVersion(this.workspaceId);
  }
  async remember(manifest: Manifest) { await writePreference('last-workspace', manifest); }
}
