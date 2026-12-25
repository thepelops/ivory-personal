import { sha256 } from './model';
import { fromBase64, toBase64 } from './transfer';

export interface WorkspaceDirectory {
  name: string;
  read(path: string): Promise<Uint8Array | undefined>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  list(prefix?: string): Promise<string[]>;
}

interface IvoryAndroidBridge {
  pickDirectoryAsync(callbackId: string): void;
  saveBackupAsync(callbackId: string, fileName: string, content: string): void;
  pickPdfFilesAsync?(callbackId: string, multiple: boolean): void;
  writePdfUriAsync?(callbackId: string, contentUri: string, sourceFilePath: string, defaultFileName: string): void;
  deleteTempFile?(tempPath: string): string;
  getPersistedDirectory(): string;
  clearPersistedDirectory?(): string;
  readFile(treeUri: string, relativePath: string): string;
  writeFile(treeUri: string, relativePath: string, base64Data: string): string;
  listFiles(treeUri: string, prefix: string): string;
}

type BridgeWindow = Window & {
  __IVORY_ANDROID__?: IvoryAndroidBridge;
  __ivoryAndroidCallbacks?: Map<string, (payload: unknown) => void>;
  __ivoryAndroidResolve?: (callbackId: string, payload: unknown) => void;
};

function androidBridge(): IvoryAndroidBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as BridgeWindow).__IVORY_ANDROID__;
}

export const isNative = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
export const hasAndroidBridge = () => Boolean(androidBridge());
export const isAndroidNative = () =>
  hasAndroidBridge() || (isNative() && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));

export function clearPersistedAndroidDirectory(): void {
  const bridge = androidBridge();
  if (!bridge) return;
  try {
    bridge.clearPersistedDirectory?.();
  } catch {
    // Ignore bridge errors while clearing persisted SAF folder
  }
}

