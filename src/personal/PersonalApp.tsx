import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUpRight, BookOpen, Check, CheckSquare, ChevronRight, Copy, CreditCard, Download, FileText, FileUp, FolderOpen, Headphones, Maximize2, Menu, Minimize2, Minus, MoreHorizontal, Network, PenTool, Plus, Save, Search, Settings, Square, Upload, Wifi, X } from 'lucide-react';
import type { AppSettings, AppViewType, Folder, Note } from '../types/note';
import { DEFAULT_PAYMENT_PREFERENCES, type CurrencyCode, type FxRatesCache, type PaymentEntry, type PaymentPlan, type PaymentPreferences } from '../types/payment';
import { ensureFont } from '../utils/fonts';
import { ACCENT_PRESETS, getAccentPreset, getThemePreference, resolveColorMode } from '../utils/themeMode';
import { defaultSettings } from '../utils/storage';
import { lockNote, unlockNote } from '../utils/lockNote';
import { hashPassword } from '../utils/crypto';
import { importMarkdownFiles, type ImportMarkdownFileInput } from '../utils/markdownBridge';
import { isEncryptedNoteExport, parseEncryptedNoteEnvelope } from '../utils/noteExport';
import type { PortableNote } from './workspace/transfer';
import { soundEngine } from '../utils/soundEngine';
import { focusAudio } from '../utils/focusAudio';
import { recordFocusAudioMinutes } from '../utils/studyStats';
import { computeMonthlyBurden, findLatestCyclePaymentEntry, formatMinor, getHomeAlertPlans, getPlanUrgency, recordPlanPayment, rollbackPlanPayment, todayIso } from '../utils/paymentCore';
import { DEFAULT_FX_RATES, loadFxRates, refreshFxRatesIfNeeded, saveFxRates } from '../utils/fxRates';
import {
  checkAppUpdate,
  dismissUpdateVersion,
  downloadAndInstallUpdate,
  formatUpdateBytesMb,
  getAutoCheckUpdates,
  getDismissedUpdateVersion,
  isAndroidRuntime,
  isTauriRuntime,
  openReleaseUrl,
  parseUpdateNoteItems,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from '../utils/appUpdater';
import { syncRustSearchIndex } from '../utils/rustCore';
import { checkAndSendPaymentNotifications, loadPaymentPreferences, requestPaymentNotificationPermission, savePaymentPreferences, sendTestPaymentNotification } from '../utils/paymentNotifications';
import { buildPaymentsBackupText, type PaymentExportFormat } from '../utils/paymentExport';
import { makePage, updatePages } from '../components/Notebook/notebookModel';
import { HomePaymentsStrip } from '../components/Payments/HomePaymentsStrip';
import { WorkspaceEngine } from './workspace/engine';
import { chooseDirectory, hasAndroidBridge, isNative, saveAndroidBackup } from './workspace/directory';
import { readPreference, writePreference } from './workspace/local';
import { popTopBackLayer, pushBackLayer } from './backLayerStack';
import { UndoManager, formatUndoToast } from './undoManager';
import { decode, readManifest, type Payload } from './workspace/model';
import { createBackup, migrateLegacy, restoreBackup } from './workspace/transfer';
import { extractTasks, type TaskRecord } from '../utils/tasks';
import {
  computePairSyncKey,
  computeWorkspaceFingerprint,
  getSavedLanDeviceId,
  getSavedLanDeviceName,
  loadTrustedLanPeers,
  mergeIncomingNotes,
  mergeIncomingPaymentEntries,
  mergeIncomingPaymentPlans,
  mergeIncomingTasks,
  parseIncomingLanWirePayload,
  removeTrustedLanPeer,
  serializeLanWirePayload,
  setSavedLanDeviceName,
  upsertTrustedLanPeer,
  verifyIncomingLogoAsset,
  type IncomingPairRequest,
  type LanLogoAssetData,
  type LanPeer,
  type LocalLanInfo,
  type TrustedLanPeer,
} from './workspace/lanSync';
import { AUTO_SNAPSHOT_INTERVAL_MS, MAX_NOTE_SNAPSHOTS, optimizeWorkspaceNotes } from './workspace/compact';
import { flushEditor, useWorkspace } from './useWorkspace';
import { PersonalDialog } from './PersonalDialogs';
import { FormField } from './ui/Primitives';
import { PersonalSelect } from '../components/PersonalSelect';
import { FOLDER_COLORS, getFolderColor, IVORY_DRAG_ITEM_MIME } from './folderColors';
import { FolderView } from './FolderView';
import { ItemActionMenu } from './ItemActionMenu';
import { PersonalNavDrawer } from './PersonalNavDrawer';
import { IvoryLogo } from '../components/IvoryLogo';
import { EmptyState } from './ui/EmptyState';
import { IvoryEmptyIcon } from './icons/IvoryEmptyIcons';
import { IvoryGlyph } from './icons/IvoryGlyphs';
import type { IvoryGlyphKind } from './icons/ivoryGlyphPaths';
import { CreateLinkPairDialog, LinksDialog } from './LinksDialog';
import { SettingsModal, type SettingsTab } from './SettingsModal';
import { isGraphFeatureEnabled } from './featureFlags';
import { CreateNotebookDialog, type NotebookSpreadKind } from '../components/Notebook/CreateNotebookDialog';
import { AddPdfDialog } from '../components/Pdf/AddPdfDialog';

const NoteEditor = lazy(() => import('../components/Editor/NoteEditor').then(m => ({ default: m.NoteEditor })));
const NoteInspector = lazy(() => import('../components/Editor/NoteInspector').then(m => ({ default: m.NoteInspector })));
const TasksKanban = lazy(() => import('../components/Kanban/TasksKanban').then(m => ({ default: m.TasksKanban })));
const CommandPalette = lazy(() => import('../components/CommandPalette').then(m => ({ default: m.CommandPalette })));
const LockModal = lazy(() => import('../components/Modals/LockModal').then(m => ({ default: m.LockModal })));
const ExportNoteDialog = lazy(() => import('../components/Modals/ExportNoteDialog').then(m => ({ default: m.ExportNoteDialog })));
const LanSyncModal = lazy(() => import('../components/Modals/LanSyncModal').then(m => ({ default: m.LanSyncModal })));
const FocusSounds = lazy(() => import('../components/FocusSounds').then(m => ({ default: m.FocusSounds })));
const NotebookLibrary = lazy(() => import('../components/Notebook/NotebookLibrary').then(m => ({ default: m.NotebookLibrary })));
const NotebookReader = lazy(() => import('../components/Notebook/NotebookReader').then(m => ({ default: m.NotebookReader })));
const MindNetworkView = lazy(() => import('../components/Graph/MindNetworkView').then(m => ({ default: m.MindNetworkView })));
const PdfLibrary = lazy(() => import('../components/Pdf/PdfLibrary').then(m => ({ default: m.PdfLibrary })));
const PdfStudyWorkspace = lazy(() => import('../components/Pdf/PdfStudyWorkspace').then(m => ({ default: m.PdfStudyWorkspace })));
const ProfileView = lazy(() => import('../components/ProfileView').then(m => ({ default: m.ProfileView })));
const PaymentsView = lazy(() => import('../components/Payments/PaymentsView').then(m => ({ default: m.PaymentsView })));

const SHORT_DATE_FMT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const SHORT_TIME_FMT = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const HOME_DATE_FMT = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });

function normalizeSearchText(value: string): string {
  return value
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');
}

function getHomeGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Günaydın';
  if (hour >= 12 && hour < 18) return 'İyi çalışmalar';
  if (hour >= 18 && hour < 23) return 'İyi akşamlar';
  return 'İyi geceler';
}

function formatRelativeDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return `Bugün ${SHORT_TIME_FMT.format(date)}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Dün';
  return SHORT_DATE_FMT.format(date);
}

function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function describeConflictTitle(payload: Payload): string {
  switch (payload.kind) {
    case 'note':
      return payload.value.title || 'Başlıksız not';
    case 'folder':
      return payload.value.name;
    case 'payment-plan':
      return `${payload.value.name} (${formatMinor(payload.value.amountMinor, payload.value.currency)})`;
    case 'payment-entry':
      return `${payload.value.planName} (${formatMinor(payload.value.amountMinor, payload.value.currency)})`;
    case 'task':
      return payload.value.title || 'Başlıksız görev';
  }
}

function describeConflictPreview(payload: Payload): string {
  switch (payload.kind) {
    case 'note':
      if (payload.value.isLocked) return 'Kilitli içerik';
      return payload.value.content || `${payload.value.mode === 'canvas' || payload.value.kind === 'notebook' ? `Tuval / defter içeriği (${payload.value.canvasElements?.length || 0} öğe${payload.value.localPdfs?.length ? `, ${payload.value.localPdfs.length} PDF` : ''})` : 'Tuval / defter içeriği'}`;
    case 'folder':
      return payload.value.name;
    case 'payment-plan':
      return `${payload.value.name} · ${formatMinor(payload.value.amountMinor, payload.value.currency)} · Sonraki ödeme: ${payload.value.nextDueDate}`;
    case 'payment-entry':
      return `${payload.value.planName} · ${formatMinor(payload.value.amountMinor, payload.value.currency)} · Ödeme tarihi: ${payload.value.paidAt}`;
    case 'task': {
      const statusLabel =
        payload.value.status === 'completed'
          ? 'Tamamlandı'
          : payload.value.status === 'inprogress'
            ? 'Üzerinde çalışılıyor'
            : 'Yapılacak';
      return `${payload.value.title || 'Başlıksız görev'} · ${statusLabel}${payload.value.dueDate ? ` · Son tarih: ${payload.value.dueDate}` : ''}`;
    }
  }
}

const LAST_BACKUP_STORAGE_KEY = 'ivory:last-backup-at';

function readLastBackupAt(): number | null {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeLastBackupAt(timestamp: number): void {
  try {
    localStorage.setItem(LAST_BACKUP_STORAGE_KEY, String(timestamp));
  } catch {
    /* ignore storage errors */
  }
}

function readThemeCssVar(name: string): string {
  if (typeof window === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function getActiveAccentHex(mode: 'light' | 'dark'): string {
  const fromCss = readThemeCssVar('--accent-button');
  if (fromCss.startsWith('#')) return fromCss;
  const preset = ACCENT_PRESETS.find(p => p.id === getAccentPreset()) || ACCENT_PRESETS[0];
  return mode === 'light' ? preset.swatchLight : preset.swatchDark;
}

function formatFxRateInput(value: number): string {
  return Number.isFinite(value) ? value.toFixed(4) : '';
}

function getSectionLabel(view: AppViewType, activeFolderName?: string | null): string {
  switch (view) {
    case 'home': return 'Başlangıç';
    case 'profile': return 'Profil';
    case 'notes': return 'Notlar';
    case 'notebooks': return 'Defterler';
    case 'canvas': return 'Tuvaller';
    case 'pdfs': return "PDF'ler";
    case 'graph': return 'Bağlantılar';
    case 'kanban': return 'Görevler';
    case 'payments': return 'Ödemeler';
    case 'trash': return 'Çöp kutusu';
    case 'folder': return activeFolderName || 'Klasör';
    default: return 'Başlangıç';
  }
}

function parseRateInput(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0 || num > 100_000) return null;
  return num;
}
function makeNote(mode: Note['mode'] = 'document', title = '', font: Note['font'] = 'sans'): Note {
  const now = Date.now();
  return { id: crypto.randomUUID(), title, content: '', mode, font, tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: now, updatedAt: now, ...(mode === 'canvas' ? { canvasElements: [], canvasPaper: 'dots' } : {}) };
}
async function exportTextFile(name: string, text: string, mime: string, filterLabel: string, ext: string) {
  if (hasAndroidBridge()) {
    await saveAndroidBackup(name, text);
    return;
  }
  if (isNative()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeTextFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({ defaultPath: name, filters: [{ name: filterLabel, extensions: [ext] }] });
    if (path) await writeTextFile(path, text);
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function downloadBackup(data: unknown) {
  const date = new Date();
  const name = `Ivory_${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}.json`;
  await exportTextFile(name, JSON.stringify(data), 'application/json', 'Ivory yedeği', 'json');
}

async function executeMarkdownImport(params: {
  files: File[];
  engine: WorkspaceEngine;
  existingFolders: Folder[];
  existingNotes: Note[];
  defaultFont: AppSettings['defaultFont'];
  saveFolder: (folder: Folder) => Promise<unknown>;
  saveNote: (note: PortableNote) => Promise<unknown>;
}): Promise<{ message: string; variant: 'success' | 'error' }> {
  const { files, engine, existingFolders, existingNotes, defaultFont, saveFolder, saveNote } = params;
  const inputs: ImportMarkdownFileInput[] = [];
  const standaloneEncrypted: Array<{ relativePath: string; text: string }> = [];
  const warnings: string[] = [];
  const imageExts = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.avif']);
  const textExts = new Set(['.md', '.markdown', '.txt']);

  for (const file of files) {
    const rawRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const lower = rawRel.toLowerCase();
    const dotIdx = lower.lastIndexOf('.');
    const ext = dotIdx === -1 ? '' : lower.slice(dotIdx);

    try {
      if (ext === '.ivorynote') {
        standaloneEncrypted.push({ relativePath: rawRel, text: await file.text() });
      } else if (textExts.has(ext)) {
        const text = await file.text();
        inputs.push({ relativePath: rawRel, text, mimeType: file.type });
      } else if (imageExts.has(ext) || file.type.startsWith('image/')) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        inputs.push({ relativePath: rawRel, bytes, mimeType: file.type });
      }
    } catch {
      warnings.push(`${file.name}: dosya okunamadı`);
    }
  }

  const result = importMarkdownFiles(inputs, existingFolders, existingNotes);
  warnings.push(...result.warnings);

  let folderCount = 0;
  for (const folder of result.folders) {
    await saveFolder(folder);
    folderCount += 1;
  }

  const assetsByNoteId = new Map<string, Record<string, { path: string; mime: string; name?: string }>>();
  for (const asset of result.assetsToStore) {
    const dotIdx = asset.relativePath.lastIndexOf('.');
    const ext = (dotIdx === -1 ? 'bin' : asset.relativePath.slice(dotIdx + 1)).toLowerCase() || 'bin';
    try {
      const assetPath = await engine.putAsset(asset.bytes, ext);
      const currentMap = assetsByNoteId.get(asset.noteId) ?? {};
      currentMap[`md-asset:${asset.relativePath}`] = {
        path: assetPath,
        mime: asset.mimeType,
        name: asset.targetRef,
      };
      assetsByNoteId.set(asset.noteId, currentMap);
    } catch {
      warnings.push(`${asset.relativePath}: görsel ek kaydedilemedi`);
    }
  }

  const encryptedById = new Map(result.encryptedImports.map(entry => [entry.note.id, entry]));
  let importedCount = 0;
  let encryptedCount = 0;

  for (const note of result.notes) {
    const encEntry = encryptedById.get(note.id);
    if (encEntry) {
      try {
        const envelope = parseEncryptedNoteEnvelope(encEntry.raw);
        const lockedNoteRecord: Note = {
          ...note,
          title: envelope.title?.trim() || note.title,
          content: envelope.payload,
          isLocked: true,
          passwordHash: undefined,
        };
        await saveNote(lockedNoteRecord);
        importedCount += 1;
        encryptedCount += 1;
      } catch (err) {
        warnings.push(`${encEntry.relativePath}: ${err instanceof Error ? err.message : 'şifreli zarf geçersiz'}`);
      }
      continue;
    }

    if (isEncryptedNoteExport(note.content)) {
      try {
        const envelope = parseEncryptedNoteEnvelope(note.content);
        await saveNote({
          ...note,
          title: envelope.title?.trim() || note.title,
          content: envelope.payload,
          isLocked: true,
          passwordHash: undefined,
        });
        importedCount += 1;
        encryptedCount += 1;
      } catch (err) {
        warnings.push(`${note.sourcePath || note.title}: ${err instanceof Error ? err.message : 'şifreli zarf geçersiz'}`);
      }
      continue;
    }

    const noteAssets = assetsByNoteId.get(note.id);
    const noteToSave: PortableNote = noteAssets
      ? { ...note, workspaceAssets: noteAssets }
      : note;
    await saveNote(noteToSave);
    importedCount += 1;
  }

  const existingBySource = new Map<string, Note>();
  for (const existing of existingNotes) {
    if (existing.sourcePath) existingBySource.set(existing.sourcePath.toLocaleLowerCase('tr'), existing);
  }

  for (const item of standaloneEncrypted) {
    try {
      const envelope = parseEncryptedNoteEnvelope(item.text);
      const baseName = item.relativePath.split('/').pop()?.replace(/\.ivorynote$/i, '') || 'Kilitli Not';
      const normalizedPath = item.relativePath.replace(/\\/g, '/');
      const matched = existingBySource.get(normalizedPath.toLocaleLowerCase('tr'));
      const now = Date.now();
      const lockedNoteRecord: Note = {
        id: matched?.id || crypto.randomUUID(),
        kind: 'note',
        title: envelope.title?.trim() || baseName,
        content: envelope.payload,
        folderId: matched?.folderId ?? null,
        tags: matched?.tags ?? [],
        sourcePath: normalizedPath,
        isFavorite: matched?.isFavorite ?? false,
        isPinned: matched?.isPinned ?? false,
        isLocked: true,
        passwordHash: undefined,
        createdAt: matched?.createdAt ?? now,
        updatedAt: now,
        font: matched?.font ?? defaultFont,
        mode: 'document',
      };
      await saveNote(lockedNoteRecord);
      importedCount += 1;
      encryptedCount += 1;
    } catch (err) {
      warnings.push(`${item.relativePath}: ${err instanceof Error ? err.message : 'şifreli zarf geçersiz'}`);
    }
  }

  const parts = [`${importedCount} not, ${folderCount} klasör aktarıldı`];
  if (encryptedCount > 0) parts.push(`${encryptedCount} şifreli`);
  if (warnings.length > 0) parts.push(`${warnings.length} uyarı`);
  return {
    message: `${parts.join(', ')}.`,
    variant: warnings.length > 0 && importedCount === 0 ? 'error' : 'success',
  };
}

export function PersonalApp() {
  const ws = useWorkspace();
  const [today] = useState(() => new Date());
  const [view, setView] = useState<AppViewType>('home');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [bookId, setBookId] = useState<string | null>(null);
  const [activePdfId, setActivePdfId] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [mobileEditor, setMobileEditor] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [inspector, setInspector] = useState(false);
  const [palette, setPalette] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [optimizeSummary, setOptimizeSummary] = useState('');
  const [linksModalNoteId, setLinksModalNoteId] = useState<string | null>(null);
  const [linkPairModal, setLinkPairModal] = useState<{ open: boolean; sourceId: string | null }>({ open: false, sourceId: null });
  const [graphFocusId, setGraphFocusId] = useState<string | null>(null);
  const [pdfTopbarLeft, setPdfTopbarLeft] = useState<HTMLDivElement | null>(null);
  const [pdfTopbarRight, setPdfTopbarRight] = useState<HTMLDivElement | null>(null);
  const [lockOpen, setLockOpen] = useState(false);
  const [lanSyncOpen, setLanSyncOpen] = useState(false);
  const [permanentIds, setPermanentIds] = useState<string[] | null>(null);
  const [selectedTrashIds, setSelectedTrashIds] = useState<string[]>([]);
  const [workspaceName, setWorkspaceName] = useState('Kişisel alan');
  const [settings, setSettings] = useState<AppSettings>({ ...defaultSettings, theme: 'noir', themeMode: 'dark', showMascot: false, defaultFont: 'sans', uiSoundsEnabled: false });
  const [busy, setBusy] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string; variant: 'info' | 'success' | 'error'; undo?: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);
  const [lastBackupAt, setLastBackupAt] = useState<number | null>(() => readLastBackupAt());
  const [storageMetrics, setStorageMetrics] = useState<{ assetCount: number; assetBytes: number; pendingSyncCount: number }>({
    assetCount: 0,
    assetBytes: 0,
    pendingSyncCount: 0,
  });
  const [mobileTopMenuOpen, setMobileTopMenuOpen] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [updateDialogDismissed, setUpdateDialogDismissed] = useState(false);
  const [updateDetailsOpen, setUpdateDetailsOpen] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateInstallMsg, setUpdateInstallMsg] = useState('');
  const [updateInstallTone, setUpdateInstallTone] = useState<'info' | 'success' | 'error'>('info');
  const [updateNeedsInstallOnly, setUpdateNeedsInstallOnly] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [resolvedColorMode, setResolvedColorMode] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && (document.documentElement.dataset.colorMode === 'light' || document.documentElement.dataset.colorMode === 'dark')
      ? document.documentElement.dataset.colorMode
      : resolveColorMode(getThemePreference())
  );

  useEffect(() => {
    const syncMode = (e?: Event) => {
      const detailMode = (e as CustomEvent<{ resolved?: 'light' | 'dark' }> | undefined)?.detail?.resolved;
      const next: 'light' | 'dark' =
        detailMode === 'light' || detailMode === 'dark'
          ? detailMode
          : document.documentElement.dataset.colorMode === 'light'
            ? 'light'
            : resolveColorMode(getThemePreference());
      setResolvedColorMode(next);
    };
    syncMode();
    window.addEventListener('ivory:theme-mode-changed', syncMode);
    return () => window.removeEventListener('ivory:theme-mode-changed', syncMode);
  }, []);

  const handleDirectUpdateInstall = async () => {
    if (!availableUpdate) return;
    setUpdateInstalling(true);
    setUpdateInstallTone('info');
    setUpdateInstallMsg(
      isAndroidRuntime()
        ? 'Tarayıcı açılıyor…'
        : updateNeedsInstallOnly
          ? 'Güncelleme uygulanıyor…'
          : 'Bağlantı kuruluyor…',
    );
    setUpdateProgress(null);
    try {
      const res = await downloadAndInstallUpdate(
        availableUpdate,
        evt => {
          setUpdateProgress(evt);
          setUpdateInstallMsg(evt.message);
        },
        { installOnly: updateNeedsInstallOnly },
      );
      if (res.ok) {
        setUpdateNeedsInstallOnly(false);
        setUpdateInstallTone('success');
        setUpdateInstallMsg(
          res.openedBrowser
            ? 'Tarayıcı açıldı. İndirilen APK dosyasını açıp güncelleyebilirsin.'
            : res.message ||
              (res.restarted
                ? 'Güncelleme uygulanıyor, uygulama yeniden başlatılıyor…'
                : `İndirildi ve doğrulandı: ${res.downloadedPath || ''}`)
        );
      } else {
        setUpdateNeedsInstallOnly(Boolean(res.needsPermission));
        setUpdateInstallTone('error');
        setUpdateInstallMsg(res.error || 'Güncelleme başlatılamadı.');
      }
    } catch (e) {
      setUpdateNeedsInstallOnly(false);
      setUpdateInstallTone('error');
      setUpdateInstallMsg(e instanceof Error ? e.message : 'Güncelleme indirilemedi.');
    } finally {
      setUpdateInstalling(false);
    }
  };

  useEffect(() => {
    if (!mobileTopMenuOpen) return;
    const unregisterBackLayer = pushBackLayer(() => setMobileTopMenuOpen(false), 'mobile-top-menu');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileTopMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregisterBackLayer();
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileTopMenuOpen]);

  useEffect(() => {
    if (!navOpen) return;
    return pushBackLayer(() => setNavOpen(false), 'mobile-nav');
  }, [navOpen]);

  useEffect(() => {
    if (!palette) return;
    return pushBackLayer(() => setPalette(false), 'command-palette');
  }, [palette]);

  useEffect(() => {
    if (!isTauriRuntime() || !getAutoCheckUpdates()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkAppUpdate()
        .then(res => {
          if (!cancelled && res.updateAvailable && getDismissedUpdateVersion() !== res.latestVersion) {
            setAvailableUpdate(res);
          }
        })
        .catch(() => {
          /* ignore offline startup errors silently */
        });
    }, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);
  const [conflictId, setConflictId] = useState<string | null>(null);
  const [folderModal, setFolderModal] = useState<{ mode: 'create' | 'edit'; folder?: Folder } | null>(null);
  const [folderDraftName, setFolderDraftName] = useState('');
  const [folderDraftColor, setFolderDraftColor] = useState('');
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<Folder | null>(null);
  const [createPrompt, setCreatePrompt] = useState<{
    mode: 'document' | 'canvas';
    title: string;
    folderId: string | null;
    canvasPaper?: NonNullable<Note['canvasPaper']>;
    folderOpen?: boolean;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string } | null>(null);
  const [folderNotebookPrompt, setFolderNotebookPrompt] = useState<{ folderId: string } | null>(null);
  const [folderPdfFiles, setFolderPdfFiles] = useState<{ files: (File | { name: string; size: number; addedAt: number; contentHash: string; bytes: ArrayBuffer; sourcePath?: string })[]; folderId: string } | null>(null);
  const folderPdfInputRef = useRef<HTMLInputElement>(null);
  const [unlocked, setUnlocked] = useState(new Map<string, { password: string; note: Note; revisionId: string }>());
  const [isDesktopWindow, setIsDesktopWindow] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [lanPeers, setLanPeers] = useState<LanPeer[]>([]);
  const [trustedLanPeers, setTrustedLanPeers] = useState<TrustedLanPeer[]>(() => loadTrustedLanPeers());
  const [incomingPairRequest, setIncomingPairRequest] = useState<IncomingPairRequest | null>(null);
  const [pendingPairDeviceIds, setPendingPairDeviceIds] = useState<string[]>([]);
  const [lanDeviceName, setLanDeviceName] = useState<string>(() => getSavedLanDeviceName());
  const [lanSyncError, setLanSyncError] = useState('');
  const [localLanInfo, setLocalLanInfo] = useState<LocalLanInfo>({ ip: null, port: null, active: false });
  const [lanAutoSync, setLanAutoSync] = useState(() => {
    try {
      return localStorage.getItem('ivory_lan_auto_sync') === 'true';
    } catch {
      return false;
    }
  });
  const toggleLanAutoSync = useCallback((value: boolean) => {
    setLanAutoSync(value);
    try {
      localStorage.setItem('ivory_lan_auto_sync', value ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, []);
  const [lanSyncNotice, setLanSyncNotice] = useState('');
  const trustedLanPeersRef = useRef(trustedLanPeers);
  const lanDeviceNameRef = useRef(lanDeviceName);
  const [fxRates, setFxRates] = useState<FxRatesCache>(DEFAULT_FX_RATES);
  const [paymentPrefs, setPaymentPrefs] = useState<PaymentPreferences>(DEFAULT_PAYMENT_PREFERENCES);
  const [paymentPrefsLoaded, setPaymentPrefsLoaded] = useState(false);
  const [fxRefreshing, setFxRefreshing] = useState(false);
  const [manualFxDraft, setManualFxDraft] = useState<{ USD: string; EUR: string; GBP: string }>(() => ({
    USD: formatFxRateInput(DEFAULT_FX_RATES.ratesToTry.USD),
    EUR: formatFxRateInput(DEFAULT_FX_RATES.ratesToTry.EUR),
    GBP: formatFxRateInput(DEFAULT_FX_RATES.ratesToTry.GBP),
  }));
  const [openCreatePaymentSignal, setOpenCreatePaymentSignal] = useState(0);
  const [paymentUndo, setPaymentUndo] = useState<{ planName: string; previousPlan: PaymentPlan; entryId: string } | null>(null);
  const [currentTodayIso, setCurrentTodayIso] = useState(() => todayIso(today));
  const paymentUndoTimerRef = useRef<number | null>(null);
  const undoManagerRef = useRef<UndoManager>(new UndoManager(50));
  const importInput = useRef<HTMLInputElement>(null), restoreInput = useRef<HTMLInputElement>(null);
  const markdownFileInputRef = useRef<HTMLInputElement>(null);
  const markdownFolderInputRef = useRef<HTMLInputElement>(null);
  const [exportDialogTarget, setExportDialogTarget] = useState<{ note?: Note; notes?: Note[] } | null>(null);
  const backAction = useRef<() => void>(() => undefined);
  const latestNotesRef = useRef<Note[]>([]);
  const latestPaymentPlansRef = useRef<PaymentPlan[]>([]);
  const latestPaymentEntriesRef = useRef<PaymentEntry[]>([]);
  const latestTasksRef = useRef<TaskRecord[]>([]);
  const pendingPatchesRef = useRef(new Map<string, { seq: number; note: Note }>());
  const patchSeqRef = useRef(0);
  const latestStatesRef = useRef(ws.states);
  const wsSaveRef = useRef(ws.save);
  const wsSavePaymentPlanRef = useRef(ws.savePaymentPlan);
  const wsSavePaymentEntryRef = useRef(ws.savePaymentEntry);
  const wsSaveTaskRef = useRef(ws.saveTask);
  const wsReadLogoBase64Ref = useRef(ws.readLogoAssetBase64);
  const wsStoreVerifiedLogoRef = useRef(ws.storeVerifiedLogoAsset);
  const wsDrainRef = useRef(ws.drain);
  const wsSyncRef = useRef(ws.sync);
  const saveNoteRef = useRef<(rawNote: Note) => Promise<void>>(async () => undefined);
  const lanAutoSyncRef = useRef(lanAutoSync);
  const lanSyncOpenRef = useRef(lanSyncOpen);
  const syncedPeerFingerprintsRef = useRef(new Map<string, string>());
  const lanSyncBusyRef = useRef(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('window');
  const [windowPrefs, setWindowPrefs] = useState<{ startMaximized: boolean; alwaysOnTop: boolean }>({ startMaximized: false, alwaysOnTop: false });
  const [autoSaveMinutes, setAutoSaveMinutes] = useState<number>(5);
  const [saveToastState, setSaveToastState] = useState<'hidden' | 'saving' | 'saved' | 'error'>('hidden');
  const [saveToastMessage, setSaveToastMessage] = useState<string>('');
  const [manualSaveToastActive, setManualSaveToastActive] = useState(false);
  const hadActiveSaveRef = useRef(false);
  const manualSaveRequestedRef = useRef(false);
  const saveToastTimerRef = useRef<number | null>(null);
  const pdfSaveHandleRef = useRef<(() => Promise<{ wroteSource: boolean; sourcePath?: string; annotationCount: number; message: string }>) | null>(null);
  const lastTitlebarDownRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const titlebarDragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    titlebarDragCleanupRef.current?.();
    titlebarDragCleanupRef.current = null;
  }, []);
  const lastLocalLanInfoRef = useRef<string>('');
  const lastLanPeersKeyRef = useRef<string>('');
  const setError = ws.setError;
  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);
  const notifyToast = useCallback((message: string, undo?: () => void, variant: 'info' | 'success' | 'error' = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    const id = ++toastSeqRef.current;
    setToast({ id, message, variant, undo });
    if (variant !== 'error') {
      toastTimerRef.current = window.setTimeout(() => {
        setToast(curr => (curr && curr.id === id ? null : curr));
        toastTimerRef.current = null;
      }, undo ? 4800 : 3500);
    }
  }, []);
  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);
  const protect = useCallback((job: Promise<unknown>) => { void job.catch(e => setError(e.message || String(e))); }, [setError]);
  latestNotesRef.current = pendingPatchesRef.current.size > 0
    ? ws.notes.map(n => pendingPatchesRef.current.get(n.id)?.note ?? n)
    : ws.notes;
  latestPaymentPlansRef.current = ws.paymentPlans;
  latestPaymentEntriesRef.current = ws.paymentEntries;
  latestTasksRef.current = ws.tasks;
  latestStatesRef.current = ws.states;
  wsSaveRef.current = ws.save;
  wsSavePaymentPlanRef.current = ws.savePaymentPlan;
  wsSavePaymentEntryRef.current = ws.savePaymentEntry;
  wsSaveTaskRef.current = ws.saveTask;
  wsReadLogoBase64Ref.current = ws.readLogoAssetBase64;
  wsStoreVerifiedLogoRef.current = ws.storeVerifiedLogoAsset;
  wsDrainRef.current = ws.drain;
  wsSyncRef.current = ws.sync;
  lanAutoSyncRef.current = lanAutoSync;
  lanSyncOpenRef.current = lanSyncOpen;
  trustedLanPeersRef.current = trustedLanPeers;
  lanDeviceNameRef.current = lanDeviceName;

  const getDeletedTimestamps = useCallback(() => {
    const deleted = new Map<string, number>();
    for (const [id, state] of latestStatesRef.current) {
      const head = state.heads[0];
      if (head?.deleted) {
        deleted.set(id, head.timestamp);
      }
    }
    return deleted;
  }, []);

  const getLanDeviceId = useCallback(() => getSavedLanDeviceId(), []);

  const pushTrustedPeersToRust = useCallback(async (list: TrustedLanPeer[]) => {
    if (!isNative()) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('update_lan_trusted_peers', { trustedPeers: list });
    } catch {
      // Presence may not be running yet
    }
  }, []);

  const handleRenameLanDevice = useCallback((nextName: string) => {
    const clean = setSavedLanDeviceName(nextName);
    setLanDeviceName(clean);
  }, []);

  const handleUnpairPeer = useCallback((deviceId: string) => {
    const next = removeTrustedLanPeer(deviceId);
    setTrustedLanPeers(next);
    syncedPeerFingerprintsRef.current.delete(deviceId);
    void pushTrustedPeersToRust(next);
    setLanPeers(prev => prev.map(p => p.deviceId === deviceId ? { ...p, paired: false } : p));
  }, [pushTrustedPeersToRust]);

  const handleRequestPair = useCallback(async (peer: LanPeer) => {
    if (!isNative()) return;
    setLanSyncError('');
    setPendingPairDeviceIds(prev => prev.includes(peer.deviceId) ? prev : [...prev, peer.deviceId]);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('request_lan_pairing', { ip: peer.ip, port: peer.port });
      setLanSyncNotice(`${peer.deviceName} cihazına eşleme isteği gönderildi. Karşı cihazda onaylayın.`);
    } catch (err) {
      setPendingPairDeviceIds(prev => prev.filter(id => id !== peer.deviceId));
      const msg = err instanceof Error ? err.message : String(err);
      setLanSyncError(msg);
      throw err;
    }
  }, []);

  const handleRespondPair = useCallback(async (accept: boolean) => {
    const req = incomingPairRequest;
    if (!req || !isNative()) return;
    setLanSyncError('');
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const result = await invoke<TrustedLanPeer | null>('respond_lan_pairing', {
        requestId: req.requestId,
        accept,
      });
      setIncomingPairRequest(null);
      if (accept && result) {
        const next = upsertTrustedLanPeer(result);
        setTrustedLanPeers(next);
        void pushTrustedPeersToRust(next);
        setLanPeers(prev => prev.map(p => p.deviceId === result.deviceId ? { ...p, paired: true } : p));
        setLanSyncNotice(`${result.deviceName} cihazı eşlendi. Artık güvenle eşitlenebilir.`);
      } else {
        setLanSyncNotice(`${req.deviceName} eşleme isteği reddedildi.`);
      }
    } catch (err) {
      setIncomingPairRequest(null);
      setLanSyncError(err instanceof Error ? err.message : String(err));
    }
  }, [incomingPairRequest, pushTrustedPeersToRust]);

  const lanWirePayloadCacheRef = useRef<{
    notes: Note[];
    plans: PaymentPlan[];
    entries: PaymentEntry[];
    tasks: TaskRecord[];
    payload: string;
  } | null>(null);
  const workspaceFpCacheRef = useRef<{
    notes: Note[];
    plans: PaymentPlan[];
    entries: PaymentEntry[];
    tasks: TaskRecord[];
    fingerprint: string;
  } | null>(null);

  const getWorkspaceFingerprint = useCallback((): string => {
    const notes = latestNotesRef.current;
    const plans = latestPaymentPlansRef.current;
    const entries = latestPaymentEntriesRef.current;
    const tasks = latestTasksRef.current;
    const cached = workspaceFpCacheRef.current;
    if (
      cached &&
      cached.notes === notes &&
      cached.plans === plans &&
      cached.entries === entries &&
      cached.tasks === tasks
    ) {
      return cached.fingerprint;
    }
    const fingerprint = computeWorkspaceFingerprint(notes, plans, entries, tasks);
    workspaceFpCacheRef.current = { notes, plans, entries, tasks, fingerprint };
    return fingerprint;
  }, []);

  const buildLanWirePayload = useCallback(async (): Promise<string> => {
    const notes = latestNotesRef.current;
    const plans = latestPaymentPlansRef.current;
    const entries = latestPaymentEntriesRef.current;
    const tasks = latestTasksRef.current;
    const cached = lanWirePayloadCacheRef.current;
    if (
      cached &&
      cached.notes === notes &&
      cached.plans === plans &&
      cached.entries === entries &&
      cached.tasks === tasks
    ) {
      return cached.payload;
    }
    const logoAssets: Record<string, LanLogoAssetData> = {};
    for (const plan of plans) {
      if (!plan.logoAssetPath || !plan.logoMime || logoAssets[plan.logoAssetPath]) continue;
      try {
        const b64 = await wsReadLogoBase64Ref.current(plan.logoAssetPath);
        // Only include small favicon icons (<= ~256 KB binary).
        if (b64 && b64.length <= 350_000) {
          logoAssets[plan.logoAssetPath] = { mime: plan.logoMime, data: b64 };
        }
      } catch {
        // Ignore missing/unreadable logo asset during sync.
      }
    }
    const payload = serializeLanWirePayload(
      notes,
      plans,
      entries,
      logoAssets,
      tasks,
    );
    lanWirePayloadCacheRef.current = { notes, plans, entries, tasks, payload };
    return payload;
  }, []);

  const applyIncomingLanWire = useCallback(async (rawJson: string): Promise<{
    added: number;
    updated: number;
    addedPlans: number;
    updatedPlans: number;
    addedEntries: number;
    updatedEntries: number;
  }> => {
    const parsed = parseIncomingLanWirePayload(rawJson);
    const deleted = getDeletedTimestamps();

    for (const [assetPath, asset] of Object.entries(parsed.logoAssets)) {
      const verifiedBytes = await verifyIncomingLogoAsset(assetPath, asset.data);
      if (verifiedBytes) {
        await wsStoreVerifiedLogoRef.current(assetPath, verifiedBytes);
      }
    }

    const noteRes = mergeIncomingNotes(parsed.notes, latestNotesRef.current, deleted);
    const planRes = mergeIncomingPaymentPlans(parsed.paymentPlans, latestPaymentPlansRef.current, deleted);
    const entryRes = mergeIncomingPaymentEntries(parsed.paymentEntries, latestPaymentEntriesRef.current, deleted);
    const taskRes = mergeIncomingTasks(parsed.tasks ?? [], latestTasksRef.current, deleted);

    for (const n of noteRes.changedNotes) {
      await wsSaveRef.current(n);
    }
    for (const p of planRes.changedPlans) {
      await wsSavePaymentPlanRef.current(p);
    }
    for (const e of entryRes.changedEntries) {
      await wsSavePaymentEntryRef.current(e);
    }
    for (const t of taskRes.changedTasks) {
      await wsSaveTaskRef.current(t);
    }

    return {
      added: noteRes.addedCount,
      updated: noteRes.updatedCount,
      addedPlans: planRes.addedCount,
      updatedPlans: planRes.updatedCount,
      addedEntries: entryRes.addedCount,
      updatedEntries: entryRes.updatedCount,
    };
  }, [getDeletedTimestamps]);

  const syncWithPeer = useCallback(async (peer: LanPeer): Promise<{ added: number; updated: number }> => {
    if (!isNative() || lanSyncBusyRef.current) return { added: 0, updated: 0 };
    lanSyncBusyRef.current = true;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const trusted = trustedLanPeersRef.current.find(t => t.deviceId === peer.deviceId);
      const myWireJson = await buildLanWirePayload();
      const myFp = getWorkspaceFingerprint();
      const rawJson = await invoke<string>('fetch_lan_peer_notes', {
        ip: peer.ip,
        port: peer.port,
        peerDeviceId: peer.deviceId,
        myNotesJson: myWireJson,
        selfDeviceId: getLanDeviceId(),
        pairKey: trusted?.pairKey,
      });
      const res = await applyIncomingLanWire(rawJson);
      const totalChanges = res.added + res.updated + res.addedPlans + res.updatedPlans + res.addedEntries + res.updatedEntries;
      setLanSyncError('');
      if (totalChanges > 0) {
        const parts: string[] = [];
        if (res.added + res.updated > 0) parts.push(`${res.added} yeni / ${res.updated} güncel not`);
        if (res.addedPlans + res.updatedPlans + res.addedEntries + res.updatedEntries > 0) {
          parts.push(`${res.addedPlans + res.addedEntries} yeni / ${res.updatedPlans + res.updatedEntries} güncel ödeme`);
        }
        setLanSyncNotice(`${peer.deviceName}: ${parts.join(', ')} eşitlendi.`);
      }
      // Track BOTH peer and local fingerprint so local edits also trigger automatic push!
      syncedPeerFingerprintsRef.current.set(peer.deviceId, computePairSyncKey(peer.fingerprint, myFp));
      return { added: res.added, updated: res.updated };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLanSyncError(`${peer.deviceName}: ${msg}`);
      throw err;
    } finally {
      lanSyncBusyRef.current = false;
    }
  }, [buildLanWirePayload, getWorkspaceFingerprint, applyIncomingLanWire, getLanDeviceId]);

  const handleRescanPeers = useCallback(async () => {
    if (!isNative()) return;
    setLanSyncError('');
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('trigger_lan_rescan');
    const [rawPeers, info] = await Promise.all([
      invoke<LanPeer[]>('list_lan_peers'),
      invoke<LocalLanInfo>('get_local_lan_info').catch(() => ({ ip: null, port: null, active: false })),
    ]);
    setLocalLanInfo(info);
    setLanPeers(rawPeers);
  }, []);

  const handleConnectManualIp = useCallback(async (address: string): Promise<{ added: number; updated: number }> => {
    if (!isNative() || lanSyncBusyRef.current) return { added: 0, updated: 0 };
    lanSyncBusyRef.current = true;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      // First probe /api/ivory/v2/info (LocalSend-style mutual discovery)
      let probed: LanPeer | null = null;
      try {
        probed = await invoke<LanPeer>('probe_lan_direct', { address });
      } catch {
        probed = null;
      }
      if (probed) {
        setLanPeers(prev => {
          const rest = prev.filter(p => p.deviceId !== probed!.deviceId);
          return [probed!, ...rest];
        });
        const trusted = trustedLanPeersRef.current.find(t => t.deviceId === probed!.deviceId);
        if (!trusted && (probed.protocolVersion ?? 2) >= 2) {
          lanSyncBusyRef.current = false;
          await handleRequestPair(probed);
          return { added: 0, updated: 0 };
        }
        const myWireJson = await buildLanWirePayload();
        const rawJson = await invoke<string>('fetch_lan_direct', {
          address: `${probed.ip}:${probed.port}`,
          myNotesJson: myWireJson,
          selfDeviceId: getLanDeviceId(),
          pairKey: trusted?.pairKey,
        });
        const res = await applyIncomingLanWire(rawJson);
        setLanSyncError('');
        const totalChanges = res.added + res.updated + res.addedPlans + res.updatedPlans + res.addedEntries + res.updatedEntries;
        if (totalChanges > 0) {
          const parts: string[] = [];
          if (res.added + res.updated > 0) parts.push(`${res.added} yeni / ${res.updated} güncel not`);
          if (res.addedPlans + res.updatedPlans + res.addedEntries + res.updatedEntries > 0) {
            parts.push(`${res.addedPlans + res.addedEntries} yeni / ${res.updatedPlans + res.updatedEntries} güncel ödeme`);
          }
          setLanSyncNotice(`${probed.deviceName}: ${parts.join(', ')} eşitlendi.`);
        }
        return { added: res.added, updated: res.updated };
      }

      // Fallback to direct legacy sync
      const myWireJson = await buildLanWirePayload();
      const rawJson = await invoke<string>('fetch_lan_direct', {
        address,
        myNotesJson: myWireJson,
        selfDeviceId: getLanDeviceId(),
      });
      const res = await applyIncomingLanWire(rawJson);
      setLanSyncError('');
      const totalChanges = res.added + res.updated + res.addedPlans + res.updatedPlans + res.addedEntries + res.updatedEntries;
      if (totalChanges > 0) {
        const parts: string[] = [];
        if (res.added + res.updated > 0) parts.push(`${res.added} yeni / ${res.updated} güncel not`);
        if (res.addedPlans + res.updatedPlans + res.addedEntries + res.updatedEntries > 0) {
          parts.push(`${res.addedPlans + res.addedEntries} yeni / ${res.updatedPlans + res.updatedEntries} güncel ödeme`);
        }
        setLanSyncNotice(`${address}: ${parts.join(', ')} eşitlendi.`);
      }
      return { added: res.added, updated: res.updated };
    } catch (err) {
      setLanSyncError(err instanceof Error ? err.message : String(err));
      throw err;
    } finally {
      lanSyncBusyRef.current = false;
    }
  }, [buildLanWirePayload, applyIncomingLanWire, getLanDeviceId, handleRequestPair]);

  useEffect(() => {
    if (!isNative() || !ws.engine || (!lanAutoSync && !lanSyncOpen)) {
      setLanPeers([]);
      setLocalLanInfo({ ip: null, port: null, active: false });
      return;
    }
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const deviceId = getLanDeviceId();
    const deviceName = lanDeviceNameRef.current;

    void import('@tauri-apps/api/event').then(async ({ listen }) => {
      const unlistenNotes = await listen<string>('lan-notes-received', async event => {
        if (disposed || (!lanAutoSyncRef.current && !lanSyncOpenRef.current)) return;
        try {
          const res = await applyIncomingLanWire(event.payload);
          const totalChanges = res.added + res.updated + res.addedPlans + res.updatedPlans + res.addedEntries + res.updatedEntries;
          if (totalChanges > 0) {
            const parts: string[] = [];
            if (res.added + res.updated > 0) parts.push(`${res.added} yeni / ${res.updated} güncel not`);
            if (res.addedPlans + res.updatedPlans + res.addedEntries + res.updatedEntries > 0) {
              parts.push(`${res.addedPlans + res.addedEntries} yeni / ${res.updatedPlans + res.updatedEntries} güncel ödeme`);
            }
            setLanSyncNotice(`Diğer cihazdan ${parts.join(', ')} alındı.`);
          }
        } catch {
          // Ignore malformed push payload
        }
      });
      const unlistenPairReq = await listen<IncomingPairRequest>('lan-pair-request', event => {
        if (disposed) return;
        setIncomingPairRequest(event.payload);
        setLanSyncOpen(true);
      });
      const unlistenPairDone = await listen<{
        requestId: string;
        deviceId: string;
        deviceName: string;
        ip: string;
        port: number;
        pairKey: string;
      }>('lan-pair-completed', async event => {
        if (disposed) return;
        const p = event.payload;
        const next = upsertTrustedLanPeer({
          deviceId: p.deviceId,
          deviceName: p.deviceName,
          pairKey: p.pairKey,
          lastIp: p.ip,
          lastPort: p.port,
          pairedAt: Date.now(),
        });
        setTrustedLanPeers(next);
        setPendingPairDeviceIds(prev => prev.filter(id => id !== p.deviceId));
        setLanSyncError('');
        setLanSyncNotice(`${p.deviceName} ile eşleme tamamlandı! Eşitleniyor…`);
        setLanPeers(prev => prev.map(item => item.deviceId === p.deviceId ? { ...item, paired: true } : item));
        void pushTrustedPeersToRust(next);
        await syncWithPeer({
          deviceId: p.deviceId,
          deviceName: p.deviceName,
          ip: p.ip,
          port: p.port,
          fingerprint: '',
          paired: true,
        }).catch(() => undefined);
      });
      const unlistenPairRej = await listen<{ requestId: string; deviceId: string }>('lan-pair-rejected', event => {
        if (disposed) return;
        setPendingPairDeviceIds(prev => prev.filter(id => id !== event.payload.deviceId));
        setLanSyncError('Karşı cihaz eşleme isteğini reddetti.');
      });
      if (disposed) {
        unlistenNotes();
        unlistenPairReq();
        unlistenPairDone();
        unlistenPairRej();
      } else {
        unlisteners.push(unlistenNotes, unlistenPairReq, unlistenPairDone, unlistenPairRej);
      }
    }).catch(() => undefined);

    const pollLanState = async () => {
      if (disposed) return;
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const [peers, info] = await Promise.all([
          invoke<LanPeer[]>('list_lan_peers'),
          invoke<LocalLanInfo>('get_local_lan_info').catch((): LocalLanInfo => ({ ip: null, port: null, active: false })),
        ]);
        if (disposed) return;
        const infoKey = `${info.active ? 1 : 0}|${info.scanning ? 1 : 0}|${info.ip || ''}|${info.port ?? ''}|${info.discoveryError || ''}`;
        if (infoKey !== lastLocalLanInfoRef.current) {
          lastLocalLanInfoRef.current = infoKey;
          setLocalLanInfo(info);
        }
        const peersKey = peers.map(p => `${p.deviceId}|${p.deviceName}|${p.ip}|${p.port}|${p.fingerprint}|${p.paired ? 1 : 0}`).join(';');
        if (peersKey !== lastLanPeersKeyRef.current) {
          lastLanPeersKeyRef.current = peersKey;
          setLanPeers(peers);
        }

        if (lanAutoSyncRef.current) {
          const myFp = getWorkspaceFingerprint();
          for (const peer of peers) {
            if (disposed || !peer.paired) continue;
            const pairKeyFp = computePairSyncKey(peer.fingerprint, myFp);
            const lastFp = syncedPeerFingerprintsRef.current.get(peer.deviceId);
            if (lastFp !== pairKeyFp) {
              await syncWithPeer(peer).catch(() => undefined);
            }
          }
        }
      } catch {
        // Ignore transient discovery errors
      }
    };

    void buildLanWirePayload().then(initialWireJson => {
      if (disposed) return;
      return import('@tauri-apps/api/core').then(({ invoke }) =>
        invoke('start_lan_presence', {
          deviceId,
          deviceName,
          notesJson: initialWireJson,
          fingerprint: getWorkspaceFingerprint(),
          trustedPeers: trustedLanPeersRef.current,
        })
      );
    }).then(() => {
      if (!disposed) void pollLanState();
    }).catch(err => setLanSyncError((err as Error).message || 'Yerel ağ keşfi başlatılamadı.'));

    const timer = window.setInterval(() => { void pollLanState(); }, 2000);

    return () => {
      disposed = true;
      for (const u of unlisteners) u();
      window.clearInterval(timer);
      void import('@tauri-apps/api/core').then(({ invoke }) => invoke('stop_lan_presence')).catch(() => undefined);
    };
  }, [ws.engine, lanAutoSync, lanSyncOpen, lanDeviceName, syncWithPeer, buildLanWirePayload, getWorkspaceFingerprint, applyIncomingLanWire, getLanDeviceId, pushTrustedPeersToRust]);

  useEffect(() => {
    if (!isNative() || !ws.engine || (!lanAutoSync && !lanSyncOpen)) return;
    const timer = window.setTimeout(() => {
      void buildLanWirePayload().then(wireJson =>
        import('@tauri-apps/api/core').then(({ invoke }) =>
          invoke('update_lan_presence_notes', {
            notesJson: wireJson,
            fingerprint: getWorkspaceFingerprint(),
          })
        )
      ).catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [ws.engine, ws.notes, ws.paymentPlans, ws.paymentEntries, ws.tasks, lanAutoSync, lanSyncOpen, buildLanWirePayload, getWorkspaceFingerprint]);
  useEffect(() => { soundEngine.setUiSoundsEnabled(false); }, []);
  useEffect(() => {
    const id = window.setInterval(() => {
      const snap = focusAudio.getSnapshot();
      if (snap.ambientPlaying && !snap.interrupted) {
        recordFocusAudioMinutes(1);
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    protect(readPreference<AppSettings>('sound-settings').then(value => {
      if (value) {
        setSettings(s => ({ ...s, ...value }));
        soundEngine.setUiSoundsEnabled(value.uiSoundsEnabled === true);
      }
    }));
  }, [protect]);
  useEffect(() => {
    let active = true;
    void Promise.all([loadPaymentPreferences(), loadFxRates()]).then(([prefs, rates]) => {
      if (!active) return;
      setPaymentPrefs(prefs);
      setFxRates(rates);
      setManualFxDraft({
        USD: formatFxRateInput(rates.ratesToTry.USD),
        EUR: formatFxRateInput(rates.ratesToTry.EUR),
        GBP: formatFxRateInput(rates.ratesToTry.GBP),
      });
      setPaymentPrefsLoaded(true);
      if (prefs.autoFetchFxRates) {
        void refreshFxRatesIfNeeded(false).then(next => {
          if (!active) return;
          setFxRates(next);
          setManualFxDraft({
            USD: formatFxRateInput(next.ratesToTry.USD),
            EUR: formatFxRateInput(next.ratesToTry.EUR),
            GBP: formatFxRateInput(next.ratesToTry.GBP),
          });
        }).catch(() => undefined);
      }
    }).catch(() => {
      if (active) setPaymentPrefsLoaded(true);
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!paymentPrefsLoaded || !paymentPrefs.notificationsEnabled) return;
    // Desktop app is only open while actively used; keep automatic OS payment notifications mobile-only.
    const isMobileDevice = /Android|iPhone|iPad/i.test(navigator.userAgent);
    if (!isMobileDevice) return;
    const runCheck = () => {
      const nowIso = todayIso();
      setCurrentTodayIso(prev => (prev === nowIso ? prev : nowIso));
      void checkAndSendPaymentNotifications(ws.paymentPlans, paymentPrefs, nowIso).catch(() => undefined);
    };
    runCheck();
    const id = window.setInterval(runCheck, 30 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [paymentPrefsLoaded, paymentPrefs, ws.paymentPlans]);
  useEffect(() => () => {
    if (paymentUndoTimerRef.current !== null) window.clearTimeout(paymentUndoTimerRef.current);
  }, []);
  const triggerManualSave = useCallback(() => {
    manualSaveRequestedRef.current = true;
    hadActiveSaveRef.current = true;
    if (saveToastTimerRef.current !== null) {
      window.clearTimeout(saveToastTimerRef.current);
      saveToastTimerRef.current = null;
    }
    const pdfSaver = pdfSaveHandleRef.current;
    setManualSaveToastActive(true);
    setSaveToastState('saving');
    setSaveToastMessage(pdfSaver ? 'PDF ve çalışma alanı kaydediliyor…' : 'Kaydediliyor…');
    flushEditor();
    const runSave = async () => {
      let message = 'Cihaza kaydedildi';
      if (pdfSaver) {
        const outcome = await pdfSaver();
        message = outcome.message;
      }
      await wsDrainRef.current();
      await wsSyncRef.current();
      return message;
    };
    void runSave()
      .then(message => {
        manualSaveRequestedRef.current = false;
        hadActiveSaveRef.current = false;
        setSaveToastMessage(message);
        setSaveToastState('saved');
        saveToastTimerRef.current = window.setTimeout(() => {
          setSaveToastState('hidden');
          setManualSaveToastActive(false);
          saveToastTimerRef.current = null;
        }, 2600);
      })
      .catch(err => {
        manualSaveRequestedRef.current = false;
        const msg = err instanceof Error ? err.message : String(err);
        setSaveToastMessage(msg || 'Kayıt başarısız');
        setSaveToastState('error');
        setError(msg || 'Kayıt başarısız');
      });
  }, [setError]);
  useEffect(() => {
    const isError = ws.status === 'Kayıt başarısız' || ws.hasFailedDraft;
    if (isError) {
      if (saveToastTimerRef.current !== null) {
        window.clearTimeout(saveToastTimerRef.current);
        saveToastTimerRef.current = null;
      }
      hadActiveSaveRef.current = true;
      manualSaveRequestedRef.current = false;
      setSaveToastMessage('');
      setSaveToastState('error');
      return;
    }
    if (manualSaveRequestedRef.current) {
      if (ws.isSaving) {
        hadActiveSaveRef.current = true;
        setSaveToastState('saving');
      }
      return;
    }
    // Recover cleanly when a previous error resolves
    if (hadActiveSaveRef.current && ws.status === 'Cihaza kaydedildi' && !ws.isSaving) {
      hadActiveSaveRef.current = false;
      setSaveToastMessage('Cihaza kaydedildi');
      setSaveToastState('saved');
      saveToastTimerRef.current = window.setTimeout(() => {
        setSaveToastState('hidden');
        setManualSaveToastActive(false);
        saveToastTimerRef.current = null;
      }, 2000);
    }
  }, [ws.status, ws.isSaving, ws.hasFailedDraft]);
  useEffect(() => () => {
    if (saveToastTimerRef.current !== null) window.clearTimeout(saveToastTimerRef.current);
  }, []);
  useEffect(() => {
    let active = true;
    void readPreference<{ startMaximized?: boolean; alwaysOnTop?: boolean }>('window-prefs').then(val => {
      if (!active || !val) return;
      const next = {
        startMaximized: Boolean(val.startMaximized),
        alwaysOnTop: Boolean(val.alwaysOnTop),
      };
      setWindowPrefs(next);
      if (isNative() && !/Android|iPhone|iPad/i.test(navigator.userAgent)) {
        void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
          const win = getCurrentWindow();
          if (next.alwaysOnTop) await win.setAlwaysOnTop(true).catch(() => undefined);
          if (next.startMaximized && !(await win.isMaximized())) await win.maximize().catch(() => undefined);
        }).catch(() => undefined);
      }
    }).catch(() => undefined);
    void readPreference<number>('autosave-minutes').then(val => {
      if (!active || typeof val !== 'number' || !Number.isFinite(val)) return;
      setAutoSaveMinutes(Math.min(15, Math.max(2, Math.round(val))));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const updateWindowPrefs = useCallback((patch: Partial<{ startMaximized: boolean; alwaysOnTop: boolean }>) => {
    setWindowPrefs(prev => {
      const next = { ...prev, ...patch };
      void writePreference('window-prefs', next).catch(() => undefined);
      if (isNative() && !/Android|iPhone|iPad/i.test(navigator.userAgent) && typeof patch.alwaysOnTop === 'boolean') {
        void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
          getCurrentWindow().setAlwaysOnTop(next.alwaysOnTop)
        ).catch(() => undefined);
      }
      return next;
    });
  }, []);
  const updateAutoSaveMinutes = useCallback((minutes: number) => {
    const clamped = Math.min(15, Math.max(2, Math.round(minutes)));
    setAutoSaveMinutes(clamped);
    void writePreference('autosave-minutes', clamped).catch(() => undefined);
    window.dispatchEvent(new CustomEvent('ivory:autosave-interval-changed', { detail: { minutes: clamped } }));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.personalTheme = 'monochrome';
    if (isNative()) {
      const bgColor = readThemeCssVar('--bg-main');
      const borderColor = readThemeCssVar('--bg-hover');
      if (bgColor && borderColor) {
        void import('@tauri-apps/api/core')
          .then(({ invoke }) => invoke('sync_window_theme', { bgColor, borderColor }))
          .catch(() => undefined);
      }
    }
  }, [resolvedColorMode]);
  useEffect(() => {
    ensureFont(settings.defaultFont);
  }, [settings.defaultFont]);
  useEffect(() => {
    if (!isNative() || /Android|iPhone|iPad/i.test(navigator.userAgent)) return;
    let disposed = false;
    let unlistenResize: (() => void) | undefined;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      const max = await win.isMaximized();
      if (!disposed) {
        setIsDesktopWindow(true);
        setIsMaximized(max);
      }
      const unlisten = await win.onResized(async () => {
        const nextMax = await win.isMaximized();
        if (!disposed) setIsMaximized(nextMax);
      });
      if (disposed) unlisten();
      else unlistenResize = unlisten;
    }).catch(() => undefined);
    return () => { disposed = true; unlistenResize?.(); };
  }, []);
  const minimizeWindow = () => {
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().minimize()).catch(() => undefined);
  };
  const toggleMaximizeWindow = () => {
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      setIsMaximized(await win.isMaximized());
    }).catch(() => undefined);
  };
  const closeWindow = () => {
    void ws.drain().catch(() => undefined).finally(() => {
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().close()).catch(() => undefined);
    });
  };
  const startResize = (direction: 'East' | 'North' | 'NorthEast' | 'NorthWest' | 'South' | 'SouthEast' | 'SouthWest' | 'West') => {
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().startResizeDragging(direction)).catch(() => undefined);
  };
  backAction.current = () => {
    if (popTopBackLayer()) return;
    if (lanSyncOpen) { setLanSyncOpen(false); return; }
    if (lockOpen) { setLockOpen(false); return; }
    if (settingsOpen) { setSettingsOpen(false); return; }
    if (palette) { setPalette(false); return; }
    if (conflictId) { setConflictId(null); return; }
    if (permanentIds) { setPermanentIds(null); return; }
    if (linkPairModal.open) { setLinkPairModal({ open: false, sourceId: null }); return; }
    if (linksModalNoteId) { setLinksModalNoteId(null); return; }
    if (folderPdfFiles) { setFolderPdfFiles(null); return; }
    if (folderNotebookPrompt) { setFolderNotebookPrompt(null); return; }
    if (renameTarget) { setRenameTarget(null); return; }
    if (createPrompt) { setCreatePrompt(null); return; }
    if (deleteFolderTarget) { setDeleteFolderTarget(null); return; }
    if (folderModal) { setFolderModal(null); return; }
    if (mobileTopMenuOpen) { setMobileTopMenuOpen(false); return; }
    if (navOpen) { setNavOpen(false); return; }
    if (inspector) { setInspector(false); return; }
    if (focused) { setFocused(false); return; }
    if (activePdfId) { protect(ws.drain().then(() => setActivePdfId(null))); return; }
    if (bookId) { protect(ws.drain().then(() => setBookId(null))); return; }
    if (view === 'canvas' && activeId) { protect(ws.drain().then(() => { setActiveId(null); setMobileEditor(false); })); return; }
    if (mobileEditor) { protect(ws.drain().then(() => setMobileEditor(false))); return; }
    if (view !== 'home') { protect(selectView('home')); return; }
    void import('@tauri-apps/api/app').then(({ exit }) => exit(0)).catch(e => setError((e as Error).message));
  };
  useEffect(() => {
    if (!isNative()) return;
    let disposed = false;
    let unregister: (() => void) | undefined;
    void import('@tauri-apps/api/app').then(async ({ onBackButtonPress }) => {
      const listener = await onBackButtonPress(() => backAction.current());
      if (disposed) await listener.unregister();
      else unregister = () => { void listener.unregister(); };
    }).catch(e => setError((e as Error).message));
    return () => { disposed = true; unregister?.(); };
  }, [setError]);
  useEffect(() => {
    // Decrypted content belongs to the exact revision which was unlocked.
    // Incoming changes require a fresh unlock rather than silently rebasing stale text.
    // eslint-disable-next-line react/set-state-in-effect -- Reconcile decrypted sessions with revisions read from the external durable store.
    setUnlocked(current => {
      const next = new Map([...current].filter(([id, open]) => {
        const state = ws.states.get(id);
        return state && !state.conflicted && state.heads[0]?.revisionId === open.revisionId;
      }));
      return next.size === current.size ? current : next;
    });
  }, [ws.states]);
  const runAppUndoRedo = useCallback((direction: 'undo' | 'redo') => {
    const manager = undoManagerRef.current;
    const job = direction === 'undo' ? manager.undo() : manager.redo();
    protect(
      job.then(res => {
        if (!res) return;
        notifyToast(formatUndoToast(res.action.label, res.direction), undefined, 'info');
      }),
    );
  }, [notifyToast, protect]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(target?.closest('input, textarea, [contenteditable="true"], [role="textbox"]'));
      const inNoteEditor = Boolean(target?.closest('[data-ivory-note-editor="true"]'));
      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();
      if (mod && lower === 'k') {
        if (inNoteEditor) return; // NoteEditor owns Ctrl+K for Link popover
        e.preventDefault();
        setPalette(open => !open);
        return;
      }
      if (mod && lower === 's') { e.preventDefault(); triggerManualSave(); return; }
      if (mod && !e.altKey && (lower === 'z' || lower === 'y')) {
        if (e.defaultPrevented || inEditable) return;
        const direction = lower === 'y' || e.shiftKey ? 'redo' : 'undo';
        const manager = undoManagerRef.current;
        if ((direction === 'undo' && manager.canUndo()) || (direction === 'redo' && manager.canRedo())) {
          e.preventDefault();
          runAppUndoRedo(direction);
        }
        return;
      }
      if (e.key === 'Escape') { setNavOpen(false); setFocused(false); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [runAppUndoRedo, triggerManualSave]);
  const run = async (job: () => Promise<unknown>) => { setBusy(true); try { await job(); } catch (e) { ws.setError((e as Error).message); } finally { setBusy(false); } };
  const allNotes = useMemo(() => ws.notes.map(note => unlocked.get(note.id)?.note || note), [ws.notes, unlocked]);
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setTimeout(() => {
      void syncRustSearchIndex(ws.notes);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [ws.notes]);
  const regular = useMemo(() => allNotes.filter(n => !n.kind || n.kind === 'note'), [allNotes]);
  const active = useMemo(() => allNotes.find(n => n.id === activeId), [allNotes, activeId]);
  useEffect(() => {
    if (active?.font) ensureFont(active.font);
  }, [active?.font]);
  const currentBook = useMemo(() => allNotes.find(n => n.id === bookId && n.kind === 'notebook' && !n.isTrashed), [allNotes, bookId]);
  const pdfNotes = useMemo(() => allNotes.filter(n => n.kind === 'pdf' && !n.isTrashed), [allNotes]);
  const currentPdf = useMemo(() => pdfNotes.find(n => n.id === activePdfId), [pdfNotes, activePdfId]);
  const live = useMemo(() => allNotes.filter(n => !n.isTrashed && n.kind !== 'notebook-page'), [allNotes]);
  const { docCount, canvasCount } = useMemo(() => {
    let docs = 0;
    let canvases = 0;
    for (const n of regular) {
      if (n.isTrashed) continue;
      if (n.mode === 'canvas') canvases++;
      else docs++;
    }
    return { docCount: docs, canvasCount: canvases };
  }, [regular]);
  useEffect(() => {
    if (!settingsOpen || !ws.engine) return;
    let active = true;
    const engine = ws.engine;
    void Promise.all([engine.local.files(), engine.pendingCount()])
      .then(([files, pendingSyncCount]) => {
        if (!active) return;
        let assetCount = 0;
        let assetBytes = 0;
        for (const f of files) {
          if (f.path.startsWith('assets/')) {
            assetCount++;
            assetBytes += f.bytes.byteLength;
          }
        }
        setStorageMetrics({ assetCount, assetBytes, pendingSyncCount });
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [settingsOpen, ws.engine, ws.notes.length, ws.paymentPlans.length, ws.paymentEntries.length, ws.tasks.length]);
  const trashedCount = useMemo(
    () => allNotes.reduce((count, n) => count + (n.isTrashed && n.kind !== 'notebook-page' ? 1 : 0), 0),
    [allNotes],
  );
  const storageSummary = useMemo(() => {
    if (!ws.engine) return undefined;
    let notebooks = 0;
    let pdfs = 0;
    for (const n of live) {
      if (n.kind === 'notebook') notebooks++;
      else if (n.kind === 'pdf') pdfs++;
    }
    return {
      workspaceName: ws.engine.manifest.name,
      isInternalVault: Boolean(ws.isInternalVault),
      folderName: ws.engine.folderName || null,
      counts: {
        notes: docCount,
        canvases: canvasCount,
        notebooks,
        pdfs,
        folders: ws.folders.length,
        tasks: ws.tasks.filter(t => !t.deleted).length,
        paymentPlans: ws.paymentPlans.length,
        paymentEntries: ws.paymentEntries.length,
        trashed: trashedCount,
      },
      assetCount: storageMetrics.assetCount,
      assetBytes: storageMetrics.assetBytes,
      pendingSyncCount: storageMetrics.pendingSyncCount,
      lastBackupAt,
    };
  }, [ws.engine, ws.isInternalVault, ws.folders.length, ws.tasks, ws.paymentPlans.length, ws.paymentEntries.length, live, docCount, canvasCount, trashedCount, storageMetrics, lastBackupAt]);
  const folderMap = useMemo(() => new Map(ws.folders.map(f => [f.id, f])), [ws.folders]);
  const activeFolder = useMemo(() => (folderId ? folderMap.get(folderId) || null : null), [folderMap, folderId]);
  const folderItems = useMemo(
    () => (folderId ? live.filter(n => n.folderId === folderId) : []),
    [live, folderId],
  );
  const searchIndex = useMemo(() => {
    const index = new Map<string, string>();
    for (const n of live) {
      const body = n.isLocked ? '' : (n.content || '');
      const tags = n.tags?.length ? n.tags.join(' ') : '';
      index.set(n.id, normalizeSearchText(`${n.title || ''} ${body} ${tags}`));
    }
    return index;
  }, [live]);
  const filtered = useMemo(() => {
    const normalizedQuery = normalizeSearchText(query.trim());
    return regular
      .filter(n => !n.isTrashed && (view === 'canvas' ? n.mode === 'canvas' : n.mode !== 'canvas') && (!folderId || n.folderId === folderId) && (!normalizedQuery || (searchIndex.get(n.id) ?? '').includes(normalizedQuery)))
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt);
  }, [regular, view, folderId, query, searchIndex]);
  const embeddedOpenTaskCount = useMemo(
    () => extractTasks(regular).filter(t => t.status !== 'completed').length,
    [regular],
  );
  const conflicts = useMemo(() => [...ws.states].filter(([, s]) => s.conflicted), [ws.states]);
  const revisionTimestamps = useMemo(() => {
    const timestamps: number[] = [];
    for (const [, state] of ws.states) {
      for (const rev of state.heads) {
        if (!rev.deleted && Number.isFinite(rev.timestamp)) {
          timestamps.push(rev.timestamp);
        }
      }
    }
    return timestamps;
  }, [ws.states]);
  const homeAlertPlans = useMemo(() => getHomeAlertPlans(ws.paymentPlans, currentTodayIso), [ws.paymentPlans, currentTodayIso]);
  const hasUrgentPaymentAlert = useMemo(
    () => homeAlertPlans.some(p => {
      const u = getPlanUrgency(p, currentTodayIso);
      return u === 'overdue' || u === 'critical';
    }),
    [homeAlertPlans, currentTodayIso],
  );
  const activePaymentPlansCount = useMemo(
    () => ws.paymentPlans.filter(p => p.status === 'active').length,
    [ws.paymentPlans],
  );
  const monthlyBurdenMinor = useMemo(
    () => computeMonthlyBurden(ws.paymentPlans, paymentPrefs.defaultCurrency, fxRates),
    [ws.paymentPlans, paymentPrefs.defaultCurrency, fxRates],
  );
  const updatePaymentPrefs = useCallback((next: PaymentPreferences) => {
    setPaymentPrefs(next);
    protect(savePaymentPreferences(next));
  }, [protect]);
  const handleRefreshFxRates = useCallback(async (force = true): Promise<FxRatesCache> => {
    setFxRefreshing(true);
    try {
      const next = await refreshFxRatesIfNeeded(force);
      setFxRates(next);
      setManualFxDraft({
        USD: formatFxRateInput(next.ratesToTry.USD),
        EUR: formatFxRateInput(next.ratesToTry.EUR),
        GBP: formatFxRateInput(next.ratesToTry.GBP),
      });
      return next;
    } finally {
      setFxRefreshing(false);
    }
  }, []);
  const handleSaveManualFxRates = useCallback(() => {
    const usd = parseRateInput(manualFxDraft.USD);
    const eur = parseRateInput(manualFxDraft.EUR);
    const gbp = parseRateInput(manualFxDraft.GBP);
    if (!usd || !eur || !gbp) {
      setError('Lütfen USD, EUR ve GBP için geçerli pozitif kur değerleri gir.');
      return;
    }
    const next: FxRatesCache = {
      base: 'TRY',
      ratesToTry: { TRY: 1, USD: usd, EUR: eur, GBP: gbp },
      updatedAt: Date.now(),
      source: 'manual',
    };
    setFxRates(next);
    setManualFxDraft({ USD: formatFxRateInput(usd), EUR: formatFxRateInput(eur), GBP: formatFxRateInput(gbp) });
    protect(saveFxRates(next).then(() => notifyToast('Manuel döviz kurları kaydedildi.', undefined, 'success')));
  }, [manualFxDraft, notifyToast, protect, setError]);
  const handleRollbackPlanPayment = useCallback(async (plan: PaymentPlan, entry: PaymentEntry) => {
    const remainingEntries = latestPaymentEntriesRef.current.filter(e => e.id !== entry.id);
    const restoredPlan = rollbackPlanPayment(plan, entry, remainingEntries);
    if (paymentUndo?.entryId === entry.id) {
      if (paymentUndoTimerRef.current !== null) {
        window.clearTimeout(paymentUndoTimerRef.current);
        paymentUndoTimerRef.current = null;
      }
      setPaymentUndo(null);
    }
    await ws.removePaymentEntryPermanently(entry.id);
    await ws.savePaymentPlan(restoredPlan);
    undoManagerRef.current.push({
      label: `ödeme geri alma (${plan.name})`,
      undo: async () => {
        await ws.savePaymentEntry(entry);
        await ws.savePaymentPlan(plan);
      },
      redo: async () => {
        await ws.removePaymentEntryPermanently(entry.id);
        await ws.savePaymentPlan(restoredPlan);
      },
    });
  }, [paymentUndo, ws]);
  const handleQuickMarkPaid = useCallback(async (plan: PaymentPlan) => {
    const existingEntry = findLatestCyclePaymentEntry(plan, latestPaymentEntriesRef.current, todayIso());
    if (existingEntry) {
      await handleRollbackPlanPayment(plan, existingEntry);
      return;
    }
    const { updatedPlan, entry } = recordPlanPayment(plan, { paidAt: todayIso() });
    await ws.savePaymentEntry(entry);
    await ws.savePaymentPlan(updatedPlan);
    undoManagerRef.current.push({
      label: `ödeme kaydı (${plan.name})`,
      undo: async () => {
        if (paymentUndoTimerRef.current !== null) {
          window.clearTimeout(paymentUndoTimerRef.current);
          paymentUndoTimerRef.current = null;
        }
        setPaymentUndo(null);
        await ws.removePaymentEntryPermanently(entry.id);
        await ws.savePaymentPlan(plan);
      },
      redo: async () => {
        await ws.savePaymentEntry(entry);
        await ws.savePaymentPlan(updatedPlan);
      },
    });
    if (paymentUndoTimerRef.current !== null) {
      window.clearTimeout(paymentUndoTimerRef.current);
      paymentUndoTimerRef.current = null;
    }
    setPaymentUndo({ planName: plan.name, previousPlan: plan, entryId: entry.id });
    paymentUndoTimerRef.current = window.setTimeout(() => {
      setPaymentUndo(null);
      paymentUndoTimerRef.current = null;
    }, 5000);
  }, [handleRollbackPlanPayment, ws]);
  const handleUndoPayment = useCallback(() => {
    if (!paymentUndo) return;
    const undo = paymentUndo;
    if (paymentUndoTimerRef.current !== null) {
      window.clearTimeout(paymentUndoTimerRef.current);
      paymentUndoTimerRef.current = null;
    }
    setPaymentUndo(null);
    protect(
      ws.removePaymentEntryPermanently(undo.entryId)
        .then(() => ws.savePaymentPlan(undo.previousPlan))
    );
  }, [paymentUndo, protect, ws]);
  const handleExportPaymentsText = useCallback(async (format: PaymentExportFormat) => {
    const now = new Date();
    const text = buildPaymentsBackupText({
      plans: latestPaymentPlansRef.current,
      entries: latestPaymentEntriesRef.current,
      displayCurrency: paymentPrefs.defaultCurrency,
      rates: fxRates,
      format,
      now,
    });
    const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const ext = format === 'md' ? 'md' : 'txt';
    const mime = format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    const filterLabel = format === 'md' ? 'Markdown ödeme yedeği' : 'Düz metin ödeme yedeği';
    await exportTextFile(`Ivory_Odemeler_${dateStamp}.${ext}`, text, mime, filterLabel, ext);
    notifyToast(`Ödeme yedeği (.${ext}) dışa aktarıldı.`, undefined, 'success');
  }, [fxRates, notifyToast, paymentPrefs.defaultCurrency]);
  const selectView = async (next: AppViewType) => { await ws.drain(); setFocused(false); setView(next); setActiveId(null); setMobileEditor(false); setBookId(null); setActivePdfId(null); setNavOpen(false); setFolderId(null); setQuery(''); };
  const select = async (id: string) => {
    await ws.drain(); const note = allNotes.find(n => n.id === id); if (!note) return;
    if (note.kind === 'notebook') { setBookId(id); setView('notebooks'); }
    else if (note.kind === 'pdf') { setActivePdfId(id); setView('pdfs'); }
    else { setActiveId(id); setView(note.mode === 'canvas' ? 'canvas' : 'notes'); setMobileEditor(true); }
    setNavOpen(false);
  };
  const handleUploadPdf = async (file: File, pdfMode: 'reading' | 'study' = 'study', targetFolderId?: string | null, titleOverride?: string) => {
    setBusy(true);
    try {
      await ws.drain();
      const { importPdfFileToStore } = await import('../components/Pdf/PdfStudyWorkspace');
      const { title, localPdf } = await importPdfFileToStore(file);
      const pdfNote: Note = {
        ...makeNote('canvas', titleOverride?.trim() || title, settings.defaultFont),
        kind: 'pdf',
        folderId: targetFolderId !== undefined ? targetFolderId : folderId,
        localPdfs: [localPdf],
        canvasElements: [],
        pdfBookmarks: [],
        pdfReadingFilter: 'none',
        pdfMode,
        pdfLastPage: 1,
      };
      await ws.save(pdfNote);
      setActivePdfId(pdfNote.id);
      setView('pdfs');
    } catch (e) {
      ws.setError((e as Error).message || 'PDF yüklenemedi.');
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const handleUploadPreparedPdf = async (prepared: { name: string; size: number; addedAt: number; contentHash: string; bytes: ArrayBuffer; sourcePath?: string }, pdfMode: 'reading' | 'study' = 'study', targetFolderId?: string | null, titleOverride?: string) => {
    setBusy(true);
    try {
      await ws.drain();
      const { importPreparedPdfToStore } = await import('../components/Pdf/PdfStudyWorkspace');
      const { title, localPdf } = await importPreparedPdfToStore(prepared);
      const pdfNote: Note = {
        ...makeNote('canvas', titleOverride?.trim() || title, settings.defaultFont),
        kind: 'pdf',
        folderId: targetFolderId !== undefined ? targetFolderId : folderId,
        localPdfs: [localPdf],
        canvasElements: [],
        pdfBookmarks: [],
        pdfReadingFilter: 'none',
        pdfMode,
        pdfLastPage: 1,
      };
      await ws.save(pdfNote);
      setActivePdfId(pdfNote.id);
      setView('pdfs');
    } catch (e) {
      ws.setError((e as Error).message || 'PDF yüklenemedi.');
      throw e;
    } finally {
      setBusy(false);
    }
  };
  const create = async (
    mode: Note['mode'] = 'document',
    title = '',
    content = '',
    targetFolderId?: string | null,
    canvasPaper?: Note['canvasPaper'],
  ) => {
    setNavigating(true);
    try {
      await ws.drain();
      const nextFolder = targetFolderId !== undefined ? targetFolderId : folderId;
      const note: Note = {
        ...makeNote(mode, title, settings.defaultFont),
        content,
        folderId: nextFolder,
        ...(mode === 'canvas' && canvasPaper ? { canvasPaper } : {}),
      };
      await ws.save(note); setActiveId(note.id); setView(mode === 'canvas' ? 'canvas' : 'notes'); setMobileEditor(true);
    } finally { setNavigating(false); }
  };
  const requestCreateWithFolder = (mode: 'document' | 'canvas') => {
    if (mode === 'document' && (ws.folders.length === 0 || (view === 'folder' && folderId))) {
      protect(create(mode, '', '', view === 'folder' ? folderId : null));
      return;
    }
    const defaultFolder = view === 'folder' && folderId ? folderId : null;
    setCreatePrompt({
      mode,
      title: '',
      folderId: defaultFolder,
      canvasPaper: mode === 'canvas' ? 'dots' : undefined,
    });
  };
  const openCreateFolder = useCallback(() => {
    setNavOpen(false);
    setFolderDraftName('');
    setFolderDraftColor('');
    setFolderModal({ mode: 'create' });
  }, []);
  const openEditFolder = useCallback((folder: Folder) => {
    setNavOpen(false);
    setFolderDraftName(folder.name);
    setFolderDraftColor(folder.color || '');
    setFolderModal({ mode: 'edit', folder });
  }, []);
  const handleCloseNav = useCallback(() => setNavOpen(false), []);
  const handleDeleteFolderFromNav = useCallback((folder: Folder) => {
    setNavOpen(false);
    setDeleteFolderTarget(folder);
  }, []);
  const handleOpenLanSyncFromNav = useCallback(() => {
    setNavOpen(false);
    setLanSyncOpen(true);
  }, []);
  const handleOpenSettingsFromNav = useCallback(() => {
    setNavOpen(false);
    setSettingsTab('window');
    setSettingsOpen(true);
  }, []);
  const openFolderView = async (id: string) => {
    await ws.drain();
    setFocused(false);
    setView('folder');
    setFolderId(id);
    setActiveId(null);
    setBookId(null);
    setActivePdfId(null);
    setMobileEditor(false);
    setNavOpen(false);
    setQuery('');
  };
  const handleMoveItemToFolder = (itemId: string, nextFolderId: string | null) => {
    const target = latestNotesRef.current.find(n => n.id === itemId);
    const prevFolderId = target ? (target.folderId || null) : null;
    if (!target || prevFolderId === nextFolderId) return;
    applyNotePatch(itemId, { folderId: nextFolderId });
    undoManagerRef.current.push({
      label: `klasöre taşıma (“${target.title || 'Başlıksız'}”)`,
      undo: () => applyNotePatch(itemId, { folderId: prevFolderId }),
      redo: () => applyNotePatch(itemId, { folderId: nextFolderId }),
    });
    const folderName = nextFolderId ? folderMap.get(nextFolderId)?.name : null;
    notifyToast(folderName ? `“${target.title || 'Başlıksız çalışma'}” “${folderName}” klasörüne taşındı.` : `“${target.title || 'Başlıksız çalışma'}” klasörden çıkarıldı.`, undefined, 'info');
  };
  const selectViewRef = useRef(selectView);
  const openFolderViewRef = useRef(openFolderView);
  const moveItemToFolderRef = useRef(handleMoveItemToFolder);
  selectViewRef.current = selectView;
  openFolderViewRef.current = openFolderView;
  moveItemToFolderRef.current = handleMoveItemToFolder;
  const handleSelectViewFromNav = useCallback((next: AppViewType) => {
    protect(selectViewRef.current(next));
  }, [protect]);
  const handleOpenFolderFromNav = useCallback((id: string) => {
    protect(openFolderViewRef.current(id));
  }, [protect]);
  const handleMoveItemToFolderFromNav = useCallback((itemId: string, nextFolderId: string | null) => {
    moveItemToFolderRef.current(itemId, nextFolderId);
  }, []);
  const handleTogglePinItem = (note: Note) => {
    const prevPinned = Boolean(note.isPinned);
    const nextPinned = !prevPinned;
    applyNotePatch(note.id, { isPinned: nextPinned });
    undoManagerRef.current.push({
      label: nextPinned ? 'sabitleme' : 'sabitlemeyi kaldırma',
      undo: () => applyNotePatch(note.id, { isPinned: prevPinned }),
      redo: () => applyNotePatch(note.id, { isPinned: nextPinned }),
    });
  };
  const handleOpenItemSettings = (note: Note) => {
    if (note.kind === 'notebook') {
      protect(selectView('notebooks'));
      return;
    }
    if (note.kind === 'pdf') return;
    protect(select(note.id).then(() => setInspector(true)));
  };
  const saveNote = async (rawNote: Note) => {
    const previous = unlocked.get(rawNote.id)?.note || latestNotesRef.current.find(n => n.id === rawNote.id);
    let note = rawNote;
    if (previous && (!rawNote.history || rawNote.history === previous.history)) {
      let history = previous.history || [];
      const last = history[0];
      const isContentSame = last && last.content === previous.content && last.title === previous.title;
      const timePassed = last ? Date.now() - last.timestamp : Date.now() - (previous.createdAt || 0);
      const charDiff = last ? Math.abs((previous.content?.length || 0) - (last.content?.length || 0)) : Infinity;
      const shouldSnapshot = !isContentSame && (previous.content || previous.title) && timePassed >= AUTO_SNAPSHOT_INTERVAL_MS;
      if (shouldSnapshot) {
        history = [
          {
            id: `hist-${Date.now()}`,
            timestamp: Date.now(),
            title: previous.title,
            content: previous.content,
            label: charDiff >= 80 ? 'Önemli Değişiklik' : 'Otomatik Kayıt',
            charCount: previous.content?.length || 0,
          },
          ...history.slice(0, MAX_NOTE_SNAPSHOTS - 1),
        ];
        note = { ...rawNote, history };
      }
    }
    const open = unlocked.get(note.id);
    if (open) {
      const next = new Map(unlocked); next.set(note.id, { ...open, note }); setUnlocked(next);
      const revision = await ws.save(note, value => lockNote({ ...value, isLocked: false }, open.password));
      if (revision) setUnlocked(current => {
        const entry = current.get(note.id); if (!entry) return current;
        return new Map(current).set(note.id, { ...entry, revisionId: revision.revisionId });
      });
    } else await ws.save(note);
  };
  saveNoteRef.current = saveNote;
  const applyNotePatch = useCallback((id: string, changes: Partial<Note>) => {
    const base = pendingPatchesRef.current.get(id)?.note || latestNotesRef.current.find(n => n.id === id);
    if (!base) return;
    const merged: Note = { ...base, ...changes, updatedAt: Date.now() };
    const seq = ++patchSeqRef.current;
    pendingPatchesRef.current.set(id, { seq, note: merged });
    latestNotesRef.current = latestNotesRef.current.map(n => n.id === id ? merged : n);
    protect(saveNoteRef.current(merged).finally(() => {
      if (pendingPatchesRef.current.get(id)?.seq === seq) {
        pendingPatchesRef.current.delete(id);
      }
    }));
  }, [protect]);
  // These transactions operate on stored records, which may already be encrypted.
  const saveMany = async (next: Note[]) => { for (const note of next) if (ws.notes.find(n => n.id === note.id) !== note) await ws.save(note); };
  const trashMany = async (ids: string[], value: boolean, options?: { skipUndo?: boolean }) => {
    if (!ids.length) return;
    const idSet = new Set(ids);
    await ws.drain();
    // The editor may have flushed newer text while drain was awaiting. Read the
    // durable payload now; the render closure can still contain the older note.
    const previousStates: Array<{ id: string; isTrashed: boolean }> = [];
    for (const state of (await ws.engine!.snapshot()).values()) {
      const head = state.heads[0];
      if (!head || head.deleted || head.payload.kind !== 'note') continue;
      const stored = head.payload.value;
      if (!idSet.has(stored.id) && !(stored.notebookId && idSet.has(stored.notebookId))) continue;
      if (state.conflicted) throw new Error('Önce sürüm çakışmasını çözün.');
      previousStates.push({ id: stored.id, isTrashed: Boolean(stored.isTrashed) });
      await ws.save({ ...stored, isTrashed: value, updatedAt: Date.now() });
    }
    if (!options?.skipUndo && previousStates.length > 0) {
      const restoreStates = async (useValue: boolean) => {
        await ws.drain();
        const prevMap = new Map(previousStates.map(s => [s.id, s.isTrashed]));
        for (const state of (await ws.engine!.snapshot()).values()) {
          const head = state.heads[0];
          if (!head || head.deleted || head.payload.kind !== 'note') continue;
          const stored = head.payload.value;
          if (!prevMap.has(stored.id)) continue;
          await ws.save({ ...stored, isTrashed: useValue ? value : prevMap.get(stored.id)!, updatedAt: Date.now() });
        }
      };
      undoManagerRef.current.push({
        label: value
          ? (ids.length > 1 ? `${ids.length} öğeyi çöpe taşıma` : 'notu çöpe taşıma')
          : (ids.length > 1 ? `${ids.length} öğeyi geri yükleme` : 'notu geri yükleme'),
        undo: () => restoreStates(false),
        redo: () => restoreStates(true),
      });
    }
    setUnlocked(current => { const next = new Map(current); for (const id of idSet) next.delete(id); return next; });
    if (activeId && idSet.has(activeId)) { setActiveId(null); setMobileEditor(false); }
    if (activePdfId && idSet.has(activePdfId)) setActivePdfId(null);
    setSelectedTrashIds(current => current.filter(id => !idSet.has(id)));
  };
  const trash = async (note: Note, value: boolean, options?: { skipUndo?: boolean }) => trashMany([note.id], value, options);
  const openFolder = async () => {
    await ws.drain(); const directory = await chooseDirectory(); if (!directory) return;
    const manifest = await directory.read('workspace.json');
    if (!manifest) throw new Error('Bu klasörde çalışma alanı yok. Önce bir cihaz alanı oluşturup Ayarlar üzerinden klasöre bağla.');
    const engine = await WorkspaceEngine.open(readManifest(decode(manifest))); await engine.attach(directory); await engine.scan(); await ws.activate(engine); setView('home'); setActiveId(null); setBookId(null); setActivePdfId(null); setUnlocked(new Map());
  };
  const attachFolder = async () => { if (!ws.engine) return; await ws.drain(); const directory = await chooseDirectory(); if (directory) { await ws.engine.attach(directory); await ws.sync(); } };
  const updateSettings = (next: AppSettings) => { setSettings(next); soundEngine.setUiSoundsEnabled(next.uiSoundsEnabled === true); protect(writePreference('sound-settings', next)); };
  const onImport = (file: File | undefined, restore: boolean) => { if (file) protect(run(async () => {
    await ws.drain(); const data = JSON.parse(await file.text());
    const engine = restore ? await restoreBackup(data) : await WorkspaceEngine.create(file.name.replace(/\.json$/i, ''));
    if (!restore) {
      const result = await migrateLegacy(engine, data);
      notifyToast(`${result.notes} not/sayfa, ${result.folders} klasör, ${result.assets} ek aktarıldı.${result.missing.length ? ` Eksik dosyalar: ${result.missing.join(', ')}.` : ''}${result.warnings.length ? ` ${result.warnings.join('; ')}` : ''}`, undefined, 'success');
    } else notifyToast('Yedek doğrulandı ve ayrı bir çalışma alanına geri yüklendi.', undefined, 'success');
    await ws.activate(engine); setActiveId(null); setBookId(null); setActivePdfId(null); setUnlocked(new Map()); setView('home'); setSettingsOpen(false);
  })); };
  const handleImportMarkdownFiles = (fileList: FileList | File[] | null | undefined) => {
    const files = fileList ? Array.from(fileList) : [];
    const engine = ws.engine;
    if (!files.length || !engine) return;
    protect(run(async () => {
      const summary = await executeMarkdownImport({
        files,
        engine,
        existingFolders: ws.folders,
        existingNotes: ws.notes,
        defaultFont: settings.defaultFont,
        saveFolder: ws.saveFolder,
        saveNote: note => ws.save(note),
      });
      notifyToast(summary.message, undefined, summary.variant);
    }));
  };
  const openExportAllNotesDialog = () => {
    const exportable = ws.notes.filter(
      n => !n.isTrashed && (!n.kind || n.kind === 'note'),
    );
    if (!exportable.length) {
      notifyToast('Dışa aktarılacak not bulunamadı.', undefined, 'info');
      return;
    }
    setExportDialogTarget({ notes: exportable });
  };
  const inputFiles = <><input hidden ref={importInput} type="file" accept=".json,application/json" onChange={e => { onImport(e.target.files?.[0], false); e.target.value = ''; }} /><input hidden ref={restoreInput} type="file" accept=".json,application/json" onChange={e => { onImport(e.target.files?.[0], true); e.target.value = ''; }} /><input hidden ref={folderPdfInputRef} type="file" accept="application/pdf,.pdf" multiple onChange={e => { const list = Array.from(e.target.files || []).filter(f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')); if (list.length && folderId) setFolderPdfFiles({ files: list, folderId }); e.target.value = ''; }} /><input hidden ref={markdownFileInputRef} type="file" accept=".md,.markdown,.txt,.ivorynote" multiple onChange={e => { handleImportMarkdownFiles(e.target.files); e.target.value = ''; }} /><input hidden ref={markdownFolderInputRef} type="file" multiple {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)} onChange={e => { handleImportMarkdownFiles(e.target.files); e.target.value = ''; }} /></>;

  const windowControls = isDesktopWindow ? (
    <div className="personal-window-controls" role="group" aria-label="Pencere kontrolleri">
      <button type="button" onClick={minimizeWindow} title="Simge durumuna küçült" aria-label="Simge durumuna küçült"><Minus size={14} /></button>
      <button type="button" onClick={toggleMaximizeWindow} title={isMaximized ? 'Pencereyi geri yükle' : 'Ekranı kapla'} aria-label={isMaximized ? 'Pencereyi geri yükle' : 'Ekranı kapla'}>{isMaximized ? <Copy size={13} /> : <Square size={13} />}</button>
      <button type="button" className="is-close" onClick={closeWindow} title="Kapat" aria-label="Uygulamayı kapat"><X size={15} /></button>
    </div>
  ) : null;

  const resizeHandles = isDesktopWindow && !isMaximized ? (
    <div className="personal-resize-handles" aria-hidden="true">
      <div className="personal-resize-edge is-n" onMouseDown={() => startResize('North')} />
      <div className="personal-resize-edge is-s" onMouseDown={() => startResize('South')} />
      <div className="personal-resize-edge is-e" onMouseDown={() => startResize('East')} />
      <div className="personal-resize-edge is-w" onMouseDown={() => startResize('West')} />
      <div className="personal-resize-corner is-nw" onMouseDown={() => startResize('NorthWest')} />
      <div className="personal-resize-corner is-ne" onMouseDown={() => startResize('NorthEast')} />
      <div className="personal-resize-corner is-sw" onMouseDown={() => startResize('SouthWest')} />
      <div className="personal-resize-corner is-se" onMouseDown={() => startResize('SouthEast')} />
    </div>
  ) : null;

  const handleToggleCrossLink = useCallback((sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const source = latestNotesRef.current.find(n => n.id === sourceId);
    const target = latestNotesRef.current.find(n => n.id === targetId);
    if (!source || !target) return;
    const currentlyLinked = Boolean(
      source.linkedIds?.includes(targetId) ||
      target.linkedIds?.includes(sourceId) ||
      source.sourceNoteId === targetId ||
      target.sourceNoteId === sourceId,
    );
    if (currentlyLinked) {
      if (source.linkedIds?.includes(targetId) || source.sourceNoteId === targetId) {
        applyNotePatch(sourceId, {
          linkedIds: (source.linkedIds || []).filter(id => id !== targetId),
          ...(source.sourceNoteId === targetId ? { sourceNoteId: undefined } : {}),
        });
      }
      if (target.linkedIds?.includes(sourceId) || target.sourceNoteId === sourceId) {
        applyNotePatch(targetId, {
          linkedIds: (target.linkedIds || []).filter(id => id !== sourceId),
          ...(target.sourceNoteId === sourceId ? { sourceNoteId: undefined } : {}),
        });
      }
    } else {
      const nextIds = Array.from(new Set([...(source.linkedIds || []), targetId]));
      applyNotePatch(sourceId, { linkedIds: nextIds });
    }
  }, [applyNotePatch]);
  const graphEnabled = useMemo(() => isGraphFeatureEnabled(), []);
  const openGraphWithFocus = (focusId?: string | null) => {
    if (!graphEnabled) return;
    setGraphFocusId(focusId || null);
    protect(selectView('graph'));
  };
  const handleTitlebarMouseDown = (e: ReactMouseEvent<HTMLElement>) => {
    if (e.button !== 0 || !isDesktopWindow) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, a, label, [role="button"], .personal-resize-handles, .personal-window-controls, .pdf-view-popover, .pdf-timer-popover, .studio-sound-panel')) return;
    titlebarDragCleanupRef.current?.();
    titlebarDragCleanupRef.current = null;

    const now = Date.now();
    const prev = lastTitlebarDownRef.current;
    const isDouble =
      e.detail >= 2 ||
      (prev !== null && now - prev.time <= 400 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= 10);

    if (isDouble) {
      lastTitlebarDownRef.current = null;
      e.preventDefault();
      toggleMaximizeWindow();
      return;
    }

    lastTitlebarDownRef.current = { time: now, x: e.clientX, y: e.clientY };
    const startX = e.clientX;
    const startY = e.clientY;
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('blur', onEnd);
      if (titlebarDragCleanupRef.current === cleanup) {
        titlebarDragCleanupRef.current = null;
      }
    };
    const onMove = (ev: MouseEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
      cleanup();
      lastTitlebarDownRef.current = null;
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().startDragging()).catch(() => undefined);
    };
    const onEnd = () => cleanup();
    titlebarDragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('blur', onEnd);
  };

  const startSyncFromOnboarding = async () => {
    await ws.activate(await WorkspaceEngine.create(workspaceName.trim() || 'Kişisel alan'));
    setLanSyncOpen(true);
  };

  if (ws.loading) return <div className="personal-opening" role="status">Çalışma alanı açılıyor…</div>;
  if (!ws.engine) return <div className="personal-onboarding" onMouseDown={handleTitlebarMouseDown}>
    {resizeHandles}
    <div className="personal-onboarding-topbar">
      <div className="personal-brand"><IvoryLogo size={19} className="personal-mark" /><span>Ivory Personal</span></div>
      {windowControls}
    </div>
    <main>
      <div className="personal-intro-line" />
      <h1>Düşüncelerine<br />kendi alanın.</h1>
      <p>Notlar, çizimler, defterler ve PDF&apos;ler.<br />Tamamen çevrimdışı çalış; dosyaların kendi cihazında kalsın.</p>
      <label>Çalışma alanı adı<input value={workspaceName} onChange={e => setWorkspaceName(e.target.value)} maxLength={100} placeholder="Örn: Kişisel alan" /></label>
      <button type="button" className="personal-primary" disabled={busy || !workspaceName.trim()} onClick={() => protect(run(async () => ws.activate(await WorkspaceEngine.create(workspaceName))))}><Plus size={17} />Bu cihazda çalışma alanı oluştur</button>
      <p className="personal-storage-hint">Verilerin önce bu cihazda güvenle saklanır. İstersen daha sonra yerel Wi-Fi veya ortak klasör ile eşitleyebilirsin.</p>
      <div className="personal-onboarding-actions">
        <button type="button" disabled={busy} onClick={() => protect(run(openFolder))}><FolderOpen size={15} /><span>Klasör aç</span></button>
        <button type="button" disabled={busy} onClick={() => importInput.current?.click()}><Upload size={15} /><span>Eski veriyi aktar</span></button>
        <button type="button" disabled={busy} onClick={() => restoreInput.current?.click()}><Download size={15} /><span>Yedekten aç</span></button>
        <button type="button" disabled={busy} onClick={() => protect(run(startSyncFromOnboarding))}><Wifi size={15} /><span>Eşitleme yap</span></button>
      </div>
      {ws.error && <p role="alert" className="personal-error">{ws.error}</p>}
      {inputFiles}
    </main>
    <footer><span>Ivory Personal</span><span>Çevrimdışı çalışma alanı</span></footer>
  </div>;

  const editorView = view === 'notes' || view === 'canvas';
  const isCanvasImmersive = view === 'canvas' && !!active && !ws.states.get(active.id)?.conflicted && !(active.isLocked && !unlocked.has(active.id));
  const hasList = editorView && !focused && !isCanvasImmersive;
  const isPdfOpen = view === 'pdfs' && !!currentPdf;
  const isNotebookOpen = view === 'notebooks' && !!currentBook;
  const isStudyMode = isPdfOpen || isNotebookOpen || isCanvasImmersive;
  const showSaveToast = saveToastState !== 'hidden' && (saveToastState === 'error' || manualSaveToastActive || (!focused && !isStudyMode));
  const topbarSaveButton = (
    <button
      type="button"
      className={`personal-top-btn-save ${saveToastState === 'saving' ? 'is-saving' : saveToastState === 'saved' && manualSaveToastActive ? 'is-saved' : ''}`}
      aria-label="Kaydet"
      aria-busy={saveToastState === 'saving'}
      disabled={saveToastState === 'saving'}
      title="Kaydet (Ctrl+S)"
      onClick={triggerManualSave}
    >
      {saveToastState === 'saving'
        ? <span className="personal-save-spinner" aria-hidden="true" />
        : saveToastState === 'saved' && manualSaveToastActive
          ? <Check size={15} strokeWidth={2} />
          : <Save size={15} strokeWidth={1.75} />}
    </button>
  );
  const isInternalVault = Boolean(ws.isInternalVault);
  const hasExternalFolder = Boolean(ws.engine.folderName && !isInternalVault);
  const activeSectionLabel = getSectionLabel(view, activeFolder?.name);
  const studyStatusSlot = (
    <div className="personal-study-status" role="status">
      <span className={`personal-device-dot ${ws.status === 'Kayıt başarısız' ? 'is-error' : ''}`} />
      <span>{ws.status}</span>
    </div>
  );
  const conflict = conflictId ? ws.states.get(conflictId) : undefined;
  const linksModalNote = linksModalNoteId ? allNotes.find(n => n.id === linksModalNoteId) || null : null;

  return <div className={`personal-app ${view === 'home' ? 'is-home' : ''} ${hasList ? 'has-list' : ''} ${focused ? 'personal-focused' : ''} ${isDesktopWindow ? 'is-desktop-window' : ''} ${mobileEditor ? 'personal-editor-open' : ''} ${isStudyMode ? 'is-study-mode' : ''} ${isPdfOpen ? 'is-pdf-open' : ''} ${isNotebookOpen ? 'is-notebook-open' : ''} ${isCanvasImmersive ? 'is-canvas-open' : ''}`}>
    {resizeHandles}
    <header
      className="personal-topbar"
      data-ivory-titlebar="true"
      onMouseDown={handleTitlebarMouseDown}
    >
      {isPdfOpen ? (
        <>
          <div className="personal-top-left">
            <button
              type="button"
              className="personal-brand personal-brand-ctx"
              onClick={() => protect(selectView('home'))}
              aria-label="Ana sayfaya dön"
              title="Ivory Personal"
            >
              <IvoryLogo size={19} className="personal-mark" />
              <span>Ivory Personal</span>
            </button>
            <i className="personal-workspace-divider personal-ctx-divider" aria-hidden="true" />
            <div ref={setPdfTopbarLeft} className="personal-topbar-ctx-left" />
          </div>
          <div className="personal-topbar-drag-spacer" />
          <div className="personal-top-right">
            <div ref={setPdfTopbarRight} className="personal-topbar-ctx-right" />
            <span className="personal-top-divider" aria-hidden="true" />
            <div className="personal-top-actions">
              <div className="personal-top-group" role="group" aria-label="Kayıt ve araçlar">
                {topbarSaveButton}
                <Suspense fallback={<button type="button" className="app-system-button studio-sound-trigger" style={{ opacity: 0.5 }} title="Ortam sesleri" aria-label="Ortam sesleri"><Headphones size={15} strokeWidth={1.75} /></button>}><FocusSounds settings={settings} onUpdateSettings={updateSettings} /></Suspense>
              </div>
              <div className="personal-top-group personal-top-more-group" role="group" aria-label="Diğer araçlar">
                <button type="button" className="personal-mobile-more-btn" aria-label="Diğer araçlar" aria-haspopup="menu" aria-expanded={mobileTopMenuOpen} onClick={() => setMobileTopMenuOpen(o => !o)}><MoreHorizontal size={17} /></button>
              </div>
            </div>
            {windowControls}
          </div>
        </>
      ) : isNotebookOpen && currentBook ? (
        <>
          <div className="personal-top-left">
            <button className="personal-mobile-nav" aria-label="Gezinmeyi aç" onClick={() => setNavOpen(true)}><Menu size={18} /></button>
            <button
              type="button"
              className="personal-brand personal-brand-ctx"
              onClick={() => protect(selectView('home'))}
              aria-label="Ana sayfaya dön"
              title="Ivory Personal"
            >
              <IvoryLogo size={19} className="personal-mark" />
              <span>Ivory Personal</span>
            </button>
            <i className="personal-workspace-divider personal-ctx-divider" aria-hidden="true" />
            <button
              type="button"
              className="personal-topbar-back-btn"
              onClick={() => protect(ws.drain().then(() => { setFocused(false); setBookId(null); }))}
              aria-label="Defterlere dön"
              title="Defterlere dön"
            >
              <ArrowLeft size={15} />
              <span>Defterler</span>
            </button>
            <strong className="personal-topbar-ctx-title" title={currentBook.title}>{currentBook.title}</strong>
          </div>
          <div className="personal-topbar-drag-spacer" />
          <div className="personal-top-right">
            <div className="personal-top-actions">
              <div className="personal-top-group" role="group" aria-label="Kayıt ve araçlar">
                {topbarSaveButton}
                <Suspense fallback={<button type="button" className="app-system-button studio-sound-trigger" style={{ opacity: 0.5 }} title="Ortam sesleri" aria-label="Ortam sesleri"><Headphones size={15} strokeWidth={1.75} /></button>}><FocusSounds settings={settings} onUpdateSettings={updateSettings} /></Suspense>
                <button type="button" className="personal-top-focus-btn personal-top-btn-focus" aria-label={focused ? 'Odak görünümünü kapat' : 'Odak görünümünü aç'} aria-pressed={focused} title={focused ? 'Odak görünümünü kapat' : 'Odak görünümü'} onClick={() => setFocused(!focused)}>{focused ? <Minimize2 size={15} strokeWidth={1.75} /> : <Maximize2 size={15} strokeWidth={1.75} />}</button>
              </div>
              <div className="personal-top-group personal-top-more-group" role="group" aria-label="Diğer araçlar">
                <button type="button" className="personal-mobile-more-btn" aria-label="Diğer araçlar" aria-haspopup="menu" aria-expanded={mobileTopMenuOpen} onClick={() => setMobileTopMenuOpen(o => !o)}><MoreHorizontal size={17} /></button>
              </div>
            </div>
            {windowControls}
          </div>
        </>
      ) : isCanvasImmersive && active ? (
        <>
          <div className="personal-top-left">
            <button className="personal-mobile-nav" aria-label="Gezinmeyi aç" onClick={() => setNavOpen(true)}><Menu size={18} /></button>
            <button
              type="button"
              className="personal-brand personal-brand-ctx"
              onClick={() => protect(selectView('home'))}
              aria-label="Ana sayfaya dön"
              title="Ivory Personal"
            >
              <IvoryLogo size={19} className="personal-mark" />
              <span>Ivory Personal</span>
            </button>
            <i className="personal-workspace-divider personal-ctx-divider" aria-hidden="true" />
            <button
              type="button"
              className="personal-topbar-back-btn"
              onClick={() => protect(ws.drain().then(() => { setFocused(false); setActiveId(null); setMobileEditor(false); }))}
              aria-label="Tuvallere dön"
              title="Tuvallere dön"
            >
              <ArrowLeft size={15} />
              <span>Tuvaller</span>
            </button>
            <input
              type="text"
              className="personal-topbar-title-input"
              aria-label="Tuval başlığı"
              value={active.title}
              placeholder="Başlıksız tuval"
              onChange={e => applyNotePatch(active.id, { title: e.target.value.replace(/[\r\n]+/g, ' ') })}
            />
          </div>
          <div className="personal-topbar-drag-spacer" />
          <div className="personal-top-right">
            <div className="personal-top-actions">
              <div className="personal-top-group" role="group" aria-label="Kayıt ve araçlar">
                {topbarSaveButton}
                <Suspense fallback={<button type="button" className="app-system-button studio-sound-trigger" style={{ opacity: 0.5 }} title="Ortam sesleri" aria-label="Ortam sesleri"><Headphones size={15} strokeWidth={1.75} /></button>}><FocusSounds settings={settings} onUpdateSettings={updateSettings} /></Suspense>
                <button type="button" className="personal-top-focus-btn personal-top-btn-focus" aria-label={focused ? 'Odak görünümünü kapat' : 'Odak görünümünü aç'} aria-pressed={focused} title={focused ? 'Odak görünümünü kapat' : 'Odak görünümü'} onClick={() => setFocused(!focused)}>{focused ? <Minimize2 size={15} strokeWidth={1.75} /> : <Maximize2 size={15} strokeWidth={1.75} />}</button>
              </div>
              <div className="personal-top-group personal-top-more-group" role="group" aria-label="Diğer araçlar">
                <button type="button" className="personal-mobile-more-btn" aria-label="Diğer araçlar" aria-haspopup="menu" aria-expanded={mobileTopMenuOpen} onClick={() => setMobileTopMenuOpen(o => !o)}><MoreHorizontal size={17} /></button>
              </div>
            </div>
            {windowControls}
          </div>
        </>
      ) : (
        <>
          <div className="personal-top-left">
            <button className="personal-mobile-nav" aria-label="Gezinmeyi aç" onClick={() => setNavOpen(true)}><Menu size={18} /></button>
            {editorView && active && mobileEditor && (
              <button className="personal-mobile-back" aria-label="Listeye dön" title="Listeye dön" onClick={() => protect(ws.drain().then(() => { setFocused(false); setMobileEditor(false); }))}><ArrowLeft size={17} /></button>
            )}
            <button className="personal-brand" onClick={() => protect(selectView('home'))}><IvoryLogo size={19} className="personal-mark" /><span>Ivory Personal</span></button>
            <div className="personal-workspace-name" aria-label={`Aktif bölüm: ${activeSectionLabel}`}>
              <i className="personal-workspace-divider" aria-hidden="true" />
              <span>{activeSectionLabel}</span>
            </div>
          </div>
          <button className="personal-global-search" aria-label="Ara veya bir komut yaz" onClick={() => setPalette(true)}><Search size={14} /><span>Ara veya bir komut yaz</span><kbd>Ctrl K</kbd></button>
          <div className="personal-top-right">
            <div className="personal-top-actions">
              <div className="personal-top-group" role="group" aria-label="Kayıt ve eşitleme">
                {topbarSaveButton}
                <button type="button" className="personal-top-btn-lan" aria-label="Yerel Wi-Fi Eşitleme" title="Yerel Wi-Fi Eşitleme" onClick={() => setLanSyncOpen(true)}><Wifi size={15} strokeWidth={1.75} /></button>
              </div>
              <span className="personal-top-divider" aria-hidden="true" />
              <div className="personal-top-group" role="group" aria-label="Odak araçları">
                <Suspense fallback={<button type="button" className="app-system-button studio-sound-trigger" style={{ opacity: 0.5 }} title="Ortam sesleri" aria-label="Ortam sesleri"><Headphones size={15} strokeWidth={1.75} /></button>}><FocusSounds settings={settings} onUpdateSettings={updateSettings} /></Suspense>
                <button type="button" className="personal-top-focus-btn personal-top-btn-focus" aria-label={focused ? 'Odak görünümünü kapat' : 'Odak görünümünü aç'} aria-pressed={focused} title={focused ? 'Odak görünümünü kapat' : 'Odak görünümünü aç'} onClick={() => setFocused(!focused)}>{focused ? <Minimize2 size={15} strokeWidth={1.75} /> : <Maximize2 size={15} strokeWidth={1.75} />}</button>
              </div>
              <div className="personal-top-group personal-top-more-group" role="group" aria-label="Diğer araçlar">
                <button type="button" className="personal-mobile-more-btn" aria-label="Diğer araçlar" aria-haspopup="menu" aria-expanded={mobileTopMenuOpen} onClick={() => setMobileTopMenuOpen(o => !o)}><MoreHorizontal size={17} /></button>
              </div>
            </div>
            {windowControls}
          </div>
        </>
      )}
    </header>
    {mobileTopMenuOpen && createPortal(
      <>
        <div className="personal-mobile-more-shade" onMouseDown={() => setMobileTopMenuOpen(false)} aria-hidden="true" />
        <div className="personal-mobile-more-menu" role="menu" aria-label="Diğer araçlar">
          <button type="button" role="menuitem" onClick={() => { setMobileTopMenuOpen(false); triggerManualSave(); }}>
            <Save size={15} aria-hidden="true" /><span>Kaydet</span>
          </button>
          <button type="button" role="menuitem" onClick={() => { setMobileTopMenuOpen(false); window.dispatchEvent(new CustomEvent('ivory:open-focus-sounds')); }}>
            <Headphones size={15} aria-hidden="true" /><span>Ortam sesleri</span>
          </button>
          {!isPdfOpen && (
            <>
              <button type="button" role="menuitem" onClick={() => { setMobileTopMenuOpen(false); setLanSyncOpen(true); }}>
                <Wifi size={15} aria-hidden="true" /><span>Yerel Wi-Fi Eşitleme</span>
              </button>
              <button type="button" role="menuitem" onClick={() => { setMobileTopMenuOpen(false); setFocused(!focused); }}>
                {focused ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
                <span>{focused ? 'Odak görünümünü kapat' : 'Odak görünümü'}</span>
              </button>
            </>
          )}
          <button type="button" role="menuitem" onClick={() => { setMobileTopMenuOpen(false); setNavOpen(false); setSettingsTab('window'); setSettingsOpen(true); }}>
            <Settings size={15} aria-hidden="true" /><span>Ayarlar</span>
          </button>
        </div>
      </>,
      document.body
    )}
    <PersonalNavDrawer
      open={navOpen}
      view={view}
      folderId={folderId}
      folders={ws.folders}
      graphEnabled={graphEnabled}
      paymentAlertCount={homeAlertPlans.length}
      hasUrgentPaymentAlert={hasUrgentPaymentAlert}
      trashCount={trashedCount}
      onClose={handleCloseNav}
      onSelectView={handleSelectViewFromNav}
      onOpenFolder={handleOpenFolderFromNav}
      onCreateFolder={openCreateFolder}
      onEditFolder={openEditFolder}
      onDeleteFolder={handleDeleteFolderFromNav}
      onMoveItemToFolder={handleMoveItemToFolderFromNav}
      onOpenLanSync={handleOpenLanSyncFromNav}
      onOpenSettings={handleOpenSettingsFromNav}
    />
    {hasList && <section className="personal-list" aria-label="Çalışma listesi">
      <header>
        <h1>
          <span>{folderId ? ws.folders.find(f => f.id === folderId)?.name : view === 'canvas' ? 'Tuvaller' : 'Notlar'}</span>
          <span className="personal-heading-count">{filtered.length} {view === 'canvas' ? 'tuval' : 'not'}</span>
        </h1>
        {view === 'canvas' ? (
          <button
            type="button"
            className="personal-btn-primary"
            aria-label="Yeni tuval"
            onClick={() => requestCreateWithFolder('canvas')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              minHeight: 34,
              padding: '0 12px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--accent-button)',
              borderColor: 'var(--accent-button)',
              color: 'var(--on-accent)',
              fontSize: 12.5,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <Plus size={15} aria-hidden="true" />
            <span>Yeni tuval</span>
          </button>
        ) : (
          <button aria-label="Yeni not" onClick={() => requestCreateWithFolder('document')}><Plus size={18} /></button>
        )}
      </header>
      <label className="personal-list-search"><Search size={14} /><input aria-label="Listede ara" placeholder="Bu listede ara" value={query} onChange={e => setQuery(e.target.value)} /></label>
      {view === 'notes' && (
        <div
          className="flex flex-wrap items-center gap-1.5 px-3 pb-2"
          style={{ borderBottom: '1px solid var(--border-subtle)' }}
        >
          <button
            type="button"
            className="personal-btn-secondary"
            style={{ fontSize: 11.5, minHeight: 28, padding: '0 8px', gap: 5 }}
            onClick={() => markdownFileInputRef.current?.click()}
            title="Markdown, düz metin veya şifreli .ivorynote dosyalarını içe aktar"
          >
            <FileUp size={13} aria-hidden="true" />
            <span>MD / TXT aktar</span>
          </button>
          <button
            type="button"
            className="personal-btn-secondary"
            style={{ fontSize: 11.5, minHeight: 28, padding: '0 8px', gap: 5 }}
            onClick={() => markdownFolderInputRef.current?.click()}
            title="Markdown klasörünü alt klasörlerle birlikte içe aktar"
          >
            <FolderOpen size={13} aria-hidden="true" />
            <span>Klasör aktar</span>
          </button>
          <button
            type="button"
            className="personal-btn-secondary"
            style={{ fontSize: 11.5, minHeight: 28, padding: '0 8px', gap: 5 }}
            onClick={openExportAllNotesDialog}
            title="Tüm notları .md, .txt veya şifreli .ivorynote olarak dışa aktar"
          >
            <Download size={13} aria-hidden="true" />
            <span>Dışa aktar</span>
          </button>
        </div>
      )}
      <div className="personal-list-items">
        {filtered.map(n => {
          const itemFolder = n.folderId ? folderMap.get(n.folderId) : undefined;
          const itemFolderColor = getFolderColor(itemFolder);
          const itemTitle = n.title || (n.mode === 'canvas' ? 'Başlıksız tuval' : 'Başlıksız not');
          return (
            <div
              key={n.id}
              className={`personal-list-row ${activeId === n.id ? 'is-active' : ''} ${n.accentColor ? 'has-accent' : ''}`}
              style={n.accentColor ? { ['--note-accent' as string]: n.accentColor } : undefined}
              draggable
              onDragStart={e => {
                e.dataTransfer.setData(IVORY_DRAG_ITEM_MIME, n.id);
                e.dataTransfer.setData('text/plain', n.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
            >
              <button
                type="button"
                className="personal-list-row-main"
                aria-label={itemTitle}
                onClick={() => protect(select(n.id))}
              >
                <span>
                  <strong>{n.accentColor && <i className="personal-list-accent-dot" aria-hidden="true" />}{itemTitle}</strong>
                  {n.isPinned && <span title="Sabitlendi">⌑</span>}
                </span>
                <p>{n.isLocked ? 'Kilitli not' : n.content.replace(/[#*`[\]]/g, '').slice(0, 90) || (n.mode === 'canvas' ? 'Tuval' : 'Boş not')}</p>
                <small>
                  <span className="personal-list-meta-left">
                    <time>{SHORT_DATE_FMT.format(n.updatedAt)}</time>
                    {itemFolder && !folderId && (
                      <span className="personal-item-folder-chip" style={itemFolderColor ? { ['--folder-accent' as string]: itemFolderColor } : undefined}>
                        <FolderOpen size={10} style={itemFolderColor ? { color: itemFolderColor } : undefined} />
                        <span>{itemFolder.name}</span>
                      </span>
                    )}
                  </span>
                  {ws.states.get(n.id)?.conflicted && <em>Sürüm çakışması</em>}
                </small>
              </button>
              <div className="personal-list-row-actions">
                <ItemActionMenu
                  itemTitle={itemTitle}
                  folders={ws.folders}
                  currentFolderId={n.folderId || null}
                  isPinned={n.isPinned}
                  onMoveToFolder={nextFolderId => handleMoveItemToFolder(n.id, nextFolderId)}
                  onManageLinks={graphEnabled ? () => setLinksModalNoteId(n.id) : undefined}
                  onRename={() => setRenameTarget({ id: n.id, title: n.title })}
                  onTogglePin={() => handleTogglePinItem(n)}
                  onOpenSettings={() => handleOpenItemSettings(n)}
                  settingsLabel="Özellikler"
                  onDelete={() => protect(trash(n, true))}
                />
              </div>
            </div>
          );
        })}
        {!filtered.length && (
          <div className="personal-list-empty">
            <span className="personal-list-empty-icon" aria-hidden="true">
              {view === 'canvas' ? <PenTool size={20} /> : <FileText size={20} />}
            </span>
            <h3>{view === 'canvas' ? 'Henüz tuval yok' : 'Henüz not yok'}</h3>
            <p>
              {query.trim()
                ? 'Aramana uyan çalışma bulunamadı.'
                : view === 'canvas'
                  ? 'Serbest çizim, şema ve fikir haritaları için ilk tuvalini oluştur.'
                  : 'İlk notunu oluşturarak yazmaya başlayabilirsin.'}
            </p>
            {!query.trim() && (
              <button
                type="button"
                className="personal-btn-primary"
                onClick={() => requestCreateWithFolder(view === 'canvas' ? 'canvas' : 'document')}
              >
                <Plus size={15} />
                <span>{view === 'canvas' ? 'Yeni tuval' : 'Yeni not'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>}
    <main className={`personal-main ${editorView ? 'is-editor' : ''}`}>
      {conflicts.length > 0 && <div className="personal-conflict-bar">{conflicts.length} kayıtta farklı sürümler var.<button onClick={() => setConflictId(conflicts[0][0])}>Sürümleri incele</button></div>}
      <Suspense fallback={<div className="personal-opening" role="status">Çalışma açılıyor…</div>}>
      {navigating ? <div className='personal-opening' role='status'>Açılıyor…</div> : view === 'home' ? (() => {
        const sortedLive = [...live].sort((a, b) => b.updatedAt - a.updatedAt);
        const lastItem = sortedLive.find(n => !n.isLocked) ?? null;
        const recentItems = sortedLive.filter(n => n.id !== lastItem?.id).slice(0, 14);
        const openTasks = ws.tasks.filter(t => !t.deleted && t.status !== 'completed');
        const homeOpenTaskCount = {
          total: openTasks.length + embeddedOpenTaskCount,
          due: openTasks.filter(t => t.dueDate && t.dueDate <= currentTodayIso).length,
          overdue: openTasks.filter(t => t.dueDate && t.dueDate < currentTodayIso).length,
        };
        const alertTotals = new Map<CurrencyCode, number>();
        for (const plan of homeAlertPlans) alertTotals.set(plan.currency, (alertTotals.get(plan.currency) || 0) + plan.amountMinor);
        const homeAlertAmountLabel = Array.from(alertTotals.entries()).map(([cur, amt]) => formatMinor(amt, cur)).join(' + ');
        return (
          <div className="personal-home">
            <header className="personal-home-header">
              <div className="personal-home-meta">
                <span>{HOME_DATE_FMT.format(today)}</span>
              </div>
              <h1>{getHomeGreeting(today)}.</h1>
            </header>

            {lastItem && (
              <button type="button" className="personal-continue-card" onClick={() => protect(select(lastItem.id))}>
                <span className="personal-continue-icon" aria-hidden="true">{lastItem.kind === 'notebook' ? <BookOpen size={18} /> : lastItem.kind === 'pdf' ? <FileUp size={18} /> : lastItem.mode === 'canvas' ? <PenTool size={18} /> : <FileText size={18} />}</span>
                <span className="personal-continue-body">
                  <strong>{lastItem.title || 'Başlıksız'}</strong>
                  <small>Kaldığın yerden devam et · {lastItem.kind === 'notebook' ? 'Defter' : lastItem.kind === 'pdf' ? 'PDF' : lastItem.mode === 'canvas' ? 'Tuval' : 'Not'} · {formatRelativeDate(lastItem.updatedAt)}</small>
                </span>
                <ArrowUpRight size={16} className="personal-continue-arrow" aria-hidden="true" />
              </button>
            )}

            <div className="personal-today-bar" role="group" aria-label="Bugün">
              <strong className="personal-today-label">Bugün</strong>
              <div className="personal-today-chips">
                <button
                  type="button"
                  className={`personal-today-chip${homeOpenTaskCount.overdue > 0 ? ' is-alert' : ''}`}
                  onClick={() => protect(selectView('kanban'))}
                >
                  <CheckSquare size={13} aria-hidden="true" />
                  <span>
                    {homeOpenTaskCount.due > 0
                      ? `${homeOpenTaskCount.due.toLocaleString('tr-TR')} görev bugün/gecikmiş`
                      : homeOpenTaskCount.total > 0
                        ? `${homeOpenTaskCount.total.toLocaleString('tr-TR')} açık görev`
                        : 'Bekleyen görev yok'}
                  </span>
                </button>
                <button
                  type="button"
                  className={`personal-today-chip${hasUrgentPaymentAlert ? ' is-alert' : ''}`}
                  onClick={() => protect(selectView('payments'))}
                >
                  <CreditCard size={13} aria-hidden="true" />
                  <span>
                    {homeAlertPlans.length > 0
                      ? `${homeAlertPlans.length.toLocaleString('tr-TR')} yaklaşan ödeme${homeAlertAmountLabel ? ` · ${homeAlertAmountLabel}` : ''}`
                      : 'Yaklaşan ödeme yok'}
                  </span>
                </button>
              </div>
              <button type="button" className="personal-today-focus" onClick={() => { if (lastItem) { setFocused(true); protect(select(lastItem.id)); } else if (homeOpenTaskCount.total > 0) { protect(selectView('kanban')); } else { requestCreateWithFolder('document'); } }}>Odak Başlat</button>
            </div>

            <div className="personal-quick-create">
              <button type="button" onClick={() => requestCreateWithFolder('document')}><FileText size={18} /><span>Yeni not</span><Plus size={15} /></button>
              <button type="button" onClick={() => requestCreateWithFolder('canvas')}><PenTool size={18} /><span>Yeni tuval</span><Plus size={15} /></button>
              <button type="button" onClick={() => protect(selectView('pdfs'))}><FileUp size={18} /><span>PDF çalış</span><ArrowUpRight size={15} /></button>
              <button type="button" onClick={() => protect(selectView('notebooks'))}><BookOpen size={18} /><span>Defterler</span><ArrowUpRight size={15} /></button>
            </div>

            <HomePaymentsStrip
              plans={ws.paymentPlans}
              entries={ws.paymentEntries}
              todayIso={currentTodayIso}
              fxRates={fxRates}
              defaultCurrency={paymentPrefs.defaultCurrency}
              readLogoDataUrl={ws.readLogoAssetDataUrl}
              onQuickMarkPaid={handleQuickMarkPaid}
              onRollbackPlanPayment={handleRollbackPlanPayment}
              onOpenPayments={() => protect(selectView('payments'))}
            />

            {live.length ? (
              recentItems.length > 0 && (
                <>
                  <div className="personal-section-heading"><h2>Son çalışmalar</h2><span>{recentItems.length}</span></div>
                  <div className="personal-recent">
                    {recentItems.map(n => {
                      const kindLabel = n.kind === 'notebook' ? 'Defter' : n.kind === 'pdf' ? 'PDF' : n.mode === 'canvas' ? 'Tuval' : 'Not';
                      return (
                        <button key={n.id} type="button" onClick={() => protect(select(n.id))}>
                          {n.kind === 'notebook' ? <BookOpen /> : n.kind === 'pdf' ? <FileUp /> : n.mode === 'canvas' ? <PenTool /> : <FileText />}
                          <span>
                            <strong>{n.title || 'Başlıksız'}</strong>
                            <small>{kindLabel}{n.isLocked ? ' · Kilitli' : ''} <em className="personal-recent-inline-date">· {formatRelativeDate(n.updatedAt)}</em></small>
                          </span>
                          <time>{formatRelativeDate(n.updatedAt)}</time>
                          <ChevronRight size={16} />
                        </button>
                      );
                    })}
                  </div>
                </>
              )
            ) : (
              <EmptyState
                icon={<IvoryEmptyIcon kind="home" size={56} />}
                title="Henüz bir şey yok"
                description="İlk notunu veya tuvalini oluşturarak başlayabilirsin."
                action={
                  <button
                    type="button"
                    className="personal-btn-primary personal-btn-sm"
                    onClick={() => requestCreateWithFolder('document')}
                  >
                    <Plus size={15} />
                    <span>Yeni not</span>
                  </button>
                }
              />
            )}
          </div>
        );
      })()
      : view === 'folder' && activeFolder ? (
        <FolderView
          folder={activeFolder}
          folders={ws.folders}
          items={folderItems}
          onOpenItem={id => protect(select(id))}
          onCreateNote={() => protect(create('document', '', '', activeFolder.id))}
          onCreateCanvas={() => protect(create('canvas', '', '', activeFolder.id))}
          onCreateNotebook={() => setFolderNotebookPrompt({ folderId: activeFolder.id })}
          onUploadPdf={() => {
            if (!folderId) return;
            const targetFolder = folderId;
            void import('../components/Canvas/pdfStore')
              .then(({ pickNativePdfFiles }) => pickNativePdfFiles(true))
              .then(nativeFiles => {
                if (nativeFiles === null) {
                  folderPdfInputRef.current?.click();
                  return;
                }
                if (nativeFiles.length > 0) setFolderPdfFiles({ files: nativeFiles, folderId: targetFolder });
              })
              .catch(err => setError(err instanceof Error ? err.message : 'PDF dosyası açılamadı.'));
          }}
          onEditFolder={() => openEditFolder(activeFolder)}
          onDeleteFolder={() => setDeleteFolderTarget(activeFolder)}
          onMoveItem={handleMoveItemToFolder}
          onManageLinks={graphEnabled ? note => setLinksModalNoteId(note.id) : undefined}
          onRenameItem={note => setRenameTarget({ id: note.id, title: note.title })}
          onTogglePinItem={handleTogglePinItem}
          onOpenItemSettings={handleOpenItemSettings}
          onTrashItem={note => protect(trash(note, true))}
        />
      )
      : view === 'profile' ? (
        <ProfileView
          notes={allNotes}
          tasks={ws.tasks}
          paymentPlans={ws.paymentPlans}
          paymentEntries={ws.paymentEntries}
          revisionTimestamps={revisionTimestamps}
          todayIso={currentTodayIso}
          onNavigate={next => protect(selectView(next))}
          onSelectNote={id => protect(select(id))}
        />
      )
      : view === 'notebooks' ? currentBook ? <NotebookReader key={currentBook.id} notebook={currentBook} records={ws.notes} hideBackButton onClose={() => protect(ws.drain().then(() => { setFocused(false); setBookId(null); }))} onUpdateNotebook={(id, changes) => { const book = ws.notes.find(n => n.id === id); if (book) protect(saveNote({ ...book, ...changes, updatedAt: Date.now() })); }} onUpdatePages={(id, patches) => protect(saveMany(updatePages(ws.notes, id, patches)))} onAppendElements={(id, pageNumber, elements) => { const existing = ws.notes.find(n => n.notebookId === id && n.notebookPageNumber === pageNumber); protect(saveMany(updatePages(ws.notes, id, [{ pageNumber, canvasElements: [...(existing?.canvasElements || []), ...elements] }]))); }} statusSlot={studyStatusSlot} /> : <NotebookLibrary notebooks={allNotes.filter(n => n.kind === 'notebook')} sourceNotes={regular} folders={ws.folders} defaultFolderId={folderId} defaultCoverColor={getActiveAccentHex(resolvedColorMode)} onCreate={(title, cover, paper, nextFolderId, layout?: NotebookSpreadKind, paperColor?: string) => protect(run(async () => { const isSingle = layout === 'single'; const book: Note = { ...makeNote('canvas', title, settings.defaultFont), kind: 'notebook', folderId: nextFolderId ?? null, notebookCoverColor: cover, notebookPaper: paper, ...(paperColor ? { notebookPaperColor: paperColor } : {}), notebookPageCount: 2, ...(layout ? { notebookVisiblePageCount: isSingle ? 1 : 2, notebookPageLayout: isSingle ? 'single' : 'double' } : {}) }; await ws.save(book); await ws.save(makePage(book, 1)); await ws.save(makePage(book, 2)); setBookId(book.id); }))} onOpen={setBookId} onUpdate={(id, changes) => { const book = ws.notes.find(n => n.id === id); if (book) protect(saveNote({ ...book, ...changes, updatedAt: Date.now() })); }} onManageLinks={graphEnabled ? note => setLinksModalNoteId(note.id) : undefined} onDelete={id => { const book = ws.notes.find(n => n.id === id); if (book) protect(trash(book, true)); }} />
      : view === 'pdfs' ? currentPdf ? <PdfStudyWorkspace key={currentPdf.id} note={currentPdf} saveHandleRef={pdfSaveHandleRef} onClose={() => protect(ws.drain().then(() => { setFocused(false); setActivePdfId(null); }))} onUpdateNote={applyNotePatch} topbarLeftSlot={pdfTopbarLeft} topbarRightSlot={pdfTopbarRight} statusSlot={studyStatusSlot} /> : <PdfLibrary pdfNotes={pdfNotes} folders={ws.folders} defaultFolderId={folderId} busy={busy} onUploadPdf={handleUploadPdf} onUploadPreparedPdf={handleUploadPreparedPdf} onOpenPdf={setActivePdfId} onUpdatePdf={applyNotePatch} onManageLinks={graphEnabled ? note => setLinksModalNoteId(note.id) : undefined} onRenamePdf={note => setRenameTarget({ id: note.id, title: note.title })} onDeletePdf={id => { const target = ws.notes.find(n => n.id === id); if (target) protect(trash(target, true)); }} />
      : view === 'kanban' ? (
        <TasksKanban
          notes={regular}
          tasks={ws.tasks}
          onCreateTask={input => protect(ws.createTask(input).then(created => {
            if (created) {
              undoManagerRef.current.push({
                label: 'görev ekleme',
                undo: () => ws.deleteTask(created.id),
                redo: () => ws.saveTask(created),
              });
            }
          }))}
          onUpdateTask={(id, patch) => protect((async () => {
            const prev = latestTasksRef.current.find(t => t.id === id);
            const updated = await ws.updateTask(id, patch);
            if (prev && updated) {
              undoManagerRef.current.push({
                label: 'görev güncelleme',
                undo: () => ws.saveTask({ ...prev, updatedAt: Date.now() }),
                redo: () => ws.saveTask({ ...updated, updatedAt: Date.now() }),
              });
            }
          })())}
          onDeleteTask={id => protect((async () => {
            const prev = latestTasksRef.current.find(t => t.id === id);
            await ws.deleteTask(id);
            if (prev) {
              undoManagerRef.current.push({
                label: 'görev silme',
                undo: () => ws.saveTask(prev),
                redo: () => ws.deleteTask(id),
              });
            }
          })())}
          onUpdateNote={note => protect(saveNote(note))}
          onSelectNote={id => protect(select(id))}
          onNotify={notifyToast}
          isSidebarOpen
          onToggleSidebar={() => setNavOpen(true)}
          theme="noir"
        />
      )
      : view === 'payments' ? (
        <PaymentsView
          plans={ws.paymentPlans}
          entries={ws.paymentEntries}
          todayIso={currentTodayIso}
          fxRates={fxRates}
          preferences={paymentPrefs}
          readLogoDataUrl={ws.readLogoAssetDataUrl}
          putLogoAsset={ws.putLogoAsset}
          onSavePlan={plan => ws.savePaymentPlan(plan)}
          onDeletePlan={async id => {
            const prevPlan = latestPaymentPlansRef.current.find(p => p.id === id);
            await ws.removePaymentPlanPermanently(id);
            if (prevPlan) {
              undoManagerRef.current.push({
                label: `ödeme planı silme (${prevPlan.name})`,
                undo: () => ws.savePaymentPlan(prevPlan),
                redo: () => ws.removePaymentPlanPermanently(id),
              });
            }
          }}
          onSaveEntry={entry => ws.savePaymentEntry(entry)}
          onDeleteEntry={async id => {
            const prevEntry = latestPaymentEntriesRef.current.find(e => e.id === id);
            await ws.removePaymentEntryPermanently(id);
            if (prevEntry) {
              undoManagerRef.current.push({
                label: 'ödeme kaydı silme',
                undo: () => ws.savePaymentEntry(prevEntry),
                redo: () => ws.removePaymentEntryPermanently(id),
              });
            }
          }}
          onQuickMarkPaid={handleQuickMarkPaid}
          onRollbackPlanPayment={handleRollbackPlanPayment}
          onRefreshFxRates={async () => { await handleRefreshFxRates(true); }}
          onExportPaymentsText={format => protect(handleExportPaymentsText(format))}
          openCreateSignal={openCreatePaymentSignal}
        />
      )
      : view === 'graph' ? (graphEnabled ? (
        <div className="flex flex-col h-full min-h-0">
          <div
            className="flex flex-wrap items-center justify-end gap-1.5 px-3 py-1.5 shrink-0"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <button
              type="button"
              className="personal-btn-secondary"
              style={{ fontSize: 12, minHeight: 28, padding: '0 9px', gap: 5 }}
              onClick={() => markdownFileInputRef.current?.click()}
            >
              <FileUp size={13} aria-hidden="true" />
              <span>MD / TXT aktar</span>
            </button>
            <button
              type="button"
              className="personal-btn-secondary"
              style={{ fontSize: 12, minHeight: 28, padding: '0 9px', gap: 5 }}
              onClick={() => markdownFolderInputRef.current?.click()}
            >
              <FolderOpen size={13} aria-hidden="true" />
              <span>Klasör aktar</span>
            </button>
            <button
              type="button"
              className="personal-btn-secondary"
              style={{ fontSize: 12, minHeight: 28, padding: '0 9px', gap: 5 }}
              onClick={openExportAllNotesDialog}
            >
              <Download size={13} aria-hidden="true" />
              <span>Tüm notları dışa aktar</span>
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <MindNetworkView
              notes={live}
              folders={ws.folders}
              activeNoteId={graphFocusId || activeId}
              theme="noir"
              themeMode={resolvedColorMode}
              personalTheme="monochrome"
              isSidebarOpen
              onToggleSidebar={() => setNavOpen(true)}
              onSelectNote={id => protect(select(id))}
              onCreateNoteWithTitle={title => protect(create('document', title))}
              onOpenCreateLink={sourceId => setLinkPairModal({ open: true, sourceId: sourceId || null })}
              onToggleLink={handleToggleCrossLink}
              onRenameNote={id => {
                const target = latestNotesRef.current.find(n => n.id === id);
                if (target) setRenameTarget({ id: target.id, title: target.title });
              }}
              onMoveNoteToFolder={handleMoveItemToFolder}
              onDeleteNote={id => {
                const target = latestNotesRef.current.find(n => n.id === id);
                if (target) protect(trash(target, true));
              }}
            />
          </div>
        </div>
      ) : <div className="personal-empty"><Network size={32} /><h2>Bağlantılar yakında.</h2><p>Bu özellik şimdilik geliştirme aşamasında. Notların, defterlerin ve PDF&apos;lerin arasındaki görsel bağlantılar sonraki bir sürümde açılacak.</p><button onClick={() => protect(selectView('home'))}><ArrowLeft size={16} />Başlangıca dön</button></div>)
      : view === 'trash' ? (() => {
        const trashedItems = allNotes.filter(n => n.isTrashed && n.kind !== 'notebook-page');
        const trashedIdSet = new Set(trashedItems.map(n => n.id));
        const validSelected = selectedTrashIds.filter(id => trashedIdSet.has(id));
        const allSelected = trashedItems.length > 0 && validSelected.length === trashedItems.length;
        const toggleSelectAll = () => setSelectedTrashIds(allSelected ? [] : trashedItems.map(n => n.id));
        const toggleSelectItem = (id: string) => setSelectedTrashIds(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id]);
        return (
          <div className="personal-trash">
            <h1>
              Çöp kutusu
              <span className="personal-heading-count">{trashedCount} öğe</span>
            </h1>
            <p>Silinen çalışmalar geri yüklenebilir.</p>
            {trashedItems.length > 0 ? (
              <>
                <div className="personal-trash-toolbar" role="region" aria-label="Çöp kutusu toplu işlemler">
                  <label className="personal-trash-select-all">
                    <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} aria-label="Tümünü seç" />
                    <span>{allSelected ? 'Seçimi kaldır' : 'Tümünü seç'}</span>
                  </label>
                  <div className="personal-trash-actions">
                    {validSelected.length > 0 && (
                      <>
                        <button type="button" onClick={() => protect(trashMany(validSelected, false))}>
                          Seçilenleri geri yükle ({validSelected.length})
                        </button>
                        <button type="button" className="personal-btn-danger" onClick={() => setPermanentIds(validSelected)}>
                          Seçilenleri kalıcı sil ({validSelected.length})
                        </button>
                      </>
                    )}
                    <button type="button" className="personal-btn-danger" onClick={() => setPermanentIds(trashedItems.map(n => n.id))}>
                      Hepsini sil ({trashedItems.length})
                    </button>
                  </div>
                </div>
                {trashedItems.map(n => {
                  const isSelected = validSelected.includes(n.id);
                  const glyphKind: IvoryGlyphKind = n.kind === 'notebook' ? 'notebook' : n.kind === 'pdf' ? 'pdf' : n.mode === 'canvas' ? 'canvas' : 'note';
                  const kindLabel = n.kind === 'notebook' ? 'Defter' : n.kind === 'pdf' ? 'PDF' : n.mode === 'canvas' ? 'Tuval' : 'Not';
                  return (
                    <article key={n.id} className={isSelected ? 'is-selected' : undefined}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectItem(n.id)}
                        aria-label={`${n.title || 'Başlıksız not'} seç`}
                      />
                      <span className="personal-trash-item-icon" aria-hidden="true">
                        <IvoryGlyph kind={glyphKind} size={18} accent />
                      </span>
                      <div className="personal-trash-item-body">
                        <strong>{n.title || 'Başlıksız not'}</strong>
                        <div className="personal-trash-item-meta">
                          <span className="personal-trash-kind-badge">
                            <IvoryGlyph kind={glyphKind} size={12} accent />
                            <span>{kindLabel}</span>
                          </span>
                          <time className="tabular-nums">{formatRelativeDate(n.updatedAt)}</time>
                        </div>
                      </div>
                      <div className="personal-trash-item-actions">
                        <button type="button" onClick={() => protect(trash(n, false))}>Geri yükle</button>
                        <button type="button" className="personal-btn-danger" onClick={() => setPermanentIds([n.id])}>Kalıcı sil</button>
                      </div>
                    </article>
                  );
                })}
              </>
            ) : (
              <EmptyState
                className="personal-trash-empty"
                icon={<IvoryEmptyIcon kind="trash" size={56} />}
                title="Çöp kutusu boş"
                description="Silinen çalışmalar burada toplanır ve istediğin zaman geri yüklenebilir."
              />
            )}
          </div>
        );
      })()
      : editorView && active ? <>
        {ws.states.get(active.id)?.conflicted ? <div className="personal-empty"><h2>Bu çalışmanın farklı sürümleri var.</h2><p>İçeriği değiştirmeden önce sürümleri karşılaştır.</p><button onClick={() => setConflictId(active.id)}>Sürümleri incele</button></div> : active.isLocked && !unlocked.has(active.id) ? <div className="personal-empty"><h2>Kilitli not</h2><div className="flex flex-wrap items-center justify-center gap-2"><button onClick={() => setLockOpen(true)}>Kilidi aç</button><button type="button" className="personal-btn-secondary" onClick={() => { const raw = ws.notes.find(n => n.id === active.id) || active; setExportDialogTarget({ note: raw }); }}>Şifreli / Dışa aktar</button></div></div> : <div className="personal-editor-body">
          <NoteEditor key={active.id} note={active} allNotes={live} folders={ws.folders} isSidebarOpen fullWidthEditor={settings.fullWidthEditor} hideCanvasHeaderChrome={isCanvasImmersive} onToggleSidebar={() => setNavOpen(true)} onCloseSidebar={() => setNavOpen(false)} onBack={() => protect(ws.drain().then(() => { setFocused(false); setActiveId(null); setMobileEditor(false); }))} onUpdateNote={async note => { try { await saveNote(note); } catch (e) { ws.setError((e as Error).message); } }} onUpdateCanvasAppearance={(id, appearance) => { const note = allNotes.find(n => n.id === id); if (note) protect(saveNote({ ...note, ...appearance })); }} onSelectNote={id => protect(select(id))} onOpenInspector={() => setInspector(!inspector)} onOpenGraph={graphEnabled ? () => openGraphWithFocus(active.id) : undefined} onDeleteNote={id => { const target = allNotes.find(n => n.id === id); if (target) protect(trash(target, true)); }} onToggleFocus={() => setFocused(prev => !prev)} isInspectorOpen={inspector} theme="noir" onCreateNoteWithTitle={title => protect(create('document', title))} onCreateTaskFromSelection={(title, sourceNoteId) => protect(ws.createTask({ title, status: 'todo', linkedNoteId: sourceNoteId }).then(created => { if (created) { undoManagerRef.current.push({ label: 'görev ekleme', undo: () => ws.deleteTask(created.id), redo: () => ws.saveTask(created) }); notifyToast('Görevlere eklendi'); } }))} onExtractSelectionToNote={(title, body, _sourceNoteId, targetFolderId) => protect((async () => { const extractedNote: Note = { ...makeNote('document', title, settings.defaultFont), content: body, folderId: targetFolderId ?? null }; await ws.save(extractedNote); undoManagerRef.current.push({ label: 'not çıkarma', undo: () => trash(extractedNote, true, { skipUndo: true }), redo: async () => { await ws.save({ ...extractedNote, isTrashed: false, updatedAt: Date.now() }); } }); notifyToast('Yeni not oluşturuldu ve bağlandı'); })())} />
          {inspector && <Suspense fallback={null}><NoteInspector isOpen note={active} isUnlocked={unlocked.has(active.id)} onClose={() => setInspector(false)} allNotes={live} onSelectNote={id => protect(select(id))} onUpdateNote={note => protect(saveNote(note))} onDeleteNote={() => protect(trash(active, true))} onOpenGraph={graphEnabled ? () => openGraphWithFocus(active.id) : undefined} onManageLinks={graphEnabled ? () => setLinksModalNoteId(active.id) : undefined} onRequestExportNote={n => { const orig = ws.notes.find(item => item.id === n.id) ?? n; setExportDialogTarget({ note: orig }); }} onOpenLockModal={() => { if (active.isLocked && unlocked.has(active.id)) { setUnlocked(map => { const next = new Map(map); next.delete(active.id); return next; }); } else { setLockOpen(true); } }} folders={ws.folders} onMoveNote={(id, nextFolderId) => { const n = allNotes.find(n => n.id === id); if (n) protect(saveNote({ ...n, folderId: nextFolderId || null })); }} onCreateFolder={async (name) => { const trimmed = name.trim(); if (!trimmed) return null; const id = crypto.randomUUID(); await ws.saveFolder({ id, name: trimmed, parentId: null }); return id; }} /></Suspense>}
        </div>}</> : <div className="personal-empty">{view === 'canvas' ? <PenTool size={32} /> : <FileText size={32} />}<h2>Bir çalışma seç.</h2><p>Listeden aç veya yeni bir sayfa oluştur.</p><button onClick={() => requestCreateWithFolder(view === 'canvas' ? 'canvas' : 'document')}><Plus size={16} />{view === 'canvas' ? 'Yeni tuval oluştur' : 'Yeni not oluştur'}</button></div>}
      </Suspense>
    </main>
    <div
      className={`personal-save-toast ${showSaveToast ? 'is-visible' : ''} ${saveToastState === 'error' ? 'is-error' : saveToastState === 'saving' ? 'is-saving' : saveToastState === 'saved' ? 'is-saved' : ''}`}
      role={saveToastState === 'error' ? 'alert' : 'status'}
      aria-live={saveToastState === 'error' ? 'assertive' : 'polite'}
      aria-hidden={!showSaveToast}
    >
      {saveToastState === 'saving' ? (
        <>
          <span className="personal-save-spinner" aria-hidden="true" />
          <span>{saveToastMessage || 'Kaydediliyor…'}</span>
        </>
      ) : saveToastState === 'error' ? (
        <>
          <span className="personal-device-dot is-error" aria-hidden="true" />
          <span>{saveToastMessage || 'Kayıt başarısız'}</span>
          <button type="button" onClick={() => protect(ws.retry())}>Kaydı yeniden dene</button>
        </>
      ) : (
        <>
          <span className="personal-device-dot" aria-hidden="true" />
          <span>{saveToastMessage || 'Cihaza kaydedildi'}</span>
        </>
      )}
    </div>
    {paymentUndo && (
      <div
        className="personal-save-toast is-visible is-success"
        role="status"
        aria-live="polite"
        data-testid="payment-undo-toast"
        style={showSaveToast ? { bottom: 'calc(max(16px, var(--safe-bottom)) + 48px)' } : undefined}
      >
        <span>&ldquo;{paymentUndo.planName}&rdquo; ödendi olarak işaretlendi.</span>
        <button
          type="button"
          className="personal-toast-action"
          onClick={handleUndoPayment}
        >
          Geri Al
        </button>
      </div>
    )}
    {( (ws.error && !(showSaveToast && saveToastState === 'error' && ws.error === saveToastMessage)) || toast) && (() => {
      const displayError = ws.error && !(showSaveToast && saveToastState === 'error' && ws.error === saveToastMessage) ? ws.error : '';
      const isErr = Boolean(displayError) || toast?.variant === 'error';
      const msg = displayError || toast?.message || '';
      return (
        <div
          className={`personal-save-toast is-visible is-app-toast ${isErr ? 'is-error' : toast?.variant === 'success' ? 'is-success' : 'is-info'}`}
          role={isErr ? 'alert' : 'status'}
          aria-live={isErr ? 'assertive' : 'polite'}
          style={(showSaveToast || paymentUndo) ? { bottom: `calc(max(16px, var(--safe-bottom)) + ${(showSaveToast ? 48 : 0) + (paymentUndo ? 48 : 0)}px)` } : undefined}
        >
          <span className={`personal-device-dot ${isErr ? 'is-error' : ''}`} aria-hidden="true" />
          <span className="personal-toast-text">{msg}</span>
          {!displayError && toast?.undo && (
            <button
              type="button"
              className="personal-toast-action"
              onClick={() => {
                const fn = toast.undo;
                dismissToast();
                fn?.();
              }}
            >
              Geri Al
            </button>
          )}
          <button
            type="button"
            className="personal-toast-close"
            aria-label="Bildirimi kapat"
            onClick={() => {
              if (displayError) ws.setError('');
              else dismissToast();
            }}
          >
            <X size={14} />
          </button>
        </div>
      );
    })()}
    {palette && <Suspense fallback={null}><CommandPalette isOpen={palette} onClose={() => setPalette(false)} notes={regular} onSelectNote={id => protect(select(id))} onCreateNote={() => protect(create())} onOpenKanban={() => protect(selectView('kanban'))} onOpenSettings={() => { setSettingsTab('window'); setSettingsOpen(true); }} onToggleSidebar={() => setNavOpen(!navOpen)} onOpenHome={() => protect(selectView('home'))} onCreateCanvas={() => protect(create('canvas'))} onOpenNotebooks={() => protect(selectView('notebooks'))} onOpenGraph={graphEnabled ? () => protect(selectView('graph')) : undefined} onOpenPayments={() => protect(selectView('payments'))} onCreatePayment={() => protect(selectView('payments').then(() => setOpenCreatePaymentSignal(n => n + 1)))} /></Suspense>}
    {lanSyncOpen && <Suspense fallback={null}><LanSyncModal isOpen={lanSyncOpen} onClose={() => setLanSyncOpen(false)} notes={ws.notes} paymentPlans={ws.paymentPlans} paymentEntries={ws.paymentEntries} readLogoAssetBase64={ws.readLogoAssetBase64} peers={lanPeers} trustedPeers={trustedLanPeers} incomingPairRequest={incomingPairRequest} pendingPairDeviceIds={pendingPairDeviceIds} deviceName={lanDeviceName} onRenameDevice={handleRenameLanDevice} localLanInfo={localLanInfo} onRescanPeers={handleRescanPeers} onConnectManualIp={handleConnectManualIp} onRequestPair={handleRequestPair} onRespondPair={handleRespondPair} onUnpairPeer={handleUnpairPeer} autoSync={lanAutoSync} onToggleAutoSync={toggleLanAutoSync} lastSyncNotice={lanSyncNotice} lastSyncError={lanSyncError} onSyncPeerNow={syncWithPeer} onApplyMergedNotes={async (merged) => { const deleted = getDeletedTimestamps(); const currentById = new Map(ws.notes.map(item => [item.id, item])); let savedCount = 0; for (const n of merged) { const existing = currentById.get(n.id); const deletedAt = deleted.get(n.id); if (!existing && deletedAt !== undefined && (n.updatedAt || 0) <= deletedAt) continue; if (existing && existing.updatedAt === n.updatedAt && JSON.stringify(existing) === JSON.stringify(n)) continue; await ws.save(n); savedCount++; } notifyToast(`${savedCount} not değişikliği başarıyla eşitlendi.`, undefined, 'success'); }} onApplyMergedWorkspace={async ({ notes: mergedNotes, paymentPlans: mergedPlans, paymentEntries: mergedEntries, logoAssets }) => { const deleted = getDeletedTimestamps(); for (const [assetPath, asset] of Object.entries(logoAssets)) { const verified = await verifyIncomingLogoAsset(assetPath, asset.data); if (verified) await ws.storeVerifiedLogoAsset(assetPath, verified); } const noteRes = mergeIncomingNotes(mergedNotes, latestNotesRef.current, deleted); const planRes = mergeIncomingPaymentPlans(mergedPlans, latestPaymentPlansRef.current, deleted); const entryRes = mergeIncomingPaymentEntries(mergedEntries, latestPaymentEntriesRef.current, deleted); for (const n of noteRes.changedNotes) await ws.save(n); for (const p of planRes.changedPlans) await ws.savePaymentPlan(p); for (const e of entryRes.changedEntries) await ws.savePaymentEntry(e); const totalNotes = noteRes.changedNotes.length; const totalPayments = planRes.changedPlans.length + entryRes.changedEntries.length; notifyToast(`${totalNotes} not ve ${totalPayments} ödeme değişikliği başarıyla eşitlendi.`, undefined, 'success'); }} /></Suspense>}
    {availableUpdate && !updateDialogDismissed && (() => {
      const androidMode = isAndroidRuntime();
      const noteItems = parseUpdateNoteItems(availableUpdate.notes, 4);
      const pct = updateProgress?.percent ?? null;
      const showBar = !androidMode && (updateInstalling || (updateProgress && (updateProgress.phase === 'downloading' || updateProgress.phase === 'verifying' || updateProgress.phase === 'ready' || updateProgress.phase === 'cached' || updateProgress.phase === 'installing' || updateProgress.phase === 'restarting')));
      const progressDetail = updateProgress?.totalBytes
        ? `${formatUpdateBytesMb(updateProgress.downloadedBytes)} / ${formatUpdateBytesMb(updateProgress.totalBytes)}`
        : updateProgress?.downloadedBytes
          ? `${formatUpdateBytesMb(updateProgress.downloadedBytes)} indirildi`
          : '';
      const handleDismiss = () => {
        if (updateInstalling) return;
        dismissUpdateVersion(availableUpdate.latestVersion);
        setUpdateDialogDismissed(true);
      };
      return (
        <aside className="personal-update-banner" role="region" aria-label="Yeni güncelleme bildirimi">
          <div className="personal-update-banner-row">
            <div className="personal-update-banner-main">
              <Download size={14} className="personal-update-banner-icon" aria-hidden="true" />
              <span className="personal-update-banner-title tabular-nums">
                Yeni sürüm hazır: <strong>v{availableUpdate.latestVersion}</strong>
              </span>
            </div>
            <div className="personal-update-banner-actions">
              {noteItems.length > 0 && (
                <button
                  type="button"
                  className="personal-update-banner-link"
                  aria-expanded={updateDetailsOpen}
                  onClick={() => setUpdateDetailsOpen(v => !v)}
                >
                  {updateDetailsOpen ? 'Gizle' : 'Detaylar'}
                </button>
              )}
              <button
                type="button"
                className="personal-update-banner-cta"
                disabled={updateInstalling || (!availableUpdate.downloadUrl && !availableUpdate.releaseUrl)}
                onClick={() => void handleDirectUpdateInstall()}
              >
                {updateInstalling
                  ? updateProgress?.phase === 'restarting'
                    ? 'Açılıyor…'
                    : updateProgress?.phase === 'installing'
                      ? 'Kuruluyor…'
                      : pct !== null
                        ? `%${pct}`
                        : 'Açılıyor…'
                  : androidMode
                    ? 'İndir'
                    : updateNeedsInstallOnly
                      ? 'Kur'
                      : 'Güncelle'}
              </button>
              <button
                type="button"
                className="personal-update-banner-close"
                aria-label="Güncelleme bildirimini kapat"
                disabled={updateInstalling}
                onClick={handleDismiss}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {updateDetailsOpen && noteItems.length > 0 && (
            <ul className="personal-update-banner-notes">
              {noteItems.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
              {availableUpdate.releaseUrl && (
                <li className="is-link-row">
                  <button
                    type="button"
                    className="personal-update-banner-link"
                    onClick={() => void openReleaseUrl(availableUpdate.releaseUrl)}
                  >
                    GitHub sürüm sayfasını aç
                  </button>
                </li>
              )}
            </ul>
          )}

          {showBar && (
            <div className="personal-update-banner-progress" role="status" aria-live="polite">
              <div className="personal-update-progress-track">
                <div
                  className={`personal-update-progress-fill${pct === null ? ' is-indeterminate' : ''}`}
                  style={pct !== null ? { width: `${pct}%` } : undefined}
                />
              </div>
              <span className="personal-update-banner-status tabular-nums">
                {updateProgress?.message || updateInstallMsg}
                {pct !== null ? ` · %${pct}` : ''}
                {progressDetail ? ` (${progressDetail})` : ''}
              </span>
            </div>
          )}

          {!updateInstalling && updateInstallMsg && (
            <p className={`personal-update-banner-msg is-${updateInstallTone}`} role={updateInstallTone === 'error' ? 'alert' : 'status'}>
              {updateInstallMsg}
            </p>
          )}
        </aside>
      );
    })()}
    {settingsOpen && (
      <SettingsModal
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
        isDesktopWindow={isDesktopWindow}
        workspaceName={ws.engine.manifest.name}
        isInternalVault={isInternalVault}
        folderName={ws.engine.folderName || null}
        hasExternalFolder={hasExternalFolder}
        busy={busy}
        windowPrefs={windowPrefs}
        onUpdateWindowPrefs={updateWindowPrefs}
        autoSaveMinutes={autoSaveMinutes}
        onUpdateAutoSaveMinutes={updateAutoSaveMinutes}
        settings={settings}
        onUpdateSettings={updateSettings}
        lanAutoSync={lanAutoSync}
        onToggleLanAutoSync={toggleLanAutoSync}
        onOpenLanSync={() => { setSettingsOpen(false); setLanSyncOpen(true); }}
        onAttachFolder={() => protect(run(attachFolder))}
        onOpenFolder={() => protect(run(openFolder))}
        onDetachFolder={() => protect(run(() => ws.detachDirectory()))}
        onBackupDownload={() => protect(run(async () => {
          await ws.drain();
          await downloadBackup(await createBackup(ws.engine!));
          const ts = Date.now();
          writeLastBackupAt(ts);
          setLastBackupAt(ts);
          notifyToast('Tam çalışma alanı yedeği indirildi.', undefined, 'success');
        }))}
        onRestoreBackup={() => restoreInput.current?.click()}
        onImportLegacy={() => importInput.current?.click()}
        onOptimizeNotes={() => protect(run(async () => {
          await ws.drain();
          const res = await optimizeWorkspaceNotes(allNotes, async note => { await ws.save(note); });
          const totalCleaned = res.pdfPreviewsRemoved + res.emptyStrokesRemoved + res.historyTrimmed;
          if (totalCleaned === 0) {
            setOptimizeSummary('Çalışma alanın zaten tertemiz — temizlenecek gereksiz önbellek veya boş veri bulunamadı.');
          } else {
            setOptimizeSummary(
              `Optimize edildi: ${res.pdfPreviewsRemoved} PDF önizlemesi, ${res.emptyStrokesRemoved} boş çizim, ${res.historyTrimmed} eski sürüm temizlendi (${res.notesOptimized} not, ${formatBytesCompact(res.bytesSaved)} kazanıldı).`,
            );
          }
        }))}
        optimizeSummary={optimizeSummary}
        paymentPrefs={paymentPrefs}
        onUpdatePaymentPrefs={updatePaymentPrefs}
        onRequestEnablePaymentNotifications={() => {
          if (!isNative()) {
            updatePaymentPrefs({ ...paymentPrefs, notificationsEnabled: true });
            return;
          }
          protect(requestPaymentNotificationPermission().then(granted => {
            if (granted) {
              updatePaymentPrefs({ ...paymentPrefs, notificationsEnabled: true });
              notifyToast('Ödeme bildirimleri etkinleştirildi.', undefined, 'success');
            } else {
              updatePaymentPrefs({ ...paymentPrefs, notificationsEnabled: false });
              setError('Bildirim izni verilmedi.');
            }
          }));
        }}
        onSendTestNotification={() => protect(sendTestPaymentNotification().then(() => notifyToast('Test bildirimi gönderildi.', undefined, 'success')))}
        fxRates={fxRates}
        fxRefreshing={fxRefreshing}
        onRefreshFxRates={() => protect(handleRefreshFxRates(true).then(() => notifyToast('Döviz kurları güncellendi.', undefined, 'success')))}
        manualFxDraft={manualFxDraft}
        onChangeManualFxDraft={setManualFxDraft}
        onSaveManualFxRates={handleSaveManualFxRates}
        onExportPaymentsText={format => protect(handleExportPaymentsText(format))}
        storageSummary={storageSummary}
      />
    )}
    {graphEnabled && linksModalNote && (
      <LinksDialog
        source={linksModalNote}
        items={live}
        onToggleLink={handleToggleCrossLink}
        onOpenItem={id => protect(select(id))}
        onClose={() => setLinksModalNoteId(null)}
      />
    )}
    {graphEnabled && linkPairModal.open && (
      <CreateLinkPairDialog
        items={live}
        initialSourceId={linkPairModal.sourceId}
        onLinkPair={handleToggleCrossLink}
        onClose={() => setLinkPairModal({ open: false, sourceId: null })}
      />
    )}
    {folderModal && (
      <PersonalDialog
        title={folderModal.mode === 'edit' ? 'Klasörü düzenle' : 'Yeni klasör'}
        size="sm"
        onClose={() => setFolderModal(null)}
        footer={(
          <>
            <button type="button" className="personal-btn-secondary" onClick={() => setFolderModal(null)}>
              Vazgeç
            </button>
            <button
              type="submit"
              form="personal-folder-modal-form"
              className="personal-btn-primary"
              disabled={busy || !folderDraftName.trim()}
            >
              {folderModal.mode === 'edit' ? 'Kaydet' : 'Oluştur'}
            </button>
          </>
        )}
      >
        <form
          id="personal-folder-modal-form"
          className="personal-folder-form"
          onSubmit={e => {
            e.preventDefault();
            const trimmed = folderDraftName.trim();
            if (!trimmed) return;
            protect(run(async () => {
              if (folderModal.mode === 'edit' && folderModal.folder) {
                await ws.saveFolder({
                  ...folderModal.folder,
                  name: trimmed,
                  color: folderDraftColor || undefined,
                });
              } else {
                const created: Folder = {
                  id: crypto.randomUUID(),
                  name: trimmed,
                  parentId: null,
                  color: folderDraftColor || undefined,
                };
                await ws.saveFolder(created);
                if (createPrompt) {
                  setCreatePrompt(prev => prev ? { ...prev, folderId: created.id } : null);
                }
              }
              setFolderModal(null);
              setFolderDraftName('');
              setFolderDraftColor('');
            }));
          }}
        >
          <div
            className="personal-folder-preview"
            aria-live="polite"
            style={{
              ...(folderDraftColor ? { ['--folder-accent' as string]: folderDraftColor } : {}),
              borderRadius: 'var(--radius-md)',
              background: 'color-mix(in srgb, var(--folder-accent, var(--accent-primary)) 8%, var(--bg-elevated))',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 34,
                height: 34,
                borderRadius: 'var(--radius-md)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                background: 'color-mix(in srgb, var(--folder-accent, var(--accent-primary)) 18%, transparent)',
                color: 'var(--folder-accent, var(--accent-primary))',
              }}
            >
              <FolderOpen size={18} strokeWidth={1.8} />
            </span>
            <span>{folderDraftName.trim() || 'Klasör adı'}</span>
          </div>
          <label>
            Ad
            <input
              autoFocus
              value={folderDraftName}
              onChange={e => setFolderDraftName(e.target.value)}
              maxLength={100}
              placeholder="Örn: Üniversite, Projeler, Okumalar"
              required
            />
          </label>
          <div className="personal-folder-colors">
            <span className="personal-folder-colors-label">Klasör rengi</span>
            <div
              className="personal-folder-swatches"
              role="group"
              aria-label="Klasör rengi seç"
              style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', justifyItems: 'center', gap: 10 }}
            >
              {FOLDER_COLORS.map(option => {
                const selected = folderDraftColor === option.value;
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`personal-folder-swatch ${selected ? 'is-selected' : ''} ${!option.value ? 'is-neutral' : ''}`}
                    style={{
                      ...(option.value ? { backgroundColor: option.value } : {}),
                      width: 34,
                      height: 34,
                      borderRadius: 'var(--radius-pill)',
                    }}
                    aria-label={option.label}
                    aria-pressed={selected}
                    title={option.label}
                    onClick={() => setFolderDraftColor(option.value)}
                  >
                    {selected && <Check size={13} />}
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </PersonalDialog>
    )}
    {deleteFolderTarget && (
      <PersonalDialog
        title="Klasörü sil"
        size="sm"
        onClose={() => setDeleteFolderTarget(null)}
        footer={(
          <>
            <button type="button" className="personal-btn-secondary" onClick={() => setDeleteFolderTarget(null)}>
              Vazgeç
            </button>
            <button
              type="button"
              className="personal-btn-danger"
              disabled={busy}
              onClick={() => protect(run(async () => {
                const removingId = deleteFolderTarget.id;
                await ws.removeFolderPermanently(removingId);
                if (folderId === removingId) {
                  setFolderId(null);
                  if (view === 'folder') setView('home');
                }
                setDeleteFolderTarget(null);
              }))}
            >
              Klasörü sil
            </button>
          </>
        )}
      >
        <p>
          “{deleteFolderTarget.name}” klasörü silinecek. İçindeki not, tuval, defter ve PDF&apos;ler silinmez;
          hepsi güvenle <strong>Klasörsüz</strong> olarak korunur.
        </p>
      </PersonalDialog>
    )}
    {createPrompt && (
      <PersonalDialog
        title={createPrompt.mode === 'canvas' ? 'Yeni tuval' : 'Yeni not'}
        subtitle={
          createPrompt.mode === 'canvas'
            ? 'Adını yaz ve zemin desenini seç.'
            : 'Başlık ve kaydedilecek klasörü belirle.'
        }
        size="md"
        onClose={() => setCreatePrompt(null)}
        footer={(
          <>
            <button type="button" className="personal-btn-secondary" onClick={() => setCreatePrompt(null)}>
              Vazgeç
            </button>
            <button type="submit" form="personal-create-prompt-form" className="personal-btn-primary">
              {createPrompt.mode === 'canvas' ? 'Tuval oluştur' : 'Not oluştur'}
            </button>
          </>
        )}
      >
        <form
          id="personal-create-prompt-form"
          className="personal-folder-form"
          onSubmit={e => {
            e.preventDefault();
            const pending = createPrompt;
            setCreatePrompt(null);
            protect(create(pending.mode, pending.title.trim(), '', pending.folderId, pending.canvasPaper));
          }}
        >
          <FormField label={createPrompt.mode === 'canvas' ? 'Ad' : 'Başlık (isteğe bağlı)'} htmlFor="personal-create-prompt-title">
            <input
              id="personal-create-prompt-title"
              autoFocus={
                typeof window !== 'undefined' && typeof window.matchMedia === 'function'
                  ? !window.matchMedia('(max-width: 767px)').matches && !window.matchMedia('(pointer: coarse)').matches
                  : false
              }
              value={createPrompt.title}
              onChange={e => setCreatePrompt(prev => prev ? { ...prev, title: e.target.value } : null)}
              maxLength={140}
              placeholder={createPrompt.mode === 'canvas' ? 'Başlıksız tuval' : 'Başlıksız not'}
            />
          </FormField>

          {createPrompt.mode === 'canvas' && (
            <FormField label="Zemin">
              <div
                role="radiogroup"
                aria-label="Tuval zemin deseni"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}
              >
                {([
                  { value: 'blank', label: 'Boş' },
                  { value: 'dots', label: 'Noktalı' },
                  { value: 'grid', label: 'Kareli' },
                  { value: 'ruled', label: 'Çizgili' },
                ] as const).map(opt => {
                  const selected = (createPrompt.canvasPaper ?? 'dots') === opt.value;
                  const patternId = `ivory-canvas-paper-preview-${opt.value}`;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setCreatePrompt(prev => prev ? { ...prev, canvasPaper: opt.value } : null)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 6,
                        padding: 8,
                        borderRadius: 'var(--radius-md)',
                        border: selected ? '1px solid var(--accent-primary)' : '1px solid var(--border-subtle)',
                        background: selected ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                        color: selected ? 'var(--text-strong)' : 'var(--text-secondary)',
                        fontSize: 12,
                        fontWeight: selected ? 600 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      <svg
                        viewBox="0 0 64 44"
                        width="100%"
                        height="44"
                        aria-hidden="true"
                        style={{
                          display: 'block',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-main)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <defs>
                          {opt.value === 'dots' && (
                            <pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse">
                              <circle cx="5" cy="5" r="1.1" fill="var(--text-muted)" opacity="0.65" />
                            </pattern>
                          )}
                          {opt.value === 'grid' && (
                            <pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse">
                              <path d="M 10 0 L 0 0 0 10" fill="none" stroke="var(--border-strong)" strokeWidth="0.8" />
                            </pattern>
                          )}
                          {opt.value === 'ruled' && (
                            <pattern id={patternId} width="16" height="10" patternUnits="userSpaceOnUse">
                              <line x1="0" y1="9" x2="16" y2="9" stroke="var(--border-strong)" strokeWidth="0.85" />
                            </pattern>
                          )}
                        </defs>
                        {opt.value !== 'blank' && (
                          <rect width="64" height="44" fill={`url(#${patternId})`} />
                        )}
                      </svg>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </FormField>
          )}

          {createPrompt.mode === 'canvas' ? (
            ws.folders.length > 0 && (
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
                <button
                  type="button"
                  aria-expanded={Boolean(createPrompt.folderOpen)}
                  onClick={() => setCreatePrompt(prev => prev ? { ...prev, folderOpen: !prev.folderOpen } : null)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    minHeight: 38,
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    fontSize: 12.5,
                    cursor: 'pointer',
                  }}
                >
                  <span>
                    <strong style={{ fontWeight: 600 }}>Klasör</strong>
                    <span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>
                      {ws.folders.find(f => f.id === createPrompt.folderId)?.name ?? 'Klasörsüz'}
                    </span>
                  </span>
                  <ChevronRight
                    size={15}
                    aria-hidden="true"
                    style={{
                      color: 'var(--text-muted)',
                      transform: createPrompt.folderOpen ? 'rotate(90deg)' : 'rotate(0deg)',
                      transition: 'transform 150ms ease',
                    }}
                  />
                </button>
                {createPrompt.folderOpen && (
                  <div style={{ marginTop: 8 }}>
                    <PersonalSelect
                      value={createPrompt.folderId ?? ''}
                      ariaLabel="Kaydedilecek klasör"
                      onChange={nextVal => setCreatePrompt(prev => prev ? { ...prev, folderId: nextVal || null } : null)}
                      options={[
                        { value: '', label: 'Klasörsüz' },
                        ...ws.folders.map(f => ({ value: f.id, label: f.name })),
                      ]}
                    />
                  </div>
                )}
              </div>
            )
          ) : (
            <FormField label="Klasör" htmlFor="personal-create-prompt-folder">
              <PersonalSelect
                value={createPrompt.folderId ?? ''}
                ariaLabel="Kaydedilecek klasör"
                onChange={nextVal => setCreatePrompt(prev => prev ? { ...prev, folderId: nextVal || null } : null)}
                options={[
                  { value: '', label: 'Klasörsüz' },
                  ...ws.folders.map(f => ({ value: f.id, label: f.name })),
                ]}
              />
            </FormField>
          )}
        </form>
      </PersonalDialog>
    )}
    {renameTarget && (
      <PersonalDialog
        title="Yeniden adlandır"
        size="sm"
        onClose={() => setRenameTarget(null)}
        footer={(
          <>
            <button type="button" className="personal-btn-secondary" onClick={() => setRenameTarget(null)}>
              Vazgeç
            </button>
            <button
              type="submit"
              form="personal-rename-form"
              className="personal-btn-primary"
              disabled={!renameTarget.title.trim()}
            >
              Kaydet
            </button>
          </>
        )}
      >
        <form
          id="personal-rename-form"
          className="personal-folder-form"
          onSubmit={e => {
            e.preventDefault();
            const trimmed = renameTarget.title.trim();
            if (!trimmed) return;
            const targetId = renameTarget.id;
            const prevTitle = latestNotesRef.current.find(n => n.id === targetId)?.title ?? '';
            applyNotePatch(targetId, { title: trimmed });
            if (prevTitle !== trimmed) {
              undoManagerRef.current.push({
                label: 'yeniden adlandırma',
                undo: () => applyNotePatch(targetId, { title: prevTitle }),
                redo: () => applyNotePatch(targetId, { title: trimmed }),
              });
            }
            setRenameTarget(null);
          }}
        >
          <label>
            Yeni başlık
            <input
              autoFocus
              value={renameTarget.title}
              onChange={e => setRenameTarget(prev => prev ? { ...prev, title: e.target.value } : null)}
              maxLength={140}
              required
            />
          </label>
        </form>
      </PersonalDialog>
    )}
    {folderNotebookPrompt && (
      <CreateNotebookDialog
        folders={ws.folders}
        lockedFolderId={folderNotebookPrompt.folderId}
        defaultCoverColor={getActiveAccentHex(resolvedColorMode)}
        onClose={() => setFolderNotebookPrompt(null)}
        onSubmit={({ title, cover, paper, paperColor, layout, folderId: targetFolderId }) => {
          setFolderNotebookPrompt(null);
          const isSingle = layout === 'single';
          protect(run(async () => {
            const book: Note = {
              ...makeNote('canvas', title.trim(), settings.defaultFont),
              kind: 'notebook',
              folderId: targetFolderId,
              notebookCoverColor: cover,
              notebookPaper: paper,
              ...(paperColor ? { notebookPaperColor: paperColor } : {}),
              notebookPageCount: 2,
              notebookVisiblePageCount: isSingle ? 1 : 2,
              notebookPageLayout: isSingle ? 'single' : 'double',
            };
            await ws.save(book);
            await ws.save(makePage(book, 1));
            await ws.save(makePage(book, 2));
            setBookId(book.id);
            setView('notebooks');
          }));
        }}
      />
    )}
    {folderPdfFiles && (
      <AddPdfDialog
        initialFiles={folderPdfFiles.files}
        folders={ws.folders}
        defaultFolderId={folderPdfFiles.folderId}
        lockedFolderId={folderPdfFiles.folderId}
        busy={busy}
        onPickNativeFiles={() =>
          import('../components/Canvas/pdfStore').then(({ pickNativePdfFiles }) => pickNativePdfFiles(true))
        }
        onClose={() => setFolderPdfFiles(null)}
        onSubmit={({ files, title, mode, folderId: targetFolderId }) => {
          setFolderPdfFiles(null);
          protect(run(async () => {
            const customTitle = files.length === 1 ? title : undefined;
            for (const item of files) {
              if (item instanceof File) await handleUploadPdf(item, mode, targetFolderId, customTitle);
              else await handleUploadPreparedPdf(item, mode, targetFolderId, customTitle);
            }
          }));
        }}
      />
    )}
    {conflict && <PersonalDialog title="Sürüm çakışması" subtitle="Bir sürüm seçtiğinde bütün sürümler geçmişte korunur." size="lg" onClose={() => setConflictId(null)}><div className="personal-versions">{conflict.heads.map(r => <article key={r.revisionId}><strong>{r.deleted ? 'Kalıcı silme' : describeConflictTitle(r.payload)}</strong><small>{new Date(r.timestamp).toLocaleString('tr-TR')} / {r.deviceId.slice(0, 8)}</small><pre>{r.deleted ? 'Bu sürümde kayıt kalıcı olarak silindi.' : describeConflictPreview(r.payload)}</pre><div className="personal-versions-actions"><button className="personal-btn-primary" onClick={() => protect(run(async () => { await ws.resolve(conflictId!, r, conflict.heads.map(head => head.revisionId)); setConflictId(null); }))}>Bu sürümü kullan</button>{!r.deleted && r.payload.kind === 'note' && conflict.heads.length > 1 && <button onClick={() => protect(run(async () => { const others = conflict.heads.filter(h => h.revisionId !== r.revisionId && !h.deleted && h.payload.kind === 'note'); for (const other of others) { if (other.payload.kind === 'note') { const copy: Note = { ...other.payload.value, id: crypto.randomUUID(), title: `${other.payload.value.title || 'Başlıksız not'} (Kopya - ${other.deviceId.slice(0, 6)})`, updatedAt: Date.now() }; await ws.save(copy); } } await ws.resolve(conflictId!, r, conflict.heads.map(head => head.revisionId)); setConflictId(null); }))}>İki kopyayı da koru</button>}</div></article>)}</div></PersonalDialog>}
    {permanentIds && permanentIds.length > 0 && (
      <PersonalDialog
        title={permanentIds.length > 1 ? 'Toplu kalıcı silme' : 'Kalıcı silme'}
        size="sm"
        onClose={() => setPermanentIds(null)}
        footer={(
          <>
            <button type="button" className="personal-btn-secondary" onClick={() => setPermanentIds(null)}>
              Vazgeç
            </button>
            <button
              type="button"
              className="personal-btn-danger"
              onClick={() => protect(run(async () => {
                await ws.removeManyPermanently(permanentIds);
                setSelectedTrashIds(current => current.filter(id => !permanentIds.includes(id)));
                setPermanentIds(null);
              }))}
            >
              {permanentIds.length > 1 ? `${permanentIds.length} çalışmayı kalıcı sil` : 'Kalıcı sil'}
            </button>
          </>
        )}
      >
        <p>
          {permanentIds.length > 1
            ? `${permanentIds.length} çalışma listeden kalıcı olarak kaldırılacak. Eşitlemede tekrar görünmemesi için silme kayıtları ve eski sürümler korunur.`
            : 'Çalışma listeden kaldırılacak. Eşitlemede tekrar görünmemesi için silme kaydı ve eski sürümler korunur.'}
        </p>
      </PersonalDialog>
    )}
    {active && lockOpen && <Suspense fallback={null}><LockModal immutableHistory key={active.id} isOpen={lockOpen} onClose={() => setLockOpen(false)} isCurrentlyLocked={active.isLocked} noteContent={active.content} expectedHash={active.passwordHash} onSuccessLock={(_, password) => protect(run(async () => { await flushEditor(); await ws.save(await lockNote(active, password)); setUnlocked(map => { const next = new Map(map); next.delete(active.id); return next; }); }))} onSuccessUnlock={(_, password) => protect(run(async () => { if (active.passwordHash && await hashPassword(password) !== active.passwordHash) throw new Error('Hatalı parola.'); const data = await unlockNote(active, password); setUnlocked(map => new Map(map).set(active.id, { password, revisionId: ws.states.get(active.id)?.heads[0]?.revisionId || '', note: { ...active, content: data.decryptedContent, history: data.decryptedHistory, canvasElements: data.decryptedCanvas } })); }))} /></Suspense>}
    {exportDialogTarget && (
      <Suspense fallback={null}>
        <ExportNoteDialog
          isOpen
          onClose={() => setExportDialogTarget(null)}
          note={exportDialogTarget.note}
          notes={exportDialogTarget.notes}
          onExported={({ count, skipped }) => {
            const skippedPart = skipped > 0 ? ` (${skipped} kilitli atlandı)` : '';
            notifyToast(`${count} not dışa aktarıldı${skippedPart}.`, undefined, 'success');
          }}
        />
      </Suspense>
    )}
    {inputFiles}
  </div>;
}
