export type InlineFormat =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'highlight'
  | 'code'
  | 'link';

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';

export const DEFAULT_HIGHLIGHT_COLOR: HighlightColor = 'yellow';

export const HIGHLIGHT_COLORS: ReadonlyArray<{
  id: HighlightColor;
  label: string;
  tokenVar: string;
  swatchVar: string;
}> = [
  { id: 'yellow', label: 'Sarı', tokenVar: '--hl-yellow', swatchVar: '--hl-yellow-swatch' },
  { id: 'green', label: 'Yeşil', tokenVar: '--hl-green', swatchVar: '--hl-green-swatch' },
  { id: 'blue', label: 'Mavi', tokenVar: '--hl-blue', swatchVar: '--hl-blue-swatch' },
  { id: 'pink', label: 'Pembe', tokenVar: '--hl-pink', swatchVar: '--hl-pink-swatch' },
  { id: 'purple', label: 'Mor', tokenVar: '--hl-purple', swatchVar: '--hl-purple-swatch' },
];

const HIGHLIGHT_COLOR_SET = new Set<string>(HIGHLIGHT_COLORS.map((c) => c.id));

export const sanitizeHighlightColor = (val: unknown): HighlightColor =>
  typeof val === 'string' && HIGHLIGHT_COLOR_SET.has(val) ? (val as HighlightColor) : DEFAULT_HIGHLIGHT_COLOR;

export type ActiveMarks = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  highlight: boolean;
  highlightColor?: HighlightColor;
  code: boolean;
  link: boolean;
};

export const EMPTY_ACTIVE_MARKS: ActiveMarks = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  highlight: false,
  code: false,
  link: false,
};

export const ZWSP = '\u200B';

export const getHighlightInlineStyle = (color: HighlightColor = DEFAULT_HIGHLIGHT_COLOR): string => {
  const safe = sanitizeHighlightColor(color);
  return `--_hl:var(--hl-${safe});background-color:transparent;background-image:linear-gradient(104deg,transparent 0%,var(--_hl) 1.5%,var(--_hl) 98.5%,transparent 100%);border:none;color:var(--text-strong);padding:0 3px;border-radius:2px;box-decoration-break:clone;-webkit-box-decoration-break:clone;`;
};

export const MARK_STYLE_HIGHLIGHT = getHighlightInlineStyle('yellow');

export const MARK_STYLE_CODE =
  'background:var(--bg-elevated);border:1px solid var(--border-subtle);color:var(--text-strong);padding:2px 5px;border-radius:var(--radius-xs);font-family:var(--mono);font-size:0.9em;';

export const MARK_STYLE_LINK =
  'color:var(--accent-primary);text-decoration:underline;text-underline-offset:2px;cursor:pointer;';

export const getHighlightRules = (color: HighlightColor = DEFAULT_HIGHLIGHT_COLOR): { prefix: string; suffix: string } => {
  const safe = sanitizeHighlightColor(color);
  if (safe === 'yellow') return { prefix: '==', suffix: '==' };
  return { prefix: `<mark data-hl="${safe}">`, suffix: '</mark>' };
};

export const FORMAT_RULES: Record<Exclude<InlineFormat, 'link'>, { prefix: string; suffix: string }> = {
  bold: { prefix: '**', suffix: '**' },
  italic: { prefix: '*', suffix: '*' },
  underline: { prefix: '<u>', suffix: '</u>' },
  strike: { prefix: '~~', suffix: '~~' },
  highlight: { prefix: '==', suffix: '==' },
  code: { prefix: '`', suffix: '`' },
};

export const stripZwsp = (value: string): string => value.replace(/\u200B/g, '');

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export const escapeHtmlAttr = (value: string): string =>
  escapeHtml(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * Strictly sanitize user-supplied URLs so javascript:/data:/vbscript: never execute or persist.
 * Allows http(s), mailto, tel, #anchor, and relative paths starting with /.
 */
export const sanitizeLinkUrl = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    ) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
};

