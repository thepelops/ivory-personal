import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { EditorHistory } from '../src/components/Editor/editorHistory.ts';
import {
  computeMarkdownFormatToggle,
  detectMarkdownMarks,
  findEnclosingMarkdownLink,
  htmlToMarkdown,
  markdownToHtml,
  sanitizeLinkUrl,
  stripZwsp,
} from '../src/components/Editor/inlineFormat.ts';
import { UndoManager, formatUndoToast } from '../src/personal/undoManager.ts';

describe('EditorHistory', () => {
  it('coalesces rapid typing within window and splits on atomic actions', () => {
    const h = new EditorHistory({ maxEntries: 10, coalesceMs: 500 });
    h.reset('', 0, 0, 'visual', 1000);

    h.push('m', 1, 1, 'visual', { groupKey: 'type', timestamp: 1100 });
    h.push('me', 2, 2, 'visual', { groupKey: 'type', timestamp: 1200 });
    h.push('mer', 3, 3, 'visual', { groupKey: 'type', timestamp: 1300 });
    assert.equal(h.length, 2);

    h.push('==mer==', 7, 7, 'markdown', { forceNew: true, groupKey: 'format', timestamp: 1350 });
    assert.equal(h.length, 3);

    const u1 = h.undo();
    assert.equal(u1?.content, 'mer');
    assert.equal(u1?.selectionStart, 3);

    const u2 = h.undo();
    assert.equal(u2?.content, '');
    assert.equal(h.canUndo(), false);

    const r1 = h.redo();
    assert.equal(r1?.content, 'mer');
    const r2 = h.redo();
    assert.equal(r2?.content, '==mer==');
    assert.equal(h.canRedo(), false);
  });

  it('truncates redo tail on diverging push and enforces maxEntries', () => {
    const h = new EditorHistory({ maxEntries: 3, coalesceMs: 0 });
    h.reset('a', 1, 1, 'markdown', 1);
    h.push('ab', 2, 2, 'markdown', { forceNew: true, timestamp: 2 });
    h.push('abc', 3, 3, 'markdown', { forceNew: true, timestamp: 3 });

    h.undo(); // 'ab'
    h.push('ax', 2, 2, 'markdown', { forceNew: true, timestamp: 4 });
    assert.equal(h.canRedo(), false);
    assert.equal(h.current?.content, 'ax');

    h.push('axy', 3, 3, 'markdown', { forceNew: true, timestamp: 5 });
    assert.equal(h.length, 3);
    assert.equal(h.undo()?.content, 'ax');
    assert.equal(h.undo()?.content, 'ab');
    assert.equal(h.undo(), null);
  });

  it('breaks typing coalescing on newline boundary', () => {
    const h = new EditorHistory({ maxEntries: 10, coalesceMs: 500 });
    h.reset('satir1', 6, 6, 'markdown', 100);
    h.push('satir1\n', 7, 7, 'markdown', { groupKey: 'type', timestamp: 150 });
    h.push('satir1\nsatir2', 13, 13, 'markdown', { groupKey: 'type', timestamp: 200 });
    assert.equal(h.length, 2);
    assert.equal(h.undo()?.content, 'satir1');
  });
});

