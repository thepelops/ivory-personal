import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

import {
  HIGHLIGHT_COLORS,
  computeMarkdownFormatToggle,
  detectMarkdownMarks,
  findEnclosingMarkdownHighlight,
  getHighlightInlineStyle,
  htmlToMarkdown,
  markdownToHtml,
  sanitizeHighlightColor,
} from '../src/components/Editor/inlineFormat.ts';

describe('semantic PDF-style highlighters', () => {
  it('exposes 5 semantic colors with Turkish labels and no hardcoded hex', () => {
    assert.deepEqual(
      HIGHLIGHT_COLORS.map((c) => c.id),
      ['yellow', 'green', 'blue', 'pink', 'purple'],
    );
    for (const c of HIGHLIGHT_COLORS) {
      const style = getHighlightInlineStyle(c.id);
      assert.match(style, /var\(--hl-/);
      assert.doesNotMatch(style, /#[0-9a-f]{3,8}/i);
      assert.match(style, /background-color:var\(--_hl\)/);
      assert.match(style, /background-image:none/);
      assert.match(style, /border-radius:0;/);
      assert.match(style, /border:none/);
      assert.match(style, /box-decoration-break:clone/);
    }
  });

  it('sanitizes invalid or malicious highlight colors back to yellow', () => {
    assert.equal(sanitizeHighlightColor('green'), 'green');
    assert.equal(sanitizeHighlightColor('purple'), 'purple');
    assert.equal(sanitizeHighlightColor('red'), 'yellow');
    assert.equal(sanitizeHighlightColor('yellow" onclick="alert(1)'), 'yellow');
    assert.equal(sanitizeHighlightColor(undefined), 'yellow');
    assert.equal(sanitizeHighlightColor(null), 'yellow');
  });

  it('round-trips yellow as ==...== and other colors as <mark data-hl="...">', () => {
    const md = 'Sarı ==temel== ve <mark data-hl="green">onay</mark> ve <mark data-hl="blue">bilgi</mark> ve <mark data-hl="pink">dikkat</mark> ve <mark data-hl="purple">fikir</mark>';
    const html = markdownToHtml(md);
    assert.match(html, /class="ivory-hl" data-hl="yellow"/);
    assert.match(html, /class="ivory-hl" data-hl="green"/);
    assert.match(html, /class="ivory-hl" data-hl="blue"/);
    assert.match(html, /class="ivory-hl" data-hl="pink"/);
    assert.match(html, /class="ivory-hl" data-hl="purple"/);
    assert.equal(htmlToMarkdown(html), md);
  });

  it('does not allow XSS attributes inside <mark> tags', () => {
    const evil = '<mark data-hl="green" onclick="alert(1)">test</mark>';
    const html = markdownToHtml(evil);
    assert.doesNotMatch(html, /<mark[^>]*onclick=/i);
    assert.match(html, /&lt;mark/);
  });

  it('flattens unknown data-hl="red" to yellow on round-trip', () => {
    const md = '<mark data-hl="red">bilinmeyen</mark>';
    const html = markdownToHtml(md);
    assert.match(html, /data-hl="yellow"/);
    assert.equal(htmlToMarkdown(html), '==bilinmeyen==');
  });

  it('does not touch ==...== or <mark> inside inline code', () => {
    const md = '`==kod==` ve `<mark data-hl="green">etiket</mark>` ve <mark data-hl="pink">gerçek</mark>';
    const html = markdownToHtml(md);
    assert.match(html, /<code [^>]*>==kod==<\/code>/);
    assert.match(html, /<code [^>]*>&lt;mark data-hl="green"&gt;etiket&lt;\/mark&gt;<\/code>/);
    assert.match(html, /<mark class="ivory-hl" data-hl="pink"[^>]*>gerçek<\/mark>/);
    assert.equal(htmlToMarkdown(html), md);
  });

  it('detects both ==...== and colored <mark data-hl="..."> in detectMarkdownMarks', () => {
    const line = 'Önce ==sarı== sonra <mark data-hl="blue">mavi</mark>';
    const yellowPos = line.indexOf('sarı') + 1;
    const bluePos = line.indexOf('mavi') + 1;

    const ym = detectMarkdownMarks(line, yellowPos, yellowPos);
    assert.equal(ym.highlight, true);
    assert.equal(ym.highlightColor, 'yellow');

    const bm = detectMarkdownMarks(line, bluePos, bluePos);
    assert.equal(bm.highlight, true);
    assert.equal(bm.highlightColor, 'blue');

    const found = findEnclosingMarkdownHighlight(line, bluePos, bluePos);
    assert.equal(found?.color, 'blue');
  });

  it('toggles, switches color, exits, and removes colored highlights cleanly', () => {
    // Wrap selection with green
    const w = computeMarkdownFormatToggle('merhaba dünya', 8, 13, 'highlight', { highlightColor: 'green' });
    assert.equal(w.content, 'merhaba <mark data-hl="green">dünya</mark>');
    assert.equal(w.action, 'wrap');

    // Switch color from green to purple
    const sw = computeMarkdownFormatToggle(w.content, w.selectionStart, w.selectionEnd, 'highlight', { highlightColor: 'purple' });
    assert.equal(sw.content, 'merhaba <mark data-hl="purple">dünya</mark>');
    assert.equal(sw.action, 'wrap');

    // Toggle same color off (unwrap)
    const uw = computeMarkdownFormatToggle(sw.content, sw.selectionStart, sw.selectionEnd, 'highlight', { highlightColor: 'purple' });
    assert.equal(uw.content, 'merhaba dünya');
    assert.equal(uw.action, 'unwrap');

    // Exit at end of same-color highlight
    const base = '<mark data-hl="blue">not</mark>';
    const endInside = base.indexOf('</mark>');
    const ex = computeMarkdownFormatToggle(base, endInside, endInside, 'highlight', { highlightColor: 'blue' });
    assert.equal(ex.action, 'exit');
    assert.equal(ex.selectionStart, base.length);

    // Explicit removeHighlight
    const rm = computeMarkdownFormatToggle(base, 22, 22, 'highlight', { removeHighlight: true });
    assert.equal(rm.content, 'not');
    assert.equal(rm.action, 'unwrap');
  });

  it('closes empty colored highlight wrapper on toggle', () => {
    const empty = '<mark data-hl="green"></mark>';
    const pos = empty.indexOf('</mark>');
    const res = computeMarkdownFormatToggle(empty, pos, pos, 'highlight', { highlightColor: 'green' });
    assert.equal(res.content, '');
    assert.equal(res.action, 'close-empty');
  });

  it('keeps square marker styling in studio.css and removes legacy !important overrides in personal.css', () => {
    const studioCss = fs.readFileSync(new URL('../src/studio.css', import.meta.url), 'utf8');
    assert.match(studioCss, /\.ivory-hl\s*\{[\s\S]*?border-radius:\s*0;[\s\S]*?background-color:\s*var\(--_hl\);[\s\S]*?background-image:\s*none;/);
    const personalCss = fs.readFileSync(new URL('../src/personal/personal.css', import.meta.url), 'utf8');
    assert.doesNotMatch(personalCss, /\.studio-document(?:-rich-body|-visual-editor)?\s+mark\s*\{/);
  });
});
