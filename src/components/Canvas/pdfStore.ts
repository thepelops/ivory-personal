const DATABASE = typeof document !== 'undefined' && document.documentElement.dataset.ivoryPersonal === 'true'
  ? 'ivory-personal-pdfs' : 'ivory-canvas-pdfs';
const STORE = 'documents';
const PREVIEW_STORE = 'page-previews';
const MAX_PDF_BYTES = 60 * 1024 * 1024;

export type PreparedLocalPdf = { name: string; size: number; addedAt: number; contentHash: string; bytes: ArrayBuffer };
export type LocalPdf = PreparedLocalPdf & { id: string };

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
  if (file.size > MAX_PDF_BYTES) throw new Error('PDF en fazla 60 MB olabilir. Daha küçük bir dosya seçin.');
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
  return pdf;
}

export async function readLocalPdf(id: string, databaseName = DATABASE): Promise<LocalPdf | undefined> {
  const db = await openDatabase(databaseName);
  return await new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as LocalPdf | undefined);
    request.onerror = () => reject(request.error || new Error('PDF açılamadı.'));
  });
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
