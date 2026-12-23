import { test, expect } from '@playwright/test';
import { createManifest, createRevision, readRevision, readManifest, materialize } from '../src/personal/workspace/model';
import type { Note } from '../src/types/note';

const note: Note = { id: 'note-1', title: 'Türkçe not', content: 'İlk fikir', tags: [], isFavorite: false, isPinned: false, isLocked: false, createdAt: 1, updatedAt: 1, font: 'mono', mode: 'document' };
const manifest = createManifest('Kişisel');
const revision = (parents: string[] = [], content = 'İlk fikir', deleted = false) => createRevision(manifest.workspaceId, { kind: 'note', value: { ...note, content } }, parents, 'device-a', deleted);

test('revision validates integrity, workspace, schema and path-safe identities', async () => {
  const r = await revision();
  expect(await readRevision(JSON.stringify(r), manifest.workspaceId)).toEqual(r);
  expect(await readRevision(JSON.stringify({ ...r, payload: { ...r.payload, value: { ...note, content: 'değiştirildi' } } }), manifest.workspaceId)).toBeNull();
  expect(await readRevision(JSON.stringify(r), 'another-workspace')).toBeNull();
  expect(await readRevision('{', manifest.workspaceId)).toBeNull();
  await expect(createRevision(manifest.workspaceId, { kind: 'note', value: { ...note, id: '../outside' } }, [], 'device-a')).rejects.toThrow();
  expect(() => readManifest(JSON.stringify({ ...manifest, schemaVersion: 2 }))).toThrow(/sürüm/);
});

test('concurrent heads and deletion/edit conflicts preserve both versions regardless of timestamps', async () => {
  const base = await revision();
  const edit = await revision([base.revisionId], 'PC');
  const phone = await revision([base.revisionId], 'Telefon');
  const trash = await revision([base.revisionId], 'İlk fikir', true);
  const result = materialize([base, edit, phone, trash, edit]);
  expect(result.get(note.id)?.heads).toHaveLength(3);
  expect(result.get(note.id)?.conflicted).toBe(true);
  const resolution = await revision([edit.revisionId, phone.revisionId, trash.revisionId], 'Birleştirilmiş');
  expect(materialize([base, edit, phone, trash, resolution]).get(note.id)?.heads).toEqual([resolution]);
});

test('missing ancestors wait without replacing the last complete revision', async () => {
  const base = await revision();
  const parent = await revision([base.revisionId], 'İkinci');
  const child = await revision([parent.revisionId], 'Üçüncü');
  const waiting = materialize([base, child]).get(note.id)!;
  expect(waiting.heads).toEqual([base]);
  expect(waiting.pending).toEqual([child]);
  expect(materialize([base, parent, child]).get(note.id)?.heads).toEqual([child]);
});
