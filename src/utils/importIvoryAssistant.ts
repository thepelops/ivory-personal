import type {
  CurrencyCode,
  PaymentCadence,
  PaymentEntry,
  PaymentPlan,
  PaymentPlanStatus,
} from '../types/payment.ts';
import {
  extractDomainFromInput,
  getBrandById,
  resolveBrandAndDomain,
} from './brandCatalog.ts';
import { isValidIsoDate, todayIso } from './paymentCore.ts';

export interface ImportIvoryAssistantResult {
  plans: PaymentPlan[];
  entries: PaymentEntry[];
  skippedSubscriptions: number;
  skippedPayments: number;
  sourceVersion: number;
  warnings: string[];
}

const VALID_CURRENCIES = new Set<CurrencyCode>(['TRY', 'USD', 'EUR', 'GBP']);
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,160}$/;

function sanitizeId(raw: unknown, prefix: string, index: number): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (SAFE_ID_RE.test(trimmed)) return trimmed;
    const cleaned = trimmed
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 160);
    if (cleaned.length > 0) return cleaned;
  }
  return `${prefix}-import-${index + 1}`;
}

function parseTimestampMs(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function parseCurrency(raw: unknown): CurrencyCode | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase() as CurrencyCode;
  return VALID_CURRENCIES.has(code) ? code : null;
}

function parseCadence(raw: unknown): PaymentCadence {
  if (raw === 'yearly') return 'yearly';
  if (raw === 'weekly') return 'weekly';
  if (raw === 'once') return 'once';
  return 'monthly';
}

function parseStatus(raw: unknown): PaymentPlanStatus {
  if (raw === 'paused') return 'paused';
  if (raw === 'completed') return 'completed';
  if (raw === 'cancelled') return 'cancelled';
  return 'active';
}

function parseAmountMinorFromRecord(rec: Record<string, unknown>): number | null {
  if (typeof rec.amountMinor === 'number' && Number.isFinite(rec.amountMinor) && rec.amountMinor >= 0) {
    return Math.round(rec.amountMinor);
  }
  if (typeof rec.amount === 'number' && Number.isFinite(rec.amount) && rec.amount >= 0) {
    return Math.round(rec.amount * 100);
  }
  return null;
}

function extractLogoMeta(
  logoRef: unknown,
  planName: string,
): { logoBrandId?: string; siteDomain?: string } {
  if (typeof logoRef === 'string') {
    const trimmed = logoRef.trim();
    if (trimmed && trimmed !== 'none') {
      // Exact brand or legacy v1 alias
      const byId = getBrandById(trimmed);
      if (byId) {
        return { logoBrandId: byId.id, siteDomain: byId.domain };
      }

      // v2 Google favicon URL: https://www.google.com/s2/favicons?domain=openai.com&sz=128
      if (/^https:\/\//i.test(trimmed)) {
        try {
          const url = new URL(trimmed);
          const domainParam = url.searchParams.get('domain');
          if (domainParam) {
            const domain = extractDomainFromInput(domainParam);
            if (domain) {
              const resolved = resolveBrandAndDomain(domain);
              return {
                logoBrandId: resolved.brand?.id,
                siteDomain: domain,
              };
            }
          }
          const extracted = extractDomainFromInput(trimmed);
          if (extracted && !extracted.endsWith('google.com')) {
            const resolved = resolveBrandAndDomain(extracted);
            return {
              logoBrandId: resolved.brand?.id,
              siteDomain: extracted,
            };
          }
        } catch {
          // fall through to name resolution
        }
      }
    }
  }

  const fromName = resolveBrandAndDomain(planName);
  return {
    logoBrandId: fromName.brand?.id,
    siteDomain: fromName.domain ?? undefined,
  };
}

/**
 * Parses an Ivory Assistant `data.json` export (schema v1, v2, or v3)
 * into Ivory Personal `PaymentPlan` and `PaymentEntry` records.
 */
