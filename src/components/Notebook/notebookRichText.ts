import { NOTEBOOK_HIGHLIGHT_PRESETS } from './notebookTypography';

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  highlight?: string;
}

export interface PageBlock {
  kind: 'paragraph' | 'bullet' | 'todo';
  checked?: boolean;
  runs: TextRun[];
}

const HIGHLIGHT_BY_ID = new Map(NOTEBOOK_HIGHLIGHT_PRESETS.map(p => [p.id, p]));

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeColorValue(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim();
  if (/^#[\da-f]{3,8}$/i.test(v)) return v.toUpperCase();
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+)?\s*\)$/i.exec(v);
  if (!rgb) return undefined;
  const hex = [rgb[1], rgb[2], rgb[3]]
    .map(n => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `#${hex}`;
}

export function resolveHighlightColor(hl?: string): string | undefined {
  if (!hl) return undefined;
  const preset = HIGHLIGHT_BY_ID.get(hl);
  if (preset) return preset.color;
  if (/^(rgba?\([^;{}]+\)|#[\da-f]{3,8})$/i.test(hl.trim())) return hl.trim();
  return NOTEBOOK_HIGHLIGHT_PRESETS[0].color;
}

function sameRunStyle(a: TextRun, b: TextRun): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strike === !!b.strike &&
    (a.color || undefined) === (b.color || undefined) &&
    (a.highlight || undefined) === (b.highlight || undefined)
  );
}

function mergeRuns(runs: TextRun[]): TextRun[] {
  const merged: TextRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && sameRunStyle(prev, run)) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

