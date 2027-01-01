import { useCallback, useEffect, useRef, useState } from 'react';
import type { Folder, Note } from '../types/note';
import { LOGO_ASSET_PATH_RE, type PaymentEntry, type PaymentPlan } from '../types/payment';
import type { CreateTaskInput, TaskRecord } from '../utils/tasks';
import { WorkspaceEngine } from './workspace/engine';
import {
  clearPersistedAndroidDirectory,
  hasAndroidBridge,
  InternalVaultDirectory,
  isAndroidNative,
  listInternalVaultWorkspaces,
  restorePersistedAndroidDirectory,
} from './workspace/directory';
import { readPreference } from './workspace/local';
import { hydrateNote, packNote, toBase64, type PortableNote } from './workspace/transfer';
import { decode, readManifest, sha256, type Manifest, type RecordState, type Revision } from './workspace/model';

const AUTO_SAVE_COALESCE_WINDOW_MS = 45_000;
const DEFAULT_AUTO_SAVE_MINUTES = 5;

function clampAutoSaveMinutes(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_AUTO_SAVE_MINUTES;
  return Math.min(15, Math.max(2, Math.round(num)));
}

export async function flushEditor() {
  const waits: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent('ivory:before-sync-pull', { detail: { waitUntil: (p: Promise<unknown>) => waits.push(p) } }));
  await Promise.all(waits);
}

