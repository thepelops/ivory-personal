export interface CustomFontRecord {
  id: string;
  name: string;
  family: string;
  source: 'file' | 'system';
  bytes?: ArrayBuffer;
  format?: string;
  addedAt: number;
}

const DATABASE = typeof document !== 'undefined' && document.documentElement.dataset.ivoryPersonal === 'true'
  ? 'ivory-personal-custom-fonts'
  : 'ivory-canvas-custom-fonts';
const STORE = 'fonts';
const MAX_FONT_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['ttf', 'otf', 'woff', 'woff2']);

const loadedFaces = new Map<string, FontFace>();
const loadingById = new Map<string, Promise<CustomFontRecord | null>>();

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Özel font deposu açılamadı.'));
  });
}

function notifyCustomFontsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ivory:custom-fonts-changed'));
  }
}

function sanitizeFontDisplayName(raw: string): string {
  return raw
    .replace(/['";{}<>\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

async function registerFontFace(record: CustomFontRecord): Promise<void> {
  if (record.source !== 'file' || !record.bytes || typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  if (loadedFaces.has(record.id)) return;
  const familyName = record.family.replace(/^['"]|['"]$/g, '').split(',')[0].trim();
  const face = new FontFace(familyName, record.bytes.slice(0));
  const loaded = await face.load();
  document.fonts.add(loaded);
  loadedFaces.set(record.id, loaded);
}

export async function listCustomFonts(): Promise<CustomFontRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDatabase();
  try {
    return await new Promise<CustomFontRecord[]>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      request.onsuccess = () => {
        const items = Array.isArray(request.result) ? (request.result as CustomFontRecord[]) : [];
        resolve(items.sort((a, b) => b.addedAt - a.addedAt));
      };
      request.onerror = () => reject(request.error || new Error('Özel fontlar okunamadı.'));
    });
  } finally {
    db.close();
  }
}

async function getCustomFont(id: string): Promise<CustomFontRecord | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  const db = await openDatabase();
  try {
    return await new Promise<CustomFontRecord | undefined>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
      request.onsuccess = () => resolve(request.result as CustomFontRecord | undefined);
      request.onerror = () => reject(request.error || new Error('Özel font bulunamadı.'));
    });
  } finally {
    db.close();
  }
}

async function putCustomFont(record: CustomFontRecord): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const request = tx.objectStore(STORE).put(record);
      request.onerror = () => reject(request.error || new Error('Özel font kaydedilemedi.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Özel font kaydedilemedi.'));
      tx.onabort = () => reject(tx.error || new Error('Özel font kaydedilemedi.'));
    });
  } finally {
    db.close();
  }
}

export async function saveCustomFontFile(file: File): Promise<CustomFontRecord> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error('Desteklenen font biçimleri: .ttf, .otf, .woff, .woff2');
  }
  if (!file.size) {
    throw new Error('Font dosyası boş.');
  }
  if (file.size > MAX_FONT_BYTES) {
    throw new Error('Font dosyası en fazla 10 MB olabilir.');
  }

  const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const displayName = sanitizeFontDisplayName(baseName) || 'Özel Font';
  const id = crypto.randomUUID();
  const familyToken = `IvoryCustom-${id.slice(0, 8)}`;
  const bytes = await file.arrayBuffer();

  const record: CustomFontRecord = {
    id,
    name: displayName,
    family: `'${familyToken}'`,
    source: 'file',
    bytes,
    format: ext,
    addedAt: Date.now(),
  };

  try {
    await registerFontFace(record);
  } catch {
    throw new Error('Font dosyası yüklenemedi. Dosyanın geçerli bir font olduğundan emin olun.');
  }

  await putCustomFont(record);
  notifyCustomFontsChanged();
  return record;
}

export async function saveSystemFont(rawName: string): Promise<CustomFontRecord> {
  const cleanName = sanitizeFontDisplayName(rawName);
  if (!cleanName) {
    throw new Error('Geçerli bir sistem fontu adı girin.');
  }

  const existing = (await listCustomFonts()).find(
    font => font.source === 'system' && font.name.toLocaleLowerCase('tr') === cleanName.toLocaleLowerCase('tr'),
  );
  if (existing) return existing;

  const record: CustomFontRecord = {
    id: `sys-${crypto.randomUUID()}`,
    name: cleanName,
    family: `'${cleanName}', system-ui, sans-serif`,
    source: 'system',
    addedAt: Date.now(),
  };

  await putCustomFont(record);
  notifyCustomFontsChanged();
  return record;
}

export async function deleteCustomFont(id: string): Promise<void> {
  const face = loadedFaces.get(id);
  if (face && typeof document !== 'undefined') {
    document.fonts.delete(face);
    loadedFaces.delete(id);
  }

  if (typeof indexedDB !== 'undefined') {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Özel font silinemedi.'));
        tx.onabort = () => reject(tx.error || new Error('Özel font silinemedi.'));
      });
    } finally {
      db.close();
    }
  }
  notifyCustomFontsChanged();
}

export async function ensureCustomFontLoaded(id?: string | null): Promise<CustomFontRecord | null> {
  if (!id) return null;
  const active = loadingById.get(id);
  if (active) return active;

  const job = (async () => {
    const record = await getCustomFont(id);
    if (!record) return null;
    if (record.source === 'file') {
      await registerFontFace(record).catch(() => undefined);
    }
    return record;
  })().finally(() => {
    loadingById.delete(id);
  });

  loadingById.set(id, job);
  return job;
}

export async function ensureAllCustomFontsLoaded(): Promise<CustomFontRecord[]> {
  const records = await listCustomFonts();
  await Promise.allSettled(records.filter(r => r.source === 'file').map(registerFontFace));
  return records;
}
