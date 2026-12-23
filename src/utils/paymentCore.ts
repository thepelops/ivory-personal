import {
  MAX_AMOUNT_MINOR,
  type CurrencyCode,
  type FxRatesCache,
  type PaymentCadence,
  type PaymentEntry,
  type PaymentPlan,
  type PaymentPlanStatus,
  type PaymentUrgency,
} from '../types/payment.ts';
import { trLowercase } from './brandCatalog.ts';

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  TRY: '₺',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  TRY: 'Türk Lirası',
  USD: 'Amerikan Doları',
  EUR: 'Euro',
  GBP: 'İngiliz Sterlini',
};

export const CADENCE_LABELS: Record<PaymentCadence, string> = {
  monthly: 'Aylık',
  yearly: 'Yıllık',
  weekly: 'Haftalık',
  once: 'Tek Seferlik',
};

export const STATUS_LABELS: Record<PaymentPlanStatus, string> = {
  active: 'Aktif',
  paused: 'Duraklatıldı',
  completed: 'Tamamlandı',
  cancelled: 'İptal Edildi',
};

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return 0;
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidIsoDate(iso: string): boolean {
  const m = ISO_DATE_RE.exec(iso);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) return false;
  const maxDay = daysInMonth(year, month);
  return day >= 1 && day <= maxDay;
}

export function parseIsoDate(iso: string): Date | null {
  if (!isValidIsoDate(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatIsoDate(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIso(date: Date = new Date()): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const from = parseIsoDate(fromIso);
  const to = parseIsoDate(toIso);
  if (!from || !to) return 0;
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

function isoParts(iso: string): { year: number; month: number; day: number } | null {
  if (!isValidIsoDate(iso)) return null;
  const [year, month, day] = iso.split('-').map(Number);
  return { year, month, day };
}

function makeIsoFromParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function clampAnchor(anchorDay: number, fallbackDay: number): number {
  const raw = anchorDay > 0 ? Math.trunc(anchorDay) : fallbackDay;
  return Math.min(31, Math.max(1, raw));
}

/**
 * Advances an ISO date by one billing period while preserving `anchorDay`
 * across short months and leap years.
 */
export function advancePeriod(
  currentIso: string,
  cadence: PaymentCadence,
  anchorDay: number,
): string {
  const parts = isoParts(currentIso);
  if (!parts) return currentIso;
  if (cadence === 'once') return currentIso;

  if (cadence === 'weekly') {
    const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 7));
    return formatIsoDate(dt);
  }

  const effectiveAnchor = clampAnchor(anchorDay, parts.day);
  let targetYear = parts.year;
  let targetMonth = parts.month;

  if (cadence === 'monthly') {
    if (parts.month === 12) {
      targetYear += 1;
      targetMonth = 1;
    } else {
      targetMonth += 1;
    }
  } else {
    targetYear += 1;
  }

  const clampedDay = Math.min(effectiveAnchor, daysInMonth(targetYear, targetMonth));
  return makeIsoFromParts(targetYear, targetMonth, clampedDay);
}

function retreatPeriod(
  currentIso: string,
  cadence: PaymentCadence,
  anchorDay: number,
): string {
  const parts = isoParts(currentIso);
  if (!parts) return currentIso;
  if (cadence === 'once') return currentIso;

  if (cadence === 'weekly') {
    const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - 7));
    return formatIsoDate(dt);
  }

  const effectiveAnchor = clampAnchor(anchorDay, parts.day);
  let targetYear = parts.year;
  let targetMonth = parts.month;

  if (cadence === 'monthly') {
    if (parts.month === 1) {
      targetYear -= 1;
      targetMonth = 12;
    } else {
      targetMonth -= 1;
    }
  } else {
    targetYear -= 1;
  }

  const clampedDay = Math.min(effectiveAnchor, daysInMonth(targetYear, targetMonth));
  return makeIsoFromParts(targetYear, targetMonth, clampedDay);
}

/**
 * Fixes Ivory Assistant bug: when editing a plan, ONLY update `scheduleAnchorDay`
 * if `nextDueDate` actually changed.
 */
