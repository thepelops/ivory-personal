import { AppSettings, Folder, Note, ThemeMode, ThemeType } from '../types/note';
import { initialFolders, initialNotes } from './sampleNotes';
import { isRecordedAmbient, safeVolume, safeTempo, safeMetronomeTone } from './focusAudio';
import {
  downloadTextFile,
  formatNoteForExport,
  isEncryptedNoteExport,
  LOCKED_NOTE_EXPORT_ERROR,
  sanitizeExportFilename,
} from './noteExport';

const VALID_THEMES = new Set<ThemeType>(['ivory', 'noir', 'nordic', 'sage', 'sienna', 'kitty', 'aurelle', 'hello-kitty']);

function normalizeTheme(theme?: ThemeType | string): ThemeType {
  if (theme && VALID_THEMES.has(theme as ThemeType)) return theme as ThemeType;
  return 'ivory';
}

function normalizeThemeMode(mode?: ThemeMode | string): ThemeMode {
  return mode === 'dark' ? 'dark' : 'light';
}

const STORAGE_KEYS = {
  NOTES: 'ivory_notes_v4',
  NOTES_SAVED_AT: 'ivory_notes_saved_at_v1',
  FOLDERS: 'ivory_folders_v4',
  SETTINGS: 'ivory_settings_v3',
  ACTIVE_NOTE_ID: 'ivory_active_note_id_v4',
};

export const defaultSettings: AppSettings = {
  theme: 'ivory',
  themeMode: 'light',
  showMascot: true,
  uiSoundsEnabled: false,
  uiSoundsConfigured: true,
  ambientSound: 'none',
  ambientVolume: 0.4,
  metronomeBpm: 60,
  metronomeVolume: 0.2,
  metronomeTone: 'woodblock',
  defaultFont: 'sans',
  fullWidthEditor: false,
};

let recoveredNotesCache: Note[] | null = null;
let backupRecoveryAttempted = false;

function triggerBackupRecovery(): void {
  if (backupRecoveryAttempted || typeof indexedDB === 'undefined') return;
  backupRecoveryAttempted = true;
  void loadNotesBackup()
    .then((backup) => {
      if (!backup) return;
      recoveredNotesCache = backup;
      try {
        localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(backup));
        localStorage.setItem(STORAGE_KEYS.NOTES_SAVED_AT, String(Date.now()));
      } catch {
        /* localStorage dolu olabilir; bellek önbelleğinde tutuluyor */
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('ivory:notes-recovered', { detail: { notes: backup } }));
      }
    })
    .catch(() => undefined);
}

export async function loadNotesWithBackup(): Promise<Note[]> {
  try {
    const backup = await loadNotesBackup();
    if (backup) {
      recoveredNotesCache = backup;
      return backup;
    }
  } catch {
    /* fallback to synchronous load */
  }
  return loadNotes();
}

export function loadNotes(): Note[] {
  triggerBackupRecovery();
  if (recoveredNotesCache) return recoveredNotesCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.NOTES);
    if (!raw) {
      try {
        localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(initialNotes));
      } catch {
        /* yoksay */
      }
      return initialNotes;
    }
    return JSON.parse(raw);
  } catch {
    return recoveredNotesCache ?? initialNotes;
  }
}

let lastSavedNotesJson: string | null = null;

export function saveNotes(notes: Note[]): void {
  const serialized = JSON.stringify(notes);
  if (lastSavedNotesJson === serialized) return;
  lastSavedNotesJson = serialized;
  recoveredNotesCache = notes;
  try {
    localStorage.setItem(STORAGE_KEYS.NOTES, serialized);
    localStorage.setItem(STORAGE_KEYS.NOTES_SAVED_AT, String(Date.now()));
    void saveNotesBackup(notes).catch(() => undefined);
  } catch (err) {
    console.error('Notes save error:', err);
    void saveNotesBackup(notes).then(() => notifyStorageIssue(
      'Bu cihazın hızlı kayıt alanı doldu. Notlar daha geniş tarayıcı deposuna kaydedildi; erişimi korumak için yedek de alabilirsiniz.'
    )).catch(() => {
      lastSavedNotesJson = null;
      notifyStorageIssue(
        'Bu cihazda kayıt alanı doldu ve notlar yedeklenemedi. Tuval çizimlerini dışa aktarın veya azaltıp yeniden deneyin.'
      );
    });
  }
}

let lastStorageNoticeAt = 0;
function notifyStorageIssue(message: string) {
  if (Date.now() - lastStorageNoticeAt < 30_000) return;
  lastStorageNoticeAt = Date.now();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ivory:storage-issue', { detail: { message } }));
  }
}

interface NotesBackup {
  notes: Note[];
  savedAt: number;
}

let cachedBackupDb: Promise<IDBDatabase> | null = null;

