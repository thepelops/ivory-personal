import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_PAYMENT_PREFERENCES,
  LOGO_ASSET_PATH_RE,
  MAX_AMOUNT_MINOR,
  type FxRatesCache,
  type PaymentEntry,
  type PaymentPlan,
} from '../src/types/payment.ts';
import {
  BRAND_CATALOG,
  LEGACY_LOGO_ID_MAP,
  extractDomainFromInput,
  getBrandById,
  resolveBrandAndDomain,
  trFirstInitial,
  trLowercase,
} from '../src/utils/brandCatalog.ts';
import {
  CADENCE_LABELS,
  CURRENCY_LABELS,
  CURRENCY_SYMBOLS,
  STATUS_LABELS,
  advancePeriod,
  computeCurrentMonthProgress,
  computeMonthlyBurden,
  computeUpdatedAnchorDayOnEdit,
  computeUpdatedAnchorDayOnPayment,
  computeYearlySummary,
  convertMinor,
  daysBetweenIso,
  daysInMonth,
  findLatestCyclePaymentEntry,
  formatIsoDate,
  formatMinor,
  formatMinorInput,
  getHomeAlertPlans,
  getPlanUrgency,
  getUrgencyLabel,
  isValidIsoDate,
  monthlyEquivalentMinor,
  parseAmountToMinor,
  parseIsoDate,
  projectPlanDatesInMonth,
  recordPlanPayment,
  rollbackPlanPayment,
  searchPaymentPlans,
  sortPaymentEntriesNewestFirst,
  todayIso,
} from '../src/utils/paymentCore.ts';
import { parseIvoryAssistantExport } from '../src/utils/importIvoryAssistant.ts';
import { DEFAULT_FX_RATES, FX_STALE_MS } from '../src/utils/fxRates.ts';
import { buildDailyNotificationKey } from '../src/utils/paymentNotifications.ts';

const TEST_FX: FxRatesCache = {
  base: 'TRY',
  ratesToTry: {
    TRY: 1,
    USD: 40,
    EUR: 42,
    GBP: 50,
  },
  updatedAt: 1_700_000_000_000,
  source: 'manual',
};

