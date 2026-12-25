import {
  deleteAndroidTempFile,
  hasAndroidBridge,
  pickAndroidPdfFiles,
  writeAndroidPdfUri,
} from '../../personal/workspace/directory';

const DATABASE = typeof document !== 'undefined' && document.documentElement.dataset.ivoryPersonal === 'true'
  ? 'ivory-personal-pdfs' : 'ivory-canvas-pdfs';
const STORE = 'documents';
const PREVIEW_STORE = 'page-previews';
const MAX_PDF_BYTES = 120 * 1024 * 1024;

export interface PdfStorageInfo {
  dir: string;
  count: number;
  totalBytes: number;
}

function isTauriNative(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isTauriDesktop(): boolean {
  return isTauriNative() && typeof navigator !== 'undefined' && !/Android|iPhone|iPad/i.test(navigator.userAgent);
}

async function writeNativePdfCopy(pdf: LocalPdf): Promise<void> {
  if (!isTauriNative()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('pdf_copy_write', {
      id: pdf.id,
      name: pdf.name,
      contentHash: pdf.contentHash,
      bytes: Array.from(new Uint8Array(pdf.bytes)),
    });
  } catch {
    // Keep IndexedDB copy intact if disk write fails.
  }
}

async function readNativePdfCopy(id: string): Promise<ArrayBuffer | null> {
  if (!isTauriNative()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<number[] | null>('pdf_copy_read', { id });
    if (!raw || !raw.length) return null;
    return new Uint8Array(raw).buffer;
  } catch {
    return null;
  }
}

async function deleteNativePdfCopy(id: string): Promise<void> {
  if (!isTauriNative()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('pdf_copy_delete', { id });
  } catch {
    // Ignore disk cleanup failure.
  }
}

export async function getPdfStorageInfo(): Promise<PdfStorageInfo | null> {
  if (!isTauriNative()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<PdfStorageInfo>('pdf_storage_info');
  } catch {
    return null;
  }
}

export async function ensureLocalPdfDiskCopy(id: string): Promise<boolean> {
  if (!isTauriNative()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const exists = await invoke<boolean>('pdf_copy_exists', { id });
    if (exists) return true;
    const local = await readLocalPdf(id);
    if (!local) return false;
    await writeNativePdfCopy(local);
    return true;
  } catch {
    return false;
  }
}

export type PreparedLocalPdf = { name: string; size: number; addedAt: number; contentHash: string; bytes: ArrayBuffer };
export type PreparedLocalPdfWithPath = PreparedLocalPdf & { sourcePath?: string };
export type LocalPdf = PreparedLocalPdf & { id: string };

/**
 * Opens native file dialog on desktop Tauri or Android SAF (`ACTION_OPEN_DOCUMENT`)
 * so the exact writable filesystem `sourcePath` or persistable `content://` URI
 * is preserved for in-place raw PDF saving. Returns `null` when unavailable (Web),
 * or `[]` if the user cancelled the dialog.
 */
export async function pickNativePdfFiles(multiple = true): Promise<PreparedLocalPdfWithPath[] | null> {
  if (hasAndroidBridge()) {
    const picked = await pickAndroidPdfFiles(multiple);
    if (picked === null) return null;
    if (!picked.length) return [];
    const { invoke } = await import('@tauri-apps/api/core');
    const out: PreparedLocalPdfWithPath[] = [];
    for (const item of picked) {
      try {
        const result = await invoke<{
          name: string;
          bytes: number[];
          contentHash: string;
          sourcePath: string;
        }>('pdf_read_path_file', { sourcePath: item.tempPath });
        const buffer = new Uint8Array(result.bytes).buffer;
        out.push({
          name: item.name || result.name,
          size: buffer.byteLength,
          addedAt: Date.now(),
          contentHash: result.contentHash,
          bytes: buffer,
          sourcePath: item.contentUri,
        });
      } finally {
        deleteAndroidTempFile(item.tempPath);
      }
    }
    return out;
  }

  if (!isTauriDesktop()) return null;
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      multiple,
      filters: [{ name: 'PDF Belgeleri', extensions: ['pdf'] }],
    });
    if (!selected) return [];
    const paths = Array.isArray(selected) ? selected : [selected];
    const { invoke } = await import('@tauri-apps/api/core');
    const out: PreparedLocalPdfWithPath[] = [];
    for (const rawPath of paths) {
      if (typeof rawPath !== 'string' || !rawPath.trim()) continue;
      const result = await invoke<{
        name: string;
        bytes: number[];
        contentHash: string;
        sourcePath: string;
      }>('pdf_read_path_file', { sourcePath: rawPath });
      const buffer = new Uint8Array(result.bytes).buffer;
      out.push({
        name: result.name,
        size: buffer.byteLength,
        addedAt: Date.now(),
        contentHash: result.contentHash,
        bytes: buffer,
        sourcePath: result.sourcePath,
      });
    }
    return out;
  } catch (err) {
    throw err instanceof Error ? err : new Error('PDF dosyası açılamadı.');
  }
}

