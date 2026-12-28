import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Note } from '../src/types/note.ts';
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  extractTasks,
  mergeUnifiedTasks,
  summarizeTasks,
  type TaskRecord,
} from '../src/utils/tasks.ts';
import {
  createManifest,
  createRevision,
  materialize,
  readRevision,
  validatePayload,
} from '../src/personal/workspace/model.ts';
import {
  computeWorkspaceFingerprint,
  createLanSyncBundle,
  mergeIncomingTasks,
  parseAndMergeLanSyncBundle,
  parseIncomingLanWirePayload,
  serializeLanWirePayload,
} from '../src/personal/workspace/lanSync.ts';

function makeTask(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: 'task-1',
    title: 'Görev başlığı',
    status: 'todo',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: 'Test Not',
    content: '- [ ] Not görevi\n- [x] Biten not görevi\n- [ ] Aktif iş #inprogress',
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

describe('TaskRecord Revision-DAG validation and lifecycle', () => {
  it('validates minimal and full TaskRecord payloads and rejects invalid fields', () => {
    const minimal = makeTask();
    assert.doesNotThrow(() => validatePayload({ kind: 'task', value: minimal }));

    const full = makeTask({
      id: 'task-full',
      description: 'Detaylı açıklama',
      status: 'inprogress',
      dueDate: '2026-12-31',
      priority: 'high',
      linkedNoteId: 'note-1',
      order: 2,
      deleted: false,
    });
    assert.doesNotThrow(() => validatePayload({ kind: 'task', value: full }));

    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ title: '   ' }) }));
    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ title: 'a'.repeat(MAX_TASK_TITLE_LENGTH + 1) }) }));
    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ description: 'a'.repeat(MAX_TASK_DESCRIPTION_LENGTH + 1) }) }));
    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ status: 'unknown' as TaskRecord['status'] }) }));
    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ priority: 'urgent' as TaskRecord['priority'] }) }));
    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ dueDate: '2026-02-30' }) }));
    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ linkedNoteId: '../evil' }) }));
    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ order: Number.NaN }) }));
    assert.throws(() => validatePayload({ kind: 'task', value: makeTask({ createdAt: Number.POSITIVE_INFINITY }) }));
  });

  it('round-trips task revisions and tombstones through Revision-DAG', async () => {
    const manifest = createManifest('Görev Test');
    const created = await createRevision(manifest.workspaceId, { kind: 'task', value: makeTask() }, [], 'device-a');
    const parsed = await readRevision(JSON.stringify(created), manifest.workspaceId);
    assert.ok(parsed);
    assert.equal(parsed.payload.kind, 'task');

    const deleted = await createRevision(
      manifest.workspaceId,
      { kind: 'task', value: makeTask({ deleted: true, updatedAt: 3000 }) },
      [created.revisionId],
      'device-a',
      true,
    );

    const states = materialize([created, deleted]);
    const state = states.get('task-1');
    assert.ok(state);
    assert.equal(state.heads.length, 1);
    assert.equal(state.heads[0].deleted, true);
  });
});

describe('Unified task helpers', () => {
  it('separates first-class tasks and note checkboxes and summarizes counts accurately', () => {
    const notes = [
      makeNote(),
      makeNote({ id: 'trashed-note', isTrashed: true, content: '- [ ] Silinmiş not görevi' }),
      makeNote({ id: 'locked-note', isLocked: true, content: '- [ ] Kilitli not görevi' }),
    ];
    const records: TaskRecord[] = [
      makeTask({ id: 't-1', title: 'Geciken görev', status: 'todo', dueDate: '2026-01-01', linkedNoteId: 'note-1', order: 1 }),
      makeTask({ id: 't-2', title: 'Tamamlanan doğrudan', status: 'completed', order: 2 }),
      makeTask({ id: 't-3', title: 'Silinmiş görev', status: 'todo', deleted: true }),
    ];

    assert.equal(extractTasks(notes).length, 3);

    const unified = mergeUnifiedTasks(records, notes);
    assert.equal(unified.length, 5);
    assert.equal(unified.filter(i => i.source === 'task').length, 2);
    assert.equal(unified.filter(i => i.source === 'note').length, 3);
    assert.equal(unified[0].linkedNoteTitle, 'Test Not');

    const summary = summarizeTasks(records, notes, '2026-12-28');
    assert.deepEqual(summary, {
      total: 5,
      todo: 2,
      inProgress: 1,
      completed: 2,
      open: 3,
      overdue: 1,
    });
  });
});

