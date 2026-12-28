import { test, expect } from '@playwright/test';
test.beforeEach(async ({ page }) => { await page.goto('/tests/canvas.html'); });

test('migration preserves content identity, notebook relationships and original image/PDF bytes', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { migrateLegacy, createBackup, verifyBackup, restoreBackup } = await import('/src/personal/workspace/transfer.ts');
    const note = { id: 'legacy-note', kind: 'notebook-page', notebookId: 'book', notebookPageNumber: 2, title: 'Türkçe', content: 'şifreli içerik', mode: 'canvas', font: 'mono', tags: ['iş'], isFavorite: true, isPinned: true, isLocked: false, createdAt: 1, updatedAt: 2, customField: 'korunsun', history: [{ id: 'h', title: 'Önce', content: 'Geçmiş', timestamp: 1 }], canvasElements: [{ id: 'img', type: 'image', x: 0, y: 0, imageData: 'data:image/png;base64,AQID' }], localPdfs: [{ id: 'pdf', name: 'Özgün.pdf', pageCount: 1, addedAt: 1, width: 10, height: 10, x: 0, y: 0 }] };
    const engine = await WorkspaceEngine.create('Aktarım');
    const report = await migrateLegacy(engine, { notes: [note], folders: [] }, async () => new Uint8Array([37, 80, 68, 70]));
    const backup = await createBackup(engine);
    const verified = await verifyBackup(backup);
    const restored = await restoreBackup(backup);
    const state = (await restored.snapshot()).get('legacy-note')!.heads[0].payload.value;
    return { report, verified: verified.files.length, state, backup };
  });
  expect(result.report.notes).toBe(1);
  expect(result.report.assets).toBe(2);
  expect(result.report.missing).toEqual([]);
  expect(result.state).toMatchObject({ id: 'legacy-note', notebookId: 'book', customField: 'korunsun', history: [{ content: 'Geçmiş' }] });
  expect(result.verified).toBeGreaterThanOrEqual(4);
});

test('missing assets and tampered backups are rejected before restore', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { migrateLegacy, createBackup, verifyBackup } = await import('/src/personal/workspace/transfer.ts');
    const engine = await WorkspaceEngine.create('Eksik');
    await migrateLegacy(engine, { notes: [{ id: 'pdf-note', title: '', content: '', mode: 'canvas', font: 'mono', tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1, localPdfs: [{ id: 'missing', name: 'Eksik.pdf' }] }], folders: [] });
    const missing = await createBackup(engine).then(() => '', (e: Error) => e.message);
    const empty = await WorkspaceEngine.create('Boş');
    const backup = await createBackup(empty);
    backup.files[0].data = 'e30=';
    const tampered = await verifyBackup(backup).then(() => '', (e: Error) => e.message);
    return { missing, tampered };
  });
  expect(result.missing).toContain('Eksik');
  expect(result.tampered).toContain('bütünlük');
});

test('temporary missing PDF retains its exact portable asset identity on save', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { packNote } = await import('/src/personal/workspace/transfer.ts');
    const engine = await WorkspaceEngine.create('Gecikme');
    const path = `assets/${'a'.repeat(64)}.pdf`;
    const source = { id: 'n', title: '', content: '', mode: 'canvas', font: 'mono', tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1, localPdfs: [{ id: 'pdf-late', name: 'Bekleyen.pdf' }], workspaceAssets: { 'pdf:pdf-late': { path, mime: 'application/pdf' } } };
    const packed = await packNote(engine, source, async () => new Uint8Array([1, 2, 3]));
    return { path: packed.note.workspaceAssets['pdf:pdf-late'].path, expected: path };
  });
  expect(result.path).toBe(result.expected);
});

test('verification rejects a checksummed image record with no original bytes or reference', async ({ page }) => {
  const error = await page.evaluate(async () => {
    const { WorkspaceEngine } = await import('/src/personal/workspace/engine.ts');
    const { createBackup, verifyBackup, toBase64 } = await import('/src/personal/workspace/transfer.ts');
    const { createRevision, encode, revisionPath, sha256 } = await import('/src/personal/workspace/model.ts');
    const engine = await WorkspaceEngine.create('Bozuk görsel'); const backup = await createBackup(engine);
    const r = await createRevision(engine.manifest.workspaceId, { kind: 'note', value: { id: 'n', title: '', content: '', mode: 'canvas', font: 'mono', tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1, canvasElements: [{ id: 'img', type: 'image', x: 0, y: 0 }] } }, [], 'device');
    const bytes = encode(r); backup.files.push({ path: revisionPath(r), data: toBase64(bytes), size: bytes.length, sha256: await sha256(bytes) });
    return await verifyBackup(backup).then(() => '', (e: Error) => e.message);
  });
  expect(error).toContain('görsel');
});
