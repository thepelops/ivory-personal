import { invoke } from '@tauri-apps/api/core';
import type { Note } from '../types/note';
import type { CurrencyCode, FxRatesCache, PaymentEntry, PaymentPlan } from '../types/payment';
import type { CurrentMonthProgress, YearlySummary } from './paymentCore';
import type { DiffSummary } from './textDiff';
import { isTauriRuntime } from './appUpdater';

export interface RustSearchIndexDoc {
  id: string;
  title: string;
  content: string;
  tags: string[];
  isLocked: boolean;
  isTrashed: boolean;
  updatedAt: number;
}

export interface RustSearchHit {
  id: string;
  score: number;
  exact: boolean;
  snippet: string;
}

export interface RustIndexStats {
  indexedCount: number;
  dbPath: string;
}

export function isTauriCoreAvailable(): boolean {
  return isTauriRuntime();
}

export async function syncRustSearchIndex(notes: Note[]): Promise<RustIndexStats | null> {
  if (!isTauriCoreAvailable()) return null;
  try {
    const docs: RustSearchIndexDoc[] = notes.map(note => ({
      id: note.id,
      title: note.title || '',
      content: note.isLocked ? '' : (note.content || ''),
      tags: Array.isArray(note.tags) ? note.tags : [],
      isLocked: Boolean(note.isLocked),
      isTrashed: Boolean(note.isTrashed),
      updatedAt: Number.isFinite(note.updatedAt) ? Math.round(note.updatedAt) : 0,
    }));
    return await invoke<RustIndexStats>('core_sync_search_index', { docs });
  } catch {
    return null;
  }
}

export async function searchNotesViaRust(query: string, limit = 24): Promise<RustSearchHit[] | null> {
  if (!isTauriCoreAvailable() || !query.trim()) return null;
  try {
    return await invoke<RustSearchHit[]>('core_search_notes', { query, limit });
  } catch {
    return null;
  }
}

export async function computeLineDiffViaRust(oldText: string, newText: string): Promise<DiffSummary | null> {
  if (!isTauriCoreAvailable()) return null;
  try {
    return await invoke<DiffSummary>('core_compute_diff', { oldText, newText });
  } catch {
    return null;
  }
}

export async function hashPasswordViaRust(password: string): Promise<string | null> {
  if (!isTauriCoreAvailable()) return null;
  try {
    return await invoke<string>('core_hash_password', { password });
  } catch {
    return null;
  }
}

export async function encryptTextViaRust(text: string, password: string): Promise<string | null> {
  if (!isTauriCoreAvailable()) return null;
  try {
    return await invoke<string>('core_encrypt_text', { text, password });
  } catch {
    return null;
  }
}

/**
 * Throws a user-facing Error on invalid password/ciphertext without falling back
 * to a duplicate 100k-iteration Web Crypto PBKDF2 run.
 */
export async function decryptTextViaRust(encryptedBase64: string, password: string): Promise<string> {
  try {
    return await invoke<string>('core_decrypt_text', { encryptedBase64, password });
  } catch {
    throw new Error('Şifre çözülemedi. Lütfen şifrenizi kontrol edin.');
  }
}

export interface RustPaymentAnalyticsSnapshot {
  monthlyBurdenMinor: number;
  currentMonthProgress: CurrentMonthProgress;
  currentYearSummary: YearlySummary;
  selectedYearSummary: YearlySummary | null;
  alertPlanIds: string[];
}

export async function computePaymentAnalyticsViaRust(params: {
  plans: PaymentPlan[];
  entries: PaymentEntry[];
  todayIso: string;
  selectedYear?: number | null;
  targetCurrency: CurrencyCode;
  fx: FxRatesCache;
}): Promise<RustPaymentAnalyticsSnapshot | null> {
  if (!isTauriCoreAvailable()) return null;
  try {
    return await invoke<RustPaymentAnalyticsSnapshot>('core_compute_payment_analytics', {
      plans: params.plans,
      entries: params.entries,
      todayIso: params.todayIso,
      selectedYear: params.selectedYear ?? null,
      targetCurrency: params.targetCurrency,
      fx: params.fx,
    });
  } catch {
    return null;
  }
}