export function computeUpdatedAnchorDayOnEdit(
  oldDue: string,
  oldAnchor: number,
  newDue: string,
): number {
  const newParts = isoParts(newDue);
  const oldParts = isoParts(oldDue);
  if (newDue === oldDue) {
    return clampAnchor(oldAnchor, oldParts?.day ?? 1);
  }
  return clampAnchor(newParts?.day ?? oldAnchor, oldParts?.day ?? 1);
}

/**
 * Updates anchor on payment only when user explicitly overrides the auto-suggested date.
 */
export function computeUpdatedAnchorDayOnPayment(
  oldDue: string,
  cadence: PaymentCadence,
  oldAnchor: number,
  chosenNextDue: string,
): number {
  const suggested = advancePeriod(oldDue, cadence, oldAnchor);
  if (chosenNextDue !== suggested) {
    const chosenParts = isoParts(chosenNextDue);
    return clampAnchor(chosenParts?.day ?? oldAnchor, 1);
  }
  const oldParts = isoParts(oldDue);
  return clampAnchor(oldAnchor, oldParts?.day ?? 1);
}

/**
 * Projects all due dates of an active plan that fall inside `(year, month)` (`1..=12`).
 */
export function projectPlanDatesInMonth(
  plan: PaymentPlan,
  year: number,
  month: number,
): string[] {
  if (plan.status !== 'active') return [];
  const startParts = isoParts(plan.nextDueDate);
  if (!startParts || month < 1 || month > 12) return [];

  const targetYm = year * 12 + (month - 1);
  const startYm = startParts.year * 12 + (startParts.month - 1);
  if (targetYm < startYm) return [];

  if (plan.cadence === 'once') {
    return targetYm === startYm ? [plan.nextDueDate] : [];
  }

  const effectiveAnchor = clampAnchor(plan.scheduleAnchorDay, startParts.day);
  const maxRemaining =
    typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0
      ? Math.max(0, plan.installmentTotal - (plan.installmentPaid ?? 0))
      : Number.POSITIVE_INFINITY;

  if (maxRemaining === 0) return [];

  if (plan.cadence === 'monthly') {
    const step = targetYm - startYm;
    if (step >= maxRemaining) return [];
    const day = Math.min(effectiveAnchor, daysInMonth(year, month));
    return [makeIsoFromParts(year, month, day)];
  }

  if (plan.cadence === 'yearly') {
    if (month !== startParts.month) return [];
    const step = year - startParts.year;
    if (step < 0 || step >= maxRemaining) return [];
    const day = Math.min(effectiveAnchor, daysInMonth(year, month));
    return [makeIsoFromParts(year, month, day)];
  }

  // weekly
  const results: string[] = [];
  const startDate = parseIsoDate(plan.nextDueDate);
  if (!startDate) return [];

  const monthStartMs = Date.UTC(year, month - 1, 1);
  const monthEndMs = Date.UTC(year, month - 1, daysInMonth(year, month));
  const diffDays = Math.max(0, Math.floor((monthStartMs - startDate.getTime()) / MS_PER_DAY));
  let stepIndex = Math.ceil(diffDays / 7);
  if (startDate.getTime() + stepIndex * 7 * MS_PER_DAY < monthStartMs) {
    stepIndex += 1;
  }

  while (stepIndex < maxRemaining) {
    const currentMs = startDate.getTime() + stepIndex * 7 * MS_PER_DAY;
    if (currentMs > monthEndMs) break;
    if (currentMs >= monthStartMs) {
      results.push(formatIsoDate(new Date(currentMs)));
    }
    stepIndex += 1;
  }

  return results;
}

function stripCurrencyAffixes(input: string): string {
  return input.replace(/^[\s₺$€£]+|[\s₺$€£]+$/g, '');
}

function parseGroupedInteger(intPart: string, sep: string): number | null {
  const parts = intPart.split(sep);
  const first = parts[0];
  if (!first || first.length > 3 || !/^\d+$/.test(first)) return null;
  let digits = first;
  for (let i = 1; i < parts.length; i += 1) {
    const group = parts[i];
    if (group.length !== 3 || !/^\d+$/.test(group)) return null;
    digits += group;
  }
  const value = Number(digits);
  if (!Number.isSafeInteger(value)) return null;
  return value;
}

function parseFraction(frac: string): number | null {
  if (!/^\d+$/.test(frac)) return null;
  if (frac.length === 1) return Number(frac) * 10;
  if (frac.length === 2) return Number(frac);
  return null;
}