export interface SaveAnnotatedPdfResult {
  exportedHash: string;
  wroteSource: boolean;
  sourcePath?: string;
  cancelledPrompt?: boolean;
}

export async function promptPdfOverwritePath(defaultFileName: string): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  const { save } = await import('@tauri-apps/plugin-dialog');
  const safeName = defaultFileName.toLowerCase().endsWith('.pdf') ? defaultFileName : `${defaultFileName}.pdf`;
  const target = await save({
    title: 'Kaydedilecek PDF dosyasını seçin (sonraki kayıtlarda üzerine yazılır)',
    defaultPath: safeName,
    filters: [{ name: 'PDF Belgeleri', extensions: ['pdf'] }],
  });
  if (typeof target !== 'string' || !target.trim()) return null;
  const trimmed = target.trim();
  return trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`;
}

export async function writeAnnotatedPdfBytes(params: {
  id: string;
  name: string;
  sourcePath?: string;
  bytes: Uint8Array;
}): Promise<SaveAnnotatedPdfResult> {
  const { id, name, sourcePath, bytes } = params;
  if (!isTauriNative()) {
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
    const exportedHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    return { exportedHash, wroteSource: false, sourcePath };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const isContentUri = Boolean(sourcePath && sourcePath.startsWith('content://'));
  const res = await invoke<{
    exportedHash: string;
    wroteSource: boolean;
    sourcePath: string | null;
    annotatedPath: string;
  }>('pdf_write_annotated', {
    id,
    name,
    sourcePath: isContentUri ? null : (sourcePath || null),
    bytes: Array.from(bytes),
  });

  if (hasAndroidBridge() && res.annotatedPath) {
    const androidWrite = await writeAndroidPdfUri(
      sourcePath || '',
      res.annotatedPath,
      name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`,
    );
    if (androidWrite) {
      return {
        exportedHash: res.exportedHash,
        wroteSource: androidWrite.wroteSource,
        sourcePath: androidWrite.uri ?? sourcePath,
        cancelledPrompt: androidWrite.cancelled,
      };
    }
  }

  return {
    exportedHash: res.exportedHash,
    wroteSource: res.wroteSource,
    sourcePath: res.sourcePath ?? sourcePath,
  };
}

const dbPromises = new Map<string, Promise<IDBDatabase>>();

function openDatabase(databaseName = DATABASE): Promise<IDBDatabase> {
  const existing = dbPromises.get(databaseName);
  if (existing) return existing;
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' });
      if (!request.result.objectStoreNames.contains(PREVIEW_STORE)) request.result.createObjectStore(PREVIEW_STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        dbPromises.delete(databaseName);
        db.close();
      };
      db.onclose = () => {
        dbPromises.delete(databaseName);
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromises.delete(databaseName);
      reject(request.error || new Error('PDF deposu açılamadı.'));
    };
  });
  dbPromises.set(databaseName, promise);
  return promise;
}

export async function prepareLocalPdf(file: File): Promise<PreparedLocalPdf> {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) throw new Error('PDF dosyası seçin.');
  if (file.size > MAX_PDF_BYTES) throw new Error('PDF en fazla 120 MB olabilir. Daha küçük bir dosya seçin.');
  if (!file.size) throw new Error('PDF dosyası boş.');
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const contentHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return { name: file.name.slice(0, 180), size: file.size, addedAt: Date.now(), contentHash, bytes };
}

export async function saveLocalPdf(prepared: PreparedLocalPdf, id: string = crypto.randomUUID()): Promise<LocalPdf> {
  const pdf: LocalPdf = { ...prepared, id };
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const request = tx.objectStore(STORE).put(pdf);
    request.onerror = () => reject(request.error || new Error('PDF verisi IndexedDB tarafından reddedildi.'));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('PDF kaydedilemedi.'));
    tx.onabort = () => reject(tx.error || new Error('PDF kaydedilemedi.'));
  });
  await writeNativePdfCopy(pdf);
  return pdf;
}