function makePlan(overrides: Partial<PaymentPlan> = {}): PaymentPlan {
  return {
    id: 'plan-1',
    name: 'Netflix',
    amountMinor: 29_999,
    currency: 'TRY',
    cadence: 'monthly',
    nextDueDate: '2026-12-15',
    scheduleAnchorDay: 15,
    status: 'active',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<PaymentEntry> = {}): PaymentEntry {
  return {
    id: 'entry-1',
    planId: 'plan-1',
    planName: 'Netflix',
    amountMinor: 29_999,
    currency: 'TRY',
    paidAt: '2026-12-15',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('payment types & constants', () => {
  it('defines sensible defaults and regex', () => {
    assert.equal(DEFAULT_PAYMENT_PREFERENCES.defaultCurrency, 'TRY');
    assert.equal(DEFAULT_PAYMENT_PREFERENCES.defaultReminderDays, 7);
    assert.equal(DEFAULT_PAYMENT_PREFERENCES.notificationsEnabled, false);
    assert.equal(MAX_AMOUNT_MINOR, 999_999_999_999);
    assert.ok(LOGO_ASSET_PATH_RE.test(`assets/${'a'.repeat(64)}.png`));
    assert.ok(!LOGO_ASSET_PATH_RE.test('assets/not-a-hash.png'));
    assert.ok(!LOGO_ASSET_PATH_RE.test('../assets/' + 'a'.repeat(64) + '.png'));
  });
});

describe('brandCatalog', () => {
  it('handles Turkish lowercase and first initial accurately', () => {
    assert.equal(trLowercase('İş Kartı'), 'iş kartı');
    assert.equal(trLowercase('GAİN'), 'gain');
    assert.equal(trLowercase('IŞIK'), 'ışık');
    assert.equal(trLowercase('İSTANBUL'), 'istanbul');
    assert.equal(trLowercase('I\u0307NTERNET'), 'internet');
    assert.equal(trFirstInitial('icloud'), 'İ');
    assert.equal(trFirstInitial('ısparta'), 'I');
    assert.equal(trFirstInitial('  netflix'), 'N');
    assert.equal(trFirstInitial(''), '');
  });

  it('contains a rich curated catalog with unique ids and valid domains', () => {
    assert.ok(BRAND_CATALOG.length >= 80 && BRAND_CATALOG.length <= 120);
    const ids = new Set(BRAND_CATALOG.map((b) => b.id));
    assert.equal(ids.size, BRAND_CATALOG.length);
    for (const brand of BRAND_CATALOG) {
      assert.ok(brand.domain.includes('.'));
      assert.match(brand.accentHex, /^#[0-9A-Fa-f]{6}$/);
      assert.ok(brand.monogram.length >= 1 && brand.monogram.length <= 3);
    }
  });

  it('maps legacy v1 logo IDs to valid catalog entries', () => {
    for (const [, targetId] of Object.entries(LEGACY_LOGO_ID_MAP)) {
      assert.ok(getBrandById(targetId), `Missing catalog entry for legacy target: ${targetId}`);
    }
    assert.equal(getBrandById(LEGACY_LOGO_ID_MAP.youtube)?.id, 'youtube-premium');
    assert.equal(getBrandById(LEGACY_LOGO_ID_MAP.chatgpt)?.id, 'chatgpt-plus');
    assert.equal(getBrandById(LEGACY_LOGO_ID_MAP.icloud)?.id, 'apple-icloud');
  });

  it('extracts valid ASCII hostnames and rejects unsafe inputs', () => {
    assert.equal(extractDomainFromInput('https://www.netflix.com/tr/login'), 'netflix.com');
    assert.equal(extractDomainFromInput('http://turkcell.com.tr/paketler'), 'turkcell.com.tr');
    assert.equal(extractDomainFromInput('WWW.GitHub.COM'), 'github.com');
    assert.equal(extractDomainFromInput('sub.example.io:8080/path?x=1'), 'sub.example.io');

    assert.equal(extractDomainFromInput(''), null);
    assert.equal(extractDomainFromInput('localhost'), null);
    assert.equal(extractDomainFromInput('http://localhost:3000'), null);
    assert.equal(extractDomainFromInput('127.0.0.1'), null);
    assert.equal(extractDomainFromInput('192.168.1.1'), null);
    assert.equal(extractDomainFromInput('javascript:alert(1)'), null);
    assert.equal(extractDomainFromInput('not a domain'), null);
    assert.equal(extractDomainFromInput('singleword'), null);
    assert.equal(extractDomainFromInput('bad_host.com'), null);
  });

  it('resolves brands by name, Turkish alias, and domain', () => {
    const r1 = resolveBrandAndDomain('GAİN');
    assert.equal(r1.brand?.id, 'gain');
    assert.equal(r1.domain, 'gain.tv');

    const r2 = resolveBrandAndDomain('https://www.spotify.com/account');
    assert.equal(r2.brand?.id, 'spotify');
    assert.equal(r2.domain, 'spotify.com');

    const r3 = resolveBrandAndDomain('chatgpt');
    assert.equal(r3.brand?.id, 'chatgpt-plus');
    assert.equal(r3.inferred, true);

    const r4 = resolveBrandAndDomain('https://my-custom-saas.dev/billing');
    assert.equal(r4.brand, null);
    assert.equal(r4.domain, 'my-custom-saas.dev');

    const r5 = resolveBrandAndDomain('Ev Kirası');
    assert.equal(r5.brand, null);
    assert.equal(r5.domain, null);
  });
});

describe('paymentCore date & recurrence', () => {
  it('validates, parses, formats, and diffs ISO dates', () => {
    assert.equal(isValidIsoDate('2026-12-11'), true);
    assert.equal(isValidIsoDate('2024-02-29'), true);
    assert.equal(isValidIsoDate('2026-02-29'), false);
    assert.equal(isValidIsoDate('2026-2-5'), false);
    assert.equal(isValidIsoDate('2026-13-01'), false);

    assert.equal(daysInMonth(2024, 2), 29);
    assert.equal(daysInMonth(2026, 2), 28);
    assert.equal(daysInMonth(2026, 4), 30);
    assert.equal(daysInMonth(2026, 12), 31);

    const d = parseIsoDate('2026-12-11');
    assert.ok(d);
    assert.equal(formatIsoDate(d), '2026-12-11');
    assert.equal(todayIso(new Date(2026, 11, 5, 23, 59)), '2026-12-05');

    assert.equal(daysBetweenIso('2026-12-11', '2026-12-11'), 0);
    assert.equal(daysBetweenIso('2026-12-11', '2026-12-15'), 4);
    assert.equal(daysBetweenIso('2026-12-15', '2026-12-11'), -4);
  });

  it('advances weekly, monthly, yearly, and once schedules preserving anchor day', () => {
    assert.equal(advancePeriod('2026-12-28', 'weekly', 28), '2027-01-04');

    assert.equal(advancePeriod('2026-01-31', 'monthly', 31), '2026-02-28');
    assert.equal(advancePeriod('2026-02-28', 'monthly', 31), '2026-03-31');
    assert.equal(advancePeriod('2026-12-31', 'monthly', 31), '2027-01-31');

    assert.equal(advancePeriod('2024-02-29', 'yearly', 29), '2025-02-28');
    assert.equal(advancePeriod('2025-02-28', 'yearly', 29), '2026-02-28');
    assert.equal(advancePeriod('2027-02-28', 'yearly', 29), '2028-02-29');

    assert.equal(advancePeriod('2026-12-15', 'once', 15), '2026-12-15');
  });

  it('fixes anchor-day edit bug when nextDueDate is unchanged', () => {
    // Editing note/price on a Feb 28 plan whose true anchor is 31 MUST keep anchor 31
    assert.equal(computeUpdatedAnchorDayOnEdit('2026-02-28', 31, '2026-02-28'), 31);
    // Changing nextDueDate explicitly updates anchor to the new day
    assert.equal(computeUpdatedAnchorDayOnEdit('2026-02-28', 31, '2026-03-05'), 5);
  });

  it('updates anchor on payment only when user overrides suggested date', () => {
    assert.equal(computeUpdatedAnchorDayOnPayment('2026-01-31', 'monthly', 31, '2026-02-28'), 31);
    assert.equal(computeUpdatedAnchorDayOnPayment('2026-01-31', 'monthly', 31, '2026-03-05'), 5);
  });

  it('projects plan dates within a month correctly', () => {
    const monthly31 = makePlan({ nextDueDate: '2026-01-31', scheduleAnchorDay: 31 });
    assert.deepEqual(projectPlanDatesInMonth(monthly31, 2026, 2), ['2026-02-28']);
    assert.deepEqual(projectPlanDatesInMonth(monthly31, 2026, 3), ['2026-03-31']);

    const weekly = makePlan({ cadence: 'weekly', nextDueDate: '2026-12-03', scheduleAnchorDay: 3 });
    assert.deepEqual(projectPlanDatesInMonth(weekly, 2026, 12), [
      '2026-12-03',
      '2026-12-10',
      '2026-12-17',
      '2026-12-24',
      '2026-12-31',
    ]);

    const yearly = makePlan({ cadence: 'yearly', nextDueDate: '2024-02-29', scheduleAnchorDay: 29 });
    assert.deepEqual(projectPlanDatesInMonth(yearly, 2025, 2), ['2025-02-28']);
    assert.deepEqual(projectPlanDatesInMonth(yearly, 2025, 3), []);

    const once = makePlan({ cadence: 'once', nextDueDate: '2026-12-20', scheduleAnchorDay: 20 });
    assert.deepEqual(projectPlanDatesInMonth(once, 2026, 12), ['2026-12-20']);
    assert.deepEqual(projectPlanDatesInMonth(once, 2027, 1), []);

    const paused = makePlan({ status: 'paused', nextDueDate: '2026-12-10' });
    assert.deepEqual(projectPlanDatesInMonth(paused, 2026, 12), []);
  });
});

describe('paymentCore money & FX', () => {
  it('exports Turkish labels and symbols', () => {
    assert.equal(CURRENCY_SYMBOLS.TRY, '₺');
    assert.equal(CURRENCY_LABELS.USD, 'Amerikan Doları');
    assert.equal(CADENCE_LABELS.monthly, 'Aylık');
    assert.equal(STATUS_LABELS.completed, 'Tamamlandı');
  });

  it('parses Turkish and US formats, zero trials, and rejects invalid input', () => {
    assert.equal(parseAmountToMinor('1.250,50'), 125_050);
    assert.equal(parseAmountToMinor('1.250.000,75'), 125_000_075);
    assert.equal(parseAmountToMinor('149,99'), 14_999);
    assert.equal(parseAmountToMinor('1.250'), 125_000);
    assert.equal(parseAmountToMinor('1,250.50'), 125_050);
    assert.equal(parseAmountToMinor('149.99'), 14_999);
    assert.equal(parseAmountToMinor('1,250'), 125_000);
    assert.equal(parseAmountToMinor('₺149,99'), 14_999);
    assert.equal(parseAmountToMinor('  $ 1,250.5 '), 125_050);
    assert.equal(parseAmountToMinor('0'), 0);
    assert.equal(parseAmountToMinor('0,00'), 0);
    assert.equal(parseAmountToMinor('9.999.999.999,99'), MAX_AMOUNT_MINOR);

    assert.equal(parseAmountToMinor(''), null);
    assert.equal(parseAmountToMinor('   ₺  '), null);
    assert.equal(parseAmountToMinor('-10,00'), null);
    assert.equal(parseAmountToMinor('12,3456'), null);
    assert.equal(parseAmountToMinor('0.123'), null);
    assert.equal(parseAmountToMinor('1.250,123'), null);
    assert.equal(parseAmountToMinor('abc'), null);
    assert.equal(parseAmountToMinor('1.2.3'), null);
    assert.equal(parseAmountToMinor('1,250.50,00'), null);
    assert.equal(parseAmountToMinor('10.'), null);
    assert.equal(parseAmountToMinor('.50'), null);
    assert.equal(parseAmountToMinor('10.000.000.000,00'), null);
  });

  it('formats minor units in Turkish style', () => {
    assert.equal(formatMinor(128_490, 'TRY'), '₺1.284,90');
    assert.equal(formatMinor(1_500, 'USD'), '$15,00');
    assert.equal(formatMinor(0, 'EUR'), '€0,00');
    assert.equal(formatMinor(2_450, 'GBP'), '£24,50');
    assert.equal(formatMinor(-125_050, 'TRY'), '-₺1.250,50');
    assert.equal(formatMinorInput(128_490), '1284,90');
    assert.equal(formatMinorInput(0), '0,00');
  });

  it('computes monthly equivalents and FX conversions accurately', () => {
    assert.equal(monthlyEquivalentMinor(makePlan({ cadence: 'monthly', amountMinor: 37_700 })), 37_700);
    assert.equal(monthlyEquivalentMinor(makePlan({ cadence: 'yearly', amountMinor: 10_000 })), 833);
    assert.equal(monthlyEquivalentMinor(makePlan({ cadence: 'yearly', amountMinor: 10_006 })), 834);
    assert.equal(
      monthlyEquivalentMinor(makePlan({ cadence: 'weekly', amountMinor: 1_000 })),
      Math.round((1_000 * 52) / 12),
    );
    assert.equal(monthlyEquivalentMinor(makePlan({ cadence: 'once', amountMinor: 50_000 })), 0);

    assert.equal(convertMinor(10_000, 'TRY', 'TRY', TEST_FX), 10_000);
    assert.equal(convertMinor(1_000, 'USD', 'TRY', TEST_FX), 40_000);
    assert.equal(convertMinor(40_000, 'TRY', 'USD', TEST_FX), 1_000);
    assert.equal(convertMinor(1_000, 'GBP', 'USD', TEST_FX), 1_250);
  });

  it('computes monthly burden, yearly summary, and cycle-based current month progress without annual lump-sum bug', () => {
    const monthlyTry = makePlan({
      id: 'm1',
      name: 'Spotify',
      amountMinor: 10_000,
      currency: 'TRY',
      cadence: 'monthly',
      nextDueDate: '2026-12-20',
      scheduleAnchorDay: 20,
    });
    const monthlyUsd = makePlan({
      id: 'm2',
      name: 'ChatGPT',
      amountMinor: 2_000,
      currency: 'USD',
      cadence: 'monthly',
      nextDueDate: '2027-01-05', // already paid for Dec 2026
      scheduleAnchorDay: 5,
    });
    const annualOtherMonth = makePlan({
      id: 'y1',
      name: 'Yıllık Domain',
      amountMinor: 120_000,
      currency: 'TRY',
      cadence: 'yearly',
      nextDueDate: '2027-05-10',
      scheduleAnchorDay: 10,
    });
    const paused = makePlan({
      id: 'p1',
      status: 'paused',
      amountMinor: 99_000,
    });

    const plans = [monthlyTry, monthlyUsd, annualOtherMonth, paused];
    const entries: PaymentEntry[] = [
      makeEntry({
        id: 'e1',
        planId: 'm2',
        planName: 'ChatGPT',
        amountMinor: 2_000,
        currency: 'USD',
        paidAt: '2026-12-05',
        forDueDate: '2026-12-05',
      }),
      makeEntry({
        id: 'e2',
        planId: 'y1',
        planName: 'Yıllık Domain',
        amountMinor: 120_000,
        currency: 'TRY',
        paidAt: '2026-05-10',
        forDueDate: '2026-05-10',
      }),
    ];

    // Monthly burden in TRY: 10_000 (TRY) + 2_000*40 (USD->TRY) + 120_000/12 (yearly TRY) = 100_000
    assert.equal(computeMonthlyBurden(plans, 'TRY', TEST_FX), 100_000);

    // Current month progress (2026-12):
    // - m1 due 2026-12-20 -> unpaid (10_000 TRY)
    // - m2 paid forDueDate 2026-12-05 -> paid (80_000 TRY)
    // - y1 due in May (NOT Dec!) -> must NOT inflate December!
    const progress = computeCurrentMonthProgress(plans, entries, '2026-12-10', 'TRY', TEST_FX);
    assert.equal(progress.dueCount, 2);
    assert.equal(progress.paidCount, 1);
    assert.equal(progress.remainingCount, 1);
    assert.equal(progress.paidAmountMinor, 80_000);
    assert.equal(progress.remainingAmountMinor, 10_000);
    assert.equal(progress.totalAmountMinor, 90_000);

    // Yearly summary for 2026:
    const summary = computeYearlySummary(plans, entries, 2026, 'TRY', TEST_FX);
    assert.equal(summary.actualPaidInTargetMinor, 200_000); // 80_000 + 120_000
    assert.equal(summary.actualByCurrency.USD, 2_000);
    assert.equal(summary.actualByCurrency.TRY, 120_000);
    assert.equal(summary.projectedAnnualRecurringMinor, 1_200_000); // 12 * 100_000
    assert.equal(summary.byMonth.length, 12);
    assert.equal(summary.byMonth[4], 120_000); // May
    assert.equal(summary.byMonth[11], 80_000); // Dec
    assert.equal(summary.projectedRemainingInYearMinor, 10_000); // m1 due Dec 20
  });
});

describe('paymentCore urgency, alerts, recording, sorting, search', () => {
  it('classifies urgency thresholds and labels properly', () => {
    const today = '2026-12-10';
    assert.equal(getPlanUrgency(makePlan({ nextDueDate: '2026-12-08' }), today), 'overdue');
    assert.equal(getPlanUrgency(makePlan({ nextDueDate: '2026-12-09' }), today), 'overdue');
    assert.equal(getPlanUrgency(makePlan({ nextDueDate: '2026-12-10' }), today), 'critical');
    assert.equal(getPlanUrgency(makePlan({ nextDueDate: '2026-12-13' }), today), 'critical');
    assert.equal(getPlanUrgency(makePlan({ nextDueDate: '2026-12-14' }), today), 'upcoming');
    assert.equal(getPlanUrgency(makePlan({ nextDueDate: '2026-12-17' }), today), 'upcoming');
    assert.equal(getPlanUrgency(makePlan({ nextDueDate: '2026-12-18' }), today), 'normal');
    assert.equal(
      getPlanUrgency(makePlan({ nextDueDate: '2026-12-18', reminderDaysBefore: 10 }), today),
      'upcoming',
    );
    assert.equal(getPlanUrgency(makePlan({ status: 'paused', nextDueDate: '2026-12-01' }), today), 'normal');

    assert.equal(getUrgencyLabel(makePlan({ nextDueDate: '2026-12-08' }), today), '! 2 gün gecikti');
    assert.equal(getUrgencyLabel(makePlan({ nextDueDate: '2026-12-10' }), today), 'Bugün');
    assert.equal(getUrgencyLabel(makePlan({ nextDueDate: '2026-12-11' }), today), 'Yarın');
    assert.equal(getUrgencyLabel(makePlan({ nextDueDate: '2026-12-15' }), today), '5 gün kaldı');
  });

  it('sorts alert plans overdue-first then soonest', () => {
    const today = '2026-12-10';
    const plans = [
      makePlan({ id: 'normal', nextDueDate: '2026-12-30' }),
      makePlan({ id: 'due5', nextDueDate: '2026-12-15' }),
      makePlan({ id: 'today', nextDueDate: '2026-12-10' }),
      makePlan({ id: 'late2', nextDueDate: '2026-12-08' }),
      makePlan({ id: 'paused', status: 'paused', nextDueDate: '2026-12-01' }),
    ];
    const alerts = getHomeAlertPlans(plans, today);
    assert.deepEqual(
      alerts.map((p) => p.id),
      ['late2', 'today', 'due5'],
    );
  });

  it('records payments for recurring, once, and installment plans and rolls back cleanly', () => {
    const monthly = makePlan({
      id: 'm1',
      nextDueDate: '2026-01-31',
      scheduleAnchorDay: 31,
    });
    const r1 = recordPlanPayment(monthly, { paidAt: '2026-01-31', id: 'pay-m1', now: 1000 });
    assert.equal(r1.updatedPlan.nextDueDate, '2026-02-28');
    assert.equal(r1.updatedPlan.scheduleAnchorDay, 31);
    assert.equal(r1.entry.id, 'pay-m1');
    assert.equal(r1.entry.forDueDate, '2026-01-31');

    const rolled = rollbackPlanPayment(r1.updatedPlan, r1.entry, []);
    assert.equal(rolled.nextDueDate, '2026-01-31');
    assert.equal(rolled.status, 'active');

    const once = makePlan({ id: 'o1', cadence: 'once', nextDueDate: '2026-12-10' });
    const r2 = recordPlanPayment(once, { paidAt: '2026-12-10', now: 2000 });
    assert.equal(r2.updatedPlan.status, 'completed');

    const inst5 = makePlan({
      id: 'i1',
      cadence: 'monthly',
      nextDueDate: '2026-12-15',
      scheduleAnchorDay: 15,
      installmentTotal: 6,
      installmentPaid: 4,
    });
    const r3 = recordPlanPayment(inst5, { paidAt: '2026-12-15', now: 3000 });
    assert.equal(r3.updatedPlan.installmentPaid, 5);
    assert.equal(r3.updatedPlan.status, 'active');
    assert.equal(r3.updatedPlan.nextDueDate, '2027-01-15');

    const r4 = recordPlanPayment(r3.updatedPlan, { paidAt: '2027-01-15', now: 4000 });
    assert.equal(r4.updatedPlan.installmentPaid, 6);
    assert.equal(r4.updatedPlan.status, 'completed');

    const rolledInst = rollbackPlanPayment(r4.updatedPlan, r4.entry, [r3.entry]);
    assert.equal(rolledInst.installmentPaid, 5);
    assert.equal(rolledInst.status, 'active');
    assert.equal(rolledInst.nextDueDate, '2027-01-15');

    const noAdvance = recordPlanPayment(monthly, {
      paidAt: '2026-01-31',
      advanceSchedule: false,
      now: 5000,
    });
    assert.equal(noAdvance.updatedPlan.nextDueDate, '2026-01-31');
  });

  it('sorts entries newest first and searches plans with Turkish awareness', () => {
    const entries = [
      makeEntry({ id: 'a', paidAt: '2026-11-10', createdAt: 100 }),
      makeEntry({ id: 'b', paidAt: '2026-11-10', createdAt: 200 }),
      makeEntry({ id: 'c', paidAt: '2026-12-01', createdAt: 50 }),
    ];
    assert.deepEqual(
      sortPaymentEntriesNewestFirst(entries).map((e) => e.id),
      ['c', 'b', 'a'],
    );

    const plans = [
      makePlan({ id: '1', name: 'GAİN', paymentLabel: 'İş Kartı', note: 'Yıllık taahhüt' }),
      makePlan({ id: '2', name: 'Spotify', siteDomain: 'spotify.com' }),
    ];
    assert.equal(searchPaymentPlans(plans, 'gain').length, 1);
    assert.equal(searchPaymentPlans(plans, 'iş kartı').length, 1);
    assert.equal(searchPaymentPlans(plans, 'TAAHHÜT').length, 1);
    assert.equal(searchPaymentPlans(plans, 'spotify.com').length, 1);
  });

  it('finds latest cycle payment entry accurately for toggle and rollback', () => {
    // No entries or unrelated entries -> null
    const baseMonthly = makePlan({ id: 'm1', nextDueDate: '2026-12-15', scheduleAnchorDay: 15 });
    assert.equal(findLatestCyclePaymentEntry(baseMonthly, [], '2026-12-10'), null);
    assert.equal(
      findLatestCyclePaymentEntry(
        baseMonthly,
        [makeEntry({ planId: 'other', forDueDate: '2026-11-15', paidAt: '2026-12-10' })],
        '2026-12-10',
      ),
      null,
    );

    // Paused / cancelled -> null
    const paused = makePlan({ status: 'paused', nextDueDate: '2027-01-15', scheduleAnchorDay: 15 });
    assert.equal(
      findLatestCyclePaymentEntry(
        paused,
        [makeEntry({ planId: paused.id, forDueDate: '2026-12-15', paidAt: '2026-12-10' })],
        '2026-12-10',
      ),
      null,
    );

    // Monthly paid earlier this month for current month (nextDueDate is next month) -> entry
    const mPaid = recordPlanPayment(baseMonthly, { paidAt: '2026-12-05', id: 'e-dec', now: 1000 });
    assert.equal(mPaid.updatedPlan.nextDueDate, '2027-01-15');
    assert.equal(findLatestCyclePaymentEntry(mPaid.updatedPlan, [mPaid.entry], '2026-12-05')?.id, 'e-dec');
    assert.equal(findLatestCyclePaymentEntry(mPaid.updatedPlan, [mPaid.entry], '2026-12-20')?.id, 'e-dec');

    // Next month arrived -> null so user can pay January
    assert.equal(findLatestCyclePaymentEntry(mPaid.updatedPlan, [mPaid.entry], '2027-01-01'), null);

    // Monthly overdue cycle paid today -> returns entry today (prevents double-charge), null tomorrow
    const mOverdue1 = makePlan({ id: 'm-ov1', nextDueDate: '2026-11-15', scheduleAnchorDay: 15 });
    const mOverdue1Paid = recordPlanPayment(mOverdue1, { paidAt: '2026-12-10', id: 'e-ov1', now: 2000 });
    assert.equal(mOverdue1Paid.updatedPlan.nextDueDate, '2026-12-15');
    assert.equal(
      findLatestCyclePaymentEntry(mOverdue1Paid.updatedPlan, [mOverdue1Paid.entry], '2026-12-10')?.id,
      'e-ov1',
    );
    assert.equal(
      findLatestCyclePaymentEntry(mOverdue1Paid.updatedPlan, [mOverdue1Paid.entry], '2026-12-11'),
      null,
    );

    // Monthly 2 months overdue after paying 1st overdue -> nextDueDate <= todayIso -> null
    const mOverdue2 = makePlan({ id: 'm-ov2', nextDueDate: '2026-10-15', scheduleAnchorDay: 15 });
    const mOverdue2Paid = recordPlanPayment(mOverdue2, { paidAt: '2026-12-15', id: 'e-ov2', now: 3000 });
    assert.equal(mOverdue2Paid.updatedPlan.nextDueDate, '2026-11-15');
    assert.equal(
      findLatestCyclePaymentEntry(mOverdue2Paid.updatedPlan, [mOverdue2Paid.entry], '2026-12-15'),
      null,
    );

    // Weekly: paid >2 days left -> entry, <=2 days left (and not paid today) -> null
    const weekly = makePlan({
      id: 'w1',
      cadence: 'weekly',
      nextDueDate: '2026-12-10',
      scheduleAnchorDay: 10,
    });
    const wPaid = recordPlanPayment(weekly, { paidAt: '2026-12-10', id: 'e-w1', now: 4000 });
    assert.equal(wPaid.updatedPlan.nextDueDate, '2026-12-17');
    assert.equal(findLatestCyclePaymentEntry(wPaid.updatedPlan, [wPaid.entry], '2026-12-10')?.id, 'e-w1');
    assert.equal(findLatestCyclePaymentEntry(wPaid.updatedPlan, [wPaid.entry], '2026-12-14')?.id, 'e-w1'); // 3 days left
    assert.equal(findLatestCyclePaymentEntry(wPaid.updatedPlan, [wPaid.entry], '2026-12-15'), null); // 2 days left

    // Yearly: paid >14 days left -> entry, <=14 days left (and not paid today) -> null
    const yearly = makePlan({
      id: 'y1',
      cadence: 'yearly',
      nextDueDate: '2026-12-15',
      scheduleAnchorDay: 15,
    });
    const yPaid = recordPlanPayment(yearly, { paidAt: '2026-12-15', id: 'e-y1', now: 5000 });
    assert.equal(yPaid.updatedPlan.nextDueDate, '2027-12-15');
    assert.equal(findLatestCyclePaymentEntry(yPaid.updatedPlan, [yPaid.entry], '2027-11-30')?.id, 'e-y1'); // 15 days left
    assert.equal(findLatestCyclePaymentEntry(yPaid.updatedPlan, [yPaid.entry], '2027-12-01'), null); // 14 days left

    // Completed once plan -> returns matching entry; rollback restores active cleanly
    const once = makePlan({ id: 'o1', cadence: 'once', nextDueDate: '2026-12-10' });
    const oPaid = recordPlanPayment(once, { paidAt: '2026-12-10', id: 'e-o1', now: 6000 });
    assert.equal(oPaid.updatedPlan.status, 'completed');
    assert.equal(findLatestCyclePaymentEntry(oPaid.updatedPlan, [oPaid.entry], '2026-12-25')?.id, 'e-o1');
    const oRolled = rollbackPlanPayment(oPaid.updatedPlan, oPaid.entry, []);
    assert.equal(oRolled.status, 'active');
    assert.equal(oRolled.nextDueDate, '2026-12-10');
    assert.equal(findLatestCyclePaymentEntry(oRolled, [], '2026-12-25'), null);

    // Completed final installment -> returns matching entry; rollback restores active & decrements count
    const inst = makePlan({
      id: 'i1',
      cadence: 'monthly',
      nextDueDate: '2026-12-15',
      scheduleAnchorDay: 15,
      installmentTotal: 6,
      installmentPaid: 5,
    });
    const iPaid = recordPlanPayment(inst, { paidAt: '2026-12-15', id: 'e-i1', now: 7000 });
    assert.equal(iPaid.updatedPlan.status, 'completed');
    assert.equal(iPaid.updatedPlan.installmentPaid, 6);
    assert.equal(findLatestCyclePaymentEntry(iPaid.updatedPlan, [iPaid.entry], '2026-12-20')?.id, 'e-i1');
    const iRolled = rollbackPlanPayment(iPaid.updatedPlan, iPaid.entry, []);
    assert.equal(iRolled.status, 'active');
    assert.equal(iRolled.installmentPaid, 5);
    assert.equal(iRolled.nextDueDate, '2026-12-15');
    assert.equal(findLatestCyclePaymentEntry(iRolled, [], '2026-12-20'), null);

    // Picks latest entry by createdAt desc then paidAt desc
    const older = makeEntry({ id: 'old', planId: 'm1', forDueDate: '2026-10-15', paidAt: '2026-12-10', createdAt: 100 });
    const newer = makeEntry({ id: 'new', planId: 'm1', forDueDate: '2026-12-15', paidAt: '2026-12-05', createdAt: 200 });
    assert.equal(
      findLatestCyclePaymentEntry(mPaid.updatedPlan, [older, newer], '2026-12-10')?.id,
      'new',
    );
    const sameCreatedOlderPaid = makeEntry({ id: 'tie-old', planId: 'm1', forDueDate: '2026-10-15', paidAt: '2026-12-01', createdAt: 500 });
    const sameCreatedNewerPaid = makeEntry({ id: 'tie-new', planId: 'm1', forDueDate: '2026-12-15', paidAt: '2026-12-05', createdAt: 500 });
    assert.equal(
      findLatestCyclePaymentEntry(mPaid.updatedPlan, [sameCreatedOlderPaid, sameCreatedNewerPaid], '2026-12-10')?.id,
      'tie-new',
    );
    // Missing forDueDate -> null
    assert.equal(
      findLatestCyclePaymentEntry(
        mPaid.updatedPlan,
        [makeEntry({ id: 'no-for', planId: 'm1', forDueDate: undefined, paidAt: '2026-12-05', createdAt: 999 })],
        '2026-12-10',
      ),
      null,
    );
    // Mismatched forDueDate for completed plan -> null
    assert.equal(
      findLatestCyclePaymentEntry(
        oPaid.updatedPlan,
        [makeEntry({ id: 'wrong-due', planId: 'o1', forDueDate: '2026-11-10', paidAt: '2026-12-10', createdAt: 999 })],
        '2026-12-10',
      ),
      null,
    );
  });
});

describe('importIvoryAssistant', () => {
  it('parses v1 legacy decimal amounts and legacy logo IDs', () => {
    const v1Json = JSON.stringify({
      schemaVersion: 1,
      subscriptions: [
        {
          id: 'sub 1',
          name: 'YouTube',
          logoRef: 'youtube',
          amount: 57.99,
          currency: 'TRY',
          cadence: 'monthly',
          nextPaymentDate: '2026-12-20',
          status: 'active',
        },
        {
          id: 'sub-bad',
          name: '',
          amount: -10,
          currency: 'TRY',
          cadence: 'monthly',
          nextPaymentDate: 'bad',
        },
      ],
      payments: [
        {
          id: 'pay-1',
          subscriptionId: 'sub 1',
          subscriptionName: 'YouTube',
          amount: 57.99,
          currency: 'TRY',
          paidAt: '2026-11-20',
        },
      ],
    });

    const res = parseIvoryAssistantExport(v1Json);
    assert.equal(res.sourceVersion, 1);
    assert.equal(res.plans.length, 1);
    assert.equal(res.skippedSubscriptions, 1);
    assert.equal(res.plans[0].amountMinor, 5_799);
    assert.equal(res.plans[0].logoBrandId, 'youtube-premium');
    assert.equal(res.plans[0].siteDomain, 'youtube.com');
    assert.match(res.plans[0].id, /^[a-zA-Z0-9_-]{1,160}$/);
    assert.equal(res.entries.length, 1);
    assert.equal(res.entries[0].planId, res.plans[0].id);
  });

  it('parses v2 Google favicon URLs and v3 canonical records', () => {
    const v2Json = JSON.stringify({
      schemaVersion: 2,
      subscriptions: [
        {
          id: 'sub-v2',
          name: 'ChatGPT',
          logoRef: 'https://www.google.com/s2/favicons?domain=openai.com&sz=128',
          amountMinor: 2_000,
          currency: 'USD',
          cadence: 'monthly',
          nextPaymentDate: '2026-12-15',
          scheduleAnchorDay: 15,
          status: 'active',
          category: 'Yapay Zeka',
          paymentLabel: 'Kredi Kartı',
          note: 'Plus plan',
        },
      ],
      payments: [],
    });
    const r2 = parseIvoryAssistantExport(v2Json);
    assert.equal(r2.sourceVersion, 2);
    assert.equal(r2.plans[0].siteDomain, 'openai.com');
    assert.equal(r2.plans[0].logoBrandId, 'chatgpt-plus');

    const v3Json = JSON.stringify({
      schemaVersion: 3,
      subscriptions: [
        {
          id: 'sub-seed-netflix',
          name: 'Netflix',
          logoRef: 'netflix',
          amountMinor: 29_999,
          currency: 'TRY',
          cadence: 'monthly',
          nextPaymentDate: '2026-12-14',
          scheduleAnchorDay: 14,
          status: 'paused',
          category: 'Dizi & Film',
          paymentLabel: 'Sanal Kart',
          note: 'HD',
          createdAt: '2026-11-01T09:00:00Z',
          updatedAt: '2026-11-15T09:00:00Z',
        },
      ],
      payments: [
        {
          id: 'pay-seed-netflix-1',
          subscriptionId: 'sub-seed-netflix',
          subscriptionName: 'Netflix',
          amountMinor: 29_999,
          currency: 'TRY',
          paidAt: '2026-11-14',
          note: 'Önceki dönem',
          createdAt: '2026-11-14T09:00:00Z',
        },
      ],
    });
    const r3 = parseIvoryAssistantExport(v3Json);
    assert.equal(r3.sourceVersion, 3);
    assert.equal(r3.plans.length, 1);
    assert.equal(r3.plans[0].status, 'paused');
    assert.equal(r3.plans[0].logoBrandId, 'netflix');
    assert.equal(r3.entries.length, 1);
    assert.equal(r3.entries[0].note, 'Önceki dönem');
    assert.equal(r3.skippedPayments, 0);
  });

  it('rejects malformed JSON cleanly', () => {
    assert.throws(() => parseIvoryAssistantExport('{broken'));
  });
});

describe('fxRates & paymentNotifications helpers', () => {
  it('exposes sane FX defaults and notification keys', () => {
    assert.equal(DEFAULT_FX_RATES.base, 'TRY');
    assert.equal(DEFAULT_FX_RATES.ratesToTry.TRY, 1);
    assert.ok(DEFAULT_FX_RATES.ratesToTry.USD > 0);
    assert.equal(FX_STALE_MS, 6 * 60 * 60 * 1000);

    const plan = makePlan({ id: 'plan-xyz', nextDueDate: '2026-12-15' });
    const k1 = buildDailyNotificationKey(plan, '2026-12-10');
    const k2 = buildDailyNotificationKey(plan, '2026-12-10');
    const k3 = buildDailyNotificationKey(plan, '2026-12-11');
    assert.equal(k1, k2);
    assert.notEqual(k1, k3);
    assert.ok(k1.includes('plan-xyz'));
  });
});