describe('inlineFormat', () => {
  it('sanitizes URLs safely', () => {
    assert.equal(sanitizeLinkUrl('https://example.com'), 'https://example.com');
    assert.equal(sanitizeLinkUrl('example.com/abc'), 'https://example.com/abc');
    assert.equal(sanitizeLinkUrl('mailto:a@b.com'), 'mailto:a@b.com');
    assert.equal(sanitizeLinkUrl('/not/1'), '/not/1');
    assert.equal(sanitizeLinkUrl('#bolum'), '#bolum');
    assert.equal(sanitizeLinkUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeLinkUrl('data:text/html,<script>'), null);
    assert.equal(sanitizeLinkUrl('vbscript:msgbox(1)'), null);
    assert.equal(sanitizeLinkUrl('   '), null);
  });

  it('round-trips markdownToHtml and htmlToMarkdown including links and nested marks', () => {
    const md = 'Merhaba ==vurgulu== ve `kod_1` ve [Ivory](https://example.com/a) ve **kalın**';
    const html = markdownToHtml(md);
    assert.match(html, /<mark /);
    assert.match(html, /<code /);
    assert.match(html, /<a href="https:\/\/example\.com\/a"/);
    assert.match(html, /<strong>kalın<\/strong>/);

    const back = htmlToMarkdown(html);
    assert.equal(back, md);
  });

  it('strips ZWSP cleanly on conversion', () => {
    assert.equal(stripZwsp('a\u200Bb\u200Bc'), 'abc');
    assert.equal(htmlToMarkdown('<div><mark>ok</mark>\u200B düz</div>'), '==ok== düz');
  });

  it('does not format markdown syntax inside inline code', () => {
    const html = markdownToHtml('`**not bold**` ve **bold**');
    assert.equal(html, '<div><code style="background:var(--bg-elevated);border:1px solid var(--border-subtle);color:var(--text-strong);padding:2px 5px;border-radius:var(--radius-xs);font-family:var(--mono);font-size:0.9em;">**not bold**</code> ve <strong>bold</strong></div>');
  });

  it('detects all marks including link', () => {
    const line = 'bağlantı [Ivory](https://example.com) ve ==vurgu== ve `kod`';
    const linkMarks = detectMarkdownMarks(line, 12, 12);
    assert.equal(linkMarks.link, true);
    assert.equal(linkMarks.highlight, false);

    const hlMarks = detectMarkdownMarks(line, 44, 44);
    assert.equal(hlMarks.highlight, true);
    assert.equal(hlMarks.code, false);

    const codeMarks = detectMarkdownMarks(line, 56, 56);
    assert.equal(codeMarks.code, true);

    const linkRange = findEnclosingMarkdownLink(line, 12, 12);
    assert.equal(linkRange?.label, 'Ivory');
    assert.equal(linkRange?.url, 'https://example.com');
  });

  it('computes bas-çek toggle transitions in Markdown mode', () => {
    // Empty note -> open empty toggle pair
    const opened = computeMarkdownFormatToggle('', 0, 0, 'highlight');
    assert.equal(opened.action, 'open-empty');
    assert.equal(opened.content, '====');
    assert.equal(opened.selectionStart, 2);

    // Clicking again while still empty -> remove delimiters
    const closedEmpty = computeMarkdownFormatToggle('====', 2, 2, 'highlight');
    assert.equal(closedEmpty.action, 'close-empty');
    assert.equal(closedEmpty.content, '');
    assert.equal(closedEmpty.selectionStart, 0);

    // After typing inside wrapper, clicking again exits past closing delimiter
    const exited = computeMarkdownFormatToggle('==merhaba==', 9, 9, 'highlight');
    assert.equal(exited.action, 'exit');
    assert.equal(exited.content, '==merhaba==');
    assert.equal(exited.selectionStart, 11);

    // End of normal word -> open empty pair for continued typing
    const afterWord = computeMarkdownFormatToggle('merhaba', 7, 7, 'code');
    assert.equal(afterWord.action, 'open-empty');
    assert.equal(afterWord.content, 'merhaba``');
    assert.equal(afterWord.selectionStart, 8);

    // Selection wrap and unwrap
    const wrapped = computeMarkdownFormatToggle('merhaba dünya', 8, 13, 'code');
    assert.equal(wrapped.action, 'wrap');
    assert.equal(wrapped.content, 'merhaba `dünya`');
    assert.equal(wrapped.selectionStart, 9);
    assert.equal(wrapped.selectionEnd, 14);

    const unwrapped = computeMarkdownFormatToggle('merhaba `dünya`', 9, 14, 'code');
    assert.equal(unwrapped.action, 'unwrap');
    assert.equal(unwrapped.content, 'merhaba dünya');
    assert.equal(unwrapped.selectionStart, 8);
    assert.equal(unwrapped.selectionEnd, 13);

    // Caret in middle of unwrapped word -> wraps that word
    const midWord = computeMarkdownFormatToggle('merhaba dünya', 10, 10, 'highlight');
    assert.equal(midWord.action, 'wrap');
    assert.equal(midWord.content, 'merhaba ==dünya==');
  });
});

describe('UndoManager', () => {
  it('runs async undo/redo and keeps stack intact on failure', async () => {
    const log: string[] = [];
    const manager = new UndoManager(2);

    manager.push({
      label: 'ilk',
      undo: async () => { log.push('undo-1'); },
      redo: async () => { log.push('redo-1'); },
    });
    manager.push({
      label: 'ikinci',
      undo: async () => { log.push('undo-2'); },
      redo: async () => { log.push('redo-2'); },
    });
    manager.push({
      label: 'üçüncü',
      undo: async () => { log.push('undo-3'); },
      redo: async () => { log.push('redo-3'); },
    });

    assert.equal(manager.undoCount, 2);
    const u1 = await manager.undo();
    assert.equal(formatUndoToast(u1!.action.label, u1!.direction), 'Geri alındı: üçüncü');
    const r1 = await manager.redo();
    assert.equal(formatUndoToast(r1!.action.label, r1!.direction), 'Yinelendi: üçüncü');
    assert.deepEqual(log, ['undo-3', 'redo-3']);

    manager.push({
      label: 'hatalı',
      undo: async () => { throw new Error('boom'); },
      redo: async () => undefined,
    });
    await assert.rejects(() => manager.undo(), /boom/);
    assert.equal(manager.peekUndo()?.label, 'hatalı');
  });

  it('ignores re-entrant push calls made during undo or redo', async () => {
    const manager = new UndoManager(10);
    let sideEffectUndoRan = false;

    manager.push({
      label: 'taşıma',
      undo: async () => {
        const ignored = manager.push({
          label: 'yan etki',
          undo: async () => { sideEffectUndoRan = true; },
          redo: async () => undefined,
        });
        assert.equal(ignored, null);
      },
      redo: async () => undefined,
    });

    const first = await manager.undo();
    assert.equal(first?.action.label, 'taşıma');
    assert.equal(manager.undoCount, 0);
    assert.equal(manager.redoCount, 1);

    // Second undo must be a no-op and must not bounce back via a side-effect entry
    const second = await manager.undo();
    assert.equal(second, null);
    assert.equal(sideEffectUndoRan, false);
  });
});