function callAndroidAsync<T>(start: (bridge: IvoryAndroidBridge, callbackId: string) => void): Promise<T> {
  const bridge = androidBridge();
  if (!bridge) return Promise.reject(new Error('Android dosya köprüsü kullanılamıyor.'));
  const w = window as BridgeWindow;
  if (!w.__ivoryAndroidCallbacks) w.__ivoryAndroidCallbacks = new Map();
  if (!w.__ivoryAndroidResolve) {
    w.__ivoryAndroidResolve = (id: string, payload: unknown) => {
      const cb = w.__ivoryAndroidCallbacks?.get(id);
      if (cb) {
        w.__ivoryAndroidCallbacks?.delete(id);
        cb(payload);
      }
    };
  }
  const callbackId = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    w.__ivoryAndroidCallbacks!.set(callbackId, (payload: unknown) => {
      try {
        const parsed = (typeof payload === 'string' ? JSON.parse(payload) : payload) as T & { error?: string };
        if (parsed && typeof parsed === 'object' && 'error' in parsed && parsed.error) {
          reject(new Error(parsed.error));
        } else {
          resolve(parsed);
        }
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
    try {
      start(bridge, callbackId);
    } catch (e) {
      w.__ivoryAndroidCallbacks!.delete(callbackId);
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}

export class AndroidSafDirectory implements WorkspaceDirectory {
  readonly name: string;
  constructor(readonly treeUri: string, label?: string) {
    this.name = label || decodeURIComponent(treeUri).split(/[:/]/).filter(Boolean).pop() || 'Ortak klasör';
  }
  private cleanPath(path: string) {
    return safePath(path).join('/');
  }
  async read(path: string): Promise<Uint8Array | undefined> {
    const bridge = androidBridge();
    if (!bridge) throw new Error('Android ortak klasör erişimi kullanılamıyor.');
    const raw = bridge.readFile(this.treeUri, this.cleanPath(path));
    if (!raw) return undefined;
    const res = JSON.parse(raw) as { found?: boolean; exists?: boolean; data?: string; error?: string };
    if (res.error) throw new Error(res.error);
    const exists = res.found ?? res.exists;
    if (!exists || !res.data) return undefined;
    return fromBase64(res.data);
  }
  async write(path: string, bytes: Uint8Array): Promise<void> {
    const bridge = androidBridge();
    if (!bridge) throw new Error('Android ortak klasör erişimi kullanılamıyor.');
    const clean = this.cleanPath(path);
    const raw = bridge.writeFile(this.treeUri, clean, toBase64(bytes));
    const res = JSON.parse(raw || '{}') as { ok?: boolean; error?: string };
    if (!res.ok) throw new Error(res.error || 'Android klasörüne dosya yazılamadı.');
    const verify = await this.read(clean);
    if (!verify || await sha256(verify) !== await sha256(bytes)) {
      throw new Error('Android klasörüne yazılan dosya doğrulanamadı.');
    }
  }
  async list(prefix = ''): Promise<string[]> {
    const bridge = androidBridge();
    if (!bridge) throw new Error('Android ortak klasör erişimi kullanılamıyor.');
    const clean = prefix ? this.cleanPath(prefix) : '';
    const raw = bridge.listFiles(this.treeUri, clean);
    const res = JSON.parse(raw || '{}') as { files?: string[]; error?: string };
    if (res.error) throw new Error(res.error);
    return Array.isArray(res.files) ? res.files : [];
  }
}

export function restorePersistedAndroidDirectory(): WorkspaceDirectory | null {
  const bridge = androidBridge();
  if (!bridge) return null;
  try {
    const raw = bridge.getPersistedDirectory();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uri?: string; name?: string };
    if (!parsed.uri) return null;
    return new AndroidSafDirectory(parsed.uri, parsed.name);
  } catch {
    return null;
  }
}

export async function saveAndroidBackup(fileName: string, content: string): Promise<boolean> {
  if (!hasAndroidBridge()) return false;
  const res = await callAndroidAsync<{ cancelled?: boolean; saved?: boolean; ok?: boolean }>(
    (bridge, id) => bridge.saveBackupAsync(id, fileName, content)
  );
  return Boolean((res.saved ?? res.ok) && !res.cancelled);
}

export interface AndroidPickedPdf {
  tempPath: string;
  name: string;
  contentUri: string;
}

export async function pickAndroidPdfFiles(multiple = true): Promise<AndroidPickedPdf[] | null> {
  const bridge = androidBridge();
  if (!bridge?.pickPdfFilesAsync) return null;
  const res = await callAndroidAsync<{ cancelled?: boolean; files?: AndroidPickedPdf[] }>(
    (b, id) => b.pickPdfFilesAsync!(id, multiple)
  );
  if (res.cancelled) return [];
  return Array.isArray(res.files) ? res.files : [];
}

export async function writeAndroidPdfUri(
  contentUri: string,
  sourceFilePath: string,
  defaultFileName: string,
): Promise<{ wroteSource: boolean; uri?: string; cancelled?: boolean } | null> {
  const bridge = androidBridge();
  if (!bridge?.writePdfUriAsync) return null;
  const res = await callAndroidAsync<{ cancelled?: boolean; wroteSource?: boolean; uri?: string }>(
    (b, id) => b.writePdfUriAsync!(id, contentUri, sourceFilePath, defaultFileName)
  );
  if (res.cancelled) return { wroteSource: false, cancelled: true };
  return { wroteSource: Boolean(res.wroteSource), uri: res.uri };
}

export function deleteAndroidTempFile(tempPath: string): void {
  const bridge = androidBridge();
  if (!bridge?.deleteTempFile) return;
  try {
    bridge.deleteTempFile(tempPath);
  } catch {
    // Ignore temp cleanup failure.
  }
}

export class InternalVaultDirectory implements WorkspaceDirectory {
  readonly name = 'Cihaz kasası';
  constructor(readonly workspaceId: string) {}
  private cleanPath(path: string) {
    return safePath(path).join('/');
  }
  async read(path: string): Promise<Uint8Array | undefined> {
    const { invoke } = await import('@tauri-apps/api/core');
    const data = await invoke<number[] | null>('vault_read', {
      workspaceId: this.workspaceId,
      relPath: this.cleanPath(path),
    });
    if (!data) return undefined;
    return new Uint8Array(data);
  }
  async write(path: string, bytes: Uint8Array): Promise<void> {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke<void>('vault_write', {
      workspaceId: this.workspaceId,
      relPath: this.cleanPath(path),
      bytes: Array.from(bytes),
    });
  }
  async list(prefix = ''): Promise<string[]> {
    const { invoke } = await import('@tauri-apps/api/core');
    const clean = prefix ? this.cleanPath(prefix) : undefined;
    return invoke<string[]>('vault_list', {
      workspaceId: this.workspaceId,
      prefix: clean,
    });
  }
}

export async function listInternalVaultWorkspaces(): Promise<string[]> {
  if (!isNative()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string[]>('vault_list_workspaces');
}
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function safePath(path: string): string[] {
  const parts = path.split('/');
  if (
    !parts.length ||
    parts.some(
      p =>
        !p ||
        p === '.' ||
        p === '..' ||
        p.endsWith('.') ||
        p.endsWith(' ') ||
        WINDOWS_RESERVED_NAME.test(p) ||
        !/^[\w. -]+$/.test(p)
    )
  ) {
    throw new Error('Dosya yolu geçersiz.');
  }
  return parts;
}
type WritableHandle = FileSystemFileHandle & { createWritable(): Promise<{ write(bytes: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }> };
type DirectoryHandle = FileSystemDirectoryHandle & { values(): AsyncIterableIterator<FileSystemHandle> };

export class BrowserDirectory implements WorkspaceDirectory {
  readonly name: string;
  constructor(readonly handle: FileSystemDirectoryHandle) { this.name = handle.name; }
  private async parent(path: string, create: boolean) {
    const parts = safePath(path); const file = parts.pop()!; let dir = this.handle;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
    return { dir, file };
  }
  async read(path: string): Promise<Uint8Array | undefined> {
    try { const { dir, file } = await this.parent(path, false); return new Uint8Array(await (await (await dir.getFileHandle(file)).getFile()).arrayBuffer()); }
    catch (e) { if ((e as DOMException).name === 'NotFoundError') return undefined; throw e; }
  }
  async write(path: string, bytes: Uint8Array): Promise<void> {
    const { dir, file } = await this.parent(path, true);
    const stream = await (await dir.getFileHandle(file, { create: true }) as WritableHandle).createWritable();
    try { await stream.write(new Uint8Array(bytes)); await stream.close(); } catch (e) { await stream.abort().catch(() => undefined); throw e; }
  }
  async list(prefix = ''): Promise<string[]> {
    let start = this.handle;
    try { if (prefix) for (const part of safePath(prefix)) start = await start.getDirectoryHandle(part); }
    catch (e) { if ((e as DOMException).name === 'NotFoundError') return []; throw e; }
    const result: string[] = [];
    async function visit(dir: FileSystemDirectoryHandle, base: string) {
      for await (const entry of (dir as DirectoryHandle).values()) {
        const path = base ? `${base}/${entry.name}` : entry.name;
        if (entry.kind === 'directory') await visit(await dir.getDirectoryHandle(entry.name), path);
        else result.push(path);
      }
    }
    await visit(start, prefix); return result;
  }
}

export async function chooseDirectory(): Promise<WorkspaceDirectory | null> {
  if (hasAndroidBridge()) {
    const picked = await callAndroidAsync<{ cancelled?: boolean; uri?: string; name?: string }>(
      (bridge, id) => bridge.pickDirectoryAsync(id)
    );
    if (!picked || picked.cancelled || !picked.uri) return null;
    return new AndroidSafDirectory(picked.uri, picked.name);
  }
  if (isNative()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ directory: true, recursive: true, multiple: false, title: 'Ivory çalışma alanı klasörünü seç' });
    if (!path) return null;
    if (path.startsWith('content:')) {
      if (hasAndroidBridge()) return new AndroidSafDirectory(path);
      throw new Error('Android ortak klasör adaptörü henüz doğrulanmadı.');
    }
    return new NativeDirectory(path);
  }
  const picker = (window as unknown as { showDirectoryPicker?: (options: { mode: string }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
  if (!picker) throw new Error('Klasör erişimi için masaüstü Chrome/Edge veya Windows/Android uygulaması kullanın. Bu tarayıcıda cihaz kaydı ve yedek çalışır.');
  try { return new BrowserDirectory(await picker.call(window, { mode: 'readwrite' })); }
  catch (e) { if ((e as DOMException).name === 'AbortError') return null; throw e; }
}

class NativeDirectory implements WorkspaceDirectory {
  readonly name: string;
  constructor(private root: string) { this.name = root.split(/[\\/]/).pop() || 'Ivory'; }
  private path(path: string) { return `${this.root}/${safePath(path).join('/')}`; }
  private async rejectSymlink(fullPath: string) {
    const fs = await import('@tauri-apps/plugin-fs');
    if (await fs.exists(fullPath)) {
      const info = await fs.lstat(fullPath);
      if (info.isSymlink) throw new Error('Sembolik bağlantılara erişim engellendi.');
    }
  }
  async read(path: string) {
    const fs = await import('@tauri-apps/plugin-fs');
    const full = this.path(path);
    if (!await fs.exists(full)) return undefined;
    await this.rejectSymlink(full);
    return fs.readFile(full);
  }
  async write(path: string, bytes: Uint8Array) {
    const fs = await import('@tauri-apps/plugin-fs');
    const parts = safePath(path); parts.pop();
    if (parts.length) await fs.mkdir(this.path(parts.join('/')), { recursive: true });
    const destination = this.path(path);
    await this.rejectSymlink(destination);
    const temporary = `${destination}.ivory-pending-${crypto.randomUUID()}`;
    try {
      await fs.writeFile(temporary, bytes);
      if (await sha256(await fs.readFile(temporary)) !== await sha256(bytes)) throw new Error('Geçici dosya doğrulanamadı.');
      await fs.rename(temporary, destination);
    } finally { if (await fs.exists(temporary)) await fs.remove(temporary).catch(() => undefined); }
  }
  async list(prefix = '') {
    const fs = await import('@tauri-apps/plugin-fs'); const result: string[] = [];
    if (prefix && !await fs.exists(this.path(prefix))) return result;
    const visit = async (base: string) => {
      for (const entry of await fs.readDir(base ? this.path(base) : this.root)) {
        if (entry.isSymlink) continue;
        const path = base ? `${base}/${entry.name}` : entry.name;
        if (entry.isDirectory) await visit(path); else if (entry.isFile) result.push(path);
      }
    };
    await visit(prefix); return result;
  }
}
