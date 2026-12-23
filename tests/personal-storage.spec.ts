import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => { await page.goto('/tests/canvas.html'); });

test('durable local commit survives restart and failed folder publication retries', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const engine = await WorkspaceEngine.create('Çalışmalar');
    const note = { id: 'queued-note', title: 'Kayıt', content: 'Kalıcı metin', mode: 'document', font: 'mono', tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1 };
    await engine.commit({ kind: 'note', value: note });
    const files = new Map<string, Uint8Array>();
    let fail = true;
    const folder = { name: 'test', read: async (p: string) => files.get(p), list: async () => [...files.keys()], write: async (p: string, bytes: Uint8Array) => { if (fail) throw new Error('Disk dolu'); files.set(p, bytes); } };
    await engine.attach(folder);
    await engine.publish().catch(() => undefined);
    const reopened = await WorkspaceEngine.open(engine.manifest);
    const pending = await reopened.pendingCount();
    const content = (await reopened.snapshot()).get(note.id)!.heads[0].payload.value.content;
    fail = false;
    await reopened.attach(folder);
    await reopened.publish();
    return { pending, content, after: await reopened.pendingCount(), fileCount: files.size };
  });
  expect(result.pending).toBe(2);
  expect(result.content).toBe('Kalıcı metin');
  expect(result.after).toBe(0);
  expect(result.fileCount).toBe(2);
});

test('incoming invalid files and foreign workspace never overwrite durable data', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { createManifest, encode } = await import('/src/personal/workspace/model.ts');
    const engine = await WorkspaceEngine.create('Tek');
    const note = { id: 'valid-note', title: 'Not', content: 'Korunan', mode: 'document', font: 'mono', tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1 };
    await engine.commit({ kind: 'note', value: note });
    const files = new Map([['workspace.json', encode(engine.manifest)], ['records/bad/revisions/bad.json', new TextEncoder().encode('{')]]);
    const folder = { name: 'test', read: async (p: string) => files.get(p), list: async () => [...files.keys()], write: async (p: string, b: Uint8Array) => { files.set(p, b); } };
    await engine.attach(folder);
    const warnings = await engine.scan();
    files.set('workspace.json', encode(createManifest('Başka')));
    const error = await engine.publish().then(() => '', (e: Error) => e.message);
    return { warnings, error, content: (await engine.snapshot()).get(note.id)!.heads[0].payload.value.content };
  });
  expect(result.warnings).toHaveLength(1);
  expect(result.error).toContain('farklı');
  expect(result.content).toBe('Korunan');
});

test('partial owned revision output can retry without overwriting a different valid revision', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { encode } = await import('/src/personal/workspace/model.ts');
    const engine = await WorkspaceEngine.create('Kesinti');
    await engine.commit({ kind: 'folder', value: { id: 'f', name: 'Kalıcı' } });
    const files = new Map([['workspace.json', encode(engine.manifest)]]);
    let fail = true;
    const folder = { name: 'test', read: async (p: string) => files.get(p), list: async () => [...files.keys()], write: async (p: string, bytes: Uint8Array) => { if (fail && p.startsWith('records/')) { files.set(p, bytes.slice(0, 10)); throw new Error('Kesildi'); } files.set(p, bytes); } };
    await engine.attach(folder); await engine.publish().catch(() => undefined); fail = false;
    const error = await engine.publish().then(() => '', (e: Error) => e.message);
    return { error, pending: await engine.pendingCount() };
  });
  expect(result.error).toBe('');
  expect(result.pending).toBe(0);
});

test('resolution refuses a head which arrived after the compared set', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const engine = await WorkspaceEngine.create('Çakışma');
    const base = await engine.commit({ kind: 'folder', value: { id: 'f', name: 'Temel' } });
    const one = await engine.commit({ kind: 'folder', value: { id: 'f', name: 'Bir' } }, [base.revisionId]);
    const two = await engine.commit({ kind: 'folder', value: { id: 'f', name: 'İki' } }, [base.revisionId]);
    await engine.commit({ kind: 'folder', value: { id: 'f', name: 'Görülmedi' } }, [base.revisionId]);
    const error = await engine.commit(one.payload, [one.revisionId, two.revisionId], false, [one.revisionId, two.revisionId]).then(() => '', (e: Error) => e.message);
    return { error, heads: (await engine.snapshot()).get('f').heads.length };
  });
  expect(result.error).toContain('yeni sürüm');
  expect(result.heads).toBe(3);
});

test('unpublished auto-save revisions coalesce without orphan chains while published revisions stay immutable', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const engine = await WorkspaceEngine.create('Birleştirme');
    const baseNote = { id: 'coalesce-note', title: 'Taslak', content: 'Adım 1', mode: 'document' as const, font: 'mono' as const, tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1 };
    const r1 = await engine.commit({ kind: 'note', value: baseNote }, undefined, false, undefined, { coalesceWindowMs: 45_000 });
    const r2 = await engine.commit({ kind: 'note', value: { ...baseNote, content: 'Adım 2', updatedAt: 2 } }, [r1.revisionId], false, undefined, { coalesceWindowMs: 45_000 });
    const r3 = await engine.commit({ kind: 'note', value: { ...baseNote, content: 'Adım 3', updatedAt: 3 } }, [r2.revisionId], false, undefined, { coalesceWindowMs: 45_000 });
    const beforePublishCount = (await engine.revisions()).length;

    const files = new Map<string, Uint8Array>();
    const folder = { name: 'test', read: async (p: string) => files.get(p), list: async () => [...files.keys()], write: async (p: string, bytes: Uint8Array) => { files.set(p, bytes); } };
    await engine.attach(folder);
    await engine.publish();

    const r4 = await engine.commit({ kind: 'note', value: { ...baseNote, content: 'Adım 4', updatedAt: 4 } }, [r3.revisionId], false, undefined, { coalesceWindowMs: 45_000 });
    const r5 = await engine.commit({ kind: 'note', value: { ...baseNote, content: 'Adım 5', updatedAt: 5 } }, [r4.revisionId], false, undefined, { coalesceWindowMs: 45_000 });
    const afterPublishRevisions = await engine.revisions();
    const state = (await engine.snapshot()).get('coalesce-note')!;
    return {
      beforePublishCount,
      afterPublishCount: afterPublishRevisions.length,
      headContent: (state.heads[0].payload.value as typeof baseNote).content,
      headParents: state.heads[0].parentRevisionIds,
      publishedRevId: r3.revisionId,
      finalRevId: r5.revisionId,
      pendingOrphans: state.pending.length,
    };
  });
  expect(result.beforePublishCount).toBe(1);
  expect(result.afterPublishCount).toBe(2);
  expect(result.headContent).toBe('Adım 5');
  expect(result.headParents).toEqual([result.publishedRevId]);
  expect(result.pendingOrphans).toBe(0);
});
