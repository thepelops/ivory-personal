import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { FxRatesCache, PaymentEntry, PaymentPlan } from '../src/types/payment.ts';
import { buildPaymentsBackupText } from '../src/utils/paymentExport.ts';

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

const FIXED_NOW = new Date(2026, 11, 28, 10, 30, 0);

function makePlan(overrides: Partial<PaymentPlan> = {}): PaymentPlan {
  return {
    id: 'plan-1',
    name: 'Netflix',
    amountMinor: 29_999,
    currency: 'TRY',
    cadence: 'monthly',
    nextDueDate: '2026-12-30',
    scheduleAnchorDay: 30,
    status: 'active',
    category: 'Dizi & Film',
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
    paidAt: '2026-12-01',
    forDueDate: '2026-12-01',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('buildPaymentsBackupText', () => {
  it('renders valid Markdown (.md) backup with summary, plans, history, and FX conversions', () => {
    const plans: PaymentPlan[] = [
      makePlan({ id: 'p1', name: 'Netflix', amountMinor: 20_000, currency: 'TRY', status: 'active' }),
      makePlan({
        id: 'p2',
        name: 'ChatGPT Plus',
        amountMinor: 2_000,
        currency: 'USD',
        cadence: 'monthly',
        nextDueDate: '2027-01-05',
        category: 'Yapay Zeka',
        status: 'active',
      }),
      makePlan({
        id: 'p3',
        name: 'Eski Abonelik | Deneme',
        amountMinor: 10_000,
        currency: 'TRY',
        status: 'paused',
        category: undefined,
      }),
      makePlan({
        id: 'p4',
        name: 'Telefon Taksiti',
        amountMinor: 50_000,
        currency: 'TRY',
        status: 'completed',
        installmentTotal: 6,
        installmentPaid: 6,
      }),
    ];
    const entries: PaymentEntry[] = [
      makeEntry({
        id: 'e1',
        planId: 'p1',
        planName: 'Netflix',
        amountMinor: 20_000,
        currency: 'TRY',
        paidAt: '2026-12-02',
        forDueDate: '2026-12-02',
        note: 'Aralık | karttan',
      }),
      makeEntry({
        id: 'e2',
        planId: 'p2',
        planName: 'ChatGPT Plus',
        amountMinor: 2_000,
        currency: 'USD',
        paidAt: '2026-12-05',
        forDueDate: '2026-12-05',
      }),
    ];

    const md = buildPaymentsBackupText({
      plans,
      entries,
      displayCurrency: 'TRY',
      rates: TEST_FX,
      format: 'md',
      now: FIXED_NOW,
    });

    assert.ok(md.includes('# Ivory Personal — Ödeme Yedeği'));
    assert.ok(md.includes('## Özet'));
    assert.ok(md.includes('## Ödeme Planları (4)'));
    assert.ok(md.includes('## Ödeme Geçmişi (2)'));
    // Monthly burden: 20_000 TRY + (2_000 * 40 = 80_000 TRY) = 100_000 TRY = ₺1.000,00
    assert.ok(md.includes('₺1.000,00'));
    // Multi-currency conversion shown for USD plan & entry
    assert.ok(md.includes('$20,00 (≈ ₺800,00)'));
    // Plan status counts
    assert.ok(md.includes('2 aktif · 1 duraklatılmış · 1 tamamlanan'));
    // Pipes in user text are escaped for valid Markdown tables
    assert.ok(md.includes('Eski Abonelik \\| Deneme'));
    assert.ok(md.includes('Aralık \\| karttan'));
    // Newest entry appears before older entry
    const chatGptHistoryIdx = md.indexOf('05.12.2026');
    const netflixHistoryIdx = md.indexOf('02.12.2026');
    assert.ok(chatGptHistoryIdx > 0 && netflixHistoryIdx > chatGptHistoryIdx);
  });

  it('renders readable aligned plain text (.txt) backup', () => {
    const plans: PaymentPlan[] = [
      makePlan({ id: 'p1', name: 'Spotify', amountMinor: 9_999, currency: 'TRY', category: 'Müzik' }),
    ];
    const entries: PaymentEntry[] = [
      makeEntry({
        id: 'e1',
        planId: 'p1',
        planName: 'Spotify',
        amountMinor: 9_999,
        currency: 'TRY',
        paidAt: '2026-12-10',
        note: 'Otomatik çekim',
      }),
    ];

    const txt = buildPaymentsBackupText({
      plans,
      entries,
      displayCurrency: 'TRY',
      rates: TEST_FX,
      format: 'txt',
      now: FIXED_NOW,
    });

    assert.ok(txt.includes('IVORY PERSONAL — ÖDEME YEDEĞİ'));
    assert.ok(txt.includes('ÖZET'));
    assert.ok(txt.includes('ÖDEME PLANLARI (1)'));
    assert.ok(txt.includes('ÖDEME GEÇMİŞİ (1)'));
    assert.ok(txt.includes('Spotify'));
    assert.ok(txt.includes('₺99,99'));
    assert.ok(txt.includes('Otomatik çekim'));
    assert.ok(!txt.includes('## '));
  });

  it('handles empty plans and entries cleanly in both formats', () => {
    const md = buildPaymentsBackupText({
      plans: [],
      entries: [],
      displayCurrency: 'EUR',
      rates: null,
      format: 'md',
      now: FIXED_NOW,
    });
    assert.ok(md.includes('**Varsayılan para birimi:** EUR'));
    assert.ok(md.includes('_Kayıtlı ödeme planı bulunmuyor._'));
    assert.ok(md.includes('_Kayıtlı ödeme geçmişi bulunmuyor._'));
    assert.ok(md.includes('0 aktif · 0 duraklatılmış · 0 tamamlanan'));

    const txt = buildPaymentsBackupText({
      plans: [],
      entries: [],
      displayCurrency: 'TRY',
      format: 'txt',
      now: FIXED_NOW,
    });
    assert.ok(txt.includes('Kayıtlı ödeme planı bulunmuyor.'));
    assert.ok(txt.includes('Kayıtlı ödeme geçmişi bulunmuyor.'));
  });
});