function openNotesBackupDb(): Promise<IDBDatabase> {
  if (cachedBackupDb) return cachedBackupDb;
  cachedBackupDb = new Promise((resolve, reject) => {
    const request = indexedDB.open('ivory-notes-local', 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('snapshots')) request.result.createObjectStore('snapshots', { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => { cachedBackupDb = null; };
      db.onversionchange = () => { db.close(); cachedBackupDb = null; };
      resolve(db);
    };
    request.onerror = () => {
      cachedBackupDb = null;
      reject(request.error);
    };
  });
  return cachedBackupDb;
}

function saveNotesBackup(notes: Note[]): Promise<void> {
  return openNotesBackupDb().then((db) => new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction('snapshots', 'readwrite');
    } catch {
      cachedBackupDb = null;
      openNotesBackupDb().then((freshDb) => {
        const retryTx = freshDb.transaction('snapshots', 'readwrite');
        retryTx.objectStore('snapshots').put({ id: 'notes', notes, savedAt: Date.now() } satisfies NotesBackup & { id: string });
        retryTx.oncomplete = () => resolve();
        retryTx.onerror = () => reject(retryTx.error);
        retryTx.onabort = () => reject(retryTx.error);
      }).catch(reject);
      return;
    }
    tx.objectStore('snapshots').put({ id: 'notes', notes, savedAt: Date.now() } satisfies NotesBackup & { id: string });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export async function loadNotesBackup(): Promise<Note[] | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openNotesBackupDb();
  const backup = await new Promise<NotesBackup | undefined>((resolve, reject) => {
    const request = db.transaction('snapshots', 'readonly').objectStore('snapshots').get('notes');
    request.onsuccess = () => resolve(request.result as NotesBackup | undefined);
    request.onerror = () => reject(request.error);
  });
  if (!backup) return null;
  const rawLocal = localStorage.getItem(STORAGE_KEYS.NOTES);
  let hasValidLocal = false;
  if (rawLocal) {
    try {
      const parsed = JSON.parse(rawLocal);
      hasValidLocal = Array.isArray(parsed);
    } catch {
      hasValidLocal = false;
    }
  }
  if (!hasValidLocal) return backup.notes;
  const localSavedAt = Number(localStorage.getItem(STORAGE_KEYS.NOTES_SAVED_AT) || 0);
  return backup.savedAt > localSavedAt ? backup.notes : null;
}

export function loadFolders(): Folder[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.FOLDERS);
    if (!raw) {
      saveFolders(initialFolders);
      return initialFolders;
    }
    const saved = JSON.parse(raw);
    const savedIds = new Set(saved.map((f: Folder) => f.id));
    const missing = initialFolders.filter((f) => !savedIds.has(f.id));
    if (missing.length > 0) {
      const merged = [...saved, ...missing];
      saveFolders(merged);
      return merged;
    }
    return saved;
  } catch {
    return initialFolders;
  }
}

export function saveFolders(folders: Folder[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.FOLDERS, JSON.stringify(folders));
  } catch (err) {
    console.error('Folders save error:', err);
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return defaultSettings;
    const saved = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...defaultSettings,
      ...saved,
      theme: normalizeTheme(saved.theme),
      themeMode: normalizeThemeMode(saved.themeMode),
      uiSoundsEnabled: saved.uiSoundsConfigured ? saved.uiSoundsEnabled === true : true,
      uiSoundsConfigured: true,
      ambientSound: isRecordedAmbient(saved.ambientSound) ? saved.ambientSound : 'none',
      ambientVolume: safeVolume(saved.ambientVolume, 0.4),
      metronomeBpm: safeTempo(saved.metronomeBpm),
      metronomeVolume: safeVolume(saved.metronomeVolume, 0.2),
      metronomeTone: safeMetronomeTone(saved.metronomeTone),
    };
  } catch {
    return defaultSettings;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify({ ...settings, theme: normalizeTheme(settings.theme), themeMode: normalizeThemeMode(settings.themeMode) }));
  } catch (err) {
    console.error('Settings save error:', err);
  }
}

export function loadActiveNoteId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_NOTE_ID);
  } catch {
    return null;
  }
}

export function saveActiveNoteId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_NOTE_ID, id);
  } catch (err) {
    console.error('Active note id save error:', err);
  }
}

// Export single note as Markdown file (fails closed on locked or encrypted notes)
export function exportNoteAsMarkdown(note: Note, options?: { includeFrontmatter?: boolean }) {
  if (note.isLocked || isEncryptedNoteExport(note.content || '')) {
    throw new Error(LOCKED_NOTE_EXPORT_ERROR);
  }
  const content = formatNoteForExport(note, {
    format: 'md',
    includeFrontmatter: options?.includeFrontmatter ?? true,
  });
  const filename = sanitizeExportFilename(note.title || 'Ivory_Note', 'md');
  downloadTextFile(filename, content, 'text/markdown;charset=utf-8');
}

// Export full workspace as JSON
export function exportWorkspaceJSON(notes: Note[], folders: Folder[]) {
  const data = {
    version: '2.0',
    exportedAt: new Date().toISOString(),
    notes,
    folders
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const now = new Date();
  const localDate = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  a.download = `Ivory_Backup_${localDate}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// Import full workspace from JSON
export function importWorkspaceJSON(file: File): Promise<{ notes: Note[]; folders: Folder[] }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed.notes)) {
          resolve({
            notes: parsed.notes,
            folders: Array.isArray(parsed.folders) ? parsed.folders : initialFolders
          });
        } else {
          reject(new Error('Geçersiz dosya formatı.'));
        }
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsText(file);
  });
}

/** Çıkışta bu cihazdaki not verilerini temizle (ayarlar kalır) */
export function clearLocalNoteData(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.NOTES);
    localStorage.removeItem(STORAGE_KEYS.FOLDERS);
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_NOTE_ID);
  } catch {
    /* yoksay */
  }
}
