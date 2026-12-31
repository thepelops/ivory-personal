import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Note } from '../src/types/note.ts';
import { MAX_AMOUNT_MINOR, type PaymentEntry, type PaymentPlan } from '../src/types/payment.ts';
import {
  canonical,
  createManifest,
  createRevision,
  materialize,
  readRevision,
  sha256,
  validatePayload,
} from '../src/personal/workspace/model.ts';
import {
  computeNotesFingerprint,
  computeShortCodeLocal,
  computeWorkspaceFingerprint,
  createLanSyncBundle,
  mergeIncomingPaymentEntries,
  mergeIncomingPaymentPlans,
  parseAndMergeLanSyncBundle,
  parseIncomingLanWirePayload,
  serializeLanWirePayload,
  verifyIncomingLogoAsset,
} from '../src/personal/workspace/lanSync.ts';
import { decryptText, encryptText } from '../src/utils/crypto.ts';
import { ensureAllFonts, ensureFont, ensureFonts } from '../src/utils/fonts.ts';

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: 'Test Not',
    content: 'İçerik',
    tags: [],
    isFavorite: false,
    isPinned: false,
    isLocked: false,
    createdAt: 1000,
    updatedAt: 2000,
    font: 'iosevka',
    mode: 'document',
    ...overrides,
  };
}