export const isWrappedByPair = (
  line: string,
  relStart: number,
  relEnd: number,
  prefix: string,
  suffix: string,
): boolean => {
  const before = line.slice(0, relStart);
  const after = line.slice(relEnd);

  const openIdx = before.lastIndexOf(prefix);
  if (openIdx === -1) return false;
  const betweenBefore = before.slice(openIdx + prefix.length);
  if (betweenBefore.includes(suffix)) return false;

  const closeIdx = after.indexOf(suffix);
  if (closeIdx === -1) return false;
  const betweenAfter = after.slice(0, closeIdx);
  if (betweenAfter.includes(prefix)) return false;

  return true;
};

/**
 * Find the markdown link `[label](url)` range enclosing `[start, end]` on the same line.
 */
export const findEnclosingMarkdownLink = (
  value: string,
  start: number,
  end: number,
): { start: number; end: number; labelStart: number; labelEnd: number; label: string; url: string } | null => {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextNl = value.indexOf('\n', end);
  const lineEnd = nextNl === -1 ? value.length : nextNl;
  const line = value.slice(lineStart, lineEnd);
  const relStart = start - lineStart;
  const relEnd = end - lineStart;

  const linkRe = /(?<!\[)\[([^\]\n]*)\]\(([^)\n]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = linkRe.exec(line)) !== null) {
    const mStart = match.index;
    const mEnd = mStart + match[0].length;
    if (relStart >= mStart && relEnd <= mEnd) {
      return {
        start: lineStart + mStart,
        end: lineStart + mEnd,
        labelStart: lineStart + mStart + 1,
        labelEnd: lineStart + mStart + 1 + match[1].length,
        label: match[1],
        url: match[2],
      };
    }
  }
  return null;
};

/**
 * Find the markdown highlight (`==text==` or `<mark data-hl="color">text</mark>`) enclosing `[start, end]` on the same line.
 */
