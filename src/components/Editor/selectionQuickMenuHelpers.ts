import { MAX_TASK_TITLE_LENGTH } from '../../utils/tasks.ts';
import { stripZwsp } from './inlineFormat.ts';

export interface SelectionRectLike {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface SelectionMenuSize {
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface SelectionMenuPositionOptions {
  /** Bottom edge of any sticky top toolbar that the menu should not overlap. */
  minTop?: number;
  /** Gap in pixels between the selected text rect and the floating menu. */
  gap?: number;
  /** Minimum margin from viewport edges. */
  margin?: number;
  /** Force placing below selection (e.g. touch/mobile where OS copy menu renders above). */
  preferBelow?: boolean;
}

export interface SelectionMenuPosition {
  top: number;
  left: number;
  placement: 'above' | 'below';
}

export const countSelectedWords = (text: string): number => {
  const cleaned = stripZwsp(text).trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
};

export const normalizeWikiLinkLabel = (text: string): string => {
  const cleaned = stripZwsp(text)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\[\[\s*/, '')
    .replace(/\s*\]\]$/, '')
    .trim();
  return cleaned;
};

export const isWrappedInWikiLink = (text: string): boolean => {
  const trimmed = stripZwsp(text).trim();
  return /^\[\[[^\]]+\]\]$/.test(trimmed);
};

export const toggleWikiLinkText = (text: string): { text: string; action: 'wrap' | 'unwrap' } => {
  const trimmed = stripZwsp(text).trim();
  if (!trimmed) return { text, action: 'wrap' };
  const leading = text.match(/^\s*/)?.[0] ?? '';
  const trailing = text.match(/\s*$/)?.[0] ?? '';
  if (isWrappedInWikiLink(trimmed)) {
    return {
      text: `${leading}${normalizeWikiLinkLabel(trimmed)}${trailing}`,
      action: 'unwrap',
    };
  }
  const label = normalizeWikiLinkLabel(trimmed);
  if (!label) return { text, action: 'wrap' };
  return {
    text: `${leading}[[${label}]]${trailing}`,
    action: 'wrap',
  };
};

export const clampTaskTitleFromSelection = (text: string, maxLen = MAX_TASK_TITLE_LENGTH): string => {
  const normalized = stripZwsp(text).replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
};

export const deriveNoteExtractionFromSelection = (
  text: string,
): { title: string; body: string } | null => {
  const cleaned = stripZwsp(text).trim();
  if (!cleaned) return null;
  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  if (lines.length === 1 && lines[0].length <= 100) {
    const title = normalizeWikiLinkLabel(lines[0]);
    if (!title) return null;
    return { title, body: '' };
  }
  const rawTitle = normalizeWikiLinkLabel(lines[0]);
  const title = rawTitle.length > 80 ? `${rawTitle.slice(0, 79).trimEnd()}…` : rawTitle;
  if (!title) return null;
  return { title, body: cleaned };
};

export const computeSelectionMenuPosition = (
  anchorRect: SelectionRectLike,
  menuSize: SelectionMenuSize,
  viewport: ViewportSize,
  options?: SelectionMenuPositionOptions,
): SelectionMenuPosition => {
  const gap = options?.gap ?? 10;
  const margin = options?.margin ?? 8;
  const minTop = Math.max(margin, options?.minTop ?? margin);

  const maxLeft = Math.max(margin, viewport.width - menuSize.width - margin);
  const centeredLeft = anchorRect.left + anchorRect.width / 2 - menuSize.width / 2;
  const left = Math.round(Math.min(Math.max(margin, centeredLeft), maxLeft));

  const spaceAbove = anchorRect.top - minTop - gap;
  const spaceBelow = viewport.height - margin - anchorRect.bottom - gap;

  let placement: 'above' | 'below' = options?.preferBelow ? 'below' : 'above';
  if (placement === 'above' && spaceAbove < menuSize.height && spaceBelow >= spaceAbove) {
    placement = 'below';
  } else if (placement === 'below' && spaceBelow < menuSize.height && spaceAbove > spaceBelow) {
    placement = 'above';
  }

  const rawTop =
    placement === 'above'
      ? anchorRect.top - menuSize.height - gap
      : anchorRect.bottom + gap;
  const maxTop = Math.max(minTop, viewport.height - menuSize.height - margin);
  const top = Math.round(Math.min(Math.max(minTop, rawTop), maxTop));

  return { top, left, placement };
};