function makePlan(overrides: Partial<PaymentPlan> = {}): PaymentPlan {
  return {
    id: 'plan-netflix',
    name: 'Netflix',
    siteDomain: 'netflix.com',
    amountMinor: 29999,
    currency: 'TRY',
    cadence: 'monthly',
    nextDueDate: '2026-02-28',
    scheduleAnchorDay: 31,
    status: 'active',
    category: 'Eğlence',
    paymentLabel: 'Bonus **** 1234',
    reminderDaysBefore: 7,
    autoRenew: true,
    isTrial: false,
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<PaymentEntry> = {}): PaymentEntry {
  return {
    id: 'pay-1',
    planId: 'plan-netflix',
    planName: 'Netflix',
    amountMinor: 29999,
    currency: 'TRY',
    paidAt: '2026-01-31',
    forDueDate: '2026-01-31',
    note: 'Ocak ödemesi',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

describe('Revision-DAG validatePayload for payment entities', () => {
  it('accepts valid payment-plan and payment-entry payloads', async () => {
    const validLogoHash = await sha256(new Uint8Array([1, 2, 3, 4]));
    const plan = makePlan({
      logoAssetPath: `assets/${validLogoHash}.png`,
      logoMime: 'image/png',
      logoBrandId: 'netflix',
      installmentTotal: 12,
      installmentPaid: 3,
      amountMinor: 0,
    });
    assert.doesNotThrow(() => validatePayload({ kind: 'payment-plan', value: plan }));

    const entry = makeEntry();
    assert.doesNotThrow(() => validatePayload({ kind: 'payment-entry', value: entry }));
  });

  it('rejects invalid payment-plan fields', () => {
    const badCases: Array<Partial<PaymentPlan> & { label: string }> = [
      { label: 'empty name', name: '   ' },
      { label: 'negative amount', amountMinor: -1 },
      { label: 'float amount', amountMinor: 10.5 },
      { label: 'excessive amount', amountMinor: MAX_AMOUNT_MINOR + 1 },
      { label: 'invalid currency', currency: 'JPY' as PaymentPlan['currency'] },
      { label: 'invalid cadence', cadence: 'daily' as PaymentPlan['cadence'] },
      { label: 'invalid ISO date', nextDueDate: '2026-02-30' },
      { label: 'anchor day 0', scheduleAnchorDay: 0 },
      { label: 'anchor day 32', scheduleAnchorDay: 32 },
      { label: 'invalid status', status: 'archived' as PaymentPlan['status'] },
      { label: 'path traversal logo', logoAssetPath: '../assets/abc.png' },
      { label: 'uppercase logo hash', logoAssetPath: `assets/${'A'.repeat(64)}.png` },
      { label: 'non-finite updatedAt', updatedAt: Number.NaN },
      { label: 'negative reminderDaysBefore', reminderDaysBefore: -2 },
      { label: 'bad autoRenew type', autoRenew: 'yes' as unknown as boolean },
      { label: 'bad category type', category: 123 as unknown as string },
    ];

    for (const tc of badCases) {
      const { label, ...override } = tc;
      assert.throws(
        () => validatePayload({ kind: 'payment-plan', value: makePlan(override) }),
        `Expected payment-plan rejection for ${label}`,
      );
    }
  });

  it('rejects invalid payment-entry fields', () => {
    const badCases: Array<Partial<PaymentEntry> & { label: string }> = [
      { label: 'empty planId', planId: '' },
      { label: 'empty planName', planName: '  ' },
      { label: 'negative amount', amountMinor: -100 },
      { label: 'invalid currency', currency: 'CHF' as PaymentEntry['currency'] },
      { label: 'invalid paidAt date', paidAt: '2026-13-01' },
      { label: 'invalid forDueDate', forDueDate: '2025-02-29' },
      { label: 'bad note type', note: 42 as unknown as string },
      { label: 'non-finite createdAt', createdAt: Number.POSITIVE_INFINITY },
    ];

    for (const tc of badCases) {
      const { label, ...override } = tc;
      assert.throws(
        () => validatePayload({ kind: 'payment-entry', value: makeEntry(override) }),
        `Expected payment-entry rejection for ${label}`,
      );
    }
  });

  it('round-trips createRevision, readRevision, and materialize for plans and entries', async () => {
    const manifest = createManifest('Ödeme Alanı');
    const deviceId = 'device-a';
    const plan = makePlan();
    const entry = makeEntry();

    const r1 = await createRevision(manifest.workspaceId, { kind: 'payment-plan', value: plan }, [], deviceId);
    const parsedR1 = await readRevision(canonical(r1), manifest.workspaceId);
    assert.ok(parsedR1);
    assert.deepEqual(parsedR1.payload, { kind: 'payment-plan', value: plan });

    // Tampered integrity must be rejected
    const tampered = { ...parsedR1, payload: { kind: 'payment-plan', value: { ...plan, amountMinor: 1 } } };
    assert.equal(await readRevision(canonical(tampered), manifest.workspaceId), null);

    const r2 = await createRevision(
      manifest.workspaceId,
      { kind: 'payment-plan', value: { ...plan, amountMinor: 34999, updatedAt: 3000 } },
      [r1.revisionId],
      deviceId,
    );
    const e1 = await createRevision(manifest.workspaceId, { kind: 'payment-entry', value: entry }, [], deviceId);
    const e2 = await createRevision(manifest.workspaceId, { kind: 'payment-entry', value: entry }, [e1.revisionId], deviceId, true);

    const states = materialize([r1, r2, e1, e2]);
    const planState = states.get(plan.id);
    assert.ok(planState);
    assert.equal(planState.conflicted, false);
    assert.equal(planState.heads.length, 1);
    assert.equal(planState.heads[0].revisionId, r2.revisionId);
    assert.equal(planState.heads[0].payload.kind, 'payment-plan');
    if (planState.heads[0].payload.kind === 'payment-plan') {
      assert.equal(planState.heads[0].payload.value.amountMinor, 34999);
    }

    const entryState = states.get(entry.id);
    assert.ok(entryState);
    assert.equal(entryState.heads[0].deleted, true);
  });
});

describe('LAN Sync v1/v2 envelopes, merging, bundles, and logo verification', () => {
  it('parses legacy v1 Note[] arrays cleanly', () => {
    const note = makeNote();
    const parsed = parseIncomingLanWirePayload(JSON.stringify([note]));
    assert.equal(parsed.version, 1);
    assert.equal(parsed.notes.length, 1);
    assert.equal(parsed.notes[0].id, note.id);
    assert.deepEqual(parsed.paymentPlans, []);
    assert.deepEqual(parsed.paymentEntries, []);
    assert.deepEqual(parsed.logoAssets, {});
  });

  it('round-trips v2 wire envelope and filters malformed items', async () => {
    const note = makeNote();
    const plan = makePlan();
    const entry = makeEntry();
    const validBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const validHash = await sha256(validBytes);
    const validPath = `assets/${validHash}.png`;
    const base64 = Buffer.from(validBytes).toString('base64');

    const raw = serializeLanWirePayload(
      [note],
      [plan],
      [entry],
      { [validPath]: { mime: 'image/png', data: base64 } },
    );
    const parsed = parseIncomingLanWirePayload(raw);
    assert.equal(parsed.version, 2);
    assert.equal(parsed.notes.length, 1);
    assert.equal(parsed.paymentPlans.length, 1);
    assert.equal(parsed.paymentEntries.length, 1);
    assert.equal(parsed.logoAssets[validPath]?.mime, 'image/png');

    // Malformed entries should be filtered out without throwing
    const noisy = JSON.stringify({
      version: 2,
      notes: [note, { broken: true }],
      paymentPlans: [plan, { id: 'bad', name: 'Bad', amountMinor: -5 }],
      paymentEntries: [entry, { id: 'bad-e', planId: '', paidAt: 'invalid' }],
      logoAssets: {
        [validPath]: { mime: 'image/png', data: base64 },
        '../evil.png': { mime: 'image/png', data: base64 },
      },
    });
    const cleaned = parseIncomingLanWirePayload(noisy);
    assert.equal(cleaned.notes.length, 1);
    assert.equal(cleaned.paymentPlans.length, 1);
    assert.equal(cleaned.paymentEntries.length, 1);
    assert.deepEqual(Object.keys(cleaned.logoAssets), [validPath]);

    assert.throws(() => parseIncomingLanWirePayload('{not json'));
  });

  it('merges plans and entries using LWW while respecting deletion tombstones', () => {
    const existingPlan = makePlan({ id: 'p-1', amountMinor: 10000, updatedAt: 2000 });
    const incomingNewer = makePlan({ id: 'p-1', amountMinor: 15000, updatedAt: 3000 });
    const incomingStale = makePlan({ id: 'p-1', amountMinor: 9000, updatedAt: 1500 });
    const incomingDeleted = makePlan({ id: 'p-del', updatedAt: 2000 });
    const incomingResurrected = makePlan({ id: 'p-del-2', updatedAt: 4000 });
    const incomingAdded = makePlan({ id: 'p-new', updatedAt: 2500 });

    const tombstones = new Map<string, number>([
      ['p-del', 2500],
      ['p-del-2', 3000],
    ]);

    const planMerge = mergeIncomingPaymentPlans(
      [incomingStale, incomingNewer, incomingDeleted, incomingResurrected, incomingAdded],
      [existingPlan],
      tombstones,
    );
    assert.equal(planMerge.addedCount, 2); // p-del-2 (newer than tombstone) + p-new
    assert.equal(planMerge.updatedCount, 1); // p-1
    assert.equal(planMerge.mergedPlans.find(p => p.id === 'p-1')?.amountMinor, 15000);
    assert.equal(planMerge.mergedPlans.find(p => p.id === 'p-del'), undefined);
    assert.ok(planMerge.mergedPlans.find(p => p.id === 'p-del-2'));

    const existingEntry = makeEntry({ id: 'e-1', amountMinor: 10000, updatedAt: 2000 });
    const entryMerge = mergeIncomingPaymentEntries(
      [
        makeEntry({ id: 'e-1', amountMinor: 12000, updatedAt: 1999 }),
        makeEntry({ id: 'e-1', amountMinor: 13000, updatedAt: 2500 }),
        makeEntry({ id: 'e-del', updatedAt: 5000 }),
        makeEntry({ id: 'e-new', updatedAt: 2100 }),
      ],
      [existingEntry],
      new Set(['e-del']),
    );
    assert.equal(entryMerge.addedCount, 1);
    assert.equal(entryMerge.updatedCount, 1);
    assert.equal(entryMerge.mergedEntries.find(e => e.id === 'e-1')?.amountMinor, 13000);
    assert.equal(entryMerge.mergedEntries.find(e => e.id === 'e-del'), undefined);
  });

  it('decrypts and merges both v1 and v2 encrypted LAN sync bundles', async () => {
    const pin = '482910';
    const note = makeNote({ id: 'n-1', updatedAt: 2000 });
    const plan = makePlan({ id: 'p-1', updatedAt: 2500 });
    const entry = makeEntry({ id: 'e-1', updatedAt: 2600 });

    // v1 bundle without payment fields
    const v1Cipher = await encryptText(
      JSON.stringify({ version: 1, deviceName: 'Eski Telefon', timestamp: 1000, notes: [note] }),
      pin,
    );
    const v1Result = await parseAndMergeLanSyncBundle(v1Cipher, pin, []);
    assert.equal(v1Result.deviceName, 'Eski Telefon');
    assert.equal(v1Result.addedCount, 1);
    assert.equal(v1Result.addedPlansCount, 0);
    assert.equal(v1Result.addedEntriesCount, 0);
    assert.deepEqual(v1Result.mergedPaymentPlans, []);
    assert.deepEqual(v1Result.mergedPaymentEntries, []);

    // v2 bundle with plans, entries, and logo asset
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);
    const logoPath = `assets/${await sha256(pngBytes)}.png`;
    const logoBase64 = Buffer.from(pngBytes).toString('base64');

    const v2Cipher = await createLanSyncBundle([note], 'Yeni Laptop', pin, {
      paymentPlans: [plan],
      paymentEntries: [entry],
      logoAssets: { [logoPath]: { mime: 'image/png', data: logoBase64 } },
    });
    const v2Result = await parseAndMergeLanSyncBundle(
      v2Cipher,
      pin,
      [],
      undefined,
      {
        paymentPlans: [],
        paymentEntries: [],
        deletedIds: new Map([['e-deleted', 9999]]),
      },
    );
    assert.equal(v2Result.deviceName, 'Yeni Laptop');
    assert.equal(v2Result.addedCount, 1);
    assert.equal(v2Result.addedPlansCount, 1);
    assert.equal(v2Result.addedEntriesCount, 1);
    assert.equal(v2Result.logoAssets[logoPath]?.data, logoBase64);
  });

  it('verifies incoming logo asset SHA-256 and rejects tampering or traversal', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 99]);
    const hash = await sha256(bytes);
    const validPath = `assets/${hash}.png`;
    const validBase64 = Buffer.from(bytes).toString('base64');

    const verified = await verifyIncomingLogoAsset(validPath, validBase64);
    assert.ok(verified);
    assert.deepEqual(verified, bytes);

    const tamperedBytes = new Uint8Array([...bytes]);
    tamperedBytes[tamperedBytes.length - 1] = 0;
    const tamperedBase64 = Buffer.from(tamperedBytes).toString('base64');
    assert.equal(await verifyIncomingLogoAsset(validPath, tamperedBase64), null);

    assert.equal(await verifyIncomingLogoAsset(`../assets/${hash}.png`, validBase64), null);
    assert.equal(await verifyIncomingLogoAsset('assets/not-a-hash.png', validBase64), null);
    assert.equal(await verifyIncomingLogoAsset(validPath, '%%%invalid%%%'), null);
  });

  it('computes workspace fingerprint sensitive to plans and entries while keeping notes fingerprint', () => {
    const notes = [makeNote()];
    const p1 = makePlan({ id: 'p-1', amountMinor: 1000, updatedAt: 100 });
    const p2 = makePlan({ id: 'p-1', amountMinor: 2000, updatedAt: 200 });
    const e1 = makeEntry({ id: 'e-1', amountMinor: 1000, updatedAt: 100 });
    const e2 = makeEntry({ id: 'e-1', amountMinor: 1500, updatedAt: 100 });

    assert.ok(computeNotesFingerprint(notes).length > 0);

    const base = computeWorkspaceFingerprint(notes, [p1], [e1]);
    assert.notEqual(base, computeWorkspaceFingerprint(notes, [p2], [e1]));
    assert.notEqual(base, computeWorkspaceFingerprint(notes, [p1], [e2]));
    assert.notEqual(base, computeWorkspaceFingerprint(notes, [], [e1]));
    assert.notEqual(base, computeWorkspaceFingerprint(notes, [p1], []));
    assert.equal(base, computeWorkspaceFingerprint(notes, [p1], [e1]));
  });

  it('computes shortCode matching Rust SHA-256 big-endian u32 % 1_000_000 formula', async () => {
    const vectors = ['', 'abc', 'ivory-device-001', 'cihaz-türkçe-ğüşiöç'];
    for (const deviceId of vectors) {
      const digestHex = await sha256(new TextEncoder().encode(deviceId));
      const firstWord = Number.parseInt(digestHex.slice(0, 8), 16) >>> 0;
      const raw = firstWord % 1_000_000;
      const expected = `${String(Math.floor(raw / 1000)).padStart(3, '0')} ${String(raw % 1000).padStart(3, '0')}`;
      assert.equal(computeShortCodeLocal(deviceId), expected);
    }
    // Known SHA-256("abc") starts with 0xba7816bf = 3128432319 -> % 1_000_000 = 432319 -> "432 319"
    assert.equal(computeShortCodeLocal('abc'), '432 319');
  });

  it('rejects unsafe IDs in incoming payment plans and entries', () => {
    const unsafeIds = ['../evil', 'plan with space', 'a'.repeat(161), 'plan/slash', 'id:colon'];
    const badPlans = unsafeIds.map(id => makePlan({ id }));
    const badEntries = [
      ...unsafeIds.map(id => makeEntry({ id })),
      makeEntry({ id: 'entry-ok', planId: '../bad-plan' }),
      makeEntry({ id: 'entry-ok-2', planId: 'a'.repeat(161) }),
    ];
    const validPlan = makePlan({ id: 'plan_ok-1' });
    const validEntry = makeEntry({ id: 'entry_ok-1', planId: 'plan_ok-1' });

    const parsed = parseIncomingLanWirePayload(JSON.stringify({
      version: 2,
      notes: [],
      paymentPlans: [...badPlans, validPlan],
      paymentEntries: [...badEntries, validEntry],
    }));
    assert.deepEqual(parsed.paymentPlans.map(p => p.id), ['plan_ok-1']);
    assert.deepEqual(parsed.paymentEntries.map(e => e.id), ['entry_ok-1']);
  });

  it('decryptText trims surrounding whitespace on base64 input', async () => {
    const cipher = await encryptText('merhaba dünya', 'test-pin');
    const decrypted = await decryptText(`  \n\t${cipher}\r\n  `, 'test-pin');
    assert.equal(decrypted, 'merhaba dünya');
  });

  it('ensureFonts family never injects remote stylesheet link tags', () => {
    const appended: unknown[] = [];
    const prevDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      baseURI: 'http://localhost/',
      head: { appendChild: (el: unknown) => appended.push(el) },
      createElement: () => ({ rel: '', href: '', onerror: null, remove() {} }),
      querySelectorAll: () => [],
    };
    try {
      ensureFont('sans');
      ensureFonts(['serif', 'mono', 'caveat']);
      ensureAllFonts();
      assert.equal(appended.length, 0);
    } finally {
      if (prevDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = prevDocument;
      }
    }
  });
});