export async function readLocalPdf(
  id: string,
  databaseName = DATABASE,
  sourcePath?: string,
): Promise<LocalPdf | undefined> {
  const db = await openDatabase(databaseName);
  const fromIdb = await new Promise<LocalPdf | undefined>((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as LocalPdf | undefined);
    request.onerror = () => reject(request.error || new Error('PDF açılamadı.'));
  });

  // On native Tauri, prefer the live source PDF file when a sourcePath is recorded
  // so external updates are reflected and the internal app copy stays up to date.
  if (databaseName === DATABASE && isTauriNative() && sourcePath) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const live = await invoke<{
        bytes: number[];
        contentHash: string;
        fromSource: boolean;
        syncedCopy: boolean;
      } | null>('pdf_read_source_or_copy', { id, sourcePath });
      if (live && live.bytes.length > 0) {
        if (!fromIdb || live.contentHash !== fromIdb.contentHash) {
          const updated: LocalPdf = {
            id,
            name: fromIdb?.name || sourcePath.split(/[/\\]/).pop() || `${id}.pdf`,
            size: live.bytes.length,
            addedAt: fromIdb?.addedAt || Date.now(),
            contentHash: live.contentHash,
            bytes: new Uint8Array(live.bytes).buffer,
          };
          try {
            const tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).put(updated);
          } catch {
            // Keep returning fresh bytes even if IDB cache write fails.
          }
          return updated;
        }
        return fromIdb;
      }
    } catch {
      // Fall back to IndexedDB / local copy below.
    }
  }

  if (fromIdb) return fromIdb;

  // Recover raw PDF copy from the app's local pdfs/ folder if IndexedDB was cleared.
  if (databaseName === DATABASE && isTauriNative()) {
    const diskBytes = await readNativePdfCopy(id);
    if (diskBytes && diskBytes.byteLength > 0) {
      const digest = await crypto.subtle.digest('SHA-256', diskBytes);
      const contentHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
      const recovered: LocalPdf = {
        id,
        name: `${id}.pdf`,
        size: diskBytes.byteLength,
        addedAt: Date.now(),
        contentHash,
        bytes: diskBytes,
      };
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(recovered);
      } catch {
        // Still return recovered bytes even if IndexedDB cache cannot be populated.
      }
      return recovered;
    }
  }
  return undefined;
}

export async function deleteLocalPdf(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE, PREVIEW_STORE], 'readwrite');
    tx.objectStore(STORE).delete(id);
    const previews = tx.objectStore(PREVIEW_STORE), cursor = previews.openKeyCursor();
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (!item) return;
      if (String(item.key).startsWith(`${id}:`)) previews.delete(item.key);
      item.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('PDF silinemedi.'));
  });
  await deleteNativePdfCopy(id);
}

function previewPrefix(pdfId: string, contentHash: string) { return `${pdfId}:${contentHash}:`; }
function previewKey(pdfId: string, contentHash: string, page: number) { return `${previewPrefix(pdfId, contentHash)}${page}`; }

export async function listLocalPdfPreviews(pdfId: string, contentHash: string): Promise<Set<number>> {
  const db = await openDatabase();
  return await new Promise((resolve, reject) => {
    const prefix = previewPrefix(pdfId, contentHash), result = new Set<number>();
    const request = db.transaction(PREVIEW_STORE, 'readonly').objectStore(PREVIEW_STORE).openKeyCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
    request.onsuccess = () => {
      const item = request.result;
      if (!item) { resolve(result); return; }
      const key = String(item.key);
      if (key.startsWith(prefix)) { const page = Number(key.slice(prefix.length)); if (Number.isInteger(page)) result.add(page); }
      item.continue();
    };
    request.onerror = () => reject(request.error || new Error('PDF önizlemeleri okunamadı.'));
  });
}

export async function readLocalPdfPreview(pdfId: string, contentHash: string, page: number): Promise<Blob | undefined> {
  const db = await openDatabase();
  return await new Promise((resolve, reject) => {
    const request = db.transaction(PREVIEW_STORE, 'readonly').objectStore(PREVIEW_STORE).get(previewKey(pdfId, contentHash, page));
    request.onsuccess = () => {
      const preview = request.result as { blob?: Blob; bytes?: ArrayBuffer; type?: string } | undefined;
      resolve(preview?.bytes ? new Blob([preview.bytes], { type: preview.type || 'image/png' }) : preview?.blob);
    };
    request.onerror = () => reject(request.error || new Error('PDF önizlemesi okunamadı.'));
  });
}

export async function saveLocalPdfPreview(pdfId: string, contentHash: string, page: number, blob: Blob): Promise<void> {
  // Store binary data rather than a Blob: some WebKit IndexedDB backends
  // reject Blob records. Read both formats so existing previews remain valid.
  const bytes = await blob.arrayBuffer();
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PREVIEW_STORE, 'readwrite');
    tx.objectStore(PREVIEW_STORE).put({ key: previewKey(pdfId, contentHash, page), bytes, type: blob.type, updatedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('PDF önizlemesi kaydedilemedi.'));
    tx.onerror = () => reject(tx.error || new Error('PDF önizlemesi kaydedilemedi.'));
  });
}

export async function pruneOrphanPdfPreviews(validPdfIds: Set<string>): Promise<{ removed: number; bytesSaved: number }> {
  const db = await openDatabase();
  let removed = 0;
  let bytesSaved = 0;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PREVIEW_STORE, 'readwrite');
    const store = tx.objectStore(PREVIEW_STORE);
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      const key = String(cursor.key);
      const colonIdx = key.indexOf(':');
      const pdfId = colonIdx > 0 ? key.slice(0, colonIdx) : key;
      if (!validPdfIds.has(pdfId)) {
        const val = cursor.value as { bytes?: ArrayBuffer; blob?: Blob } | undefined;
        bytesSaved += val?.bytes?.byteLength ?? val?.blob?.size ?? 0;
        removed++;
        cursor.delete();
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('PDF önizlemeleri temizlenemedi.'));
    tx.onabort = () => reject(tx.error || new Error('PDF önizlemeleri temizlenemedi.'));
  });
  return { removed, bytesSaved };
}