/**
 * Parses a Turkish (`1.250,50`) or US (`1,250.50`) monetary string into integer minor units.
 * Supports `0` (for free trials). Rejects negative, >2 decimals, malformed grouping, or > `MAX_AMOUNT_MINOR`.
 */
export function parseAmountToMinor(input: string): number | null {
  const cleaned = stripCurrencyAffixes(input);
  if (!cleaned || cleaned.startsWith('-')) return null;
  if (!/^[0-9.,]+$/.test(cleaned)) return null;

  const dotCount = (cleaned.match(/\./g) ?? []).length;
  const commaCount = (cleaned.match(/,/g) ?? []).length;

  let major: number | null = null;
  let fracMinor = 0;

  if (dotCount === 0 && commaCount === 0) {
    const parsed = Number(cleaned);
    if (!Number.isSafeInteger(parsed)) return null;
    major = parsed;
  } else if (dotCount > 0 && commaCount > 0) {
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    const decSep = lastComma > lastDot ? ',' : '.';
    const thouSep = decSep === ',' ? '.' : ',';
    const decCount = decSep === ',' ? commaCount : dotCount;
    if (decCount !== 1) return null;

    const splitIdx = cleaned.indexOf(decSep);
    const intPart = cleaned.slice(0, splitIdx);
    const fracPart = cleaned.slice(splitIdx + 1);
    if (!intPart || !fracPart || fracPart.includes(thouSep) || fracPart.length > 2) {
      return null;
    }

    major = parseGroupedInteger(intPart, thouSep);
    const frac = parseFraction(fracPart);
    if (frac === null) return null;
    fracMinor = frac;
  } else {
    const sep = dotCount > 0 ? '.' : ',';
    const count = Math.max(dotCount, commaCount);
    if (count > 1) {
      major = parseGroupedInteger(cleaned, sep);
    } else {
      const splitIdx = cleaned.indexOf(sep);
      const left = cleaned.slice(0, splitIdx);
      const right = cleaned.slice(splitIdx + 1);
      if (!left || !right) return null;

      if (right.length === 1 || right.length === 2) {
        const parsedLeft = Number(left);
        const frac = parseFraction(right);
        if (!Number.isSafeInteger(parsedLeft) || frac === null) return null;
        major = parsedLeft;
        fracMinor = frac;
      } else if (right.length === 3 && left.length <= 3 && left !== '0') {
        major = parseGroupedInteger(cleaned, sep);
      } else {
        return null;
      }
    }
  }

  if (major === null || major < 0) return null;
  if (major > Math.floor((MAX_AMOUNT_MINOR - fracMinor) / 100)) return null;
  const total = major * 100 + fracMinor;
  if (!Number.isSafeInteger(total) || total > MAX_AMOUNT_MINOR) return null;
  return total;
}

/**
 * Formats integer minor units using Turkish grouping (`₺1.284,90`, `$15,00`).
 */
export function formatMinor(amountMinor: number, currency: CurrencyCode): string {
  const safe = Number.isFinite(amountMinor) ? Math.round(amountMinor) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const major = Math.floor(abs / 100);
  const minor = String(abs % 100).padStart(2, '0');
  const majorStr = String(major).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const symbol = CURRENCY_SYMBOLS[currency] ?? currency;
  return negative ? `-${symbol}${majorStr},${minor}` : `${symbol}${majorStr},${minor}`;
}

/**
 * Formats integer minor units for editable Turkish input (`1284,90`).
 */
export function formatMinorInput(amountMinor: number): string {
  const abs = Math.abs(Math.round(Number.isFinite(amountMinor) ? amountMinor : 0));
  const major = Math.floor(abs / 100);
  const minor = String(abs % 100).padStart(2, '0');
  return `${major},${minor}`;
}

export function monthlyEquivalentMinor(plan: Pick<PaymentPlan, 'amountMinor' | 'cadence'>): number {
  switch (plan.cadence) {
    case 'monthly':
      return plan.amountMinor;
    case 'yearly':
      return Math.round(plan.amountMinor / 12);
    case 'weekly':
      return Math.round((plan.amountMinor * 52) / 12);
    case 'once':
      return 0;
  }
}

