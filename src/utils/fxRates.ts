import type { CurrencyCode, FxRatesCache } from '../types/payment.ts';

const FX_PREF_KEY = 'fx-rates-v1';

async function loadLocalStore() {
  return import('../personal/workspace/local.ts');
}

export const FX_STALE_MS = 6 * 60 * 60 * 1000;

export const DEFAULT_FX_RATES: FxRatesCache = {
  base: 'TRY',
  ratesToTry: {
    TRY: 1,
    USD: 38.5,
    EUR: 41.8,
    GBP: 49.0,
  },
  updatedAt: 0,
  source: 'fallback',
};

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function normalizeFxCache(raw: unknown): FxRatesCache | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<FxRatesCache>;
  if (!candidate.ratesToTry || typeof candidate.ratesToTry !== 'object') return null;

  const rates = candidate.ratesToTry as Partial<Record<CurrencyCode, unknown>>;
  const usd = typeof rates.USD === 'number' && Number.isFinite(rates.USD) && rates.USD > 0 ? rates.USD : DEFAULT_FX_RATES.ratesToTry.USD;
  const eur = typeof rates.EUR === 'number' && Number.isFinite(rates.EUR) && rates.EUR > 0 ? rates.EUR : DEFAULT_FX_RATES.ratesToTry.EUR;
  const gbp = typeof rates.GBP === 'number' && Number.isFinite(rates.GBP) && rates.GBP > 0 ? rates.GBP : DEFAULT_FX_RATES.ratesToTry.GBP;

  return {
    base: 'TRY',
    ratesToTry: { TRY: 1, USD: usd, EUR: eur, GBP: gbp },
    updatedAt: typeof candidate.updatedAt === 'number' && Number.isFinite(candidate.updatedAt) ? candidate.updatedAt : 0,
    source:
      candidate.source === 'auto' || candidate.source === 'manual' || candidate.source === 'fallback'
        ? candidate.source
        : 'fallback',
  };
}

export async function loadFxRates(): Promise<FxRatesCache> {
  if (typeof indexedDB === 'undefined') return DEFAULT_FX_RATES;
  try {
    const { readPreference } = await loadLocalStore();
    const stored = await readPreference<FxRatesCache>(FX_PREF_KEY);
    return normalizeFxCache(stored) ?? DEFAULT_FX_RATES;
  } catch {
    return DEFAULT_FX_RATES;
  }
}

export async function saveFxRates(cache: FxRatesCache): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const normalized: FxRatesCache = {
    base: 'TRY',
    ratesToTry: {
      TRY: 1,
      USD: cache.ratesToTry.USD,
      EUR: cache.ratesToTry.EUR,
      GBP: cache.ratesToTry.GBP,
    },
    updatedAt: cache.updatedAt,
    source: cache.source,
  };
  const { writePreference } = await loadLocalStore();
  await writePreference(FX_PREF_KEY, normalized);
}

function normalizeRustFxResponse(raw: unknown): FxRatesCache | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as {
    try_rate?: unknown;
    usd?: unknown;
    eur?: unknown;
    gbp?: unknown;
    fetched_at_ms?: unknown;
  };
  const usd = candidate.usd;
  const eur = candidate.eur;
  const gbp = candidate.gbp;
  if (
    typeof usd !== 'number' || !Number.isFinite(usd) || usd <= 0 ||
    typeof eur !== 'number' || !Number.isFinite(eur) || eur <= 0 ||
    typeof gbp !== 'number' || !Number.isFinite(gbp) || gbp <= 0
  ) {
    return null;
  }
  const tryRate =
    typeof candidate.try_rate === 'number' && Number.isFinite(candidate.try_rate) && candidate.try_rate > 0
      ? candidate.try_rate
      : 1;
  const fetchedAt =
    typeof candidate.fetched_at_ms === 'number' && Number.isFinite(candidate.fetched_at_ms) && candidate.fetched_at_ms > 0
      ? candidate.fetched_at_ms
      : Date.now();
  return {
    base: 'TRY',
    ratesToTry: {
      TRY: tryRate,
      USD: usd,
      EUR: eur,
      GBP: gbp,
    },
    updatedAt: fetchedAt,
    source: 'auto',
  };
}

export async function refreshFxRatesIfNeeded(force = false): Promise<FxRatesCache> {
  const current = await loadFxRates();
  const isFresh = current.updatedAt > 0 && Date.now() - current.updatedAt < FX_STALE_MS;
  if (!force && (isFresh || current.source === 'manual')) {
    return current;
  }
  if (!isTauriRuntime()) {
    return current;
  }

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const result = await invoke<unknown>('fetch_fx_rates');
    const normalized = normalizeRustFxResponse(result) ?? normalizeFxCache(result);
    if (!normalized) return current;
    const next: FxRatesCache = {
      ...normalized,
      base: 'TRY',
      updatedAt: normalized.updatedAt > 0 ? normalized.updatedAt : Date.now(),
      source: 'auto',
    };
    await saveFxRates(next);
    return next;
  } catch {
    return current;
  }
}