export function useWorkspace() {
  const [engine, setEngine] = useState<WorkspaceEngine | null>(null);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [paymentPlans, setPaymentPlans] = useState<PaymentPlan[]>([]);
  const [paymentEntries, setPaymentEntries] = useState<PaymentEntry[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [states, setStates] = useState(new Map<string, RecordState>());
  const [status, setStatus] = useState('Cihaza kaydedildi');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [autoSaveMinutes, setAutoSaveMinutes] = useState(DEFAULT_AUTO_SAVE_MINUTES);
  const [isInternalVault, setIsInternalVault] = useState(false);
  const [hasFailedDraft, setHasFailedDraft] = useState(false);
  const bgSyncBackoff = useRef({ lastError: '', failures: 0, nextRetryAt: 0 });
  const failed = useRef(new Map<string, { note: Note; prepare?: (note: Note) => Promise<Note> }>());
  const bases = useRef(new Map<string, string[]>());
  const hydratedNotes = useRef(new Map<string, Note>());
  const logoUrlCache = useRef(new Map<string, string>());
  const tasksRef = useRef<TaskRecord[]>([]);
  useEffect(() => {
    tasksRef.current = tasks;
  }, [tasks]);
  const queuedSaves = useRef(new Map<string, { note: Note; prepare?: (note: Note) => Promise<Note>; promise?: Promise<Revision | undefined> }>());
  const operation = useRef<Promise<unknown>>(Promise.resolve());
  const count = useRef(0);
  const scanEpochRef = useRef(0);
  const refreshSeqRef = useRef(0);
  const initialScanRef = useRef<{
    epoch: number;
    cancelTimer: () => void;
    start: () => Promise<boolean>;
    promise: Promise<boolean> | null;
    settled: boolean;
  } | null>(null);

  const cancelInitialScan = useCallback(() => {
    scanEpochRef.current += 1;
    initialScanRef.current?.cancelTimer();
    initialScanRef.current = null;
  }, []);

  useEffect(() => () => {
    cancelInitialScan();
  }, [cancelInitialScan]);

  const ensureInitialScanSettled = useCallback(async (): Promise<boolean> => {
    const scan = initialScanRef.current;
    if (!scan || scan.settled || scan.epoch !== scanEpochRef.current) return false;
    scan.cancelTimer();
    return scan.start();
  }, []);

  const refresh = useCallback(async (current: WorkspaceEngine, options?: { fastBoot?: boolean }) => {
    const snapshot = await current.snapshot();
    const nextNotes: Note[] = [], nextFolders: Folder[] = [];
    const nextPaymentPlans: PaymentPlan[] = [], nextPaymentEntries: PaymentEntry[] = [];
    const nextTasks: TaskRecord[] = [];
    const activeRevisionKeys = new Set<string>();
    for (const [id, state] of snapshot) {
      const previous = bases.current.get(id);
      const head = (state.conflicted && state.heads.find(h => previous?.includes(h.revisionId))) || state.heads[0];
      if (!head) continue;
      if (head.deleted) {
        bases.current.delete(id);
        continue;
      }
      if (!state.conflicted) bases.current.set(id, [head.revisionId]);
      if (head.payload.kind === 'note') {
        const cacheKey = `${current.manifest.workspaceId}:${head.revisionId}`;
        activeRevisionKeys.add(cacheKey);
        let hydrated = hydratedNotes.current.get(cacheKey);
        if (!hydrated) {
          const rawNote = head.payload.value as PortableNote;
          if (!rawNote.workspaceAssets || Object.keys(rawNote.workspaceAssets).length === 0) {
            hydrated = rawNote;
          } else {
            hydrated = (await hydrateNote(current, rawNote)).note;
          }
          hydratedNotes.current.set(cacheKey, hydrated);
        }
        nextNotes.push(hydrated);
      } else if (head.payload.kind === 'folder') {
        nextFolders.push(head.payload.value);
      } else if (head.payload.kind === 'payment-plan') {
        nextPaymentPlans.push(head.payload.value);
      } else if (head.payload.kind === 'payment-entry') {
        nextPaymentEntries.push(head.payload.value);
      } else if (head.payload.kind === 'task') {
        if (!head.payload.value.deleted) nextTasks.push(head.payload.value);
      }
    }
    for (const key of hydratedNotes.current.keys()) {
      if (key.startsWith(`${current.manifest.workspaceId}:`) && !activeRevisionKeys.has(key)) {
        hydratedNotes.current.delete(key);
      }
    }
    refreshSeqRef.current += 1;
    setStates(new Map(snapshot)); setNotes(nextNotes); setFolders(nextFolders); setPaymentPlans(nextPaymentPlans); setPaymentEntries(nextPaymentEntries); setTasks(nextTasks);
    if (options?.fastBoot) {
      const cachedPending = await current.cachedPendingCount();
      setPending(cachedPending ?? 0);
      setIsInternalVault(isAndroidNative() && !restorePersistedAndroidDirectory());
    } else {
      setPending(current.folderName ? await current.pendingCount() : 0);
      setIsInternalVault(current.attachedDirectory instanceof InternalVaultDirectory);
    }
  }, []);

  const runDeferredAndroidAttachAndScan = useCallback(async (opened: WorkspaceEngine, epoch: number): Promise<boolean> => {
    const isCurrent = () => scanEpochRef.current === epoch;
    if (!isCurrent()) return false;
    let changed = false;
    let warnings: string[] = [];
    let attached = false;
    const persistedDir = restorePersistedAndroidDirectory();
    if (persistedDir) {
      try {
        await opened.attach(persistedDir);
        if (!isCurrent()) return false;
        const versionBeforeScan = opened.local.version();
        warnings = await opened.scan();
        changed = opened.local.version() !== versionBeforeScan;
        attached = true;
      } catch {
        // Revoked or unreadable SAF folder: clear preference and fall back cleanly.
        clearPersistedAndroidDirectory();
        await opened.detach().catch(() => undefined);
      }
    }
    if (!attached && isAndroidNative()) {
      try {
        await opened.attach(new InternalVaultDirectory(opened.manifest.workspaceId));
        if (!isCurrent()) return false;
        const versionBeforeScan = opened.local.version();
        warnings = await opened.scan();
        changed = opened.local.version() !== versionBeforeScan;
        if (changed && isCurrent()) {
          await refresh(opened);
        }
        if (!isCurrent()) return changed;
        await opened.publish().catch(() => undefined);
        if (!isCurrent()) return changed;
        setPending(opened.folderName ? await opened.pendingCount() : 0);
        setIsInternalVault(opened.attachedDirectory instanceof InternalVaultDirectory);
        if (warnings.length) {
          setError(`${warnings.length} bozuk veya eksik sürüm dosyası bekletiliyor; geçerli kayıtlar korundu.`);
        }
        return changed;
      } catch {
        // Keep local IndexedDB workspace active without error banners.
        return changed;
      }
    }
    if (!isCurrent()) return changed;
    if (changed) {
      await refresh(opened);
    }
    if (!isCurrent()) return changed;
    setPending(opened.folderName ? await opened.pendingCount() : 0);
    setIsInternalVault(opened.attachedDirectory instanceof InternalVaultDirectory);
    if (warnings.length) {
      setError(`${warnings.length} bozuk veya eksik sürüm dosyası bekletiliyor; geçerli kayıtlar korundu.`);
    }
    return changed;
  }, [refresh]);

  const scheduleInitialScan = useCallback((opened: WorkspaceEngine, epoch: number) => {
    let rafId: number | null = null;
    let idleId: number | null = null;
    let timeoutId: number | null = null;

    const cancelTimer = () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (idleId !== null && typeof cancelIdleCallback === 'function') {
        cancelIdleCallback(idleId);
        idleId = null;
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const scanState = {
      epoch,
      cancelTimer,
      promise: null as Promise<boolean> | null,
      settled: false,
      start: (): Promise<boolean> => {
        if (scanState.promise) return scanState.promise;
        if (scanState.settled || scanEpochRef.current !== epoch) {
          scanState.settled = true;
          return Promise.resolve(false);
        }
        scanState.promise = (async () => {
          try {
            return await runDeferredAndroidAttachAndScan(opened, epoch);
          } catch {
            return false;
          } finally {
            scanState.settled = true;
            cancelTimer();
            if (initialScanRef.current === scanState) {
              initialScanRef.current = null;
            }
          }
        })();
        return scanState.promise;
      },
    };

    initialScanRef.current = scanState;

    const trigger = () => {
      if (scanEpochRef.current !== epoch || scanState.settled) return;
      void scanState.start();
    };

    const scheduleIdle = () => {
      if (scanEpochRef.current !== epoch || scanState.settled) return;
      if (typeof requestIdleCallback === 'function') {
        idleId = requestIdleCallback(() => {
          idleId = null;
          trigger();
        }, { timeout: 250 });
      } else {
        timeoutId = window.setTimeout(() => {
          timeoutId = null;
          trigger();
        }, 0);
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        scheduleIdle();
      });
    } else {
      scheduleIdle();
    }
  }, [runDeferredAndroidAttachAndScan]);

  const activate = useCallback(async (current: WorkspaceEngine, options?: { deferAndroidScan?: boolean }) => {
    cancelInitialScan();
    const epoch = scanEpochRef.current;
    await operation.current; bases.current.clear(); hydratedNotes.current.clear(); logoUrlCache.current.clear(); queuedSaves.current.clear();
    bgSyncBackoff.current = { lastError: '', failures: 0, nextRetryAt: 0 };
    if (options?.deferAndroidScan) {
      await refresh(current, { fastBoot: true });
      if (scanEpochRef.current !== epoch) return;
      setEngine(current); setError('');
      if (isAndroidNative() || hasAndroidBridge()) {
        scheduleInitialScan(current, epoch);
      }
      return;
    }
    if (isAndroidNative() && !current.attachedDirectory) {
      try {
        await current.attach(new InternalVaultDirectory(current.manifest.workspaceId));
        await current.scan();
        await current.publish().catch(() => undefined);
      } catch {
        // Keep IndexedDB local store active if internal vault is unavailable.
      }
    }
    await refresh(current); await current.local.remember(current.manifest); setEngine(current); setError('');
  }, [cancelInitialScan, refresh, scheduleInitialScan]);

  useEffect(() => {
    let active = true;
    void readPreference<Manifest>('last-workspace').then(async manifest => {
      if (!active) return;
      if (manifest) {
        const opened = await WorkspaceEngine.open(manifest);
        if (active) await activate(opened, { deferAndroidScan: true });
        return;
      }
      if (isAndroidNative()) {
        const vaultIds = await listInternalVaultWorkspaces().catch(() => []);
        for (const id of vaultIds) {
          if (!active) return;
          try {
            const vault = new InternalVaultDirectory(id);
            const rawManifest = await vault.read('workspace.json');
            if (!rawManifest) continue;
            const recovered = readManifest(decode(rawManifest));
            const opened = await WorkspaceEngine.open(recovered);
            await opened.attach(vault);
            await opened.scan();
            if (active) await activate(opened);
            return;
          } catch {
            // Try next vault candidate if this one is unreadable.
          }
        }
      }
    }).catch(e => setError(String(e.message || e))).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [activate]);

  const enqueue = useCallback(<T,>(action: () => Promise<T>): Promise<T> => {
    count.current++; setIsSaving(true); setStatus('Kaydediliyor…');
    const job = operation.current.then(action);
    operation.current = job
      .catch(e => { setError(e.message || String(e)); setStatus('Kayıt başarısız'); })
      .finally(() => {
        count.current = Math.max(0, count.current - 1);
        if (count.current === 0) setIsSaving(false);
      });
    return job;
  }, []);

  const save = useCallback(async (note: Note, prepare?: (note: Note) => Promise<Note>) => {
    if (!engine) return;
    const enqueueRefreshSeq = refreshSeqRef.current;
    if (!prepare) setNotes(items => items.some(n => n.id === note.id) ? items.map(n => n.id === note.id ? note : n) : [...items, note]);

    const existingQueue = queuedSaves.current.get(note.id);
    if (existingQueue?.promise) {
      existingQueue.note = note;
      existingQueue.prepare = prepare;
      return existingQueue.promise;
    }

    const entry: { note: Note; prepare?: (note: Note) => Promise<Note>; promise?: Promise<Revision | undefined> } = { note, prepare };
    queuedSaves.current.set(note.id, entry);

    const promise = enqueue(async () => {
      const currentEntry = queuedSaves.current.get(note.id) || entry;
      queuedSaves.current.delete(note.id);
      const latestNote = currentEntry.note;
      const latestPrepare = currentEntry.prepare;
      try {
        await ensureInitialScanSettled();
        const prepared = latestPrepare ? await latestPrepare(latestNote) : latestNote;
        const { note: packed } = await packNote(engine, prepared);
        const r = await engine.commit(
          { kind: 'note', value: packed },
          bases.current.get(latestNote.id),
          false,
          undefined,
          { coalesceWindowMs: AUTO_SAVE_COALESCE_WINDOW_MS },
        );
        bases.current.set(latestNote.id, [r.revisionId]);
        hydratedNotes.current.set(`${engine.manifest.workspaceId}:${r.revisionId}`, prepared);
        if (latestPrepare || refreshSeqRef.current !== enqueueRefreshSeq) {
          setNotes(items => items.some(n => n.id === latestNote.id) ? items.map(n => n.id === latestNote.id ? prepared : n) : [...items, prepared]);
        }
        failed.current.delete(latestNote.id); setHasFailedDraft(failed.current.size > 0);
        setStatus(failed.current.size ? 'Kayıt başarısız' : 'Cihaza kaydedildi');
        setPending(engine.folderName ? await engine.pendingCount() : 0);
        return r;
      } catch (e) {
        failed.current.set(latestNote.id, { note: latestNote, prepare: latestPrepare });
        setHasFailedDraft(true);
        throw e;
      }
    });

    entry.promise = promise;
    return promise;
  }, [engine, enqueue, ensureInitialScanSettled]);

  const saveFolder = useCallback(async (folder: Folder) => {
    if (!engine) return;
    await enqueue(async () => {
      await ensureInitialScanSettled();
      const r = await engine.commit({ kind: 'folder', value: folder }, bases.current.get(folder.id));
      bases.current.set(folder.id, [r.revisionId]); await refresh(engine); setStatus('Cihaza kaydedildi');
    });
  }, [engine, enqueue, ensureInitialScanSettled, refresh]);

  const removeFolderPermanently = useCallback(async (folderId: string) => {
    if (!engine) return;
    await flushEditor();
    await ensureInitialScanSettled();
    await operation.current;
    const snapshot = await engine.snapshot();
    const folderState = snapshot.get(folderId);
    const folderHead = folderState?.heads[0];
    if (!folderHead || folderHead.deleted || folderHead.payload.kind !== 'folder') return;
    if (folderState.conflicted) throw new Error('Önce sürüm çakışmasını çözün.');

    for (const [entityId, state] of snapshot) {
      const head = state.heads[0];
      if (!head || head.deleted || head.payload.kind !== 'note') continue;
      const stored = head.payload.value;
      if (stored.folderId !== folderId) continue;
      if (state.conflicted) throw new Error('Klasördeki çalışmalarda sürüm çakışması var; önce çözün.');
      const r = await engine.commit({ kind: 'note', value: { ...stored, folderId: null, updatedAt: Date.now() } }, [head.revisionId]);
      bases.current.set(entityId, [r.revisionId]);
    }

    await engine.commit(folderHead.payload, [folderHead.revisionId], true);
    bases.current.delete(folderId);
    await refresh(engine);
    setStatus('Cihaza kaydedildi');
  }, [engine, ensureInitialScanSettled, refresh]);

  const savePaymentPlan = useCallback(async (plan: PaymentPlan) => {
    if (!engine) return;
    const enqueueRefreshSeq = refreshSeqRef.current;
    setPaymentPlans(items => items.some(p => p.id === plan.id) ? items.map(p => p.id === plan.id ? plan : p) : [...items, plan]);
    await enqueue(async () => {
      await ensureInitialScanSettled();
      const r = await engine.commit({ kind: 'payment-plan', value: plan }, bases.current.get(plan.id));
      bases.current.set(plan.id, [r.revisionId]);
      if (refreshSeqRef.current !== enqueueRefreshSeq) {
        setPaymentPlans(items => items.some(p => p.id === plan.id) ? items.map(p => p.id === plan.id ? plan : p) : [...items, plan]);
      }
      setStatus(failed.current.size ? 'Kayıt başarısız' : 'Cihaza kaydedildi');
      setPending(engine.folderName ? await engine.pendingCount() : 0);
    });
  }, [engine, enqueue, ensureInitialScanSettled]);

  const removePaymentPlanPermanently = useCallback(async (id: string) => {
    if (!engine) return;
    await flushEditor(); await ensureInitialScanSettled(); await operation.current;
    const state = (await engine.snapshot()).get(id);
    const head = state?.heads[0];
    if (!head || head.deleted || head.payload.kind !== 'payment-plan') return;
    if (state.conflicted) throw new Error('Önce sürüm çakışmasını çözün.');
    await engine.commit(head.payload, undefined, true);
    bases.current.delete(id);
    await refresh(engine);
  }, [engine, ensureInitialScanSettled, refresh]);

  const savePaymentEntry = useCallback(async (entry: PaymentEntry) => {
    if (!engine) return;
    const enqueueRefreshSeq = refreshSeqRef.current;
    setPaymentEntries(items => items.some(e => e.id === entry.id) ? items.map(e => e.id === entry.id ? entry : e) : [...items, entry]);
    await enqueue(async () => {
      await ensureInitialScanSettled();
      const r = await engine.commit({ kind: 'payment-entry', value: entry }, bases.current.get(entry.id));
      bases.current.set(entry.id, [r.revisionId]);
      if (refreshSeqRef.current !== enqueueRefreshSeq) {
        setPaymentEntries(items => items.some(e => e.id === entry.id) ? items.map(e => e.id === entry.id ? entry : e) : [...items, entry]);
      }
      setStatus(failed.current.size ? 'Kayıt başarısız' : 'Cihaza kaydedildi');
      setPending(engine.folderName ? await engine.pendingCount() : 0);
    });
  }, [engine, enqueue, ensureInitialScanSettled]);

  const removePaymentEntryPermanently = useCallback(async (id: string) => {
    if (!engine) return;
    await flushEditor(); await ensureInitialScanSettled(); await operation.current;
    const state = (await engine.snapshot()).get(id);
    const head = state?.heads[0];
    if (!head || head.deleted || head.payload.kind !== 'payment-entry') return;
    if (state.conflicted) throw new Error('Önce sürüm çakışmasını çözün.');
    await engine.commit(head.payload, undefined, true);
    bases.current.delete(id);
    await refresh(engine);
  }, [engine, ensureInitialScanSettled, refresh]);

  const saveTask = useCallback(async (task: TaskRecord) => {
    if (!engine) return;
    const enqueueRefreshSeq = refreshSeqRef.current;
    setTasks(items => {
      const next = task.deleted
        ? items.filter(t => t.id !== task.id)
        : items.some(t => t.id === task.id)
          ? items.map(t => t.id === task.id ? task : t)
          : [...items, task];
      tasksRef.current = next;
      return next;
    });
    await enqueue(async () => {
      await ensureInitialScanSettled();
      const r = await engine.commit({ kind: 'task', value: task }, bases.current.get(task.id), Boolean(task.deleted));
      if (task.deleted) bases.current.delete(task.id);
      else bases.current.set(task.id, [r.revisionId]);
      if (refreshSeqRef.current !== enqueueRefreshSeq) {
        setTasks(items => {
          const next = task.deleted
            ? items.filter(t => t.id !== task.id)
            : items.some(t => t.id === task.id)
              ? items.map(t => t.id === task.id ? task : t)
              : [...items, task];
          tasksRef.current = next;
          return next;
        });
      }
      setStatus(failed.current.size ? 'Kayıt başarısız' : 'Cihaza kaydedildi');
      setPending(engine.folderName ? await engine.pendingCount() : 0);
    });
  }, [engine, enqueue, ensureInitialScanSettled]);

  const createTask = useCallback(async (input: CreateTaskInput): Promise<TaskRecord | undefined> => {
    if (!engine) return undefined;
    const title = input.title.trim();
    if (!title) return undefined;
    const now = Date.now();
    const task: TaskRecord = {
      id: crypto.randomUUID(),
      title,
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      status: input.status ?? 'todo',
      ...(input.dueDate ? { dueDate: input.dueDate } : {}),
      ...(input.priority ? { priority: input.priority } : {}),
      ...(input.linkedNoteId ? { linkedNoteId: input.linkedNoteId } : {}),
      ...(input.order !== undefined ? { order: input.order } : {}),
      createdAt: now,
      updatedAt: now,
    };
    await saveTask(task);
    return task;
  }, [engine, saveTask]);

  const updateTask = useCallback(async (id: string, patch: Partial<Omit<TaskRecord, 'id' | 'createdAt'>>): Promise<TaskRecord | undefined> => {
    if (!engine) return undefined;
    const existing = tasksRef.current.find(t => t.id === id);
    if (!existing) return undefined;
    const next: TaskRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      createdAt: existing.createdAt,
      title: (patch.title !== undefined ? patch.title : existing.title).trim(),
      updatedAt: Date.now(),
    };
    if (patch.description !== undefined && !patch.description.trim()) delete next.description;
    else if (patch.description !== undefined) next.description = patch.description.trim();
    if (patch.dueDate !== undefined && !patch.dueDate) delete next.dueDate;
    if (patch.priority !== undefined && !patch.priority) delete next.priority;
    if (patch.linkedNoteId !== undefined && !patch.linkedNoteId) delete next.linkedNoteId;
    if (!next.title) return undefined;
    await saveTask(next);
    return next;
  }, [engine, saveTask]);

  const deleteTask = useCallback(async (id: string) => {
    if (!engine) return;
    await flushEditor(); await ensureInitialScanSettled(); await operation.current;
    const state = (await engine.snapshot()).get(id);
    const head = state?.heads[0];
    if (!head || head.deleted || head.payload.kind !== 'task') return;
    if (state.conflicted) throw new Error('Önce sürüm çakışmasını çözün.');
    const tombstonePayload = { kind: 'task' as const, value: { ...head.payload.value, deleted: true, updatedAt: Date.now() } };
    await engine.commit(tombstonePayload, [head.revisionId], true);
    bases.current.delete(id);
    setTasks(items => items.filter(t => t.id !== id));
    await refresh(engine);
    setStatus('Cihaza kaydedildi');
  }, [engine, ensureInitialScanSettled, refresh]);

  const putLogoAsset = useCallback(async (bytes: Uint8Array, ext: string): Promise<string> => {
    if (!engine) throw new Error('Çalışma alanı hazır değil.');
    await ensureInitialScanSettled();
    return engine.putAsset(bytes, ext);
  }, [engine, ensureInitialScanSettled]);

  const readLogoAssetDataUrl = useCallback(async (assetPath: string, mime: string): Promise<string | null> => {
    if (!engine || !LOGO_ASSET_PATH_RE.test(assetPath) || !mime.startsWith('image/')) return null;
    const cacheKey = `${assetPath}:${mime}`;
    const cached = logoUrlCache.current.get(cacheKey);
    if (cached) return cached;
    try {
      const bytes = await engine.asset(assetPath);
      if (!bytes) return null;
      const dataUrl = `data:${mime};base64,${toBase64(bytes)}`;
      logoUrlCache.current.set(cacheKey, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  }, [engine]);

  const readLogoAssetBase64 = useCallback(async (assetPath: string): Promise<string | null> => {
    if (!engine || !LOGO_ASSET_PATH_RE.test(assetPath)) return null;
    try {
      const bytes = await engine.asset(assetPath);
      if (!bytes) return null;
      return toBase64(bytes);
    } catch {
      return null;
    }
  }, [engine]);

  const storeVerifiedLogoAsset = useCallback(async (assetPath: string, bytes: Uint8Array): Promise<boolean> => {
    if (!engine) return false;
    const match = /^assets\/([a-f0-9]{64})\.[a-z0-9]{1,8}$/.exec(assetPath);
    if (!match || !LOGO_ASSET_PATH_RE.test(assetPath) || bytes.length === 0) return false;
    try {
      await ensureInitialScanSettled();
      const copy = new Uint8Array(bytes);
      const digest = await sha256(copy);
      if (digest !== match[1]) return false;
      const existing = await engine.local.get(assetPath);
      if (!existing) {
        await engine.local.put([{ path: assetPath, bytes: copy, pending: true }]);
      }
      return true;
    } catch {
      return false;
    }
  }, [engine, ensureInitialScanSettled]);

  const sync = useCallback(async (background = false) => {
    if (!engine) return;
    if (background && initialScanRef.current && !initialScanRef.current.settled) return;
    if (background && !engine.folderName) return;
    if (background && Date.now() < bgSyncBackoff.current.nextRetryAt) return;
    if (!background) await flushEditor();
    await ensureInitialScanSettled();
    await operation.current;
    if (failed.current.size) {
      if (background) return;
      throw new Error('Kaydedilemeyen taslak korunuyor. Önce kaydı yeniden deneyin.');
    }
    if (count.current) return;
    setIsInternalVault(engine.attachedDirectory instanceof InternalVaultDirectory);
    const versionBefore = engine.local.version();
    let warnings: string[];
    try {
      warnings = await engine.scan();
    } catch (e) {
      const msg = (e as Error).message || String(e);
      if (background) {
        const failures = bgSyncBackoff.current.failures + 1;
        const delay = Math.min(60_000, 5_000 * Math.pow(2, failures));
        if (msg !== bgSyncBackoff.current.lastError) setError(msg);
        bgSyncBackoff.current = { lastError: msg, failures, nextRetryAt: Date.now() + delay };
        return;
      }
      bgSyncBackoff.current = { lastError: msg, failures: 0, nextRetryAt: 0 };
      throw e;
    }
    if (!background || engine.local.version() !== versionBefore) {
      await refresh(engine);
    }
    if (warnings.length) setError(`${warnings.length} bozuk veya eksik sürüm dosyası bekletiliyor; geçerli kayıtlar korundu.`);
    try {
      await engine.publish();
      setPending(engine.folderName ? await engine.pendingCount() : 0);
      bgSyncBackoff.current = { lastError: '', failures: 0, nextRetryAt: 0 };
    } catch (e) {
      const msg = `Klasöre yazılamadı; kayıtlar cihazda bekliyor. ${(e as Error).message}`;
      if (background) {
        const failures = bgSyncBackoff.current.failures + 1;
        const delay = Math.min(60_000, 5_000 * Math.pow(2, failures));
        if (msg !== bgSyncBackoff.current.lastError) setError(msg);
        bgSyncBackoff.current = { lastError: msg, failures, nextRetryAt: Date.now() + delay };
      } else {
        bgSyncBackoff.current = { lastError: msg, failures: 0, nextRetryAt: 0 };
        setError(msg);
      }
    }
  }, [engine, ensureInitialScanSettled, refresh]);

  const detachDirectory = useCallback(async () => {
    if (!engine) return;
    await flushEditor();
    await ensureInitialScanSettled();
    await operation.current;
    await engine.detach();
    if (hasAndroidBridge()) {
      clearPersistedAndroidDirectory();
    }
    if (isAndroidNative()) {
      const vault = new InternalVaultDirectory(engine.manifest.workspaceId);
      await engine.attach(vault);
      await engine.scan();
      await engine.publish().catch(() => undefined);
    }
    bgSyncBackoff.current = { lastError: '', failures: 0, nextRetryAt: 0 };
    setError('');
    await refresh(engine);
  }, [engine, ensureInitialScanSettled, refresh]);

  useEffect(() => {
    let active = true;
    void readPreference<number>('autosave-minutes').then(val => {
      if (active && val !== undefined && val !== null) {
        setAutoSaveMinutes(clampAutoSaveMinutes(val));
      }
    }).catch(() => undefined);
    const onIntervalChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ minutes?: number }>).detail;
      if (detail && typeof detail.minutes === 'number') {
        setAutoSaveMinutes(clampAutoSaveMinutes(detail.minutes));
      }
    };
    window.addEventListener('ivory:autosave-interval-changed', onIntervalChanged);
    return () => {
      active = false;
      window.removeEventListener('ivory:autosave-interval-changed', onIntervalChanged);
    };
  }, []);

  useEffect(() => {
    if (!engine) return;
    let busy = false;
    const intervalMs = autoSaveMinutes * 60_000;
    const timer = window.setInterval(() => {
      if (busy || document.hidden || !engine.folderName) return;
      busy = true;
      void sync(true).catch(e => setError(e.message)).finally(() => { busy = false; });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [engine, sync, autoSaveMinutes]);

  useEffect(() => {
    if (!engine) return;
    const flushOnHide = () => {
      if (document.visibilityState === 'hidden') {
        void flushEditor();
      }
    };
    const flushOnPageHide = () => {
      void flushEditor();
    };
    document.addEventListener('visibilitychange', flushOnHide);
    window.addEventListener('pagehide', flushOnPageHide);
    return () => {
      document.removeEventListener('visibilitychange', flushOnHide);
      window.removeEventListener('pagehide', flushOnPageHide);
    };
  }, [engine]);

  const resolve = async (id: string, selected: Revision, reviewedHeads: string[]) => {
    if (!engine) return;
    await flushEditor(); await ensureInitialScanSettled(); await operation.current;
    const r = await engine.commit(selected.payload, reviewedHeads, selected.deleted, reviewedHeads);
    if (r.deleted) bases.current.delete(id);
    else bases.current.set(id, [r.revisionId]);
    await refresh(engine);
  };
  const removeManyPermanently = async (ids: string[]) => {
    if (!engine || !ids.length) return;
    const idSet = new Set(ids);
    await flushEditor(); await ensureInitialScanSettled(); await operation.current;
    const snapshot = await engine.snapshot();
    for (const [entityId, state] of snapshot) {
      const head = state.heads[0];
      if (!head || head.deleted || head.payload.kind !== 'note') continue;
      const stored = head.payload.value;
      if (!idSet.has(stored.id) && !(stored.notebookId && idSet.has(stored.notebookId))) continue;
      if (state.conflicted) throw new Error('Önce sürüm çakışmasını çözün.');
      await engine.commit({ kind: 'note', value: (await packNote(engine, stored)).note }, undefined, true);
      bases.current.delete(entityId);
    }
    await refresh(engine);
  };
  const removePermanently = async (id: string) => removeManyPermanently([id]);
  const drain = async () => { await flushEditor(); await ensureInitialScanSettled(); await operation.current; if (failed.current.size) throw new Error('Kaydedilemeyen taslak korunuyor. Önce kaydı yeniden deneyin.'); };
  const retry = async () => { for (const draft of [...failed.current.values()]) await save(draft.note, draft.prepare); if (!failed.current.size) setError(''); };
  return {
    engine, loading, notes, folders, paymentPlans, paymentEntries, tasks, states, status, pending, isSaving, isInternalVault, error, hasFailedDraft,
    retry, setError, setStatus, activate, save, saveFolder, removeFolderPermanently,
    savePaymentPlan, removePaymentPlanPermanently, savePaymentEntry, removePaymentEntryPermanently,
    saveTask, createTask, updateTask, deleteTask,
    putLogoAsset, readLogoAssetDataUrl, readLogoAssetBase64, storeVerifiedLogoAsset,
    sync, detachDirectory, refresh, resolve, removePermanently, removeManyPermanently, drain,
  };
}