export function convertMinor(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  fx: FxRatesCache,
): number {
  if (from === to) return amountMinor;
  const fromRate = from === 'TRY' ? 1 : fx.ratesToTry[from];
  const toRate = to === 'TRY' ? 1 : fx.ratesToTry[to];
  if (!Number.isFinite(fromRate) || fromRate <= 0 || !Number.isFinite(toRate) || toRate <= 0) {
    return amountMinor;
  }
  return Math.round((amountMinor * fromRate) / toRate);
}

export function computeMonthlyBurden(
  plans: PaymentPlan[],
  targetCurrency: CurrencyCode,
  fx: FxRatesCache,
): number {
  let total = 0;
  for (const plan of plans) {
    if (plan.status !== 'active') continue;
    const eq = monthlyEquivalentMinor(plan);
    total += convertMinor(eq, plan.currency, targetCurrency, fx);
  }
  return total;
}

export interface YearlySummary {
  actualPaidInTargetMinor: number;
  actualByCurrency: Partial<Record<CurrencyCode, number>>;
  projectedAnnualRecurringMinor: number;
  projectedRemainingInYearMinor: number;
  byMonth: number[];
}

export function computeYearlySummary(
  plans: PaymentPlan[],
  entries: PaymentEntry[],
  year: number,
  targetCurrency: CurrencyCode,
  fx: FxRatesCache,
): YearlySummary {
  let actualPaidInTargetMinor = 0;
  const actualByCurrency: Partial<Record<CurrencyCode, number>> = {};
  const byMonth = Array.from({ length: 12 }, () => 0);

  for (const entry of entries) {
    const parts = isoParts(entry.paidAt);
    if (!parts || parts.year !== year) continue;
    actualByCurrency[entry.currency] = (actualByCurrency[entry.currency] ?? 0) + entry.amountMinor;
    const converted = convertMinor(entry.amountMinor, entry.currency, targetCurrency, fx);
    actualPaidInTargetMinor += converted;
    byMonth[parts.month - 1] += converted;
  }

  const projectedAnnualRecurringMinor = computeMonthlyBurden(plans, targetCurrency, fx) * 12;

  let projectedRemainingInYearMinor = 0;
  for (const plan of plans) {
    if (plan.status !== 'active') continue;
    const startParts = isoParts(plan.nextDueDate);
    if (!startParts || startParts.year > year) continue;

    const maxRemaining =
      typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0
        ? Math.max(0, plan.installmentTotal - (plan.installmentPaid ?? 0))
        : Number.POSITIVE_INFINITY;

    let cursor = plan.nextDueDate;
    let count = 0;
    const converted = convertMinor(plan.amountMinor, plan.currency, targetCurrency, fx);

    while (count < maxRemaining && count < 100) {
      const p = isoParts(cursor);
      if (!p || p.year > year) break;
      if (p.year === year) {
        projectedRemainingInYearMinor += converted;
      }
      if (plan.cadence === 'once') break;
      const next = advancePeriod(cursor, plan.cadence, plan.scheduleAnchorDay);
      if (next === cursor) break;
      cursor = next;
      count += 1;
    }
  }

  return {
    actualPaidInTargetMinor,
    actualByCurrency,
    projectedAnnualRecurringMinor,
    projectedRemainingInYearMinor,
    byMonth,
  };
}

export interface CurrentMonthProgress {
  year: number;
  month: number;
  dueCount: number;
  paidCount: number;
  remainingCount: number;
  paidAmountMinor: number;
  remainingAmountMinor: number;
  totalAmountMinor: number;
}

/**
 * Computes cycle-based progress for the month containing `todayIsoStr`.
 * Annual plans due in another month never inflate the current month's totals.
 */