export function parseIvoryAssistantExport(jsonText: string): ImportIvoryAssistantResult {
  const parsed: unknown = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Geçersiz Ivory Assistant yedek dosyası.');
  }

  const root = parsed as Record<string, unknown>;
  const sourceVersion =
    typeof root.schemaVersion === 'number' && Number.isInteger(root.schemaVersion)
      ? root.schemaVersion
      : 1;

  const rawSubs = Array.isArray(root.subscriptions) ? root.subscriptions : [];
  const rawPayments = Array.isArray(root.payments) ? root.payments : [];
  const warnings: string[] = [];
  const now = Date.now();
  const fallbackDate = todayIso();

  const idMap = new Map<string, string>();
  const usedPlanIds = new Set<string>();
  const plans: PaymentPlan[] = [];
  let skippedSubscriptions = 0;

  for (let i = 0; i < rawSubs.length; i += 1) {
    const item = rawSubs[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      skippedSubscriptions += 1;
      warnings.push(`Abonelik #${i + 1} geçersiz biçimde olduğu için atlandı.`);
      continue;
    }
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const amountMinor = parseAmountMinorFromRecord(rec);
    const currency = parseCurrency(rec.currency);
    const nextDueDate =
      typeof rec.nextPaymentDate === 'string' && isValidIsoDate(rec.nextPaymentDate.trim())
        ? rec.nextPaymentDate.trim()
        : null;

    if (!name || amountMinor === null || !currency || !nextDueDate) {
      skippedSubscriptions += 1;
      warnings.push(`Abonelik #${i + 1} (${name || 'isimsiz'}) eksik/geçersiz alanlar nedeniyle atlandı.`);
      continue;
    }

    let planId = sanitizeId(rec.id, 'sub', i);
    if (usedPlanIds.has(planId)) {
      planId = `${planId}-${i + 1}`.slice(0, 160);
    }
    usedPlanIds.add(planId);
    if (typeof rec.id === 'string' && rec.id.trim()) {
      idMap.set(rec.id.trim(), planId);
    }

    const dueDay = Number(nextDueDate.slice(8, 10));
    const rawAnchor = typeof rec.scheduleAnchorDay === 'number' ? Math.trunc(rec.scheduleAnchorDay) : 0;
    const scheduleAnchorDay = rawAnchor >= 1 && rawAnchor <= 31 ? rawAnchor : dueDay;
    const createdAt = parseTimestampMs(rec.createdAt, now);
    const updatedAt = parseTimestampMs(rec.updatedAt, createdAt);
    const { logoBrandId, siteDomain } = extractLogoMeta(rec.logoRef, name);

    const category = typeof rec.category === 'string' && rec.category.trim() ? rec.category.trim() : undefined;
    const paymentLabel =
      typeof rec.paymentLabel === 'string' && rec.paymentLabel.trim() ? rec.paymentLabel.trim() : undefined;
    const note = typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim() : undefined;

    plans.push({
      id: planId,
      name,
      siteDomain,
      logoBrandId,
      amountMinor,
      currency,
      cadence: parseCadence(rec.cadence),
      nextDueDate,
      scheduleAnchorDay,
      status: parseStatus(rec.status),
      category,
      paymentLabel,
      note,
      createdAt,
      updatedAt,
    });
  }

  const usedEntryIds = new Set<string>();
  const entries: PaymentEntry[] = [];
  let skippedPayments = 0;

  for (let i = 0; i < rawPayments.length; i += 1) {
    const item = rawPayments[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      skippedPayments += 1;
      warnings.push(`Ödeme #${i + 1} geçersiz biçimde olduğu için atlandı.`);
      continue;
    }
    const rec = item as Record<string, unknown>;
    const amountMinor = parseAmountMinorFromRecord(rec);
    const currency = parseCurrency(rec.currency);
    const paidAt =
      typeof rec.paidAt === 'string' && isValidIsoDate(rec.paidAt.trim())
        ? rec.paidAt.trim()
        : fallbackDate;

    if (amountMinor === null || !currency || (typeof rec.paidAt === 'string' && !isValidIsoDate(rec.paidAt.trim()))) {
      skippedPayments += 1;
      warnings.push(`Ödeme #${i + 1} eksik/geçersiz alanlar nedeniyle atlandı.`);
      continue;
    }

    const rawSubId = typeof rec.subscriptionId === 'string' ? rec.subscriptionId.trim() : '';
    const planId = idMap.get(rawSubId) ?? sanitizeId(rawSubId, 'sub', i);
    const planName =
      typeof rec.subscriptionName === 'string' && rec.subscriptionName.trim()
        ? rec.subscriptionName.trim()
        : plans.find((p) => p.id === planId)?.name ?? 'Ödeme';

    let entryId = sanitizeId(rec.id, 'pay', i);
    if (usedEntryIds.has(entryId)) {
      entryId = `${entryId}-${i + 1}`.slice(0, 160);
    }
    usedEntryIds.add(entryId);

    const createdAt = parseTimestampMs(rec.createdAt, now);
    const note = typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim() : undefined;

    entries.push({
      id: entryId,
      planId,
      planName,
      amountMinor,
      currency,
      paidAt,
      note,
      createdAt,
      updatedAt: createdAt,
    });
  }

  return {
    plans,
    entries,
    skippedSubscriptions,
    skippedPayments,
    sourceVersion,
    warnings,
  };
}