describe('LAN Sync tasks support & backward compatibility', () => {
  it('keeps v1 Note[] and v2 envelopes without tasks backward-compatible', () => {
    const note = makeNote();
    const v1 = parseIncomingLanWirePayload(JSON.stringify([note]));
    assert.equal(v1.version, 1);
    assert.deepEqual(v1.tasks, []);

    const v2NoTasks = parseIncomingLanWirePayload(JSON.stringify({
      version: 2,
      notes: [note],
      paymentPlans: [],
      paymentEntries: [],
    }));
    assert.equal(v2NoTasks.version, 2);
    assert.deepEqual(v2NoTasks.tasks, []);

    const task = makeTask({ id: 't-wire', priority: 'medium', dueDate: '2026-12-30' });
    const raw = serializeLanWirePayload([note], [], [], undefined, [task]);
    const parsed = parseIncomingLanWirePayload(raw);
    assert.equal(parsed.version, 2);
    assert.equal(parsed.tasks.length, 1);
    assert.equal(parsed.tasks[0].id, 't-wire');
    assert.equal(parsed.tasks[0].priority, 'medium');
  });

  it('filters invalid incoming tasks and merges using LWW + tombstones', () => {
    const existing = [
      makeTask({ id: 't-1', title: 'Eski', updatedAt: 2000 }),
      makeTask({ id: 't-2', title: 'Daha güncel lokal', updatedAt: 5000 }),
    ];
    const incoming = [
      makeTask({ id: 't-1', title: 'Yeni', updatedAt: 3000 }),
      makeTask({ id: 't-2', title: 'Eski gelen', updatedAt: 4000 }),
      makeTask({ id: 't-new', title: 'Taze görev', updatedAt: 2500 }),
      makeTask({ id: 't-dead', title: 'Silinmişten dönmesin', updatedAt: 1000 }),
      makeTask({ id: '../bad', title: 'Geçersiz kimlik', updatedAt: 9999 }),
    ];
    const tombstones = new Map<string, number>([['t-dead', 2000]]);

    const res = mergeIncomingTasks(incoming, existing, tombstones);
    assert.equal(res.addedCount, 1);
    assert.equal(res.updatedCount, 1);
    assert.equal(res.mergedTasks.find(t => t.id === 't-1')?.title, 'Yeni');
    assert.equal(res.mergedTasks.find(t => t.id === 't-2')?.title, 'Daha güncel lokal');
    assert.ok(res.mergedTasks.some(t => t.id === 't-new'));
    assert.ok(!res.mergedTasks.some(t => t.id === 't-dead'));
    assert.ok(!res.mergedTasks.some(t => t.id === '../bad'));
  });

  it('tracks tasks in workspace fingerprint and encrypted LAN sync bundles', async () => {
    const notes = [makeNote()];
    const t1 = makeTask({ id: 't-1', status: 'todo', updatedAt: 100 });
    const t2 = makeTask({ id: 't-1', status: 'completed', updatedAt: 100 });

    const fpBase = computeWorkspaceFingerprint(notes, [], [], [t1]);
    assert.notEqual(fpBase, computeWorkspaceFingerprint(notes, [], [], [t2]));
    assert.notEqual(fpBase, computeWorkspaceFingerprint(notes, [], [], []));

    const bundle = await createLanSyncBundle(notes, 'Cihaz A', '123456', { tasks: [t1] });
    const merged = await parseAndMergeLanSyncBundle(bundle, '123456', [], undefined, { tasks: [] });
    assert.equal(merged.addedTasksCount, 1);
    assert.equal(merged.mergedTasks.length, 1);
    assert.equal(merged.mergedTasks[0].id, 't-1');
  });
});