function collectInlineRuns(node: Node, style: Omit<TextRun, 'text'>, out: TextRun[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const value = (node.textContent || '').replace(/\r/g, '');
    if (value) out.push({ ...style, text: value });
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;

  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
  if (tag === 'BR') return;

  const nextStyle: Omit<TextRun, 'text'> = { ...style };
  if (tag === 'B' || tag === 'STRONG') nextStyle.bold = true;
  if (tag === 'I' || tag === 'EM') nextStyle.italic = true;
  if (tag === 'U') nextStyle.underline = true;
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') nextStyle.strike = true;

  if (tag === 'MARK') {
    const hlId = el.getAttribute('data-hl');
    if (hlId && HIGHLIGHT_BY_ID.has(hlId)) {
      nextStyle.highlight = hlId;
    } else if (el.style.backgroundColor) {
      nextStyle.highlight = el.style.backgroundColor;
    } else {
      nextStyle.highlight = 'yellow';
    }
  }

  if (tag === 'FONT') {
    const fc = normalizeColorValue(el.getAttribute('color'));
    if (fc) nextStyle.color = fc;
  }

  if (el.style) {
    const fw = el.style.fontWeight;
    if (fw === 'bold' || fw === 'bolder' || (Number(fw) >= 600 && Number.isFinite(Number(fw)))) {
      nextStyle.bold = true;
    }
    if (el.style.fontStyle === 'italic') nextStyle.italic = true;
    const td = `${el.style.textDecorationLine || ''} ${el.style.textDecoration || ''}`.toLowerCase();
    if (td.includes('underline')) nextStyle.underline = true;
    if (td.includes('line-through')) nextStyle.strike = true;
    if (el.style.color && tag !== 'DIV' && tag !== 'P' && tag !== 'LI') {
      const c = normalizeColorValue(el.style.color);
      if (c) nextStyle.color = c;
    }
    const hlAttr = el.getAttribute('data-hl');
    if (hlAttr && tag !== 'DIV' && tag !== 'P' && tag !== 'LI') {
      nextStyle.highlight = hlAttr;
    }
  }

  for (const child of Array.from(el.childNodes)) {
    collectInlineRuns(child, nextStyle, out);
  }
}

const BLOCK_TAGS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE']);

function parseElementIntoBlocks(el: HTMLElement, out: PageBlock[], inheritedKind?: 'bullet' | 'todo', inheritedChecked?: boolean): void {
  const tag = el.tagName.toUpperCase();
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;

  if (tag === 'UL' || tag === 'OL') {
    for (const child of Array.from(el.children)) {
      if (child instanceof HTMLElement) {
        parseElementIntoBlocks(child, out, 'bullet', false);
      }
    }
    return;
  }

  const attrBlock = el.getAttribute('data-block');
  const kind: PageBlock['kind'] =
    attrBlock === 'todo'
      ? 'todo'
      : attrBlock === 'bullet'
        ? 'bullet'
        : tag === 'LI'
          ? 'bullet'
          : inheritedKind || 'paragraph';
  const checked =
    kind === 'todo' ? el.getAttribute('data-checked') === 'true' || !!inheritedChecked : undefined;

  // If a block element contains nested block children (e.g. Chrome splitting divs), unwrap cleanly.
  const hasNestedBlock = Array.from(el.children).some(c => BLOCK_TAGS.has(c.tagName.toUpperCase()) || c.tagName.toUpperCase() === 'UL' || c.tagName.toUpperCase() === 'OL');
  if (hasNestedBlock) {
    let inlineRuns: TextRun[] = [];
    const flushInline = () => {
      if (inlineRuns.length) {
        out.push({ kind, ...(kind === 'todo' ? { checked } : {}), runs: mergeRuns(inlineRuns) });
        inlineRuns = [];
      }
    };
    for (const child of Array.from(el.childNodes)) {
      if (child instanceof HTMLElement && (BLOCK_TAGS.has(child.tagName.toUpperCase()) || child.tagName.toUpperCase() === 'UL' || child.tagName.toUpperCase() === 'OL')) {
        flushInline();
        parseElementIntoBlocks(child, out);
      } else if (child instanceof HTMLElement && child.tagName.toUpperCase() === 'BR') {
        flushInline();
      } else {
        collectInlineRuns(child, {}, inlineRuns);
      }
    }
    flushInline();
    return;
  }

  // Split internal <br> sequences only if non-trailing BR exists in the block
  const childNodes = Array.from(el.childNodes);
  let currentRuns: TextRun[] = [];
  let lineCount = 0;

  for (let i = 0; i < childNodes.length; i++) {
    const child = childNodes[i];
    if (child instanceof HTMLElement && child.tagName.toUpperCase() === 'BR') {
      const isTrailingBr = i === childNodes.length - 1;
      if (!isTrailingBr || currentRuns.length === 0) {
        if (currentRuns.length > 0 || !isTrailingBr) {
          out.push({ kind: lineCount === 0 ? kind : 'paragraph', ...(lineCount === 0 && kind === 'todo' ? { checked } : {}), runs: mergeRuns(currentRuns) });
          currentRuns = [];
          lineCount++;
        }
      }
      continue;
    }
    collectInlineRuns(child, {}, currentRuns);
  }

  if (currentRuns.length > 0 || lineCount === 0) {
    out.push({
      kind: lineCount === 0 ? kind : 'paragraph',
      ...(lineCount === 0 && kind === 'todo' ? { checked } : {}),
      runs: mergeRuns(currentRuns),
    });
  }
}

export function parseNotebookBlocks(html?: string, fallbackPlainText?: string): PageBlock[] {
  if (!html || !html.trim()) {
    return fallbackPlainText ? parsePlainTextBlocks(fallbackPlainText) : [];
  }

  if (typeof DOMParser === 'undefined') {
    const text = html.replace(/<[^>]+>/g, '');
    return text ? parsePlainTextBlocks(text) : [];
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const blocks: PageBlock[] = [];
  let looseRuns: TextRun[] = [];

  const flushLoose = () => {
    if (looseRuns.length) {
      blocks.push({ kind: 'paragraph', runs: mergeRuns(looseRuns) });
      looseRuns = [];
    }
  };

  for (const node of Array.from(doc.body.childNodes)) {
    if (node instanceof HTMLElement) {
      const tag = node.tagName.toUpperCase();
      if (BLOCK_TAGS.has(tag) || tag === 'UL' || tag === 'OL') {
        flushLoose();
        parseElementIntoBlocks(node, blocks);
      } else if (tag === 'BR') {
        blocks.push({ kind: 'paragraph', runs: mergeRuns(looseRuns) });
        looseRuns = [];
      } else {
        collectInlineRuns(node, {}, looseRuns);
      }
    } else if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent || '').replace(/\r/g, '');
      if (text.includes('\n')) {
        const parts = text.split('\n');
        parts.forEach((part, idx) => {
          if (part) looseRuns.push({ text: part });
          if (idx < parts.length - 1) {
            blocks.push({ kind: 'paragraph', runs: mergeRuns(looseRuns) });
            looseRuns = [];
          }
        });
      } else if (text) {
        looseRuns.push({ text });
      }
    }
  }
  flushLoose();
  return blocks;
}

