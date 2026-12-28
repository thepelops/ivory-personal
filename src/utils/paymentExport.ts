import type { CurrencyCode, FxRatesCache, PaymentEntry, PaymentPlan } from '../types/payment.ts';
import { DEFAULT_FX_RATES } from './fxRates.ts';
import {
  CADENCE_LABELS,
  STATUS_LABELS,
  computeCurrentMonthProgress,
  computeMonthlyBurden,
  computeYearlySummary,
  convertMinor,
  formatMinor,
  parseIsoDate,
  sortPaymentEntriesNewestFirst,
  todayIso,
} from './paymentCore.ts';

export type PaymentExportFormat = 'md' | 'txt';

export interface PaymentsBackupTextInput {
  plans: PaymentPlan[];
  entries: PaymentEntry[];
  displayCurrency: CurrencyCode;
  rates?: FxRatesCache | null;
  format: PaymentExportFormat;
  now?: Date;
}

const DATE_FMT_TR = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});

const DATETIME_FMT_TR = new Intl.DateTimeFormat('tr-TR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const MONTH_LONG_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

function formatDateTr(iso: string): string {
  const dt = parseIsoDate(iso);
  return dt ? DATE_FMT_TR.format(dt) : iso;
}

function formatRate(value: number): string {
  return value.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

function escapeMdCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function formatAmountWithConversion(
  amountMinor: number,
  currency: CurrencyCode,
  displayCurrency: CurrencyCode,
  fx: FxRatesCache,
): string {
  const base = formatMinor(amountMinor, currency);
  if (currency === displayCurrency) return base;
  const converted = convertMinor(amountMinor, currency, displayCurrency, fx);
  return `${base} (≈ ${formatMinor(converted, displayCurrency)})`;
}

function sortPlansForExport(plans: PaymentPlan[]): PaymentPlan[] {
  const statusRank: Record<PaymentPlan['status'], number> = {
    active: 0,
    paused: 1,
    completed: 2,
    cancelled: 3,
  };
  return [...plans].sort((a, b) => {
    const rankDiff = statusRank[a.status] - statusRank[b.status];
    if (rankDiff !== 0) return rankDiff;
    const dueCmp = a.nextDueDate.localeCompare(b.nextDueDate);
    if (dueCmp !== 0) return dueCmp;
    return a.name.localeCompare(b.name, 'tr-TR');
  });
}

function padRight(text: string, width: number): string {
  if (text.length >= width) return text;
  return text + ' '.repeat(width - text.length);
}

function formatAlignedTable(headers: string[], rows: string[][]): string[] {
  const widths = headers.map((header, idx) =>
    Math.max(header.length, ...rows.map((row) => (row[idx] ?? '').length)),
  );
  const renderRow = (cols: string[]) => cols.map((c, idx) => padRight(c, widths[idx])).join('  |  ');
  const sep = widths.map((w) => '-'.repeat(w)).join('--+--');
  return [renderRow(headers), sep, ...rows.map(renderRow)];
}

/**
 * Builds a clean, human-readable Turkish plain-text (`.txt`) or Markdown (`.md`)
 * backup report of payment plans and payment history.
 */
export function buildPaymentsBackupText(input: PaymentsBackupTextInput): string {
  const { plans, entries, displayCurrency, format } = input;
  const now = input.now ?? new Date();
  const fx = input.rates ?? DEFAULT_FX_RATES;
  const today = todayIso(now);
  const year = now.getFullYear();
  const monthLabel = MONTH_LONG_TR[now.getMonth()] ?? String(now.getMonth() + 1);

  const monthlyBurdenMinor = computeMonthlyBurden(plans, displayCurrency, fx);
  const monthProgress = computeCurrentMonthProgress(plans, entries, today, displayCurrency, fx);
  const yearSummary = computeYearlySummary(plans, entries, year, displayCurrency, fx);

  const activeCount = plans.filter((p) => p.status === 'active').length;
  const pausedCount = plans.filter((p) => p.status === 'paused').length;
  const completedCount = plans.filter((p) => p.status === 'completed').length;
  const cancelledCount = plans.filter((p) => p.status === 'cancelled').length;

  const sortedPlans = sortPlansForExport(plans);
  const sortedEntries = sortPaymentEntriesNewestFirst(entries);

  const generatedAtLabel = DATETIME_FMT_TR.format(now);
  const fxSourceLabel =
    fx.source === 'auto' ? 'Otomatik' : fx.source === 'manual' ? 'Manuel' : 'Varsayılan';
  const fxSummary = `1 USD = ${formatRate(fx.ratesToTry.USD)} ₺ · 1 EUR = ${formatRate(fx.ratesToTry.EUR)} ₺ · 1 GBP = ${formatRate(fx.ratesToTry.GBP)} ₺ (${fxSourceLabel})`;

  if (format === 'md') {
    const lines: string[] = [
      '# Ivory Personal — Ödeme Yedeği',
      '',
      `- **Oluşturulma tarihi:** ${generatedAtLabel}`,
      `- **Varsayılan para birimi:** ${displayCurrency}`,
      `- **Döviz kurları:** ${fxSummary}`,
      '',
      '## Özet',
      '',
      '| Gösterge | Değer |',
      '| --- | --- |',
      `| Aylık sabit yük | ${formatMinor(monthlyBurdenMinor, displayCurrency)} |`,
      `| Bu ay ödenen (${monthLabel} ${year}) | ${formatMinor(monthProgress.paidAmountMinor, displayCurrency)} (${monthProgress.paidCount}/${monthProgress.dueCount} plan) |`,
      `| Bu ay kalan (${monthLabel} ${year}) | ${formatMinor(monthProgress.remainingAmountMinor, displayCurrency)} (${monthProgress.remainingCount} plan) |`,
      `| Bu yıl toplam ödenen (${year}) | ${formatMinor(yearSummary.actualPaidInTargetMinor, displayCurrency)} |`,
      `| Plan sayıları | ${activeCount} aktif · ${pausedCount} duraklatılmış · ${completedCount} tamamlanan${cancelledCount > 0 ? ` · ${cancelledCount} iptal` : ''} |`,
      '',
      `## Ödeme Planları (${sortedPlans.length})`,
      '',
    ];

    if (sortedPlans.length === 0) {
      lines.push('_Kayıtlı ödeme planı bulunmuyor._');
    } else {
      lines.push('| Plan | Tutar | Sıklık | Sonraki Tarih | Kategori | Durum |');
      lines.push('| --- | --- | --- | --- | --- | --- |');
      for (const plan of sortedPlans) {
        const extraNameParts = [
          plan.name,
          plan.isTrial ? '(Deneme)' : null,
          typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0
            ? `(${plan.installmentPaid ?? 0}/${plan.installmentTotal} taksit)`
            : null,
        ].filter(Boolean);
        lines.push(
          `| ${escapeMdCell(extraNameParts.join(' '))} | ${escapeMdCell(
            formatAmountWithConversion(plan.amountMinor, plan.currency, displayCurrency, fx),
          )} | ${CADENCE_LABELS[plan.cadence]} | ${formatDateTr(plan.nextDueDate)} | ${escapeMdCell(
            plan.category?.trim() || '—',
          )} | ${STATUS_LABELS[plan.status]} |`,
        );
      }
    }

    lines.push('', `## Ödeme Geçmişi (${sortedEntries.length})`, '');

    if (sortedEntries.length === 0) {
      lines.push('_Kayıtlı ödeme geçmişi bulunmuyor._');
    } else {
      lines.push('| Tarih | Plan | Tutar | Not |');
      lines.push('| --- | --- | --- | --- |');
      for (const entry of sortedEntries) {
        lines.push(
          `| ${formatDateTr(entry.paidAt)} | ${escapeMdCell(entry.planName)} | ${escapeMdCell(
            formatAmountWithConversion(entry.amountMinor, entry.currency, displayCurrency, fx),
          )} | ${escapeMdCell(entry.note?.trim() || '—')} |`,
        );
      }
    }

    lines.push('');
    return lines.join('\n');
  }

  // Plain text (.txt)
  const divider = '='.repeat(68);
  const subDivider = '-'.repeat(68);
  const lines: string[] = [
    divider,
    'IVORY PERSONAL — ÖDEME YEDEĞİ',
    divider,
    `Oluşturulma tarihi    : ${generatedAtLabel}`,
    `Varsayılan para birimi: ${displayCurrency}`,
    `Döviz kurları         : ${fxSummary}`,
    '',
    'ÖZET',
    subDivider,
    `Aylık sabit yük            : ${formatMinor(monthlyBurdenMinor, displayCurrency)}`,
    `Bu ay ödenen (${monthLabel} ${year}) : ${formatMinor(monthProgress.paidAmountMinor, displayCurrency)} (${monthProgress.paidCount}/${monthProgress.dueCount} plan)`,
    `Bu ay kalan (${monthLabel} ${year})  : ${formatMinor(monthProgress.remainingAmountMinor, displayCurrency)} (${monthProgress.remainingCount} plan)`,
    `Bu yıl toplam (${year})       : ${formatMinor(yearSummary.actualPaidInTargetMinor, displayCurrency)}`,
    `Plan dağılımı              : ${activeCount} aktif, ${pausedCount} duraklatılmış, ${completedCount} tamamlanan${cancelledCount > 0 ? `, ${cancelledCount} iptal` : ''}`,
    '',
    `ÖDEME PLANLARI (${sortedPlans.length})`,
    subDivider,
  ];

  if (sortedPlans.length === 0) {
    lines.push('Kayıtlı ödeme planı bulunmuyor.');
  } else {
    const planRows = sortedPlans.map((plan) => {
      const extraNameParts = [
        plan.name,
        plan.isTrial ? '(Deneme)' : null,
        typeof plan.installmentTotal === 'number' && plan.installmentTotal > 0
          ? `(${plan.installmentPaid ?? 0}/${plan.installmentTotal})`
          : null,
      ].filter(Boolean);
      return [
        extraNameParts.join(' '),
        formatAmountWithConversion(plan.amountMinor, plan.currency, displayCurrency, fx),
        CADENCE_LABELS[plan.cadence],
        formatDateTr(plan.nextDueDate),
        plan.category?.trim() || '-',
        STATUS_LABELS[plan.status],
      ];
    });
    lines.push(...formatAlignedTable(['Plan', 'Tutar', 'Sıklık', 'Sonraki Tarih', 'Kategori', 'Durum'], planRows));
  }

  lines.push('', `ÖDEME GEÇMİŞİ (${sortedEntries.length})`, subDivider);

  if (sortedEntries.length === 0) {
    lines.push('Kayıtlı ödeme geçmişi bulunmuyor.');
  } else {
    const historyRows = sortedEntries.map((entry) => [
      formatDateTr(entry.paidAt),
      entry.planName,
      formatAmountWithConversion(entry.amountMinor, entry.currency, displayCurrency, fx),
      (entry.note?.trim() || '-').replace(/\r?\n/g, ' '),
    ]);
    lines.push(...formatAlignedTable(['Tarih', 'Plan', 'Tutar', 'Not'], historyRows));
  }

  lines.push('');
  return lines.join('\n');
}