export function computeCurrentMonthProgress(
  plans: PaymentPlan[],
  entries: PaymentEntry[],
  todayIsoStr: string,
  targetCurrency: CurrencyCode,
  fx: FxRatesCache,
): CurrentMonthProgress {
  const todayParts = isoParts(todayIsoStr) ?? {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
    day: new Date().getDate(),
  };
  const { year, month } = todayParts;

  const isInMonth = (iso: string | undefined): boolean => {
    if (!iso) return false;
    const p = isoParts(iso);
    return p !== null && p.year === year && p.month === month;
  };

  let paidCount = 0;
  let paidAmountMinor = 0;
  let remainingCount = 0;
  let remainingAmountMinor = 0;

  for (const entry of entries) {
    const matchesMonth = entry.forDueDate ? isInMonth(entry.forDueDate) : isInMonth(entry.paidAt);
    if (!matchesMonth) continue;
    paidCount += 1;
    paidAmountMinor += convertMinor(entry.amountMinor, entry.currency, targetCurrency, fx);
  }

  for (const plan of plans) {
    if (plan.status !== 'active') continue;
    const dueDates = projectPlanDatesInMonth(plan, year, month);
    if (dueDates.length === 0) continue;
    const converted = convertMinor(plan.amountMinor, plan.currency, targetCurrency, fx);
    remainingCount += dueDates.length;
    remainingAmountMinor += converted * dueDates.length;
  }

  return {
    year,
    month,
    dueCount: paidCount + remainingCount,
    paidCount,
    remainingCount,
    paidAmountMinor,
    remainingAmountMinor,
    totalAmountMinor: paidAmountMinor + remainingAmountMinor,
  };
}

export function getPlanUrgency(plan: PaymentPlan, todayIsoStr: string): PaymentUrgency {
  if (plan.status !== 'active') return 'normal';
  const daysLeft = daysBetweenIso(todayIsoStr, plan.nextDueDate);
  if (daysLeft < 0) return 'overdue';
  if (daysLeft <= 3) return 'critical';
  const reminderWindow =
    typeof plan.reminderDaysBefore === 'number' && plan.reminderDaysBefore >= 0
      ? plan.reminderDaysBefore
      : 7;
  if (daysLeft <= reminderWindow) return 'upcoming';
  return 'normal';
}

export function getUrgencyLabel(plan: PaymentPlan, todayIsoStr: string): string {
  if (plan.status !== 'active') return STATUS_LABELS[plan.status];
  const daysLeft = daysBetweenIso(todayIsoStr, plan.nextDueDate);
  if (daysLeft < 0) return `! ${Math.abs(daysLeft)} gün gecikti`;
  if (daysLeft === 0) return 'Bugün';
  if (daysLeft === 1) return 'Yarın';
  return `${daysLeft} gün kaldı`;
}

export function getHomeAlertPlans(plans: PaymentPlan[], todayIsoStr: string): PaymentPlan[] {
  return plans
    .filter((plan) => {
      if (plan.status !== 'active') return false;
      return getPlanUrgency(plan, todayIsoStr) !== 'normal';
    })
    .sort((a, b) => {
      const da = daysBetweenIso(todayIsoStr, a.nextDueDate);
      const db = daysBetweenIso(todayIsoStr, b.nextDueDate);
      return da - db || a.name.localeCompare(b.name, 'tr-TR');
    });
}

function generateId(prefix: string): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface RecordPaymentOptions {
  paidAt: string;
  amountMinor?: number;
  currency?: CurrencyCode;
  note?: string;
  advanceSchedule?: boolean;
  id?: string;
  now?: number;
}

export function recordPlanPayment(
  plan: PaymentPlan,
  opts: RecordPaymentOptions,
): { updatedPlan: PaymentPlan; entry: PaymentEntry } {
  const now = opts.now ?? Date.now();
  const entry: PaymentEntry = {
    id: opts.id ?? generateId('pay'),
    planId: plan.id,
    planName: plan.name,
    amountMinor: opts.amountMinor ?? plan.amountMinor,
    currency: opts.currency ?? plan.currency,
    paidAt: opts.paidAt,
    forDueDate: plan.nextDueDate,
    note: opts.note?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };

  let nextDueDate = plan.nextDueDate;
  let status: PaymentPlanStatus = plan.status;
  let installmentPaid = plan.installmentPaid;

  if (plan.cadence === 'once') {
    status = 'completed';
  } else if (typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0) {
    installmentPaid = (plan.installmentPaid ?? 0) + 1;
    if (installmentPaid >= plan.installmentTotal) {
      status = 'completed';
    } else if (opts.advanceSchedule !== false) {
      nextDueDate = advancePeriod(plan.nextDueDate, plan.cadence, plan.scheduleAnchorDay);
    }
  } else if (opts.advanceSchedule !== false) {
    nextDueDate = advancePeriod(plan.nextDueDate, plan.cadence, plan.scheduleAnchorDay);
  }

  const updatedPlan: PaymentPlan = {
    ...plan,
    nextDueDate,
    status,
    installmentPaid,
    updatedAt: now,
  };

  return { updatedPlan, entry };
}