export const findEnclosingMarkdownHighlight = (
  value: string,
  start: number,
  end: number,
): {
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
  prefix: string;
  suffix: string;
  color: HighlightColor;
} | null => {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextNl = value.indexOf('\n', end);
  const lineEnd = nextNl === -1 ? value.length : nextNl;
  const line = value.slice(lineStart, lineEnd);
  const relStart = Math.max(0, start - lineStart);
  const relEnd = Math.max(relStart, end - lineStart);

  // Check <mark data-hl="...">...</mark> first
  const markRe = /<mark(?:\s+data-hl=["']([a-zA-Z0-9_-]+)["'])?>([^<\n]*?)<\/mark>/gi;
  let match: RegExpExecArray | null;
  while ((match = markRe.exec(line)) !== null) {
    const mStart = match.index;
    const mEnd = mStart + match[0].length;
    if (relStart >= mStart && relEnd <= mEnd) {
      const openEnd = match[0].indexOf('>') + 1;
      const prefix = match[0].slice(0, openEnd);
      const suffix = '</mark>';
      return {
        start: lineStart + mStart,
        end: lineStart + mEnd,
        innerStart: lineStart + mStart + openEnd,
        innerEnd: lineStart + mEnd - suffix.length,
        prefix,
        suffix,
        color: sanitizeHighlightColor(match[1]),
      };
    }
  }

  // Fallback to ==...==
  const eqRe = /==([^=\n]+(?:=[^=\n]+)*|)==/g;
  while ((match = eqRe.exec(line)) !== null) {
    const mStart = match.index;
    const mEnd = mStart + match[0].length;
    if (relStart >= mStart && relEnd <= mEnd) {
      return {
        start: lineStart + mStart,
        end: lineStart + mEnd,
        innerStart: lineStart + mStart + 2,
        innerEnd: lineStart + mEnd - 2,
        prefix: '==',
        suffix: '==',
        color: 'yellow',
      };
    }
  }

  return null;
};

export const detectMarkdownMarks = (value: string, start: number, end: number): ActiveMarks => {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextNl = value.indexOf('\n', end);
  const lineEnd = nextNl === -1 ? value.length : nextNl;
  const line = value.slice(lineStart, lineEnd);
  const relStart = Math.max(0, start - lineStart);
  const relEnd = Math.max(relStart, end - lineStart);

  const bold =
    isWrappedByPair(line, relStart, relEnd, '**', '**') ||
    isWrappedByPair(line, relStart, relEnd, '__', '__');

  const maskedLine = line.replace(/\*\*/g, '  ');
  const italic = isWrappedByPair(maskedLine, relStart, relEnd, '*', '*');
  const link = findEnclosingMarkdownLink(value, start, end) !== null;
  const hlRange = findEnclosingMarkdownHighlight(value, start, end);
  const highlight = hlRange !== null || isWrappedByPair(line, relStart, relEnd, '==', '==');
  const highlightColor = hlRange?.color ?? (highlight ? 'yellow' : undefined);

  return {
    bold,
    italic,
    underline: isWrappedByPair(line, relStart, relEnd, '<u>', '</u>'),
    strike: isWrappedByPair(line, relStart, relEnd, '~~', '~~'),
    highlight,
    ...(highlightColor ? { highlightColor } : {}),
    code: isWrappedByPair(line, relStart, relEnd, '`', '`'),
    link,
  };
};

export const markdownToHtml = (md: string): string => {
  if (!md) return '';
  const cleaned = stripZwsp(md);
  return cleaned
    .split('\n')
    .map((rawLine) => {
      if (!rawLine) return '<div><br></div>';

      // Protect inline code spans first so markers inside `code` stay literal
      const codeTokens: string[] = [];
      const withPlaceholders = rawLine.replace(/`([^`\n]+)`/g, (_, codeBody: string) => {
        const token = `\u0000CODE${codeTokens.length}\u0000`;
        codeTokens.push(`<code style="${MARK_STYLE_CODE}">${escapeHtml(codeBody)}</code>`);
        return token;
      });

      // Protect markdown links [label](url) so URLs with underscores/asterisks aren't mangled
      const linkTokens: string[] = [];
      const withLinks = withPlaceholders.replace(/(?<!\[)\[([^\]\n]+)\]\(([^)\n]+)\)/g, (full, label: string, rawUrl: string) => {
        const safe = sanitizeLinkUrl(rawUrl);
        if (!safe) return full;
        const formattedLabel = formatInlineNonCode(escapeHtml(label));
        const token = `\u0000LINK${linkTokens.length}\u0000`;
        linkTokens.push(
          `<a href="${escapeHtmlAttr(safe)}" data-ivory-link="true" rel="noopener noreferrer" style="${MARK_STYLE_LINK}">${formattedLabel}</a>`,
        );
        return token;
      });

      let html = formatInlineNonCode(escapeHtml(withLinks));
      html = html.replace(/\u0000LINK(\d+)\u0000/g, (_, idx: string) => linkTokens[Number(idx)] ?? '');
      html = html.replace(/\u0000CODE(\d+)\u0000/g, (_, idx: string) => codeTokens[Number(idx)] ?? '');
      return `<div>${html}</div>`;
    })
    .join('');
};

function formatInlineNonCode(escaped: string): string {
  return escaped
    .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/gi, '<u>$1</u>')
    .replace(
      /&lt;mark(?:\s+data-hl=(?:"|'|&quot;|&#39;)([a-zA-Z0-9_-]+)(?:"|'|&quot;|&#39;))?&gt;([\s\S]*?)&lt;\/mark&gt;/gi,
      (_, rawColor: string | undefined, inner: string) => {
        const safe = sanitizeHighlightColor(rawColor);
        return `<mark class="ivory-hl" data-hl="${safe}" style="${getHighlightInlineStyle(safe)}">${inner}</mark>`;
      },
    )
    .replace(
      /==([^=\n]+(?:=[^=\n]+)*)==/g,
      `<mark class="ivory-hl" data-hl="yellow" style="${MARK_STYLE_HIGHLIGHT}">$1</mark>`,
    )
    .replace(/\*\*([\s\S]*?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([\s\S]*?)__/g, '<strong>$1</strong>')
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>')
    .replace(/~~([\s\S]*?)~~/g, '<del>$1</del>');
}

export const htmlToMarkdown = (html: string): string => {
  if (!html) return '';
  let out = stripZwsp(html);

  // Convert anchors before stripping generic tags (preserving href & safe URLs)
  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_, attrs: string, inner: string) => {
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
    const safe = sanitizeLinkUrl(rawHref);
    if (!safe) return inner;
    return `[${inner}](${safe})`;
  });

  // Protect semantic colored <mark data-hl="..."> tags so subsequent passes don't flatten them
  const coloredMarkTokens: string[] = [];

  // Inline styles (run iteratively enough for simple nesting)
  for (let pass = 0; pass < 3; pass++) {
    const prev = out;
    out = out
      .replace(/<span\b[^>]*style="[^"]*font-weight:\s*(?:bold|[6-9]00)[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '**$1**')
      .replace(/<span\b[^>]*style="[^"]*font-style:\s*italic[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '*$1*')
      .replace(/<span\b[^>]*style="[^"]*text-decoration(?:-line)?:\s*underline[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '<u>$1</u>')
      .replace(/<span\b[^>]*style="[^"]*text-decoration(?:-line)?:\s*line-through[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '~~$1~~')
      .replace(/<span\b[^>]*style="[^"]*background[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '==$1==')
      .replace(/<mark\b([^>]*)>([\s\S]*?)<\/mark>/gi, (_, attrs: string, inner: string) => {
        if (inner.length === 0) return '';
        const colorMatch = attrs.match(/\bdata-hl\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const rawColor = colorMatch?.[1] ?? colorMatch?.[2] ?? colorMatch?.[3];
        if (rawColor) {
          const safe = sanitizeHighlightColor(rawColor);
          if (safe !== 'yellow') {
            const idx = coloredMarkTokens.length;
            coloredMarkTokens.push(safe);
            return `\u0000HLOPEN${idx}\u0000${inner}\u0000HLCLOSE${idx}\u0000`;
          }
        }
        return `==${inner}==`;
      })
      .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, inner: string) => (inner.length === 0 ? '' : `\`${inner}\``))
      .replace(/<strong\b[^>]*>([\s\S]*?)<\/strong>/gi, (_, inner: string) => (inner.length === 0 ? '' : `**${inner}**`))
      .replace(/<b\b[^>]*>([\s\S]*?)<\/b>/gi, (_, inner: string) => (inner.length === 0 ? '' : `**${inner}**`))
      .replace(/<em\b[^>]*>([\s\S]*?)<\/em>/gi, (_, inner: string) => (inner.length === 0 ? '' : `*${inner}*`))
      .replace(/<i\b[^>]*>([\s\S]*?)<\/i>/gi, (_, inner: string) => (inner.length === 0 ? '' : `*${inner}*`))
      .replace(/<u\b[^>]*>([\s\S]*?)<\/u>/gi, (_, inner: string) => (inner.length === 0 ? '' : `<u>${inner}</u>`))
      .replace(/<del\b[^>]*>([\s\S]*?)<\/del>/gi, (_, inner: string) => (inner.length === 0 ? '' : `~~${inner}~~`))
      .replace(/<s\b[^>]*>([\s\S]*?)<\/s>/gi, (_, inner: string) => (inner.length === 0 ? '' : `~~${inner}~~`))
      .replace(/<strike\b[^>]*>([\s\S]*?)<\/strike>/gi, (_, inner: string) => (inner.length === 0 ? '' : `~~${inner}~~`));
    if (out === prev) break;
  }

  out = out
    .replace(/\u0000HLOPEN(\d+)\u0000/g, (_, idx: string) => `<mark data-hl="${coloredMarkTokens[Number(idx)] ?? 'yellow'}">`)
    .replace(/\u0000HLCLOSE\d+\u0000/g, '</mark>')
    .replace(/<div><br\s*\/?>\s*<\/div>/gi, '\n')
    .replace(/<div>/gi, '')
    .replace(/<\/div>/gi, '\n')
    .replace(/<p><br\s*\/?>\s*<\/p>/gi, '\n')
    .replace(/<p>/gi, '')
    .replace(/<\/p>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

  return stripZwsp(out).replace(/\n+$/, '');
};

export interface MarkdownToggleResult {
  content: string;
  selectionStart: number;
  selectionEnd: number;
  action: 'wrap' | 'unwrap' | 'exit' | 'open-empty' | 'close-empty';
}

/**
 * Compute pure bas-çek (toggle) behavior for Markdown/split textarea.
 * - With selection: wraps or unwraps cleanly (keeping outer whitespace outside).
 * - Inside empty wrapper (`==|==`): removes empty delimiters (`close-empty`).
 * - At end of wrapper (`==text|==`): jumps caret past closing delimiter (`exit`) so continued typing is plain.
 * - Strictly inside a wrapped span (`==te|xt==`): unwraps that span cleanly.
 * - In middle of an unwrapped word (`mer|haba`): wraps that word.
 * - At end of word (`merhaba|`) or empty space: inserts empty delimiters with caret inside (`open-empty`).
 */
export const computeMarkdownFormatToggle = (
  val: string,
  start: number,
  end: number,
  format: Exclude<InlineFormat, 'link'>,
  options?: { highlightColor?: HighlightColor; removeHighlight?: boolean },
): MarkdownToggleResult => {
  const { prefix, suffix } =
    format === 'highlight'
      ? getHighlightRules(options?.highlightColor)
      : FORMAT_RULES[format];
  const prefixLen = prefix.length;
  const suffixLen = suffix.length;

  // Special handling for colored highlight switching/removal
  if (format === 'highlight') {
    const existingHl = findEnclosingMarkdownHighlight(val, start, end);
    if (existingHl) {
      const innerText = val.slice(existingHl.innerStart, existingHl.innerEnd);
      const targetColor = sanitizeHighlightColor(options?.highlightColor);
      const shouldUnwrap =
        options?.removeHighlight ||
        (existingHl.innerStart === existingHl.innerEnd && start === end) ||
        (existingHl.color === targetColor && start !== end) ||
        (existingHl.color === targetColor && start < existingHl.innerEnd);

      // Selection strictly covers or sits inside an existing highlight of a different color -> swap color
      if (!options?.removeHighlight && existingHl.color !== targetColor) {
        const nextPrefix = prefix;
        const nextSuffix = suffix;
        const nextContent =
          val.slice(0, existingHl.start) + nextPrefix + innerText + nextSuffix + val.slice(existingHl.end);
        const selStart = existingHl.start + nextPrefix.length;
        return {
          content: nextContent,
          selectionStart: start === end ? Math.min(selStart + innerText.length, selStart + Math.max(0, start - existingHl.innerStart)) : selStart,
          selectionEnd: start === end ? Math.min(selStart + innerText.length, selStart + Math.max(0, start - existingHl.innerStart)) : selStart + innerText.length,
          action: 'wrap',
        };
      }

      if (shouldUnwrap) {
        const nextContent = val.slice(0, existingHl.start) + innerText + val.slice(existingHl.end);
        if (start !== end) {
          return {
            content: nextContent,
            selectionStart: existingHl.start,
            selectionEnd: existingHl.start + innerText.length,
            action: 'unwrap',
          };
        }
        const caretOffset = Math.max(0, start - existingHl.innerStart);
        const nextCaret = existingHl.start + Math.min(innerText.length, caretOffset);
        return {
          content: nextContent,
          selectionStart: nextCaret,
          selectionEnd: nextCaret,
          action: existingHl.innerStart === existingHl.innerEnd ? 'close-empty' : 'unwrap',
        };
      }

      // Collapsed caret at the very end of the same-color highlight -> exit past suffix
      if (start === end && start === existingHl.innerEnd) {
        return {
          content: val,
          selectionStart: existingHl.end,
          selectionEnd: existingHl.end,
          action: 'exit',
        };
      }
    } else if (options?.removeHighlight) {
      return {
        content: val,
        selectionStart: start,
        selectionEnd: end,
        action: 'unwrap',
      };
    }
  }

  // 1. Text is selected
  if (start !== end) {
    const rawSelected = val.substring(start, end);

    if (
      rawSelected.startsWith(prefix) &&
      rawSelected.endsWith(suffix) &&
      rawSelected.length >= prefixLen + suffixLen
    ) {
      const unwrapped = rawSelected.substring(prefixLen, rawSelected.length - suffixLen);
      return {
        content: val.substring(0, start) + unwrapped + val.substring(end),
        selectionStart: start,
        selectionEnd: start + unwrapped.length,
        action: 'unwrap',
      };
    }

    const beforeSelection = val.substring(Math.max(0, start - prefixLen), start);
    const afterSelection = val.substring(end, end + suffixLen);
    if (beforeSelection === prefix && afterSelection === suffix) {
      return {
        content: val.substring(0, start - prefixLen) + rawSelected + val.substring(end + suffixLen),
        selectionStart: start - prefixLen,
        selectionEnd: end - prefixLen,
        action: 'unwrap',
      };
    }

    const leadingSpaces = rawSelected.match(/^\s*/)?.[0] || '';
    const trailingSpaces = rawSelected.match(/\s*$/)?.[0] || '';
    const coreText = rawSelected.substring(leadingSpaces.length, rawSelected.length - trailingSpaces.length);

    if (coreText.length === 0) {
      const wrapped = prefix + suffix;
      return {
        content: val.substring(0, start) + wrapped + val.substring(end),
        selectionStart: start + prefixLen,
        selectionEnd: start + prefixLen,
        action: 'open-empty',
      };
    }

    const wrapped = leadingSpaces + prefix + coreText + suffix + trailingSpaces;
    const selStart = start + leadingSpaces.length + prefixLen;
    return {
      content: val.substring(0, start) + wrapped + val.substring(end),
      selectionStart: selStart,
      selectionEnd: selStart + coreText.length,
      action: 'wrap',
    };
  }

  // 2. Empty wrapper right around caret: `==|==` -> remove it
  const beforeCursor = val.substring(Math.max(0, start - prefixLen), start);
  const afterCursor = val.substring(start, start + suffixLen);
  if (beforeCursor === prefix && afterCursor === suffix) {
    return {
      content: val.substring(0, start - prefixLen) + val.substring(start + suffixLen),
      selectionStart: start - prefixLen,
      selectionEnd: start - prefixLen,
      action: 'close-empty',
    };
  }

  // 3. Caret right before closing delimiter of an active span: `==typed|==` -> exit past closing delimiter
  const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const nextNl = val.indexOf('\n', start);
  const lineEnd = nextNl === -1 ? val.length : nextNl;
  const line = val.slice(lineStart, lineEnd);
  const relPos = start - lineStart;
  const isInside = isWrappedByPair(
    format === 'italic' ? line.replace(/\*\*/g, '  ') : line,
    relPos,
    relPos,
    prefix,
    suffix,
  );
  if (isInside && afterCursor === suffix) {
    return {
      content: val,
      selectionStart: start + suffixLen,
      selectionEnd: start + suffixLen,
      action: 'exit',
    };
  }

  // 4. Caret strictly inside a wrapped span (not at end) -> unwrap the enclosing pair
  if (isInside) {
    const searchLine = format === 'italic' ? line.replace(/\*\*/g, '  ') : line;
    const openRel = searchLine.slice(0, relPos).lastIndexOf(prefix);
    const closeRelOffset = searchLine.slice(relPos).indexOf(suffix);
    if (openRel !== -1 && closeRelOffset !== -1) {
      const openAbs = lineStart + openRel;
      const closeAbs = lineStart + relPos + closeRelOffset;
      const inner = val.slice(openAbs + prefixLen, closeAbs);
      return {
        content: val.slice(0, openAbs) + inner + val.slice(closeAbs + suffixLen),
        selectionStart: Math.max(openAbs, start - prefixLen),
        selectionEnd: Math.max(openAbs, start - prefixLen),
        action: 'unwrap',
      };
    }
  }

  // 5. Caret strictly in the MIDDLE of an unwrapped word (`mer|haba`) -> wrap that word
  const prevIsWord = start > 0 && /\S/.test(val[start - 1]);
  const nextIsWord = start < val.length && /\S/.test(val[start]);
  if (prevIsWord && nextIsWord) {
    let wStart = start;
    let wEnd = start;
    while (wStart > 0 && /\S/.test(val[wStart - 1])) wStart--;
    while (wEnd < val.length && /\S/.test(val[wEnd])) wEnd++;
    const wText = val.slice(wStart, wEnd);
    const wrapped = prefix + wText + suffix;
    return {
      content: val.slice(0, wStart) + wrapped + val.slice(wEnd),
      selectionStart: wStart + prefixLen,
      selectionEnd: wStart + prefixLen + wText.length,
      action: 'wrap',
    };
  }

  // 6. End of word (`merhaba|`) or empty space -> open empty toggle pair for typing!
  const wrapped = prefix + suffix;
  return {
    content: val.slice(0, start) + wrapped + val.slice(end),
    selectionStart: start + prefixLen,
    selectionEnd: start + prefixLen,
    action: 'open-empty',
  };
};