function parsePlainTextBlocks(plain: string): PageBlock[] {
  if (!plain) return [];
  return plain.replace(/\r\n?/g, '\n').split('\n').map(line => {
    if (line.startsWith('- [x] ') || line.startsWith('- [X] ')) {
      const rest = line.slice(6);
      return { kind: 'todo', checked: true, runs: rest ? [{ text: rest }] : [] };
    }
    if (line.startsWith('- [ ] ')) {
      const rest = line.slice(6);
      return { kind: 'todo', checked: false, runs: rest ? [{ text: rest }] : [] };
    }
    if (line.startsWith('- ')) {
      const rest = line.slice(2);
      return { kind: 'bullet', runs: rest ? [{ text: rest }] : [] };
    }
    return { kind: 'paragraph', runs: line ? [{ text: line }] : [] };
  });
}

function serializeRun(run: TextRun): string {
  let out = escapeHtml(run.text);
  if (run.strike) out = `<s>${out}</s>`;
  if (run.underline) out = `<u>${out}</u>`;
  if (run.italic) out = `<em>${out}</em>`;
  if (run.bold) out = `<strong>${out}</strong>`;
  if (run.highlight) {
    const bg = resolveHighlightColor(run.highlight);
    const hlAttr = HIGHLIGHT_BY_ID.has(run.highlight) ? ` data-hl="${escapeHtml(run.highlight)}"` : '';
    out = `<mark${hlAttr} style="background-color:${escapeHtml(bg || NOTEBOOK_HIGHLIGHT_PRESETS[0].color)}">${out}</mark>`;
  }
  if (run.color) {
    out = `<span style="color:${escapeHtml(run.color)}">${out}</span>`;
  }
  return out;
}

export function serializeNotebookBlocks(blocks: PageBlock[]): string {
  if (!blocks.length) return '';
  const allEmpty = blocks.every(
    b => b.kind === 'paragraph' && b.runs.every(r => r.text.length === 0),
  );
  if (allEmpty) return '';

  return blocks
    .map(block => {
      const runs = mergeRuns(block.runs);
      const inner = runs.map(serializeRun).join('');
      const checkedAttr = block.kind === 'todo' ? ` data-checked="${block.checked ? 'true' : 'false'}"` : '';
      return `<div class="nb-line" data-block="${block.kind}"${checkedAttr}>${inner || '<br>'}</div>`;
    })
    .join('');
}

export function sanitizeNotebookHtml(html: string): string {
  if (!html || !html.trim()) return '';
  const blocks = parseNotebookBlocks(html);
  return serializeNotebookBlocks(blocks);
}

export function plainTextToNotebookHtml(text: string): string {
  if (!text) return '';
  return serializeNotebookBlocks(parsePlainTextBlocks(text));
}

export function notebookBlocksToPlainText(blocks: PageBlock[]): string {
  return blocks
    .map(block => {
      const text = block.runs.map(r => r.text).join('');
      if (block.kind === 'todo') return `- [${block.checked ? 'x' : ' '}] ${text}`;
      if (block.kind === 'bullet') return `- ${text}`;
      return text;
    })
    .join('\n');
}

export function notebookHtmlToPlainText(html: string): string {
  if (!html || !html.trim()) return '';
  return notebookBlocksToPlainText(parseNotebookBlocks(html));
}

export function isNotebookTextEmpty(html?: string, plain?: string): boolean {
  if (plain && plain.trim().length > 0) return false;
  if (!html || !html.trim()) return true;
  const blocks = parseNotebookBlocks(html);
  return blocks.every(b => b.kind === 'paragraph' && b.runs.every(r => !r.text));
}

export function mergeOverflowHtml(
  overflowHtml: string,
  targetHtml?: string,
  targetPlainText?: string,
): { html: string; content: string } {
  const incoming = parseNotebookBlocks(overflowHtml);
  const existing = parseNotebookBlocks(targetHtml, targetPlainText);
  const combined = [...incoming, ...existing];
  const html = serializeNotebookBlocks(combined);
  const content = notebookBlocksToPlainText(combined);
  return { html, content };
}