/**
 * Reverses the schedule impact of a removed payment entry.
 */
export function rollbackPlanPayment(
  plan: PaymentPlan,
  entry: PaymentEntry,
  _remainingEntries: PaymentEntry[],
  now: number = Date.now(),
): PaymentPlan {
  let nextDueDate = plan.nextDueDate;
  let status: PaymentPlanStatus = plan.status;
  let installmentPaid = plan.installmentPaid;

  if (plan.cadence === 'once') {
    if (plan.status === 'completed') {
      status = 'active';
    }
    if (entry.forDueDate && isValidIsoDate(entry.forDueDate)) {
      nextDueDate = entry.forDueDate;
    }
  } else if (typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0) {
    const wasCompleted = plan.status === 'completed';
    installmentPaid = Math.max(0, (plan.installmentPaid ?? 0) - 1);
    if (wasCompleted && installmentPaid < plan.installmentTotal) {
      status = 'active';
      if (entry.forDueDate && isValidIsoDate(entry.forDueDate)) {
        nextDueDate = entry.forDueDate;
      }
    } else if (entry.forDueDate && isValidIsoDate(entry.forDueDate)) {
      nextDueDate = entry.forDueDate;
    } else {
      nextDueDate = retreatPeriod(plan.nextDueDate, plan.cadence, plan.scheduleAnchorDay);
    }
  } else if (entry.forDueDate && isValidIsoDate(entry.forDueDate)) {
    nextDueDate = entry.forDueDate;
  } else {
    nextDueDate = retreatPeriod(plan.nextDueDate, plan.cadence, plan.scheduleAnchorDay);
  }

  return {
    ...plan,
    nextDueDate,
    status,
    installmentPaid,
    updatedAt: now,
  };
}

export function findLatestCyclePaymentEntry(
  plan: PaymentPlan,
  entries: PaymentEntry[],
  todayIsoStr: string,
): PaymentEntry | null {
  const planEntries = entries.filter((e) => e.planId === plan.id);
  if (planEntries.length === 0) return null;

  planEntries.sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return b.paidAt.localeCompare(a.paidAt);
  });

  const entry = planEntries[0];
  if (!entry.forDueDate) return null;

  if (plan.status === 'completed') {
    return entry.forDueDate === plan.nextDueDate ? entry : null;
  }

  if (plan.status !== 'active') {
    return null;
  }

  if (plan.cadence === 'once') {
    return entry.forDueDate === plan.nextDueDate ? entry : null;
  }

  if (advancePeriod(entry.forDueDate, plan.cadence, plan.scheduleAnchorDay) !== plan.nextDueDate) {
    return null;
  }

  if (plan.nextDueDate <= todayIsoStr) {
    return null;
  }

  if (entry.paidAt === todayIsoStr) {
    return entry;
  }

  if (plan.cadence === 'monthly' && plan.nextDueDate.slice(0, 7) !== todayIsoStr.slice(0, 7)) {
    return entry;
  }

  if (plan.cadence === 'yearly' && daysBetweenIso(todayIsoStr, plan.nextDueDate) > 14) {
    return entry;
  }

  if (plan.cadence === 'weekly' && daysBetweenIso(todayIsoStr, plan.nextDueDate) > 2) {
    return entry;
  }

  return null;
}

export function sortPaymentEntriesNewestFirst(entries: PaymentEntry[]): PaymentEntry[] {
  return [...entries].sort((a, b) => {
    const dateCmp = b.paidAt.localeCompare(a.paidAt);
    if (dateCmp !== 0) return dateCmp;
    return b.createdAt - a.createdAt;
  });
}

export function searchPaymentPlans(plans: PaymentPlan[], query: string): PaymentPlan[] {
  const needle = trLowercase(query.trim());
  if (!needle) return plans;
  return plans.filter((plan) => {
    const fields = [plan.name, plan.category, plan.paymentLabel, plan.note, plan.siteDomain];
    return fields.some((value) => (value ? trLowercase(value).includes(needle) : false));
  });
}
