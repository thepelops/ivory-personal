import { FONT_OPTIONS, ensureAllFonts, ensureFont, getFontFamily, getFontOption, readFavoriteFonts, toggleFavoriteFont, type FontCategory } from '../../utils/fonts';
import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import type { Note, Folder, CanvasElement, ThemeType, NoteFont } from '../../types/note';
import { readPreference } from '../../personal/workspace/local';
import { 
  Info, 
  Star, 
  Pin, 
  FolderIcon, 
  Lock, 
  PenTool, 
  Eye,
  Columns2,
  Plus, 
  Minus, 
  Bold, 
  Italic, 
  Underline, 
  Strikethrough, 
  Highlighter, 
  Code, 
  Link2,
  GripVertical,
  Network,
  Clock3,
  Type,
  ChevronDown,
  Check,
  Search,
  X,
  Sparkles,
  Pilcrow,
  Heading1,
  Heading2,
  Heading3,
  List,
  CheckSquare,
  Quote,
  FileCode2,
  MoreHorizontal,
  Download,
  Maximize2,
  Minimize2,
  Trash2,
} from 'lucide-react';
import { exportNoteAsMarkdown } from '../../utils/storage';
import confetti from 'canvas-confetti';
import { soundEngine } from '../../utils/soundEngine';
import { SlashCommandMenu } from './SlashCommandMenu';
import { WikiLinkAutocomplete } from './WikiLinkAutocomplete';
import { SelectionQuickMenu } from './SelectionQuickMenu';
import {
  clampTaskTitleFromSelection,
  deriveNoteExtractionFromSelection,
  toggleWikiLinkText,
  type SelectionRectLike,
} from './selectionQuickMenuHelpers';
import { InfiniteCanvas } from '../Canvas/InfiniteCanvas';
import { RichDocumentView } from './RichDocumentView';
import { EditorHistory, type EditorHistoryMode, type EditorHistoryPushOptions } from './editorHistory';
import {
  DEFAULT_HIGHLIGHT_COLOR,
  EMPTY_ACTIVE_MARKS,
  HIGHLIGHT_COLORS,
  MARK_STYLE_CODE,
  MARK_STYLE_LINK,
  computeMarkdownFormatToggle,
  detectMarkdownMarks,
  findEnclosingMarkdownLink,
  getHighlightInlineStyle,
  htmlToMarkdown,
  markdownToHtml,
  sanitizeHighlightColor,
  sanitizeLinkUrl,
  stripZwsp,
  type ActiveMarks,
  type HighlightColor,
  type InlineFormat,
} from './inlineFormat';

const HIGHLIGHT_COLOR_STORAGE_KEY = 'ivory:highlight-color';

const readStoredHighlightColor = (): HighlightColor => {
  try {
    return sanitizeHighlightColor(localStorage.getItem(HIGHLIGHT_COLOR_STORAGE_KEY));
  } catch {
    return DEFAULT_HIGHLIGHT_COLOR;
  }
};

export { markdownToHtml, htmlToMarkdown };

interface NoteEditorProps {
  note: Note;
  allNotes: Note[];
  folders: Folder[];
  isSidebarOpen: boolean;
  fullWidthEditor: boolean;
  onToggleSidebar: () => void;
  onCloseSidebar: () => void;
  onBack?: () => void;
  onUpdateNote: (note: Note) => void | Promise<void>;
  onPendingChange?: () => void;
  onUpdateCanvasAppearance: (noteId: string, appearance: Pick<Note, 'canvasPaper' | 'canvasBackgroundColor' | 'canvasRuleColor'>) => void;
  onSelectNote: (noteId: string) => void;
  onOpenInspector: () => void;
  onOpenGraph?: () => void;
  isInspectorOpen: boolean;
  theme?: ThemeType;
  onCreateNoteWithTitle?: (title: string) => void;
  onCreateTaskFromSelection?: (title: string, sourceNoteId: string) => void | Promise<void>;
  onExtractSelectionToNote?: (
    title: string,
    body: string,
    sourceNoteId: string,
    folderId: string | null,
  ) => void | Promise<void>;
  hideCanvasHeaderChrome?: boolean;
  onChangeTitleExternal?: (title: string) => void;
  isAdmin?: boolean;
  onOpenSettings?: () => void;
  onOpenDevAdmin?: () => void;
  onDeleteNote?: (id: string) => void;
  onToggleFocus?: () => void;
}

const DEFAULT_AUTOSAVE_MINUTES = 5;
const MIN_AUTOSAVE_MINUTES = 2;
const MAX_AUTOSAVE_MINUTES = 15;

const clampAutosaveMinutes = (value: unknown): number => {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_AUTOSAVE_MINUTES;
  return Math.min(MAX_AUTOSAVE_MINUTES, Math.max(MIN_AUTOSAVE_MINUTES, Math.round(num)));
};

type QuickBlockId = 'h1' | 'h2' | 'h3' | 'bullet' | 'todo' | 'quote' | 'code-block';

const QUICK_BLOCK_OPTIONS: ReadonlyArray<{
  id: QuickBlockId;
  label: string;
  hint: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'h1', label: 'Başlık 1', hint: '#', Icon: Heading1 },
  { id: 'h2', label: 'Başlık 2', hint: '##', Icon: Heading2 },
  { id: 'h3', label: 'Başlık 3', hint: '###', Icon: Heading3 },
  { id: 'bullet', label: 'Madde Listesi', hint: '-', Icon: List },
  { id: 'todo', label: 'Yapılacaklar', hint: '[ ]', Icon: CheckSquare },
  { id: 'quote', label: 'Alıntı', hint: '>', Icon: Quote },
  { id: 'code-block', label: 'Kod Bloğu', hint: '```', Icon: FileCode2 },
];

const FONT_SIZE_PRESETS = [
  { size: 13, label: 'Çok Küçük' },
  { size: 15, label: 'Küçük' },
  { size: 17, label: 'Standart (Varsayılan)' },
  { size: 19, label: 'Orta' },
  { size: 22, label: 'Büyük' },
  { size: 26, label: 'Çok Büyük' },
  { size: 30, label: 'Ekstra Büyük' },
];

const getVisualTextOffset = (root: HTMLElement, targetNode: Node, targetOffset: number): number => {
  try {
    const range = document.createRange();
    range.setStart(root, 0);
    range.setEnd(targetNode, targetOffset);
    return stripZwsp(range.toString()).length;
  } catch {
    return 0;
  }
};

const getVisualCaretOffsets = (root: HTMLElement): { start: number; end: number } => {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
    const len = stripZwsp(root.innerText || root.textContent || '').length;
    return { start: len, end: len };
  }
  const range = sel.getRangeAt(0);
  const start = getVisualTextOffset(root, range.startContainer, range.startOffset);
  const end = range.collapsed ? start : getVisualTextOffset(root, range.endContainer, range.endOffset);
  return { start, end };
};

const resolveVisualPosition = (root: HTMLElement, targetOffset: number): { node: Node; offset: number } => {
  const clamped = Math.max(0, targetOffset);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remaining = clamped;
  let lastText: Text | null = null;
  let node = walker.nextNode() as Text | null;
  while (node) {
    lastText = node;
    const len = node.length;
    if (remaining <= len) {
      return { node, offset: remaining };
    }
    remaining -= len;
    node = walker.nextNode() as Text | null;
  }
  if (lastText) {
    return { node: lastText, offset: lastText.length };
  }
  return { node: root, offset: root.childNodes.length };
};

const setVisualCaretOffsets = (root: HTMLElement, start: number, end = start): void => {
  const sel = window.getSelection();
  if (!sel) return;
  const startPos = resolveVisualPosition(root, start);
  const endPos = end === start ? startPos : resolveVisualPosition(root, end);
  const range = document.createRange();
  try {
    range.setStart(startPos.node, startPos.offset);
    range.setEnd(endPos.node, endPos.offset);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // Fallback to end of editor
    const fallback = document.createRange();
    fallback.selectNodeContents(root);
    fallback.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fallback);
  }
};

const findEnclosingInlineTag = (root: HTMLElement, node: Node | null, tagName: string): HTMLElement | null => {
  const lower = tagName.toLowerCase();
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE && (cur as HTMLElement).tagName.toLowerCase() === lower) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
};

const isCaretAtEndOfElement = (el: HTMLElement, range: Range): boolean => {
  if (!range.collapsed || !el.contains(range.startContainer)) return false;
  try {
    const afterRange = document.createRange();
    afterRange.setStart(range.startContainer, range.startOffset);
    afterRange.setEndAfter(el.lastChild || el);
    if (el.lastChild) {
      afterRange.setEnd(el, el.childNodes.length);
    }
    return stripZwsp(afterRange.toString()).length === 0;
  } catch {
    return false;
  }
};

const isCaretAtStartOfElement = (el: HTMLElement, range: Range): boolean => {
  if (!range.collapsed || !el.contains(range.startContainer)) return false;
  try {
    const beforeRange = document.createRange();
    beforeRange.setStart(el, 0);
    beforeRange.setEnd(range.startContainer, range.startOffset);
    return stripZwsp(beforeRange.toString()).length === 0;
  } catch {
    return false;
  }
};

const BLOCK_TAG_NAMES = new Set(['div', 'p', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const getEnclosingBlockElement = (root: HTMLElement, node: Node | null): HTMLElement | null => {
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE && BLOCK_TAG_NAMES.has((cur as HTMLElement).tagName.toLowerCase())) {
      return cur as HTMLElement;
    }
    cur = cur.parentNode;
  }
  return null;
};

const isMeaningfulInlineNode = (node: Node): boolean => {
  if (node.nodeType === Node.TEXT_NODE) {
    return stripZwsp(node.textContent || '').length > 0;
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const tag = (node as HTMLElement).tagName.toLowerCase();
    if (tag === 'br' || tag === 'img' || tag === 'hr') return true;
    return stripZwsp(node.textContent || '').length > 0;
  }
  return false;
};

const findHighestInlineBoundaryAtEdge = (
  inlineEl: HTMLElement,
  stopAt: HTMLElement,
  edge: 'start' | 'end',
): HTMLElement => {
  let boundary: HTMLElement = inlineEl;
  while (boundary.parentNode && boundary.parentNode !== stopAt) {
    const parent = boundary.parentNode;
    if (parent.nodeType !== Node.ELEMENT_NODE) break;
    const parentEl = parent as HTMLElement;
    if (BLOCK_TAG_NAMES.has(parentEl.tagName.toLowerCase())) break;
    let sibling: Node | null = edge === 'end' ? boundary.nextSibling : boundary.previousSibling;
    let hasOtherContent = false;
    while (sibling) {
      if (isMeaningfulInlineNode(sibling)) {
        hasOtherContent = true;
        break;
      }
      sibling = edge === 'end' ? sibling.nextSibling : sibling.previousSibling;
    }
    if (hasOtherContent) break;
    boundary = parentEl;
  }
  return boundary;
};

/**
 * Strip empty `<mark>` / `<code>` ghost tags that browsers or Android IMEs
 * may spawn when splitting lines on Enter near inline formatted text.
 */
const unwrapEmptyInlineTags = (root: HTMLElement): boolean => {
  const candidates = root.querySelectorAll('mark, code');
  if (candidates.length === 0) return false;
  const sel = window.getSelection();
  let changed = false;

  candidates.forEach((node) => {
    const elem = node as HTMLElement;
    const parent = elem.parentNode;
    if (!parent) return;
    if (stripZwsp(elem.textContent || '').length > 0) return;

    const caretInside = Boolean(sel && sel.rangeCount > 0 && elem.contains(sel.anchorNode));
    const idxInParent = Array.prototype.indexOf.call(parent.childNodes, elem);
    const firstChild = elem.firstChild;
    while (elem.firstChild) {
      parent.insertBefore(elem.firstChild, elem);
    }
    parent.removeChild(elem);
    changed = true;

    if (caretInside && sel) {
      try {
        const nextRange = document.createRange();
        if (firstChild && firstChild.parentNode === parent) {
          nextRange.setStartBefore(firstChild);
        } else {
          nextRange.setStart(parent, Math.min(idxInParent, parent.childNodes.length));
        }
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      } catch {
        // Leave selection as-is if range positioning fails
      }
    }
  });

  return changed;
};

const INLINE_FORMAT_TAGS = new Set([
  'mark',
  'code',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'del',
  's',
  'strike',
  'a',
]);

const getEnclosingInlineFormatTags = (root: HTMLElement, node: Node | null): HTMLElement[] => {
  const tags: HTMLElement[] = [];
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const el = cur as HTMLElement;
      const name = el.tagName.toLowerCase();
      if (BLOCK_TAG_NAMES.has(name)) break;
      if (INLINE_FORMAT_TAGS.has(name)) tags.push(el);
    }
    cur = cur.parentNode;
  }
  return tags;
};

const getNodeCaretKey = (el: HTMLElement): string | null => {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0);
  const offsets = getVisualCaretOffsets(el);
  return `${offsets.start}:${offsets.end}:${r.startContainer === el ? 'root' : r.startContainer.nodeName}`;
};

const createStyledInlineElement = (
  fmt: 'highlight' | 'code',
  text?: string,
  highlightColor: HighlightColor = DEFAULT_HIGHLIGHT_COLOR,
): HTMLElement => {
  const elem = document.createElement(fmt === 'highlight' ? 'mark' : 'code');
  if (fmt === 'highlight') {
    const safe = sanitizeHighlightColor(highlightColor);
    elem.setAttribute('class', 'ivory-hl');
    elem.setAttribute('data-hl', safe);
    elem.setAttribute('style', getHighlightInlineStyle(safe));
  } else {
    elem.setAttribute('style', MARK_STYLE_CODE);
  }
  if (text !== undefined) {
    elem.textContent = text;
  }
  return elem;
};

const createStyledLinkElement = (label: string, safeUrl: string): HTMLAnchorElement => {
  const a = document.createElement('a');
  a.setAttribute('href', safeUrl);
  a.setAttribute('data-ivory-link', 'true');
  a.setAttribute('rel', 'noopener noreferrer');
  a.setAttribute('style', MARK_STYLE_LINK);
  a.textContent = label;
  return a;
};

type LinkPopoverState = {
  open: boolean;
  label: string;
  url: string;
  mode: 'insert' | 'edit';
  source: 'visual' | 'markdown';
  top: number;
  left: number;
  visualRange: Range | null;
  visualLinkEl: HTMLAnchorElement | null;
  mdStart: number;
  mdEnd: number;
  error: string;
};

export const NoteEditor: React.FC<NoteEditorProps> = ({
  note,
  allNotes,
  folders,
  isSidebarOpen,
  fullWidthEditor,
  onToggleSidebar,
  onBack,
  onUpdateNote,
  onPendingChange,
  onUpdateCanvasAppearance,
  onSelectNote,
  onOpenInspector,
  onOpenGraph,
  isInspectorOpen,
  onCreateNoteWithTitle,
  onCreateTaskFromSelection,
  onExtractSelectionToNote,
  hideCanvasHeaderChrome = false,
  onDeleteNote,
  onToggleFocus,
}) => {
  const [content, setContent] = useState(note.content);
  const [title, setTitle] = useState(note.title);
  const mode = note.mode || 'document';
  const [editMode, setEditModeState] = useState<'visual' | 'split' | 'raw' | 'rich'>(() => {
    try {
      const saved = localStorage.getItem('ivory:edit-mode-v2');
      if (saved === 'visual' || saved === 'split' || saved === 'raw' || saved === 'rich') return saved;
    } catch {}
    return 'visual';
  });
  const setEditMode = useCallback((newMode: 'visual' | 'split' | 'raw' | 'rich') => {
    setEditModeState(newMode);
    try {
      localStorage.setItem('ivory:edit-mode-v2', newMode);
    } catch {}
  }, []);
  const visualEditorRef = useRef<HTMLDivElement | null>(null);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [fontCategory, setFontCategory] = useState<'Tümü' | 'Favoriler' | FontCategory>('Tümü');
  const [fontSearch, setFontSearch] = useState('');
  const [favoriteFonts, setFavoriteFonts] = useState<NoteFont[]>(() => readFavoriteFonts());
  const fontMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncFavs = () => setFavoriteFonts(readFavoriteFonts());
    window.addEventListener('ivory:favorite-fonts-changed', syncFavs);
    return () => window.removeEventListener('ivory:favorite-fonts-changed', syncFavs);
  }, []);

  useEffect(() => {
    ensureFont(note.font);
  }, [note.font]);

  useEffect(() => {
    if (!fontMenuOpen) return;
    ensureAllFonts();
    const handleOutside = (e: MouseEvent) => {
      if (fontMenuRef.current && !fontMenuRef.current.contains(e.target as Node)) {
        setFontMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFontMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [fontMenuOpen]);
  const [fontSizeMenuOpen, setFontSizeMenuOpen] = useState(false);
  const fontSizeMenuRef = useRef<HTMLDivElement | null>(null);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);
  const [blockMenuOpen, setBlockMenuOpen] = useState(false);
  const blockMenuRef = useRef<HTMLDivElement | null>(null);
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const overflowMenuRef = useRef<HTMLDivElement | null>(null);
  const [isFocusActive, setIsFocusActive] = useState(false);
  const formatBarRef = useRef<HTMLDivElement | null>(null);
  const [formatCanScrollRight, setFormatCanScrollRight] = useState(false);
  const [activeMarks, setActiveMarks] = useState<ActiveMarks>(EMPTY_ACTIVE_MARKS);
  const editorHistoryRef = useRef<EditorHistory>(new EditorHistory({ maxEntries: 120, coalesceMs: 500 }));
  const pendingMarksRef = useRef<Partial<Record<'highlight' | 'code', boolean>>>({});
  const pendingExitMarksRef = useRef<Partial<Record<'highlight' | 'code', boolean>>>({});
  const pendingHighlightColorRef = useRef<HighlightColor>(readStoredHighlightColor());
  const lastPendingCaretKeyRef = useRef<string | null>(null);
  const [highlightColor, setHighlightColor] = useState<HighlightColor>(readStoredHighlightColor);
  const [highlightMenuOpen, setHighlightMenuOpen] = useState(false);
  const [highlightMenuPos, setHighlightMenuPos] = useState<{ top: number; left: number } | null>(null);
  const highlightMenuRef = useRef<HTMLDivElement | null>(null);
  const highlightPopoverRef = useRef<HTMLDivElement | null>(null);
  const [selectionMenu, setSelectionMenu] = useState<{
    visible: boolean;
    text: string;
    rect: SelectionRectLike | null;
    minTop: number;
  }>({ visible: false, text: '', rect: null, minTop: 8 });
  const isDraggingSelectionRef = useRef(false);
  const selectionRafRef = useRef<number | null>(null);
  const [linkPopover, setLinkPopover] = useState<LinkPopoverState | null>(null);
  const linkPopoverRef = useRef<HTMLDivElement | null>(null);
  const linkUrlInputRef = useRef<HTMLInputElement | null>(null);
  const currentFontSize = note.fontSize || 17;

  const updateFormatScrollHint = useCallback(() => {
    const el = formatBarRef.current;
    if (!el) return;
    setFormatCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    if (mode === 'canvas') return;
    updateFormatScrollHint();
    const el = formatBarRef.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateFormatScrollHint) : null;
    ro?.observe(el);
    window.addEventListener('resize', updateFormatScrollHint);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateFormatScrollHint);
    };
  }, [mode, updateFormatScrollHint]);

  // Android: tell MainActivity when a text note editor is active so edge gesture exclusion
  // centers on the active editing zone within Android's 200dp per-edge limit.
  useEffect(() => {
    const bridge = (window as unknown as {
      __IVORY_ANDROID__?: { setEditorGestureGuard?: (active: boolean) => void };
    }).__IVORY_ANDROID__;
    const active = mode !== 'canvas';
    try {
      bridge?.setEditorGestureGuard?.(active);
    } catch {
      // Ignore bridge errors on web/older APK builds
    }
    return () => {
      try {
        bridge?.setEditorGestureGuard?.(false);
      } catch {
        // Ignore bridge errors
      }
    };
  }, [mode]);

  const closeAllToolbarMenus = useCallback(() => {
    setModeMenuOpen(false);
    setFontMenuOpen(false);
    setFontSizeMenuOpen(false);
    setBlockMenuOpen(false);
    setOverflowMenuOpen(false);
  }, []);

  useEffect(() => {
    if (!blockMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (blockMenuRef.current && !blockMenuRef.current.contains(e.target as Node)) {
        setBlockMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBlockMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [blockMenuOpen]);

  useEffect(() => {
    if (!overflowMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (overflowMenuRef.current && !overflowMenuRef.current.contains(e.target as Node)) {
        setOverflowMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverflowMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [overflowMenuOpen]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [modeMenuOpen]);

  useEffect(() => {
    if (!fontSizeMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (fontSizeMenuRef.current && !fontSizeMenuRef.current.contains(e.target as Node)) {
        setFontSizeMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFontSizeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [fontSizeMenuOpen]);

  const [, setCanvasHeaderControls] = useState<React.ReactNode>(null);
  const [activeLineTop, setActiveLineTop] = useState(8);
  const [slashMenu, setSlashMenu] = useState<{ 
    open: boolean; 
    top: number; 
    left: number;
    slashIndex: number;
    isLineMode?: boolean;
    source?: 'slash' | 'insert' | 'line';
  } | null>(null);
  const [wikiPopup, setWikiPopup] = useState<{ open: boolean; top: number; left: number; query: string } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const latestTitleRef = useRef(note.title);
  const latestContentRef = useRef(note.content);

  const resizeContentTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  const updateActiveLinePosition = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const pos = textarea.selectionStart;
    const textBefore = textarea.value.slice(0, pos);
    const lineIdx = textBefore.split('\n').length - 1;
    const computed = window.getComputedStyle(textarea);
    const lineHeight = parseFloat(computed.lineHeight) || 29.6;
    const paddingTop = parseFloat(computed.paddingTop) || 8;
    // Vertically center 22px handle buttons on the text line
    const verticalOffset = Math.max(0, (lineHeight - 22) / 2);
    const top = Math.max(4, lineIdx * lineHeight + paddingTop + verticalOffset - textarea.scrollTop);
    setActiveLineTop(top);
  }, []);

  const openLineMenu = (btnEl: HTMLElement, source: 'insert' | 'line') => {
    const rect = btnEl.getBoundingClientRect();
    let top = rect.bottom + 8;
    if (top + 410 > window.innerHeight) top = Math.max(12, rect.top - 410 - 8);
    let left = rect.left;
    if (left + 360 > window.innerWidth - 12) left = Math.max(12, window.innerWidth - 372);

    setSlashMenu({
      open: true,
      top,
      left,
      slashIndex: textareaRef.current?.selectionStart ?? 0,
      isLineMode: source === 'line',
      source,
    });
  };

  useEffect(() => {
    updateActiveLinePosition();
  }, [content, editMode, updateActiveLinePosition]);

  useLayoutEffect(() => {
    resizeContentTextarea();
  }, [content, editMode, note.font, note.id, resizeContentTextarea]);

  useEffect(() => {
    const resize = () => resizeContentTextarea();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [resizeContentTextarea]);

  useLayoutEffect(() => {
    // Aynı notta metadata (font/accent vb.) güncellenirken bekleyen yazıyı ezme.
    // Debounce tamamlandığında flushChanges en güncel noteRef ile metadata'yı koruyarak birleştirir.
    if (pendingRef.current?.id === note.id) return;
    latestContentRef.current = note.content;
    latestTitleRef.current = note.title;
    setContent(note.content);
    setTitle(note.title);
    pendingMarksRef.current = {};
    pendingExitMarksRef.current = {};
    lastPendingCaretKeyRef.current = null;
    setLinkPopover(null);
    editorHistoryRef.current.reset(
      note.content,
      note.content.length,
      note.content.length,
      editMode === 'visual' ? 'visual' : 'markdown',
    );
  }, [note.id, note.title, note.content]); // eslint-disable-line react-hooks/exhaustive-deps

  // Başlık alanını içeriğe göre otomatik büyüt (uzun başlık taşmasın, alt satıra insin)
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [title, note.font, note.id, isSidebarOpen, isInspectorOpen]);

  const stats = useMemo(() => {
    const text = content.trim();
    const words = text ? text.split(/\s+/).length : 0;
    const readMinutes = Math.max(1, Math.ceil(words / 200));
    return { words, readMinutes };
  }, [content]);

  // Yazarken her tuş vuruşunda tüm uygulamayı yeniden çizmemek için
  // değişiklikleri biriktirip kısa bir gecikmeyle üst bileşene iletiyoruz.
  const noteRef = useRef(note);
  noteRef.current = note;
  const onUpdateRef = useRef(onUpdateNote);
  onUpdateRef.current = onUpdateNote;
  const pendingRef = useRef<{ id: string; title: string; content: string; base: typeof note } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveIntervalMsRef = useRef<number>(DEFAULT_AUTOSAVE_MINUTES * 60 * 1000);
  const pendingTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const scheduleTimeout = useCallback((fn: () => void, delay: number) => {
    const id = setTimeout(() => {
      pendingTimeoutsRef.current.delete(id);
      fn();
    }, delay);
    pendingTimeoutsRef.current.add(id);
    return id;
  }, []);

  useEffect(() => {
    const timeouts = pendingTimeoutsRef.current;
    return () => {
      timeouts.forEach((id) => clearTimeout(id));
      timeouts.clear();
    };
  }, []);

  const flushChanges = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    const base = noteRef.current.id === pending.id ? noteRef.current : pending.base;
    return onUpdateRef.current({
      ...base,
      title: pending.title,
      content: pending.content,
      updatedAt: Date.now(),
    });
  }, []);

  // Not değişince / bileşen kapanınca / sekme kapanınca bekleyen değişiklikleri kaydet
  useEffect(() => {
    const flushBeforeSync = (event: Event) => {
      const result = flushChanges();
      if (result && typeof (result as Promise<void>).then === 'function') {
        (event as CustomEvent<{ waitUntil?: (promise: Promise<unknown>) => void }>).detail?.waitUntil?.(
          Promise.resolve(result)
        );
      }
    };
    const flushEditor = (event: Event) => {
      const customEvent = event as CustomEvent<{
        noteId?: string;
        flushed?: { title: string; content: string };
      }>;
      if (pendingRef.current && (!customEvent.detail?.noteId || customEvent.detail.noteId === pendingRef.current.id)) {
        if (customEvent.detail) {
          customEvent.detail.flushed = {
            title: pendingRef.current.title,
            content: pendingRef.current.content,
          };
        }
      }
      flushChanges();
    };
    const flushOnVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushChanges();
      }
    };
    window.addEventListener('beforeunload', flushChanges);
    window.addEventListener('pagehide', flushChanges);
    document.addEventListener('visibilitychange', flushOnVisibility);
    window.addEventListener('ivory:before-sync-pull', flushBeforeSync);
    window.addEventListener('ivory:flush-editor', flushEditor);
    return () => {
      window.removeEventListener('beforeunload', flushChanges);
      window.removeEventListener('pagehide', flushChanges);
      document.removeEventListener('visibilitychange', flushOnVisibility);
      window.removeEventListener('ivory:before-sync-pull', flushBeforeSync);
      window.removeEventListener('ivory:flush-editor', flushEditor);
      flushChanges();
    };
  }, [note.id, flushChanges]);

  // Sync auto-save interval from preferences and live settings event
  useEffect(() => {
    let cancelled = false;
    const applyIntervalMinutes = (raw: unknown) => {
      const nextMs = clampAutosaveMinutes(raw) * 60 * 1000;
      autosaveIntervalMsRef.current = nextMs;
      if (timerRef.current && pendingRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(flushChanges, nextMs);
      }
    };

    readPreference<number>('autosave-minutes')
      .then((val) => {
        if (cancelled || val === undefined) return;
        autosaveIntervalMsRef.current = clampAutosaveMinutes(val) * 60 * 1000;
      })
      .catch(() => {});

    const handleIntervalChanged = (event: Event) => {
      const custom = event as CustomEvent<number | { minutes?: number } | undefined>;
      const raw = typeof custom.detail === 'number' ? custom.detail : custom.detail?.minutes;
      if (raw !== undefined && Number.isFinite(Number(raw))) {
        applyIntervalMinutes(raw);
      } else {
        readPreference<number>('autosave-minutes')
          .then((val) => {
            if (!cancelled) applyIntervalMinutes(val);
          })
          .catch(() => {});
      }
    };

    window.addEventListener('ivory:autosave-interval-changed', handleIntervalChanged);
    return () => {
      cancelled = true;
      window.removeEventListener('ivory:autosave-interval-changed', handleIntervalChanged);
    };
  }, [flushChanges]);

  const saveChanges = useCallback((changes: { title?: string; content?: string }) => {
    const currentNote = noteRef.current;
    const wasClean = !pendingRef.current || pendingRef.current.id !== currentNote.id;
    const existing = wasClean ? null : pendingRef.current;
    const next = {
      id: currentNote.id,
      title: changes.title ?? existing?.title ?? latestTitleRef.current,
      content: changes.content ?? existing?.content ?? latestContentRef.current,
      base: existing?.base ?? currentNote,
    };
    pendingRef.current = next;
    // Start a single non-resetting periodic auto-save timer on clean -> dirty.
    // Immediate flushes happen on Ctrl+S, note switch, view switch, visibility hidden, and close.
    if (!timerRef.current) {
      timerRef.current = setTimeout(flushChanges, autosaveIntervalMsRef.current);
    }
    if (wasClean) {
      onPendingChange?.();
    }
  }, [flushChanges, onPendingChange]);

  const handleTitleChange = (val: string) => {
    latestTitleRef.current = val;
    setTitle(val);
    saveChanges({ title: val });
  };

  const recordEditorSnapshot = useCallback(
    (
      nextContent: string,
      selStart: number,
      selEnd: number,
      historyMode: EditorHistoryMode,
      options?: EditorHistoryPushOptions,
    ) => {
      editorHistoryRef.current.push(nextContent, selStart, selEnd, historyMode, options);
    },
    [],
  );

  const commitMarkdownContent = useCallback(
    (
      nextContent: string,
      selStart: number,
      selEnd = selStart,
      options: EditorHistoryPushOptions = { forceNew: true, groupKey: 'action' },
    ) => {
      const textarea = textareaRef.current;
      if (textarea) {
        editorHistoryRef.current.syncSelection(textarea.selectionStart, textarea.selectionEnd, 'markdown');
      }
      latestContentRef.current = nextContent;
      setContent(nextContent);
      saveChanges({ content: nextContent });
      recordEditorSnapshot(nextContent, selStart, selEnd, 'markdown', options);
    },
    [recordEditorSnapshot, saveChanges],
  );

  const handleContentChange = (val: string, selStart?: number, selEnd?: number) => {
    const pos = selStart ?? val.length;
    latestContentRef.current = val;
    setContent(val);
    saveChanges({ content: val });
    recordEditorSnapshot(val, pos, selEnd ?? pos, 'markdown', { groupKey: 'type' });
  };

  useEffect(() => {
    if (visualEditorRef.current && document.activeElement !== visualEditorRef.current) {
      const currentText = pendingRef.current?.id === note.id ? latestContentRef.current : note.content;
      visualEditorRef.current.innerHTML = markdownToHtml(currentText);
    }
  }, [note.id, note.content, editMode]);

  const handleVisualInput = useCallback((options?: EditorHistoryPushOptions) => {
    const el = visualEditorRef.current;
    if (!el) return;
    unwrapEmptyInlineTags(el);
    const md = htmlToMarkdown(el.innerHTML);
    const offsets = getVisualCaretOffsets(el);
    latestContentRef.current = md;
    setContent(md);
    saveChanges({ content: md });
    recordEditorSnapshot(md, offsets.start, offsets.end, 'visual', options ?? { groupKey: 'type' });
  }, [recordEditorSnapshot, saveChanges]);

  const performEditorUndoRedo = useCallback((direction: 'undo' | 'redo'): boolean => {
    const hist = editorHistoryRef.current;
    const snap = direction === 'undo' ? hist.undo() : hist.redo();
    if (!snap) return false;
    pendingMarksRef.current = {};
    pendingExitMarksRef.current = {};
    lastPendingCaretKeyRef.current = null;
    latestContentRef.current = snap.content;
    setContent(snap.content);
    saveChanges({ content: snap.content });

    if (editMode === 'visual' && visualEditorRef.current) {
      const el = visualEditorRef.current;
      el.innerHTML = markdownToHtml(snap.content);
      scheduleTimeout(() => {
        el.focus();
        setVisualCaretOffsets(el, snap.selectionStart, snap.selectionEnd);
        updateActiveMarks();
      }, 0);
    } else if (textareaRef.current) {
      const textarea = textareaRef.current;
      scheduleTimeout(() => {
        textarea.focus();
        const s = Math.min(snap.selectionStart, snap.content.length);
        const e = Math.min(snap.selectionEnd, snap.content.length);
        textarea.setSelectionRange(s, e);
        updateActiveLinePosition();
        updateActiveMarks();
      }, 0);
    }
    return true;
  }, [editMode, saveChanges, scheduleTimeout]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchEditMode = useCallback((nextMode: 'visual' | 'split' | 'raw' | 'rich') => {
    if (editMode === 'visual' && visualEditorRef.current) {
      const md = htmlToMarkdown(visualEditorRef.current.innerHTML);
      if (md !== latestContentRef.current) {
        latestContentRef.current = md;
        setContent(md);
        saveChanges({ content: md });
        recordEditorSnapshot(md, md.length, md.length, 'visual', { forceNew: true, groupKey: 'mode' });
      }
    }
    pendingMarksRef.current = {};
    pendingExitMarksRef.current = {};
    lastPendingCaretKeyRef.current = null;
    setLinkPopover(null);
    setEditMode(nextMode);
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      if (nextMode === 'visual') visualEditorRef.current?.focus();
      else if (nextMode === 'raw' || nextMode === 'split') textareaRef.current?.focus();
    }, 50);
  }, [editMode, recordEditorSnapshot, setEditMode, saveChanges, scheduleTimeout]);

  useEffect(() => {
    if (!highlightMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (highlightMenuRef.current?.contains(target)) return;
      if (highlightPopoverRef.current?.contains(target)) return;
      setHighlightMenuOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHighlightMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [highlightMenuOpen]);

  const updateActiveMarks = useCallback(() => {
    const applyNext = (next: ActiveMarks) => {
      setActiveMarks((prev) =>
        prev.bold === next.bold &&
        prev.italic === next.italic &&
        prev.underline === next.underline &&
        prev.strike === next.strike &&
        prev.code === next.code &&
        prev.highlight === next.highlight &&
        prev.highlightColor === next.highlightColor &&
        prev.link === next.link
          ? prev
          : next
      );
    };

    if (editMode === 'visual') {
      const el = visualEditorRef.current;
      const sel = window.getSelection();
      if (!el || !sel || !sel.anchorNode || !el.contains(sel.anchorNode)) {
        applyNext(EMPTY_ACTIVE_MARKS);
        return;
      }

      // Reset pending toggle flags if the user moved the caret somewhere else without typing
      const caretKey = getNodeCaretKey(el);
      if (lastPendingCaretKeyRef.current && caretKey !== lastPendingCaretKeyRef.current) {
        pendingMarksRef.current = {};
        pendingExitMarksRef.current = {};
        lastPendingCaretKeyRef.current = null;
      }

      let code = Boolean(findEnclosingInlineTag(el, sel.anchorNode, 'code'));
      const enclosingMark = findEnclosingInlineTag(el, sel.anchorNode, 'mark');
      let highlight = Boolean(enclosingMark);
      let activeHlColor: HighlightColor | undefined = enclosingMark
        ? sanitizeHighlightColor(enclosingMark.getAttribute('data-hl'))
        : undefined;
      if (!highlight) {
        let node: Node | null = sel.anchorNode;
        while (node && node !== el) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            const elem = node as HTMLElement;
            if (elem.tagName.toLowerCase() === 'span' && elem.style.backgroundColor && elem.style.backgroundColor !== 'transparent') {
              highlight = true;
              activeHlColor = 'yellow';
              break;
            }
          }
          node = node.parentNode;
        }
      }
      const link = Boolean(findEnclosingInlineTag(el, sel.anchorNode, 'a'));

      // Reflect bas-çek pending toggle state immediately on the toolbar button
      if (pendingMarksRef.current.highlight) {
        highlight = true;
        activeHlColor = pendingHighlightColorRef.current;
      }
      if (pendingExitMarksRef.current.highlight) {
        highlight = false;
        activeHlColor = undefined;
      }
      if (pendingMarksRef.current.code) code = true;
      if (pendingExitMarksRef.current.code) code = false;

      let bold = false;
      let italic = false;
      let underline = false;
      let strike = false;
      try {
        bold = document.queryCommandState('bold');
        italic = document.queryCommandState('italic');
        underline = link
          ? Boolean(findEnclosingInlineTag(el, sel.anchorNode, 'u'))
          : document.queryCommandState('underline');
        strike = document.queryCommandState('strikeThrough');
      } catch {
        // queryCommandState unsupported edge case
      }
      applyNext({
        bold,
        italic,
        underline,
        strike,
        code,
        highlight,
        ...(activeHlColor ? { highlightColor: activeHlColor } : {}),
        link,
      });
      return;
    }

    if (editMode === 'raw' || editMode === 'split') {
      const textarea = textareaRef.current;
      if (!textarea || document.activeElement !== textarea) {
        applyNext(EMPTY_ACTIVE_MARKS);
        return;
      }
      applyNext(detectMarkdownMarks(textarea.value, textarea.selectionStart, textarea.selectionEnd));
      return;
    }

    applyNext(EMPTY_ACTIVE_MARKS);
  }, [editMode]);

  const hideSelectionMenu = useCallback(() => {
    setSelectionMenu((prev) => (prev.visible ? { visible: false, text: '', rect: null, minTop: prev.minTop } : prev));
  }, []);

  const syncSelectionMenuNow = useCallback(() => {
    if (editMode !== 'visual' || highlightMenuOpen || linkPopover?.open) {
      hideSelectionMenu();
      return;
    }
    if (isDraggingSelectionRef.current) return;
    const el = visualEditorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      hideSelectionMenu();
      return;
    }
    if (!sel.anchorNode || !sel.focusNode || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) {
      hideSelectionMenu();
      return;
    }
    const text = stripZwsp(sel.toString());
    if (!text.trim()) {
      hideSelectionMenu();
      return;
    }
    const range = sel.getRangeAt(0);
    let rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      const firstClientRect = range.getClientRects()[0];
      if (!firstClientRect || (firstClientRect.width === 0 && firstClientRect.height === 0)) {
        hideSelectionMenu();
        return;
      }
      rect = firstClientRect;
    }
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      hideSelectionMenu();
      return;
    }
    const toolbarBottom = formatBarRef.current?.closest('.studio-document-toolbar')?.getBoundingClientRect().bottom ?? 0;
    const minTop = Math.max(8, Math.round(toolbarBottom + 6));
    const nextRect: SelectionRectLike = {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: rect.height,
    };
    setSelectionMenu((prev) => {
      if (
        prev.visible &&
        prev.text === text &&
        prev.minTop === minTop &&
        prev.rect &&
        Math.abs(prev.rect.top - nextRect.top) < 1 &&
        Math.abs(prev.rect.left - nextRect.left) < 1 &&
        Math.abs(prev.rect.width - nextRect.width) < 1 &&
        Math.abs(prev.rect.height - nextRect.height) < 1
      ) {
        return prev;
      }
      return { visible: true, text, rect: nextRect, minTop };
    });
  }, [editMode, hideSelectionMenu, highlightMenuOpen, linkPopover?.open]);

  const scheduleSelectionMenuSync = useCallback(() => {
    if (selectionRafRef.current !== null) cancelAnimationFrame(selectionRafRef.current);
    selectionRafRef.current = requestAnimationFrame(() => {
      selectionRafRef.current = null;
      syncSelectionMenuNow();
    });
  }, [syncSelectionMenuNow]);

  useEffect(() => {
    if (editMode !== 'visual') {
      hideSelectionMenu();
      return;
    }
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && (target as HTMLElement).closest?.('.studio-sel-menu')) return;
      if (e.button === 0 && target && visualEditorRef.current?.contains(target)) {
        isDraggingSelectionRef.current = true;
        hideSelectionMenu();
      } else {
        isDraggingSelectionRef.current = false;
        hideSelectionMenu();
      }
    };
    const onMouseUp = () => {
      if (!isDraggingSelectionRef.current) return;
      isDraggingSelectionRef.current = false;
      scheduleSelectionMenuSync();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        hideSelectionMenu();
      }
    };
    const onBlur = () => {
      isDraggingSelectionRef.current = false;
      hideSelectionMenu();
    };
    document.addEventListener('selectionchange', scheduleSelectionMenuSync);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', scheduleSelectionMenuSync, true);
    window.addEventListener('resize', scheduleSelectionMenuSync);
    window.addEventListener('blur', onBlur);
    return () => {
      if (selectionRafRef.current !== null) {
        cancelAnimationFrame(selectionRafRef.current);
        selectionRafRef.current = null;
      }
      document.removeEventListener('selectionchange', scheduleSelectionMenuSync);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', scheduleSelectionMenuSync, true);
      window.removeEventListener('resize', scheduleSelectionMenuSync);
      window.removeEventListener('blur', onBlur);
    };
  }, [editMode, hideSelectionMenu, scheduleSelectionMenuSync]);

  const clearVisualSelectionFormatting = useCallback(() => {
    const el = visualEditorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return;

    const plainText = stripZwsp(range.toString());
    if (!plainText) return;

    const preOffsets = getVisualCaretOffsets(el);
    editorHistoryRef.current.syncSelection(preOffsets.start, preOffsets.end, 'visual');

    // If selection lies strictly inside one or more nested inline format tags, split outward
    // so only the selected slice becomes plain text while adjacent styled slices stay intact.
    const startTags = getEnclosingInlineFormatTags(el, range.startContainer);
    const endTags = getEnclosingInlineFormatTags(el, range.endContainer);
    const sharedTags = startTags.filter((tagEl) => endTags.includes(tagEl));
    const outerShared = sharedTags.length > 0 ? sharedTags[sharedTags.length - 1] : null;

    let plainNode: Text;
    if (outerShared && outerShared.parentNode) {
      const beforeRange = document.createRange();
      beforeRange.setStartBefore(outerShared);
      beforeRange.setEnd(range.startContainer, range.startOffset);
      const afterRange = document.createRange();
      afterRange.setStart(range.endContainer, range.endOffset);
      afterRange.setEndAfter(outerShared);

      const beforeFrag = beforeRange.cloneContents();
      const afterFrag = afterRange.cloneContents();

      plainNode = document.createTextNode(plainText);
      const parent = outerShared.parentNode;
      const frag = document.createDocumentFragment();
      if (stripZwsp(beforeFrag.textContent || '').length > 0) frag.appendChild(beforeFrag);
      frag.appendChild(plainNode);
      if (stripZwsp(afterFrag.textContent || '').length > 0) frag.appendChild(afterFrag);
      parent.replaceChild(frag, outerShared);
    } else {
      range.deleteContents();
      plainNode = document.createTextNode(plainText);
      range.insertNode(plainNode);
    }

    unwrapEmptyInlineTags(el);
    const nextRange = document.createRange();
    nextRange.setStart(plainNode, 0);
    nextRange.setEnd(plainNode, plainNode.length);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    pendingMarksRef.current = {};
    pendingExitMarksRef.current = {};
    lastPendingCaretKeyRef.current = null;
    handleVisualInput({ forceNew: true, groupKey: 'format' });
    updateActiveMarks();
    scheduleSelectionMenuSync();
    soundEngine.playActionChime('high');
  }, [handleVisualInput, scheduleSelectionMenuSync, updateActiveMarks]);

  const toggleVisualWikiLink = useCallback(() => {
    const el = visualEditorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return;

    const raw = stripZwsp(range.toString());
    if (!raw.trim()) return;
    const next = toggleWikiLinkText(raw);
    const preOffsets = getVisualCaretOffsets(el);
    editorHistoryRef.current.syncSelection(preOffsets.start, preOffsets.end, 'visual');

    range.deleteContents();
    const textNode = document.createTextNode(next.text);
    range.insertNode(textNode);

    const nextRange = document.createRange();
    nextRange.setStart(textNode, 0);
    nextRange.setEnd(textNode, textNode.length);
    sel.removeAllRanges();
    sel.addRange(nextRange);

    handleVisualInput({ forceNew: true, groupKey: 'wikilink' });
    updateActiveMarks();
    scheduleSelectionMenuSync();
    soundEngine.playActionChime('high');
  }, [handleVisualInput, scheduleSelectionMenuSync, updateActiveMarks]);

  const handleSelectionCreateTask = useCallback(() => {
    if (!onCreateTaskFromSelection) return;
    const title = clampTaskTitleFromSelection(selectionMenu.text);
    if (!title) return;
    hideSelectionMenu();
    void onCreateTaskFromSelection(title, note.id);
    soundEngine.playActionChime('high');
  }, [hideSelectionMenu, note.id, onCreateTaskFromSelection, selectionMenu.text]);

  const handleSelectionExtractToNote = useCallback(() => {
    if (!onExtractSelectionToNote) return;
    const el = visualEditorRef.current;
    const sel = window.getSelection();
    const extracted = deriveNoteExtractionFromSelection(selectionMenu.text);
    if (!extracted) return;

    if (el && sel && sel.rangeCount > 0 && el.contains(sel.anchorNode) && !sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const preOffsets = getVisualCaretOffsets(el);
      editorHistoryRef.current.syncSelection(preOffsets.start, preOffsets.end, 'visual');
      range.deleteContents();
      const linkNode = document.createTextNode(`[[${extracted.title}]]`);
      range.insertNode(linkNode);
      const nextRange = document.createRange();
      nextRange.setStart(linkNode, linkNode.length);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      handleVisualInput({ forceNew: true, groupKey: 'wikilink' });
      updateActiveMarks();
    }

    hideSelectionMenu();
    void onExtractSelectionToNote(extracted.title, extracted.body, note.id, note.folderId ?? null);
    soundEngine.playActionChime('high');
  }, [
    handleVisualInput,
    hideSelectionMenu,
    note.folderId,
    note.id,
    onExtractSelectionToNote,
    selectionMenu.text,
    updateActiveMarks,
  ]);

  useEffect(() => {
    document.addEventListener('selectionchange', updateActiveMarks);
    updateActiveMarks();
    return () => document.removeEventListener('selectionchange', updateActiveMarks);
  }, [updateActiveMarks]);

  useEffect(() => {
    if (!linkPopover?.open) return;
    scheduleTimeout(() => linkUrlInputRef.current?.focus(), 10);
    const onOutside = (e: MouseEvent) => {
      if (linkPopoverRef.current && !linkPopoverRef.current.contains(e.target as Node)) {
        setLinkPopover(null);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [linkPopover?.open, scheduleTimeout]);

  const handleVisualPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const plainText = e.clipboardData.getData('text/plain');
    if (!plainText) return;
    const el = visualEditorRef.current;
    if (el) {
      const offsets = getVisualCaretOffsets(el);
      editorHistoryRef.current.syncSelection(offsets.start, offsets.end, 'visual');

      const sel = window.getSelection();
      const pendingExitFmt = pendingExitMarksRef.current.highlight
        ? 'highlight'
        : pendingExitMarksRef.current.code
          ? 'code'
          : null;
      const pendingOnFmt = pendingMarksRef.current.highlight
        ? 'highlight'
        : pendingMarksRef.current.code
          ? 'code'
          : null;

      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode) && sel.getRangeAt(0).collapsed) {
        const range = sel.getRangeAt(0);
        if (pendingExitFmt) {
          const tag = pendingExitFmt === 'highlight' ? 'mark' : 'code';
          const enclosing = findEnclosingInlineTag(el, range.startContainer, tag);
          if (enclosing && enclosing.parentNode) {
            const atEnd = isCaretAtEndOfElement(enclosing, range);
            const atStart = isCaretAtStartOfElement(enclosing, range);
            const plainNode = document.createTextNode(plainText);
            if (atEnd) {
              const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'end');
              boundary.parentNode?.insertBefore(plainNode, boundary.nextSibling);
            } else if (atStart) {
              const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'start');
              boundary.parentNode?.insertBefore(plainNode, boundary);
            } else {
              const afterRange = document.createRange();
              afterRange.setStart(range.startContainer, range.startOffset);
              afterRange.setEnd(enclosing, enclosing.childNodes.length);
              const trailingFrag = afterRange.extractContents();
              const trailingColor =
                pendingExitFmt === 'highlight'
                  ? sanitizeHighlightColor(enclosing.getAttribute('data-hl'))
                  : undefined;
              const trailingEl = createStyledInlineElement(pendingExitFmt, undefined, trailingColor);
              trailingEl.appendChild(trailingFrag);
              const refNode = enclosing.nextSibling;
              enclosing.parentNode.insertBefore(plainNode, refNode);
              if (stripZwsp(trailingEl.textContent || '').length > 0) {
                enclosing.parentNode.insertBefore(trailingEl, refNode);
              }
            }
            const nextRange = document.createRange();
            nextRange.setStart(plainNode, plainNode.length);
            nextRange.collapse(true);
            sel.removeAllRanges();
            sel.addRange(nextRange);
            pendingExitMarksRef.current = {};
            lastPendingCaretKeyRef.current = null;
            handleVisualInput({ forceNew: true, groupKey: 'paste' });
            updateActiveMarks();
            return;
          }
        } else if (pendingOnFmt) {
          const elem = createStyledInlineElement(
            pendingOnFmt,
            plainText,
            pendingOnFmt === 'highlight' ? pendingHighlightColorRef.current : undefined,
          );
          if (el.childNodes.length === 0) {
            const lineDiv = document.createElement('div');
            lineDiv.appendChild(elem);
            el.appendChild(lineDiv);
          } else {
            range.insertNode(elem);
          }
          const nextRange = document.createRange();
          nextRange.selectNodeContents(elem);
          nextRange.collapse(false);
          sel.removeAllRanges();
          sel.addRange(nextRange);
          pendingMarksRef.current = {};
          lastPendingCaretKeyRef.current = null;
          handleVisualInput({ forceNew: true, groupKey: 'paste' });
          updateActiveMarks();
          return;
        }
      }
    }
    document.execCommand('insertText', false, plainText);
    handleVisualInput({ forceNew: true, groupKey: 'paste' });
  };

  /**
   * Handle bas-çek (toggle ON / OFF) text insertion and clean Enter/Shift+Enter exit
   * in visual contentEditable mode for `<mark>` and `<code>` using the NATIVE DOM
   * `beforeinput` InputEvent (React 19's synthetic `onBeforeInput` lacks `inputType`).
   */
  const handleVisualBeforeInput = useCallback((e: InputEvent) => {
    if (e.isComposing) return;
    const el = visualEditorRef.current;
    if (!el) return;

    const pendingOn: Array<'highlight' | 'code'> = [];
    if (pendingMarksRef.current.highlight) pendingOn.push('highlight');
    if (pendingMarksRef.current.code) pendingOn.push('code');
    const pendingOff: Array<'highlight' | 'code'> = [];
    if (pendingExitMarksRef.current.highlight) pendingOff.push('highlight');
    if (pendingExitMarksRef.current.code) pendingOff.push('code');

    const inputType = typeof e.inputType === 'string' ? e.inputType : '';

    // Always handle Enter / Shift+Enter cleanly around <mark>/<code> so browsers never
    // clone a ghost highlight onto the next line (either when toggled OFF or at span end).
    if (inputType === 'insertParagraph' || inputType === 'insertLineBreak') {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return;
      const range = sel.getRangeAt(0);
      if (!range.collapsed) return;

      const exitTagFromPending =
        pendingOff.length > 0 ? (pendingOff[0] === 'highlight' ? 'mark' : 'code') : null;
      const enclosingFromPending = exitTagFromPending
        ? findEnclosingInlineTag(el, range.startContainer, exitTagFromPending)
        : null;
      const enclosingMark = findEnclosingInlineTag(el, range.startContainer, 'mark');
      const enclosingCode = findEnclosingInlineTag(el, range.startContainer, 'code');
      const enclosing = enclosingFromPending ?? enclosingMark ?? enclosingCode;
      if (!enclosing || !enclosing.parentNode) {
        pendingMarksRef.current = {};
        pendingExitMarksRef.current = {};
        lastPendingCaretKeyRef.current = null;
        return;
      }

      const atEnd = isCaretAtEndOfElement(enclosing, range);
      const atStart = isCaretAtStartOfElement(enclosing, range);
      const forceExitByToggle = Boolean(enclosingFromPending);
      if (!forceExitByToggle && !atEnd) {
        // Inside an active span without turning it off -> let browser split naturally.
        return;
      }

      e.preventDefault();
      const preOffsets = getVisualCaretOffsets(el);
      editorHistoryRef.current.syncSelection(preOffsets.start, preOffsets.end, 'visual');

      const fmt: 'highlight' | 'code' = enclosing.tagName.toLowerCase() === 'mark' ? 'highlight' : 'code';
      const enclosingBlock = getEnclosingBlockElement(el, enclosing);
      const container: HTMLElement = enclosingBlock ?? el;

      if (inputType === 'insertLineBreak') {
        const br = document.createElement('br');
        let insertParent: Node;
        let insertBeforeNode: Node | null;

        if (atEnd) {
          const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'end');
          insertParent = boundary.parentNode ?? container;
          insertBeforeNode = boundary.nextSibling;
        } else if (atStart) {
          const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'start');
          insertParent = boundary.parentNode ?? container;
          insertBeforeNode = boundary;
        } else {
          const afterRange = document.createRange();
          afterRange.setStart(range.startContainer, range.startOffset);
          afterRange.setEnd(enclosing, enclosing.childNodes.length);
          const trailingFrag = afterRange.extractContents();
          const trailingColor =
            fmt === 'highlight' ? sanitizeHighlightColor(enclosing.getAttribute('data-hl')) : undefined;
          const trailingEl = createStyledInlineElement(fmt, undefined, trailingColor);
          trailingEl.appendChild(trailingFrag);
          const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'end');
          insertParent = boundary.parentNode ?? container;
          insertBeforeNode = boundary.nextSibling;
          if (stripZwsp(trailingEl.textContent || '').length > 0) {
            insertParent.insertBefore(trailingEl, insertBeforeNode);
            insertBeforeNode = trailingEl;
          }
        }

        insertParent.insertBefore(br, insertBeforeNode);
        if (!br.nextSibling) {
          insertParent.appendChild(document.createElement('br'));
        }
        const brIndex = Array.prototype.indexOf.call(insertParent.childNodes, br);
        const nextRange = document.createRange();
        nextRange.setStart(insertParent, brIndex + 1);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      } else {
        // insertParagraph: split into a clean new <div> block outside <mark>/<code>
        const newBlock = document.createElement(
          enclosingBlock && enclosingBlock.tagName.toLowerCase() === 'p' ? 'p' : 'div',
        );

        if (atStart && forceExitByToggle) {
          newBlock.appendChild(document.createElement('br'));
          if (enclosingBlock && enclosingBlock.parentNode) {
            enclosingBlock.parentNode.insertBefore(newBlock, enclosingBlock);
          } else {
            const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'start');
            el.insertBefore(newBlock, boundary);
          }
        } else {
          let trailingSpan: HTMLElement | null = null;
          if (!atEnd && !atStart) {
            const afterInline = document.createRange();
            afterInline.setStart(range.startContainer, range.startOffset);
            afterInline.setEnd(enclosing, enclosing.childNodes.length);
            const splitFrag = afterInline.extractContents();
            const trailingColor =
              fmt === 'highlight' ? sanitizeHighlightColor(enclosing.getAttribute('data-hl')) : undefined;
            const candidate = createStyledInlineElement(fmt, undefined, trailingColor);
            candidate.appendChild(splitFrag);
            if (stripZwsp(candidate.textContent || '').length > 0) {
              trailingSpan = candidate;
            }
          }

          const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'end');
          const afterRange = document.createRange();
          afterRange.setStartAfter(boundary);
          afterRange.setEnd(container, container.childNodes.length);
          const trailingFrag = afterRange.extractContents();

          if (trailingSpan) {
            newBlock.appendChild(trailingSpan);
          }
          if (Array.from(trailingFrag.childNodes).some(isMeaningfulInlineNode)) {
            newBlock.appendChild(trailingFrag);
          }
          if (newBlock.childNodes.length === 0) {
            newBlock.appendChild(document.createElement('br'));
          }

          if (enclosingBlock && enclosingBlock.parentNode) {
            enclosingBlock.parentNode.insertBefore(newBlock, enclosingBlock.nextSibling);
            if (stripZwsp(enclosingBlock.textContent || '').length === 0 && !enclosingBlock.querySelector('br,img,hr')) {
              enclosingBlock.appendChild(document.createElement('br'));
            }
          } else {
            const leadingDiv = document.createElement('div');
            const leadRange = document.createRange();
            leadRange.setStart(el, 0);
            leadRange.setEndAfter(boundary);
            leadingDiv.appendChild(leadRange.extractContents());
            el.insertBefore(leadingDiv, el.firstChild);
            el.insertBefore(newBlock, leadingDiv.nextSibling);
          }
        }

        unwrapEmptyInlineTags(el);
        const nextRange = document.createRange();
        nextRange.setStart(newBlock, 0);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }

      pendingMarksRef.current = {};
      pendingExitMarksRef.current = {};
      lastPendingCaretKeyRef.current = null;
      handleVisualInput({ forceNew: true, groupKey: 'format-exit' });
      updateActiveMarks();
      return;
    }

    if (pendingOn.length === 0 && pendingOff.length === 0) return;

    // Backspace / delete cancels pending toggle cleanly
    if (inputType.startsWith('delete')) {
      pendingMarksRef.current = {};
      pendingExitMarksRef.current = {};
      lastPendingCaretKeyRef.current = null;
      scheduleTimeout(updateActiveMarks, 0);
      return;
    }

    if (inputType !== 'insertText' || !e.data) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return;
    const range = sel.getRangeAt(0);
    if (!range.collapsed) return;

    const preOffsets = getVisualCaretOffsets(el);
    editorHistoryRef.current.syncSelection(preOffsets.start, preOffsets.end, 'visual');

    // Case 1: Exiting an active <mark>/<code> (split if in middle, insert sibling text node after if at end)
    if (pendingOff.length > 0) {
      const exitFmt = pendingOff[0];
      const tag = exitFmt === 'highlight' ? 'mark' : 'code';
      const enclosing = findEnclosingInlineTag(el, range.startContainer, tag);
      if (enclosing && enclosing.parentNode) {
        e.preventDefault();
        const atEnd = isCaretAtEndOfElement(enclosing, range);
        const atStart = isCaretAtStartOfElement(enclosing, range);
        const plainNode = document.createTextNode(e.data);

        if (atEnd) {
          const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'end');
          boundary.parentNode?.insertBefore(plainNode, boundary.nextSibling);
        } else if (atStart) {
          const boundary = findHighestInlineBoundaryAtEdge(enclosing, el, 'start');
          boundary.parentNode?.insertBefore(plainNode, boundary);
        } else {
          // Split enclosing inline element cleanly at caret
          const afterRange = document.createRange();
          afterRange.setStart(range.startContainer, range.startOffset);
          afterRange.setEnd(enclosing, enclosing.childNodes.length);
          const trailingFrag = afterRange.extractContents();
          const trailingColor =
            exitFmt === 'highlight'
              ? sanitizeHighlightColor(enclosing.getAttribute('data-hl'))
              : undefined;
          const trailingEl = createStyledInlineElement(exitFmt, undefined, trailingColor);
          trailingEl.appendChild(trailingFrag);
          const refNode = enclosing.nextSibling;
          enclosing.parentNode.insertBefore(plainNode, refNode);
          if (trailingEl.textContent && trailingEl.textContent.length > 0) {
            enclosing.parentNode.insertBefore(trailingEl, refNode);
          }
        }

        const nextRange = document.createRange();
        nextRange.setStart(plainNode, plainNode.length);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        pendingExitMarksRef.current[exitFmt] = false;
        lastPendingCaretKeyRef.current = null;
        handleVisualInput({ forceNew: true, groupKey: 'format-exit' });
        updateActiveMarks();
        return;
      }
      pendingExitMarksRef.current = {};
      lastPendingCaretKeyRef.current = null;
    }

    // Case 2: Opening a new <mark>/<code> span on first typed character
    if (pendingOn.length > 0) {
      e.preventDefault();
      let innerMost: HTMLElement | null = null;
      let outerMost: HTMLElement | null = null;
      for (const fmt of pendingOn) {
        const elem = createStyledInlineElement(
          fmt,
          undefined,
          fmt === 'highlight' ? pendingHighlightColorRef.current : undefined,
        );
        if (!outerMost) outerMost = elem;
        if (innerMost) innerMost.appendChild(elem);
        innerMost = elem;
      }
      const textNode = document.createTextNode(e.data);
      innerMost!.appendChild(textNode);

      // Ensure empty contentEditable has a line container <div>
      if (el.childNodes.length === 0) {
        const lineDiv = document.createElement('div');
        lineDiv.appendChild(outerMost!);
        el.appendChild(lineDiv);
      } else {
        range.insertNode(outerMost!);
      }

      const nextRange = document.createRange();
      nextRange.setStart(textNode, textNode.length);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      pendingMarksRef.current = {};
      lastPendingCaretKeyRef.current = null;
      handleVisualInput({ forceNew: true, groupKey: 'format-open' });
      updateActiveMarks();
    }
  }, [handleVisualInput, scheduleTimeout, updateActiveMarks]);

  useEffect(() => {
    if (editMode !== 'visual') return;
    const el = visualEditorRef.current;
    if (!el) return;
    el.addEventListener('beforeinput', handleVisualBeforeInput);
    return () => el.removeEventListener('beforeinput', handleVisualBeforeInput);
  }, [editMode, handleVisualBeforeInput]);

  const openLinkPopover = useCallback((source: 'visual' | 'markdown') => {
    const toolbarEl = formatBarRef.current?.closest('.studio-document-toolbar');
    const toolbarRect = toolbarEl?.getBoundingClientRect();
    const baseTop = toolbarRect ? Math.min(window.innerHeight - 210, toolbarRect.bottom + 8) : 96;
    const baseLeft = toolbarRect ? Math.max(12, Math.min(window.innerWidth - 340, toolbarRect.right - 340)) : 24;

    if (source === 'visual') {
      const el = visualEditorRef.current;
      if (!el) return;
      const sel = window.getSelection();
      const hasSelInEditor = Boolean(sel && sel.rangeCount > 0 && el.contains(sel.anchorNode));
      const range = hasSelInEditor && sel ? sel.getRangeAt(0).cloneRange() : null;
      const existingAnchor = hasSelInEditor && sel ? (findEnclosingInlineTag(el, sel.anchorNode, 'a') as HTMLAnchorElement | null) : null;
      if (existingAnchor) {
        setLinkPopover({
          open: true,
          label: existingAnchor.textContent || '',
          url: existingAnchor.getAttribute('href') || '',
          mode: 'edit',
          source: 'visual',
          top: baseTop,
          left: baseLeft,
          visualRange: range,
          visualLinkEl: existingAnchor,
          mdStart: 0,
          mdEnd: 0,
          error: '',
        });
        return;
      }
      const selectedText = range ? range.toString() : '';
      setLinkPopover({
        open: true,
        label: selectedText,
        url: '',
        mode: 'insert',
        source: 'visual',
        top: baseTop,
        left: baseLeft,
        visualRange: range,
        visualLinkEl: null,
        mdStart: 0,
        mdEnd: 0,
        error: '',
      });
      return;
    }

    const textarea = textareaRef.current;
    if (!textarea) {
      if (editMode === 'rich') {
        setEditMode('split');
        scheduleTimeout(() => openLinkPopover('markdown'), 60);
      }
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;
    const enclosing = findEnclosingMarkdownLink(val, start, end);
    if (enclosing) {
      setLinkPopover({
        open: true,
        label: enclosing.label,
        url: enclosing.url,
        mode: 'edit',
        source: 'markdown',
        top: baseTop,
        left: baseLeft,
        visualRange: null,
        visualLinkEl: null,
        mdStart: enclosing.start,
        mdEnd: enclosing.end,
        error: '',
      });
      return;
    }
    setLinkPopover({
      open: true,
      label: val.slice(start, end),
      url: '',
      mode: 'insert',
      source: 'markdown',
      top: baseTop,
      left: baseLeft,
      visualRange: null,
      visualLinkEl: null,
      mdStart: start,
      mdEnd: end,
      error: '',
    });
  }, [editMode, scheduleTimeout, setEditMode]);

  const applyLinkPopover = useCallback(() => {
    if (!linkPopover) return;
    const safeUrl = sanitizeLinkUrl(linkPopover.url);
    if (!safeUrl) {
      setLinkPopover((prev) => (prev ? { ...prev, error: 'Geçerli bir bağlantı adresi gir (https://, http://, mailto: veya /yol).' } : prev));
      return;
    }
    const label = linkPopover.label.trim() || safeUrl;

    if (linkPopover.source === 'visual') {
      const el = visualEditorRef.current;
      if (!el) return;
      el.focus();
      const offsets = getVisualCaretOffsets(el);
      editorHistoryRef.current.syncSelection(offsets.start, offsets.end, 'visual');
      if (linkPopover.mode === 'edit' && linkPopover.visualLinkEl && el.contains(linkPopover.visualLinkEl)) {
        const a = linkPopover.visualLinkEl;
        a.setAttribute('href', safeUrl);
        a.setAttribute('data-ivory-link', 'true');
        a.setAttribute('rel', 'noopener noreferrer');
        a.setAttribute('style', MARK_STYLE_LINK);
        a.textContent = label;
        const sel = window.getSelection();
        if (sel) {
          const r = document.createRange();
          r.setStartAfter(a);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
        }
      } else {
        const a = createStyledLinkElement(label, safeUrl);
        const sel = window.getSelection();
        const range = linkPopover.visualRange;
        if (range && el.contains(range.commonAncestorContainer)) {
          range.deleteContents();
          range.insertNode(a);
        } else if (el.childNodes.length === 0) {
          const div = document.createElement('div');
          div.appendChild(a);
          el.appendChild(div);
        } else {
          const last = el.lastElementChild || el;
          last.appendChild(a);
        }
        if (sel) {
          const r = document.createRange();
          r.setStartAfter(a);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
        }
      }
      setLinkPopover(null);
      handleVisualInput({ forceNew: true, groupKey: 'link' });
      updateActiveMarks();
      soundEngine.playActionChime('high');
      return;
    }

    const textarea = textareaRef.current;
    if (!textarea) return;
    const val = textarea.value;
    const insertion = `[${label}](${safeUrl})`;
    const next = val.slice(0, linkPopover.mdStart) + insertion + val.slice(linkPopover.mdEnd);
    const nextCursor = linkPopover.mdStart + insertion.length;
    setLinkPopover(null);
    commitMarkdownContent(next, nextCursor, nextCursor, { forceNew: true, groupKey: 'link' });
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(nextCursor, nextCursor);
      updateActiveLinePosition();
      updateActiveMarks();
    }, 0);
  }, [commitMarkdownContent, handleVisualInput, linkPopover, scheduleTimeout, updateActiveLinePosition, updateActiveMarks]);

  const removeLinkFromPopover = useCallback(() => {
    if (!linkPopover || linkPopover.mode !== 'edit') return;

    if (linkPopover.source === 'visual') {
      const el = visualEditorRef.current;
      const a = linkPopover.visualLinkEl;
      if (!el || !a || !a.parentNode) return;
      el.focus();
      const offsets = getVisualCaretOffsets(el);
      editorHistoryRef.current.syncSelection(offsets.start, offsets.end, 'visual');
      const textNode = document.createTextNode(a.textContent || '');
      a.parentNode.replaceChild(textNode, a);
      const sel = window.getSelection();
      if (sel) {
        const r = document.createRange();
        r.setStart(textNode, textNode.length);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      setLinkPopover(null);
      handleVisualInput({ forceNew: true, groupKey: 'link-remove' });
      updateActiveMarks();
      soundEngine.playActionChime('low');
      return;
    }

    const textarea = textareaRef.current;
    if (!textarea) return;
    const val = textarea.value;
    const plainLabel = linkPopover.label;
    const next = val.slice(0, linkPopover.mdStart) + plainLabel + val.slice(linkPopover.mdEnd);
    const nextEnd = linkPopover.mdStart + plainLabel.length;
    setLinkPopover(null);
    commitMarkdownContent(next, linkPopover.mdStart, nextEnd, { forceNew: true, groupKey: 'link-remove' });
    soundEngine.playActionChime('low');
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(linkPopover.mdStart, nextEnd);
      updateActiveLinePosition();
      updateActiveMarks();
    }, 0);
  }, [commitMarkdownContent, handleVisualInput, linkPopover, scheduleTimeout, updateActiveLinePosition, updateActiveMarks]);

  const toggleVisualInlineElement = useCallback((
    fmt: 'highlight' | 'code',
    options?: { highlightColor?: HighlightColor; removeHighlight?: boolean; explicitColorPick?: boolean },
  ) => {
    const el = visualEditorRef.current;
    if (!el) return;
    const chosenColor = fmt === 'highlight' ? sanitizeHighlightColor(options?.highlightColor ?? highlightColor) : DEFAULT_HIGHLIGHT_COLOR;
    el.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) {
      if (options?.removeHighlight) {
        pendingMarksRef.current[fmt] = false;
        pendingExitMarksRef.current[fmt] = false;
      } else {
        if (fmt === 'highlight') pendingHighlightColorRef.current = chosenColor;
        pendingMarksRef.current[fmt] = options?.explicitColorPick ? true : !pendingMarksRef.current[fmt];
        pendingExitMarksRef.current[fmt] = false;
      }
      lastPendingCaretKeyRef.current = getNodeCaretKey(el);
      updateActiveMarks();
      return;
    }

    const tag = fmt === 'highlight' ? 'mark' : 'code';
    const range = sel.getRangeAt(0);

    // 1. Non-collapsed selection -> wrap, switch color, or unwrap cleanly (true toggle)
    if (!range.collapsed) {
      pendingMarksRef.current[fmt] = false;
      pendingExitMarksRef.current[fmt] = false;
      lastPendingCaretKeyRef.current = null;

      const preOffsets = getVisualCaretOffsets(el);
      editorHistoryRef.current.syncSelection(preOffsets.start, preOffsets.end, 'visual');

      const enclosingStart = findEnclosingInlineTag(el, range.startContainer, tag);
      const enclosingEnd = findEnclosingInlineTag(el, range.endContainer, tag);

      if (enclosingStart && enclosingStart === enclosingEnd && enclosingStart.parentNode) {
        const currentColor = fmt === 'highlight' ? sanitizeHighlightColor(enclosingStart.getAttribute('data-hl')) : DEFAULT_HIGHLIGHT_COLOR;
        const shouldSwitchColor =
          fmt === 'highlight' &&
          !options?.removeHighlight &&
          options?.explicitColorPick &&
          currentColor !== chosenColor;

        const fullText = enclosingStart.textContent || '';
        const selectedText = range.toString();

        if (shouldSwitchColor) {
          if (selectedText.length === fullText.length) {
            enclosingStart.setAttribute('class', 'ivory-hl');
            enclosingStart.setAttribute('data-hl', chosenColor);
            enclosingStart.setAttribute('style', getHighlightInlineStyle(chosenColor));
          } else {
            const beforeRange = document.createRange();
            beforeRange.setStart(enclosingStart, 0);
            beforeRange.setEnd(range.startContainer, range.startOffset);
            const afterRange = document.createRange();
            afterRange.setStart(range.endContainer, range.endOffset);
            afterRange.setEnd(enclosingStart, enclosingStart.childNodes.length);

            const beforeText = beforeRange.toString();
            const afterText = afterRange.toString();
            const parent = enclosingStart.parentNode;
            const refNode = enclosingStart.nextSibling;

            const updatedEl = createStyledInlineElement('highlight', selectedText, chosenColor);
            if (beforeText.length > 0) {
              enclosingStart.textContent = beforeText;
              parent.insertBefore(updatedEl, refNode);
            } else {
              parent.replaceChild(updatedEl, enclosingStart);
            }
            if (afterText.length > 0) {
              const afterEl = createStyledInlineElement('highlight', afterText, currentColor);
              parent.insertBefore(afterEl, updatedEl.nextSibling);
            }
            const nextRange = document.createRange();
            nextRange.selectNodeContents(updatedEl);
            sel.removeAllRanges();
            sel.addRange(nextRange);
          }
        } else if (selectedText.length === fullText.length) {
          // Selection is inside an existing <mark>/<code> -> unwrap whole element
          const textNode = document.createTextNode(fullText);
          enclosingStart.parentNode.replaceChild(textNode, enclosingStart);
          const nextRange = document.createRange();
          nextRange.setStart(textNode, 0);
          nextRange.setEnd(textNode, textNode.length);
          sel.removeAllRanges();
          sel.addRange(nextRange);
        } else {
          // Split into [before?] [plain selected] [after?]
          const beforeRange = document.createRange();
          beforeRange.setStart(enclosingStart, 0);
          beforeRange.setEnd(range.startContainer, range.startOffset);
          const afterRange = document.createRange();
          afterRange.setStart(range.endContainer, range.endOffset);
          afterRange.setEnd(enclosingStart, enclosingStart.childNodes.length);

          const beforeText = beforeRange.toString();
          const afterText = afterRange.toString();
          const parent = enclosingStart.parentNode;
          const refNode = enclosingStart.nextSibling;

          const plainNode = document.createTextNode(selectedText);
          if (beforeText.length > 0) {
            enclosingStart.textContent = beforeText;
            parent.insertBefore(plainNode, refNode);
          } else {
            parent.replaceChild(plainNode, enclosingStart);
          }
          if (afterText.length > 0) {
            const afterEl = createStyledInlineElement(fmt, afterText, currentColor);
            parent.insertBefore(afterEl, plainNode.nextSibling);
          }
          const nextRange = document.createRange();
          nextRange.setStart(plainNode, 0);
          nextRange.setEnd(plainNode, plainNode.length);
          sel.removeAllRanges();
          sel.addRange(nextRange);
        }
      } else if (!options?.removeHighlight) {
        // Wrap selection in a single clean <mark>/<code> without double-nesting same tag
        const fragment = range.extractContents();
        fragment.querySelectorAll?.(tag).forEach((inner) => {
          const parent = inner.parentNode;
          if (!parent) return;
          while (inner.firstChild) parent.insertBefore(inner.firstChild, inner);
          parent.removeChild(inner);
        });
        const wrapper = createStyledInlineElement(fmt, undefined, chosenColor);
        wrapper.appendChild(fragment);
        range.insertNode(wrapper);
        const nextRange = document.createRange();
        nextRange.selectNodeContents(wrapper);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      }

      handleVisualInput({ forceNew: true, groupKey: 'format' });
      updateActiveMarks();
      soundEngine.playActionChime('high');
      return;
    }

    // 2. Collapsed caret -> remove, recolor existing mark, or bas-çek toggle ON / OFF for subsequent typing!
    const enclosing = findEnclosingInlineTag(el, range.startContainer, tag);
    if (enclosing) {
      const currentColor = fmt === 'highlight' ? sanitizeHighlightColor(enclosing.getAttribute('data-hl')) : DEFAULT_HIGHLIGHT_COLOR;
      if (fmt === 'highlight' && options?.removeHighlight && enclosing.parentNode) {
        const textNode = document.createTextNode(enclosing.textContent || '');
        enclosing.parentNode.replaceChild(textNode, enclosing);
        const nextRange = document.createRange();
        nextRange.setStart(textNode, Math.min(textNode.length, range.startOffset));
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        pendingMarksRef.current[fmt] = false;
        pendingExitMarksRef.current[fmt] = false;
        handleVisualInput({ forceNew: true, groupKey: 'format' });
        updateActiveMarks();
        soundEngine.playActionChime('high');
        return;
      }
      if (fmt === 'highlight' && options?.explicitColorPick && currentColor !== chosenColor) {
        enclosing.setAttribute('class', 'ivory-hl');
        enclosing.setAttribute('data-hl', chosenColor);
        enclosing.setAttribute('style', getHighlightInlineStyle(chosenColor));
        pendingHighlightColorRef.current = chosenColor;
        pendingMarksRef.current[fmt] = false;
        pendingExitMarksRef.current[fmt] = false;
        handleVisualInput({ forceNew: true, groupKey: 'format' });
        updateActiveMarks();
        soundEngine.playActionChime('high');
        return;
      }
      pendingMarksRef.current[fmt] = false;
      pendingExitMarksRef.current[fmt] = !pendingExitMarksRef.current[fmt];
    } else if (options?.removeHighlight) {
      pendingMarksRef.current[fmt] = false;
      pendingExitMarksRef.current[fmt] = false;
    } else {
      if (fmt === 'highlight') pendingHighlightColorRef.current = chosenColor;
      pendingExitMarksRef.current[fmt] = false;
      pendingMarksRef.current[fmt] = options?.explicitColorPick ? true : !pendingMarksRef.current[fmt];
    }
    lastPendingCaretKeyRef.current = getNodeCaretKey(el);
    updateActiveMarks();
    soundEngine.playActionChime('high');
  }, [handleVisualInput, highlightColor, updateActiveMarks]);

  const handleVisualKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    const isMod = e.ctrlKey || e.metaKey;

    if (isMod && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        e.stopPropagation();
        performEditorUndoRedo(e.shiftKey ? 'redo' : 'undo');
        return;
      }
      if (key === 'y') {
        e.preventDefault();
        e.stopPropagation();
        performEditorUndoRedo('redo');
        return;
      }
      if (key === 'b') {
        e.preventDefault();
        applyToolbarFormat('bold');
        return;
      }
      if (key === 'i') {
        e.preventDefault();
        applyToolbarFormat('italic');
        return;
      }
      if (key === 'u') {
        e.preventDefault();
        applyToolbarFormat('underline');
        return;
      }
      if (key === 'e') {
        e.preventDefault();
        applyToolbarFormat('code');
        return;
      }
      if (key === 'k') {
        e.preventDefault();
        e.stopPropagation();
        applyToolbarFormat('link');
        return;
      }
      if (e.shiftKey && (key === 's' || key === 'x')) {
        e.preventDefault();
        applyToolbarFormat('strike');
        return;
      }
      if (e.shiftKey && key === 'h') {
        e.preventDefault();
        applyToolbarFormat('highlight');
        return;
      }
    }

    if (e.altKey && !isMod) {
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleFontSizeChange(currentFontSize + 1);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleFontSizeChange(currentFontSize - 1);
        return;
      }
    }
  };

  const applyHighlightChoice = (color: HighlightColor | 'remove') => {
    setHighlightMenuOpen(false);
    if (color === 'remove') {
      if (editMode === 'visual') {
        toggleVisualInlineElement('highlight', { removeHighlight: true });
      } else {
        applyFormatting('highlight', { removeHighlight: true });
        scheduleTimeout(updateActiveMarks, 10);
      }
      return;
    }
    setHighlightColor(color);
    pendingHighlightColorRef.current = color;
    try {
      localStorage.setItem(HIGHLIGHT_COLOR_STORAGE_KEY, color);
    } catch {
      // Depolama erişimi yoksa sessizce yoksay
    }
    if (editMode === 'visual') {
      toggleVisualInlineElement('highlight', { highlightColor: color, explicitColorPick: true });
    } else {
      applyFormatting('highlight', { highlightColor: color });
      scheduleTimeout(updateActiveMarks, 10);
    }
  };

  const toggleHighlightPopover = () => {
    if (highlightMenuOpen) {
      setHighlightMenuOpen(false);
      return;
    }
    const anchor = highlightMenuRef.current;
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      const maxLeft = Math.max(8, window.innerWidth - 212);
      setHighlightMenuPos({
        top: rect.bottom + 6,
        left: Math.min(Math.max(8, rect.left), maxLeft),
      });
    }
    setHighlightMenuOpen(true);
  };

  const applyToolbarFormat = (format: InlineFormat) => {
    if (format === 'link') {
      openLinkPopover(editMode === 'visual' ? 'visual' : 'markdown');
      return;
    }

    if (editMode === 'visual') {
      const el = visualEditorRef.current;
      if (!el) return;
      if (format === 'highlight') {
        toggleVisualInlineElement('highlight', { highlightColor });
        return;
      }
      if (format === 'code') {
        toggleVisualInlineElement('code');
        return;
      }
      el.focus();
      const preOffsets = getVisualCaretOffsets(el);
      editorHistoryRef.current.syncSelection(preOffsets.start, preOffsets.end, 'visual');
      if (format === 'bold') document.execCommand('bold', false);
      else if (format === 'italic') document.execCommand('italic', false);
      else if (format === 'underline') document.execCommand('underline', false);
      else if (format === 'strike') document.execCommand('strikeThrough', false);
      handleVisualInput({ forceNew: true, groupKey: 'format' });
      updateActiveMarks();
      soundEngine.playActionChime('high');
    } else {
      applyFormatting(format, format === 'highlight' ? { highlightColor } : undefined);
      scheduleTimeout(updateActiveMarks, 10);
    }
  };

  const applyBlockFormat = (blockId: QuickBlockId) => {
    setBlockMenuOpen(false);
    const prefixMap: Record<Exclude<QuickBlockId, 'code-block'>, string> = {
      h1: '# ',
      h2: '## ',
      h3: '### ',
      bullet: '- ',
      todo: '- [ ] ',
      quote: '> ',
    };

    if (editMode === 'rich') {
      setEditMode('split');
      scheduleTimeout(() => applyBlockFormat(blockId), 60);
      return;
    }

    if (editMode === 'visual') {
      const el = visualEditorRef.current;
      if (!el) return;
      el.focus();
      const sel = window.getSelection();

      if (blockId === 'code-block') {
        const hasSelectionInEditor = Boolean(sel && sel.rangeCount > 0 && el.contains(sel.anchorNode));
        const selectedText = hasSelectionInEditor && sel ? sel.toString() : '';
        const snippet = selectedText ? `\`\`\`\n${selectedText}\n\`\`\`` : '```\n\n```';
        if (hasSelectionInEditor) {
          document.execCommand('insertText', false, snippet);
          handleVisualInput();
        } else {
          const cur = latestContentRef.current;
          const sep = cur.length > 0 && !cur.endsWith('\n') ? '\n' : '';
          const next = cur + sep + snippet;
          latestContentRef.current = next;
          setContent(next);
          saveChanges({ content: next });
          el.innerHTML = markdownToHtml(next);
        }
        soundEngine.playActionChime('high');
        return;
      }

      const prefix = prefixMap[blockId];
      const existingPrefixRe = /^(#{1,6}\s*|- \[[ xX]\]\s*|- |\* |\d+\.\s*|>\s*)/;

      const placeCaretAfter = (targetNode: Text, offset: number) => {
        if (!sel) return;
        const range = document.createRange();
        range.setStart(targetNode, Math.min(offset, targetNode.length));
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      };

      const hasAnchorInEditor = Boolean(sel && sel.rangeCount > 0 && el.contains(sel.anchorNode));
      if (!hasAnchorInEditor || !sel) {
        const cur = latestContentRef.current;
        const sep = cur.length > 0 && !cur.endsWith('\n') ? '\n' : '';
        const next = cur + sep + prefix;
        latestContentRef.current = next;
        setContent(next);
        saveChanges({ content: next });
        el.innerHTML = markdownToHtml(next);
        const lastChild = el.lastElementChild;
        if (lastChild?.firstChild?.nodeType === Node.TEXT_NODE) {
          const t = lastChild.firstChild as Text;
          placeCaretAfter(t, t.length);
        }
        soundEngine.playActionChime('high');
        return;
      }

      let blockNode: Node | null = sel.anchorNode;
      if (blockNode === el) {
        if (el.childNodes.length === 0) {
          const div = document.createElement('div');
          const textNode = document.createTextNode(prefix);
          div.appendChild(textNode);
          el.appendChild(div);
          placeCaretAfter(textNode, prefix.length);
          handleVisualInput();
          soundEngine.playActionChime('high');
          return;
        }
        blockNode = el.childNodes[Math.min(sel.anchorOffset, el.childNodes.length - 1)] || el.lastChild;
      } else {
        while (blockNode && blockNode.parentNode !== el) {
          blockNode = blockNode.parentNode;
        }
      }

      if (!blockNode) return;

      if (blockNode.nodeType === Node.TEXT_NODE) {
        const textNode = blockNode as Text;
        const stripped = (textNode.textContent || '').replace(existingPrefixRe, '');
        textNode.textContent = prefix + stripped;
        placeCaretAfter(textNode, stripped.length === 0 ? prefix.length : textNode.length);
      } else if (blockNode.nodeType === Node.ELEMENT_NODE) {
        const blockEl = blockNode as HTMLElement;
        const rawText = blockEl.textContent || '';
        const match = rawText.match(existingPrefixRe);
        if (match && match[0].length > 0) {
          let remaining = match[0].length;
          const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
          let curr = walker.nextNode() as Text | null;
          while (curr && remaining > 0) {
            if (curr.length <= remaining) {
              remaining -= curr.length;
              curr.textContent = '';
            } else {
              curr.textContent = (curr.textContent || '').slice(remaining);
              remaining = 0;
            }
            curr = walker.nextNode() as Text | null;
          }
        }
        // Remove sole placeholder <br> when inserting prefix on an empty line
        if (blockEl.childNodes.length === 1 && blockEl.firstChild?.nodeName === 'BR') {
          blockEl.removeChild(blockEl.firstChild);
        }
        const prefixNode = document.createTextNode(prefix);
        blockEl.insertBefore(prefixNode, blockEl.firstChild);
        const remainingText = (blockEl.textContent || '').slice(prefix.length);
        if (remainingText.trim().length === 0) {
          placeCaretAfter(prefixNode, prefix.length);
        } else {
          const range = document.createRange();
          range.selectNodeContents(blockEl);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }

      handleVisualInput();
      updateActiveMarks();
      soundEngine.playActionChime('high');
      return;
    }

    // Markdown ('raw' or 'split') mode
    if (blockId === 'code-block') {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const val = textarea.value;
      const selected = val.slice(start, end);
      const before = val.slice(0, start);
      const lead = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
      const trail = end < val.length && val[end] !== '\n' ? '\n' : '';
      const block = `${lead}\`\`\`\n${selected}\n\`\`\`${trail}`;
      const newContent = val.slice(0, start) + block + val.slice(end);
      const cursorPos = start + lead.length + 4 + selected.length;
      commitMarkdownContent(newContent, cursorPos, cursorPos, { forceNew: true, groupKey: 'block' });
      scheduleTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(cursorPos, cursorPos);
        updateActiveLinePosition();
        updateActiveMarks();
      }, 0);
      soundEngine.playActionChime('high');
      return;
    }

    turnCurrentLineInto(blockId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const isMod = e.ctrlKey || e.metaKey;

    // Formatting & history shortcuts
    if (isMod && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        e.stopPropagation();
        performEditorUndoRedo(e.shiftKey ? 'redo' : 'undo');
        return;
      }
      if (key === 'y') {
        e.preventDefault();
        e.stopPropagation();
        performEditorUndoRedo('redo');
        return;
      }
      if (key === 'b') {
        e.preventDefault();
        applyToolbarFormat('bold');
        return;
      }
      if (key === 'i') {
        e.preventDefault();
        applyToolbarFormat('italic');
        return;
      }
      if (key === 'u') {
        e.preventDefault();
        applyToolbarFormat('underline');
        return;
      }
      if (key === 'e') {
        e.preventDefault();
        applyToolbarFormat('code');
        return;
      }
      if (key === 'k') {
        e.preventDefault();
        e.stopPropagation();
        applyToolbarFormat('link');
        return;
      }
      if (e.shiftKey && (key === 's' || key === 'x')) {
        e.preventDefault();
        applyToolbarFormat('strike');
        return;
      }
      if (e.shiftKey && key === 'h') {
        e.preventDefault();
        applyToolbarFormat('highlight');
        return;
      }
    }

    // Font size shortcut (Alt + '+' or Alt + '-')
    if (e.altKey && !isMod) {
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleFontSizeChange(currentFontSize + 1);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleFontSizeChange(currentFontSize - 1);
        return;
      }
    }

    // Smart Backspace: when cursor is between empty wrapper delimiters like **|**, delete both
    if (e.key === 'Backspace' && !e.shiftKey && !e.altKey && !isMod) {
      const textarea = textareaRef.current;
      if (textarea && textarea.selectionStart === textarea.selectionEnd) {
        const pos = textarea.selectionStart;
        const val = textarea.value;
        const delimiterPairs = [
          { prefix: '**', suffix: '**' },
          { prefix: '==', suffix: '==' },
          { prefix: '~~', suffix: '~~' },
          { prefix: '<u>', suffix: '</u>' },
          { prefix: '`', suffix: '`' },
          { prefix: '*', suffix: '*' },
          { prefix: '[[', suffix: ']]' },
        ];
        for (const { prefix, suffix } of delimiterPairs) {
          const before = val.substring(pos - prefix.length, pos);
          const after = val.substring(pos, pos + suffix.length);
          if (before === prefix && after === suffix) {
            e.preventDefault();
            const newContent = val.substring(0, pos - prefix.length) + val.substring(pos + suffix.length);
            const newPos = pos - prefix.length;
            commitMarkdownContent(newContent, newPos, newPos, { forceNew: true, groupKey: 'erase' });
            scheduleTimeout(() => {
              textarea.focus();
              textarea.setSelectionRange(newPos, newPos);
              updateActiveLinePosition();
            }, 0);
            return;
          }
        }
      }
    }
    const textarea = textareaRef.current;
    if (!textarea) return;

    if (e.key === '/') {
      const pos = textarea.selectionStart;
      const textBefore = textarea.value.slice(0, pos);
      const isNewLine = pos === 0 || textBefore.endsWith('\n') || textBefore.endsWith(' ');
      if (isNewLine) {
        const rect = textarea.getBoundingClientRect();
        const computed = window.getComputedStyle(textarea);
        const lineHeight = parseFloat(computed.lineHeight) || 29;
        const paddingTop = parseFloat(computed.paddingTop) || 8;
        const lineIndex = textBefore.split('\n').length - 1;
        const lineTop = lineIndex * lineHeight + paddingTop - textarea.scrollTop;
        setSlashMenu({
          open: true,
          top: Math.max(12, Math.min(window.innerHeight - 80, rect.top + lineTop + lineHeight + 6)),
          left: Math.max(12, rect.left + Math.min(46, rect.width * .08)),
          slashIndex: pos,
          source: 'slash',
        });
      }
    } else {
      if (slashMenu?.open && e.key === 'Escape') {
        setSlashMenu(null);
      }
    }

    if (e.key === '[' && textarea.value[textarea.selectionStart - 1] === '[') {
      const rect = textarea.getBoundingClientRect();
      setWikiPopup({
        open: true,
        top: rect.top + 80,
        left: rect.left + 40,
        query: '',
      });
    }

    // Tab / Shift+Tab for Indentation & Sub-tasks
    if (e.key === 'Tab') {
      e.preventDefault();
      const pos = textarea.selectionStart;
      const endPos = textarea.selectionEnd;
      const val = textarea.value;
      const textBefore = val.slice(0, pos);
      const lastNewline = textBefore.lastIndexOf('\n');
      const lineStart = lastNewline === -1 ? 0 : lastNewline + 1;
      const currentLine = val.slice(lineStart);

      if (e.shiftKey) {
        // Shift+Tab: Remove 2 spaces of indentation
        if (currentLine.startsWith('  ')) {
          const newContent = val.slice(0, lineStart) + currentLine.slice(2);
          const newCursor = Math.max(lineStart, pos - 2);
          commitMarkdownContent(newContent, newCursor, newCursor, { forceNew: true, groupKey: 'indent' });
          scheduleTimeout(() => {
            textarea.focus();
            textarea.setSelectionRange(newCursor, newCursor);
            updateActiveLinePosition();
          }, 0);
        }
      } else {
        // Tab: Insert 2 spaces at start of line
        const newContent = val.slice(0, lineStart) + '  ' + val.slice(lineStart);
        commitMarkdownContent(newContent, pos + 2, endPos + 2, { forceNew: true, groupKey: 'indent' });
        scheduleTimeout(() => {
          textarea.focus();
          textarea.setSelectionRange(pos + 2, endPos + 2);
          updateActiveLinePosition();
        }, 0);
      }
      return;
    }

    // Ctrl+Enter or Cmd+Enter: Toggle task checkbox on current line
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      const pos = textarea.selectionStart;
      const val = textarea.value;
      const lines = val.split('\n');
      let charCount = 0;
      let targetLineIdx = 0;
      for (let i = 0; i < lines.length; i++) {
        if (charCount + lines[i].length >= pos) {
          targetLineIdx = i;
          break;
        }
        charCount += lines[i].length + 1;
      }
      const line = lines[targetLineIdx] || '';
      if (/^(\s*-\s)\[ \]/.test(line)) {
        e.preventDefault();
        lines[targetLineIdx] = line.replace(/^(\s*-\s)\[ \]/, '$1[x]');
        const updated = lines.join('\n');
        commitMarkdownContent(updated, pos, pos, { forceNew: true, groupKey: 'checkbox' });

        const hasRemainingOpen = lines.some((l) => /^(\s*-\s)\[ \]/.test(l));
        if (!hasRemainingOpen) {
          confetti({
            particleCount: 90,
            spread: 75,
            origin: { y: 0.55 }
          });
          soundEngine.playCuteChime();
        } else {
          soundEngine.playTaskComplete();
        }
        return;
      } else if (/^(\s*-\s)\[[xX]\]/.test(line)) {
        e.preventDefault();
        lines[targetLineIdx] = line.replace(/^(\s*-\s)\[[xX]\]/, '$1[ ]');
        const updated = lines.join('\n');
        commitMarkdownContent(updated, pos, pos, { forceNew: true, groupKey: 'checkbox' });
        soundEngine.playActionChime('low');
        return;
      }
    }

    if (e.key === 'Enter') {
      const pos = textarea.selectionStart;
      const val = textarea.value;
      const textBefore = val.slice(0, pos);
      const currentLine = textBefore.split('\n').pop() || '';
      const trimmed = currentLine.trim();

      // Exit list if current line is empty (user presses Enter on empty list item)
      if (trimmed === '- [ ]' || trimmed === '- [x]' || trimmed === '-' || /^\d+\.$/.test(trimmed)) {
        e.preventDefault();
        const lineStartPos = pos - currentLine.length;
        const newContent = val.slice(0, lineStartPos) + '\n' + val.slice(pos);
        commitMarkdownContent(newContent, lineStartPos + 1, lineStartPos + 1, { forceNew: true, groupKey: 'list-exit' });
        scheduleTimeout(() => {
          textarea.focus();
          textarea.setSelectionRange(lineStartPos + 1, lineStartPos + 1);
          updateActiveLinePosition();
        }, 10);
        return;
      }

      // Preserve indentation level
      const indentMatch = currentLine.match(/^(\s*)/);
      const indent = indentMatch ? indentMatch[1] : '';

      // 1. Task / Todo continuation
      if (trimmed.startsWith('- [ ] ') || trimmed.startsWith('- [x] ')) {
        e.preventDefault();
        insertTextAtCursor(`\n${indent}- [ ] `);
        return;
      }

      // 2. Numbered list continuation (1. -> 2. -> 3.)
      const numMatch = trimmed.match(/^(\d+)\.\s+/);
      if (numMatch) {
        e.preventDefault();
        const nextNum = parseInt(numMatch[1], 10) + 1;
        insertTextAtCursor(`\n${indent}${nextNum}. `);
        return;
      }

      // 3. Bullet list continuation
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        e.preventDefault();
        insertTextAtCursor(`\n${indent}- `);
        return;
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const pastedText = e.clipboardData.getData('text');
    if (!pastedText || !pastedText.includes('\n')) return; // Allow normal paste for single line

    const pos = textarea.selectionStart;
    const val = textarea.value;
    const textBefore = val.slice(0, pos);
    const currentLine = textBefore.split('\n').pop() || '';
    const trimmed = currentLine.trim();

    const indentMatch = currentLine.match(/^(\s*)/);
    const indent = indentMatch ? indentMatch[1] : '';

    // 1. In Task / Todo: split pasted lines into tasks
    if (trimmed.startsWith('- [ ] ') || trimmed.startsWith('- [x] ')) {
      e.preventDefault();
      const rawLines = pastedText.split('\n').map(l => l.trim()).filter(Boolean);
      const formatted = rawLines
        .map(l => l.startsWith('- [ ] ') ? `${indent}${l}` : `${indent}- [ ] ${l}`)
        .join('\n');
      insertTextAtCursor(formatted);
      return;
    }

    // 2. In Bullet List: split pasted lines into bullet items
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      e.preventDefault();
      const rawLines = pastedText.split('\n').map(l => l.trim()).filter(Boolean);
      const formatted = rawLines
        .map(l => (l.startsWith('- ') || l.startsWith('* ')) ? `${indent}${l}` : `${indent}- ${l}`)
        .join('\n');
      insertTextAtCursor(formatted);
      return;
    }

    // 3. In Numbered List: split pasted lines into sequential numbers
    const numMatch = trimmed.match(/^(\d+)\.\s+/);
    if (numMatch) {
      e.preventDefault();
      let startNum = parseInt(numMatch[1], 10);
      const rawLines = pastedText.split('\n').map(l => l.trim()).filter(Boolean);
      const formatted = rawLines
        .map(l => `${indent}${startNum++}. ${l.replace(/^\d+\.\s*/, '')}`)
        .join('\n');
      insertTextAtCursor(formatted);
      return;
    }
  };

  const turnCurrentLineInto = (targetType: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const pos = textarea.selectionStart;
    const val = textarea.value;
    const textBefore = val.slice(0, pos);

    const lastNewline = textBefore.lastIndexOf('\n');
    const lineStart = lastNewline === -1 ? 0 : lastNewline + 1;
    const nextNewline = val.indexOf('\n', pos);
    const lineEnd = nextNewline === -1 ? val.length : nextNewline;

    const rawLine = val.slice(lineStart, lineEnd);
    // Strip existing prefix: #, ##, ###, - [ ], - [x], -, *, 1., >, etc.
    const cleanLine = rawLine.replace(/^(#{1,6}\s*|- \[[ xX]\]\s*|- |\* |\d+\.\s*|> \s*(?:💡\s*)?)/, '').trim();

    let prefix = '';
    switch (targetType) {
      case 'todo': prefix = '- [ ] '; break;
      case 'bullet': prefix = '- '; break;
      case 'numbered': prefix = '1. '; break;
      case 'h1': prefix = '# '; break;
      case 'h2': prefix = '## '; break;
      case 'h3': prefix = '### '; break;
      case 'h4': prefix = '#### '; break;
      case 'quote': prefix = '> '; break;
      case 'callout': prefix = '> 💡 '; break;
      case 'callout-tip': prefix = '> 💡 **İpucu:** '; break;
      case 'callout-info': prefix = '> ℹ️ **Bilgi:** '; break;
      case 'callout-warn': prefix = '> ⚠️ **Uyarı:** '; break;
      case 'callout-success': prefix = '> ✅ **Tamamlandı:** '; break;
      case 'text': prefix = ''; break;
    }

    const newLine = prefix + cleanLine;
    const newContent = val.slice(0, lineStart) + newLine + val.slice(lineEnd);
    const newCursor = lineStart + newLine.length;
    commitMarkdownContent(newContent, newCursor, newCursor, { forceNew: true, groupKey: 'block' });
    soundEngine.playActionChime('high');

    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(newCursor, newCursor);
      updateActiveLinePosition();
    }, 10);
  };

  const duplicateCurrentLine = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const pos = textarea.selectionStart;
    const val = textarea.value;
    const textBefore = val.slice(0, pos);
    const lastNewline = textBefore.lastIndexOf('\n');
    const lineStart = lastNewline === -1 ? 0 : lastNewline + 1;
    const nextNewline = val.indexOf('\n', pos);
    const lineEnd = nextNewline === -1 ? val.length : nextNewline;
    const currentLine = val.slice(lineStart, lineEnd);
    
    const newContent = val.slice(0, lineEnd) + '\n' + currentLine + val.slice(lineEnd);
    const newPos = lineEnd + 1 + currentLine.length;
    commitMarkdownContent(newContent, newPos, newPos, { forceNew: true, groupKey: 'line' });
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(newPos, newPos);
      updateActiveLinePosition();
    }, 10);
  };

  const deleteCurrentLine = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const pos = textarea.selectionStart;
    const val = textarea.value;
    const lines = val.split('\n');
    const before = val.slice(0, pos);
    const lineIdx = before.split('\n').length - 1;
    lines.splice(lineIdx, 1);
    const newContent = lines.join('\n');
    const cursor = lines.slice(0, Math.min(lineIdx, lines.length)).reduce((total, line) => total + line.length + 1, 0);
    const safeCursor = Math.min(cursor, newContent.length);
    commitMarkdownContent(newContent, safeCursor, safeCursor, { forceNew: true, groupKey: 'line' });
    soundEngine.playActionChime('low');
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(safeCursor, safeCursor);
      updateActiveLinePosition();
    }, 10);
  };

  const moveCurrentLineUp = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const pos = textarea.selectionStart;
    const val = textarea.value;
    const lines = val.split('\n');
    let charCount = 0;
    let lineIdx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (charCount + lines[i].length >= pos) {
        lineIdx = i;
        break;
      }
      charCount += lines[i].length + 1;
    }
    if (lineIdx <= 0) return;
    const currentLineStart = lines.slice(0, lineIdx).reduce((total, line) => total + line.length + 1, 0);
    const column = Math.max(0, pos - currentLineStart);
    const temp = lines[lineIdx];
    lines[lineIdx] = lines[lineIdx - 1];
    lines[lineIdx - 1] = temp;
    const newContent = lines.join('\n');
    const targetIndex = lineIdx - 1;
    const targetStart = lines.slice(0, targetIndex).reduce((total, line) => total + line.length + 1, 0);
    const targetCursor = targetStart + Math.min(column, lines[targetIndex].length);
    commitMarkdownContent(newContent, targetCursor, targetCursor, { forceNew: true, groupKey: 'line-move' });
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(targetCursor, targetCursor);
      updateActiveLinePosition();
    }, 10);
  };

  const moveCurrentLineDown = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const pos = textarea.selectionStart;
    const val = textarea.value;
    const lines = val.split('\n');
    let charCount = 0;
    let lineIdx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (charCount + lines[i].length >= pos) {
        lineIdx = i;
        break;
      }
      charCount += lines[i].length + 1;
    }
    if (lineIdx >= lines.length - 1) return;
    const currentLineStart = lines.slice(0, lineIdx).reduce((total, line) => total + line.length + 1, 0);
    const column = Math.max(0, pos - currentLineStart);
    const temp = lines[lineIdx];
    lines[lineIdx] = lines[lineIdx + 1];
    lines[lineIdx + 1] = temp;
    const newContent = lines.join('\n');
    const targetIndex = lineIdx + 1;
    const targetStart = lines.slice(0, targetIndex).reduce((total, line) => total + line.length + 1, 0);
    const targetCursor = targetStart + Math.min(column, lines[targetIndex].length);
    commitMarkdownContent(newContent, targetCursor, targetCursor, { forceNew: true, groupKey: 'line-move' });
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(targetCursor, targetCursor);
      updateActiveLinePosition();
    }, 10);
  };

  const copyCurrentLine = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const pos = textarea.selectionStart;
    const val = textarea.value;
    const textBefore = val.slice(0, pos);
    const lastNewline = textBefore.lastIndexOf('\n');
    const lineStart = lastNewline === -1 ? 0 : lastNewline + 1;
    const nextNewline = val.indexOf('\n', pos);
    const lineEnd = nextNewline === -1 ? val.length : nextNewline;
    const currentLine = val.slice(lineStart, lineEnd);
    navigator.clipboard?.writeText(currentLine).then(() => {
      soundEngine.playActionChime('high');
    }).catch(() => {
      // Pano erişimi reddedildiğinde sessizce yoksay
    });
  };

  const insertTextAtCursor = (insertion: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const current = textarea.value;

    const newContent = current.substring(0, start) + insertion + current.substring(end);
    const nextPos = start + insertion.length;
    commitMarkdownContent(newContent, nextPos, nextPos, { forceNew: true, groupKey: 'insert' });

    scheduleTimeout(() => {
      textarea.focus();
      textarea.selectionStart = nextPos;
      textarea.selectionEnd = nextPos;
      updateActiveLinePosition();
    }, 0);
  };

  const commandInsertion = (commandId: string) => {
    switch (commandId) {
      case 'h1': return '# ';
      case 'h2': return '## ';
      case 'h3': return '### ';
      case 'h4': return '#### ';
      case 'todo': return '- [ ] ';
      case 'bullet': return '- ';
      case 'numbered': return '1. ';
      case 'bold': return '****';
      case 'italic': return '**';
      case 'underline': return '<u>altı çizili metin</u>';
      case 'strike': return '~~üstü çizili metin~~';
      case 'toggle': return '<details>\n<summary>Açılır başlık</summary>\nİçerik buraya yazılır…\n</details>\n';
      case 'callout-tip': return '> 💡 **İpucu:** ';
      case 'callout-info': return '> ℹ️ **Bilgi:** ';
      case 'callout-warn': return '> ⚠️ **Uyarı:** ';
      case 'callout-success': return '> ✅ **Tamamlandı:** ';
      case 'quote': return '> ';
      case 'code': return '```typescript\n// Kodunu buraya yaz\n```\n';
      case 'table': return '| Başlık 1 | Başlık 2 | Başlık 3 |\n| :--- | :--- | :--- |\n| Veri 1 | Veri 2 | Veri 3 |\n';
      case 'divider': return '---\n';
      case 'link-note': return '[[';
      case 'date': return `📅 **${new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}** `;
      case 'highlight': return '==vurgulanan metin==';
      case 'text':
      default: return '';
    }
  };

  const insertCommandBelowCurrentLine = (commandId: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const insertion = commandInsertion(commandId);
    const value = textarea.value;
    const position = textarea.selectionStart;
    const nextNewline = value.indexOf('\n', position);
    const lineEnd = nextNewline === -1 ? value.length : nextNewline;
    const before = value.slice(0, lineEnd);
    const after = value.slice(lineEnd);
    const separator = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
    const newContent = before + separator + insertion + after;
    const cursor = before.length + separator.length + insertion.length;
    commitMarkdownContent(newContent, cursor, cursor, { forceNew: true, groupKey: 'block' });
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(cursor, cursor);
      updateActiveLinePosition();
    }, 10);
  };

  const handleSlashSelect = (commandId: string) => {
    const isLineMode = slashMenu?.isLineMode;
    const source = slashMenu?.source || 'slash';
    const slashMenuTop = slashMenu?.top;
    const slashMenuLeft = slashMenu?.left;
    const textarea = textareaRef.current;
    const slashPos = slashMenu?.slashIndex ?? (textarea ? textarea.selectionStart - 1 : -1);
    setSlashMenu(null);

    // Quick note link command: inserts `[[` and opens WikiLinkAutocomplete immediately
    if (commandId === 'link-note') {
      const insertion = '[[';
      if (!textarea) {
        if (editMode === 'visual' && visualEditorRef.current) {
          const currentMd = latestContentRef.current;
          const sep = currentMd.length > 0 && !currentMd.endsWith('\n') && !currentMd.endsWith(' ') ? ' ' : '';
          const newContent = currentMd + sep + insertion;
          latestContentRef.current = newContent;
          setContent(newContent);
          saveChanges({ content: newContent });
          visualEditorRef.current.innerHTML = markdownToHtml(newContent);
        }
        return;
      }

      const currentVal = textarea.value;
      let cutStart = source === 'slash' ? (slashPos >= 0 ? slashPos : textarea.selectionStart - 1) : textarea.selectionStart;
      if (cutStart < 0) cutStart = 0;
      if (source === 'slash') {
        if (currentVal[cutStart] !== '/' && cutStart > 0 && currentVal[cutStart - 1] === '/') {
          cutStart = cutStart - 1;
        }
        const cutEnd = Math.max(cutStart + 1, textarea.selectionEnd);
        const newContent = currentVal.substring(0, cutStart) + insertion + currentVal.substring(cutEnd);
        latestContentRef.current = newContent;
        setContent(newContent);
        saveChanges({ content: newContent });
      } else {
        const cutEnd = textarea.selectionEnd;
        const newContent = currentVal.substring(0, cutStart) + insertion + currentVal.substring(cutEnd);
        latestContentRef.current = newContent;
        setContent(newContent);
        saveChanges({ content: newContent });
      }

      const newCursor = cutStart + insertion.length;
      const rect = textarea.getBoundingClientRect();
      setWikiPopup({
        open: true,
        top: slashMenuTop ?? rect.top + 80,
        left: slashMenuLeft ?? rect.left + 40,
        query: '',
      });

      scheduleTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(newCursor, newCursor);
        updateActiveLinePosition();
      }, 20);
      soundEngine.playActionChime('high');
      return;
    }

    // Line actions
    if (commandId === 'duplicate') {
      duplicateCurrentLine();
      return;
    }
    if (commandId === 'delete-line') {
      deleteCurrentLine();
      return;
    }
    if (commandId === 'move-up') {
      moveCurrentLineUp();
      return;
    }
    if (commandId === 'move-down') {
      moveCurrentLineDown();
      return;
    }
    if (commandId === 'copy-line') {
      copyCurrentLine();
      return;
    }

    // If opened from line handle, turn line into this block
    if (isLineMode) {
      turnCurrentLineInto(commandId);
      return;
    }

    if (source === 'insert') {
      insertCommandBelowCurrentLine(commandId);
      soundEngine.playActionChime('high');
      return;
    }

    if (!textarea) {
      if (editMode === 'visual' && visualEditorRef.current) {
        const insertion = commandInsertion(commandId);
        const currentMd = latestContentRef.current;
        const sep = currentMd.length > 0 && !currentMd.endsWith('\n') ? '\n' : '';
        const newContent = currentMd + sep + insertion;
        latestContentRef.current = newContent;
        setContent(newContent);
        saveChanges({ content: newContent });
        visualEditorRef.current.innerHTML = markdownToHtml(newContent);
        soundEngine.playActionChime('high');
      }
      return;
    }
    const insertion = commandInsertion(commandId);

    const currentVal = textarea.value;
    let cutStart = slashPos >= 0 ? slashPos : textarea.selectionStart - 1;
    if (cutStart < 0) cutStart = 0;
    // Check if character before cutStart or at cutStart is '/'
    if (currentVal[cutStart] !== '/' && cutStart > 0 && currentVal[cutStart - 1] === '/') {
      cutStart = cutStart - 1;
    }
    const cutEnd = Math.max(cutStart + 1, textarea.selectionEnd);

    // Completely replace the '/' with the new block template
    const newContent = currentVal.substring(0, cutStart) + insertion + currentVal.substring(cutEnd);
    const newCursor = cutStart + insertion.length;
    commitMarkdownContent(newContent, newCursor, newCursor, { forceNew: true, groupKey: 'slash' });
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(newCursor, newCursor);
    }, 20);
    soundEngine.playActionChime('high');
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    handleContentChange(val, e.target.selectionStart, e.target.selectionEnd);
    updateActiveLinePosition();

    const pos = e.target.selectionStart;
    const textBefore = val.slice(0, pos);
    const lastOpen = textBefore.lastIndexOf('[[');
    if (lastOpen !== -1) {
      const afterOpen = textBefore.slice(lastOpen + 2);
      if (!afterOpen.includes(']]') && !afterOpen.includes('\n')) {
        if (wikiPopup?.open) {
          if (wikiPopup.query !== afterOpen) {
            setWikiPopup((prev) => (prev ? { ...prev, query: afterOpen } : prev));
          }
        } else if (afterOpen.length === 0) {
          const rect = e.target.getBoundingClientRect();
          setWikiPopup({
            open: true,
            top: rect.top + 80,
            left: rect.left + 40,
            query: '',
          });
        }
        return;
      }
    }
    if (wikiPopup?.open) {
      setWikiPopup(null);
    }
  };

  const handleWikiSelect = (targetTitle: string) => {
    setWikiPopup(null);
    const textarea = textareaRef.current;
    if (!textarea) return;
    const pos = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;
    const textBefore = val.slice(0, pos);
    const lastOpen = textBefore.lastIndexOf('[[');
    if (lastOpen !== -1 && !textBefore.slice(lastOpen + 2).includes(']]') && !textBefore.slice(lastOpen + 2).includes('\n')) {
      const insertion = `${targetTitle}]] `;
      const newContent = val.slice(0, lastOpen + 2) + insertion + val.slice(end);
      const newCursor = lastOpen + 2 + insertion.length;
      commitMarkdownContent(newContent, newCursor, newCursor, { forceNew: true, groupKey: 'wikilink' });
      scheduleTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(newCursor, newCursor);
        updateActiveLinePosition();
      }, 0);
    } else {
      insertTextAtCursor(`${targetTitle}]] `);
    }
    soundEngine.playActionChime('high');
  };

  const handleCanvasElementsUpdate = (elements: CanvasElement[]) => {
    const updated = {
      ...noteRef.current,
      title: latestTitleRef.current,
      content: latestContentRef.current,
      canvasElements: elements,
      updatedAt: Date.now(),
    };
    noteRef.current = updated;
    if (pendingRef.current?.id === note.id) {
      pendingRef.current = { ...pendingRef.current, base: updated };
    }
    onUpdateRef.current(updated);
  };

  const handleCanvasViewportUpdate = (viewport: NonNullable<Note['canvasViewport']>) => {
    const current = noteRef.current.canvasViewport;
    if (
      current &&
      Math.abs(current.zoom - viewport.zoom) < 1e-4 &&
      Math.abs(current.panX - viewport.panX) < 0.5 &&
      Math.abs(current.panY - viewport.panY) < 0.5
    ) {
      return;
    }
    const updated = { ...noteRef.current, canvasViewport: viewport, updatedAt: Date.now() };
    noteRef.current = updated;
    if (pendingRef.current?.id === note.id) {
      pendingRef.current = { ...pendingRef.current, base: updated };
    }
    onUpdateRef.current(updated);
  };

  const handleCanvasPaperUpdate = (canvasPaper: NonNullable<Note['canvasPaper']>) => {
    const updated = { ...noteRef.current, canvasPaper, updatedAt: Date.now() };
    noteRef.current = updated;
    if (pendingRef.current?.id === note.id) {
      pendingRef.current = { ...pendingRef.current, base: updated };
    }
    onUpdateCanvasAppearance(updated.id, { canvasPaper });
  };

  const handleCanvasColorsUpdate = (backgroundColor: string | null, ruleColor: string | null) => {
    const updated = { ...noteRef.current, canvasBackgroundColor: backgroundColor || undefined, canvasRuleColor: ruleColor || undefined, updatedAt: Date.now() };
    noteRef.current = updated;
    if (pendingRef.current?.id === note.id) {
      pendingRef.current = { ...pendingRef.current, base: updated };
    }
    onUpdateCanvasAppearance(updated.id, { canvasBackgroundColor: updated.canvasBackgroundColor, canvasRuleColor: updated.canvasRuleColor });
  };

  const handleLocalPdfsUpdate = (localPdfs: NonNullable<Note['localPdfs']>) => {
    const updated = { ...noteRef.current, localPdfs, updatedAt: Date.now() };
    noteRef.current = updated;
    if (pendingRef.current?.id === note.id) {
      pendingRef.current = { ...pendingRef.current, base: updated };
    }
    onUpdateRef.current(updated);
  };

  const activeFontOption = useMemo(() => getFontOption(note.font), [note.font]);

  const filteredFontOptions = useMemo(() => {
    const q = fontSearch.trim().toLocaleLowerCase('tr-TR');
    const matched = FONT_OPTIONS.filter(font => {
      if (fontCategory === 'Favoriler' && !favoriteFonts.includes(font.id)) return false;
      if (fontCategory !== 'Tümü' && fontCategory !== 'Favoriler' && font.category !== fontCategory) return false;
      if (!q) return true;
      return `${font.label} ${font.character} ${font.category}`.toLocaleLowerCase('tr-TR').includes(q);
    });
    if (fontCategory === 'Tümü') {
      return [...matched].sort((a, b) => Number(favoriteFonts.includes(b.id)) - Number(favoriteFonts.includes(a.id)));
    }
    return matched;
  }, [fontCategory, fontSearch, favoriteFonts]);

  const handleToggleFavoriteFont = (e: React.MouseEvent, fontId: NoteFont) => {
    e.stopPropagation();
    setFavoriteFonts(toggleFavoriteFont(fontId));
    soundEngine.playActionChime('high');
  };

  const handleFontSelect = (nextFont: NoteFont) => {
    ensureFont(nextFont);
    const updated: Note = {
      ...noteRef.current,
      title: latestTitleRef.current,
      content: latestContentRef.current,
      font: nextFont,
      updatedAt: Date.now(),
    };
    noteRef.current = updated;
    if (pendingRef.current?.id === note.id) {
      pendingRef.current = {
        ...pendingRef.current,
        base: updated,
      };
    }
    onUpdateRef.current(updated);
    soundEngine.playActionChime('high');
    setFontMenuOpen(false);
  };

  const handleFontSizeChange = (nextSize: number) => {
    const safeSize = Math.max(12, Math.min(32, nextSize));
    const updated: Note = {
      ...noteRef.current,
      title: latestTitleRef.current,
      content: latestContentRef.current,
      fontSize: safeSize,
      updatedAt: Date.now(),
    };
    noteRef.current = updated;
    if (pendingRef.current?.id === note.id) {
      pendingRef.current = {
        ...pendingRef.current,
        base: updated,
      };
    }
    onUpdateRef.current(updated);
    soundEngine.playActionChime('high');
    setFontSizeMenuOpen(false);
  };

  const handleToggleFavorite = () => {
    const currentNote = noteRef.current;
    const updated: Note = {
      ...currentNote,
      title: latestTitleRef.current,
      content: latestContentRef.current,
      isFavorite: !currentNote.isFavorite,
      updatedAt: Date.now(),
    };
    noteRef.current = updated;
    if (pendingRef.current?.id === updated.id) {
      pendingRef.current = {
        ...pendingRef.current,
        base: updated,
      };
    }
    onUpdateRef.current(updated);
    soundEngine.playActionChime('high');
  };

  const handleTogglePin = () => {
    const currentNote = noteRef.current;
    const updated: Note = {
      ...currentNote,
      title: latestTitleRef.current,
      content: latestContentRef.current,
      isPinned: !currentNote.isPinned,
      updatedAt: Date.now(),
    };
    noteRef.current = updated;
    if (pendingRef.current?.id === updated.id) {
      pendingRef.current = {
        ...pendingRef.current,
        base: updated,
      };
    }
    onUpdateRef.current(updated);
    soundEngine.playActionChime('high');
  };

  const handleExportMarkdown = () => {
    flushChanges();
    exportNoteAsMarkdown({
      ...noteRef.current,
      title: latestTitleRef.current,
      content: latestContentRef.current,
    });
    soundEngine.playActionChime('high');
  };

  const canToggleFocus = Boolean(onToggleFocus) || (typeof document !== 'undefined' && Boolean(document.querySelector('.personal-top-focus-btn')));

  const handleToggleFocusAction = () => {
    if (onToggleFocus) {
      onToggleFocus();
      return;
    }
    const focusBtn = document.querySelector<HTMLButtonElement>('.personal-top-focus-btn');
    focusBtn?.click();
  };

  const applyFormatting = (
    format: InlineFormat,
    options?: { highlightColor?: HighlightColor; removeHighlight?: boolean },
  ) => {
    if (format === 'link') {
      openLinkPopover('markdown');
      return;
    }
    const textarea = textareaRef.current;
    if (!textarea) {
      if (editMode === 'rich') {
        setEditMode('split');
        scheduleTimeout(() => applyFormatting(format, options), 60);
      }
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;
    const res = computeMarkdownFormatToggle(val, start, end, format, options);

    if (res.action === 'exit') {
      // Only jump cursor outside closing delimiter (no content mutation needed)
      soundEngine.playActionChime('high');
      scheduleTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(res.selectionStart, res.selectionEnd);
        updateActiveLinePosition();
        updateActiveMarks();
      }, 0);
      return;
    }

    commitMarkdownContent(res.content, res.selectionStart, res.selectionEnd, { forceNew: true, groupKey: 'format' });
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(res.selectionStart, res.selectionEnd);
      updateActiveLinePosition();
      updateActiveMarks();
    }, 0);
  };

  const currentFolder = folders.find((f) => f.id === note.folderId);

  const editModeMeta = editMode === 'raw'
    ? { label: 'Markdown', Icon: PenTool }
    : editMode === 'rich'
      ? { label: 'Okuma', Icon: Eye }
      : editMode === 'split'
        ? { label: 'Yan yana', Icon: Columns2 }
        : { label: 'Görsel', Icon: Sparkles };
  const ActiveModeIcon = editModeMeta.Icon;

  return (
    <div
      data-ivory-note-editor="true"
      className="note-editor-root h-full min-w-0 flex flex-col overflow-hidden relative"
      style={{ backgroundColor: 'var(--bg-main)' }}
    >
      {/* Main Workspace Surface */}
      {mode === 'canvas' ? (
        <div className="flex-1 overflow-hidden relative z-10">
          <InfiniteCanvas
            note={note}
            onUpdateElements={handleCanvasElementsUpdate}
            onUpdateViewport={handleCanvasViewportUpdate}
            onUpdatePaper={handleCanvasPaperUpdate}
            onUpdateCanvasColors={handleCanvasColorsUpdate}
            onUpdateLocalPdfs={handleLocalPdfsUpdate}
            onProvideHeaderControls={setCanvasHeaderControls}
            onBack={hideCanvasHeaderChrome ? undefined : onBack}
            onToggleNav={hideCanvasHeaderChrome ? undefined : onToggleSidebar}
            title={hideCanvasHeaderChrome ? undefined : title}
            onChangeTitle={handleTitleChange}
          />
        </div>
      ) : (
        <>
        <div className="studio-document-toolbar-host">
        <div className="studio-document-toolbar" role="toolbar" aria-label="Not düzenleme araçları">
          <div className="studio-document-toolbar-main">
            {/* Group 1: View Mode Dropdown */}
            <div className="studio-editor-mode-wrap" ref={modeMenuRef}>
              <button
                type="button"
                className={`studio-editor-mode-trigger ${modeMenuOpen ? 'is-open' : ''}`}
                onClick={() => {
                  const next = !modeMenuOpen;
                  closeAllToolbarMenus();
                  setModeMenuOpen(next);
                }}
                aria-expanded={modeMenuOpen}
                aria-haspopup="menu"
                aria-label={`Görünüm modu: ${editModeMeta.label}`}
                title="Yazım görünümünü değiştir"
              >
                <ActiveModeIcon className="studio-editor-mode-icon" />
                <span className="studio-editor-mode-label">{editModeMeta.label}</span>
                <ChevronDown className="studio-editor-font-chevron" />
              </button>

              {modeMenuOpen && (
                <div className="studio-editor-mode-popover" role="menu" aria-label="Görünüm modu seçenekleri">
                  {(
                    [
                      { id: 'visual', label: 'Görsel', desc: 'Zengin metin düzenleyici', Icon: Sparkles, splitOnly: false },
                      { id: 'raw', label: 'Markdown', desc: 'Düz markdown ve / komutları', Icon: PenTool, splitOnly: false },
                      { id: 'rich', label: 'Okuma', desc: 'Yalnızca temiz okuma görünümü', Icon: Eye, splitOnly: false },
                      { id: 'split', label: 'Yan yana', desc: 'Markdown ve canlı önizleme', Icon: Columns2, splitOnly: true },
                    ] as const
                  ).map(item => {
                    const ItemIcon = item.Icon;
                    const active = editMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className={`studio-editor-mode-option ${active ? 'is-selected' : ''} ${item.splitOnly ? 'studio-document-split-mode' : ''}`}
                        onClick={() => {
                          switchEditMode(item.id);
                          setModeMenuOpen(false);
                        }}
                      >
                        <ItemIcon className="w-3.5 h-3.5 shrink-0" />
                        <span className="studio-editor-mode-copy">
                          <strong>{item.label}</strong>
                          <small>{item.desc}</small>
                        </span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <span className="studio-toolbar-divider" aria-hidden="true" />

            {/* Group 2: Typography (Font selector + compact size stepper) */}
            <div className="studio-editor-typography-group">
              <div className="studio-editor-font-wrap" ref={fontMenuRef}>
                <button
                  type="button"
                  className={`studio-editor-font-trigger ${fontMenuOpen ? 'is-open' : ''}`}
                  onClick={() => {
                    const next = !fontMenuOpen;
                    closeAllToolbarMenus();
                    setFontMenuOpen(next);
                  }}
                  aria-expanded={fontMenuOpen}
                  aria-haspopup="listbox"
                  aria-label={`Yazı tipi ve boyutu: ${activeFontOption.label}, ${currentFontSize}px`}
                  title={`Yazı tipi: ${activeFontOption.label} (${currentFontSize}px)`}
                >
                  <Type className="studio-editor-font-icon" />
                  <span className="studio-editor-font-aa" aria-hidden="true">Aa</span>
                  <span className="studio-editor-font-name" style={{ fontFamily: activeFontOption.family }}>
                    {activeFontOption.label}
                  </span>
                  <span className="studio-editor-font-size-inline">· {currentFontSize}px</span>
                  <ChevronDown className="studio-editor-font-chevron" />
                </button>

                {fontMenuOpen && (
                  <div className="studio-editor-font-popover" data-viewport-aware-menu role="dialog" aria-label="Not yazı tipi ve boyutu">
                    <div className="studio-editor-font-popover-head">
                      <div>
                        <strong>Yazı Tipi ve Boyut</strong>
                        <span>Bu notun başlık ve metin görünümü</span>
                      </div>
                      <button
                        type="button"
                        className="studio-editor-font-close"
                        onClick={() => setFontMenuOpen(false)}
                        aria-label="Yazı tipi menüsünü kapat"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Inline Font Size Stepper (always handy on tablet & phone) */}
                    <div className="studio-editor-font-size-bar" role="group" aria-label="Yazı boyutu">
                      <span>Boyut</span>
                      <div className="studio-editor-font-size-stepper">
                        <button
                          type="button"
                          onClick={() => handleFontSizeChange(currentFontSize - 1)}
                          disabled={currentFontSize <= 12}
                          aria-label="Yazı boyutunu küçült"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <strong>{currentFontSize}px</strong>
                        <button
                          type="button"
                          onClick={() => handleFontSizeChange(currentFontSize + 1)}
                          disabled={currentFontSize >= 32}
                          aria-label="Yazı boyutunu büyüt"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="studio-editor-font-search">
                      <Search className="w-3.5 h-3.5" />
                      <input
                        type="search"
                        value={fontSearch}
                        onChange={e => setFontSearch(e.target.value)}
                        placeholder="Font ara (DM Sans, Newsreader, Iosevka…)"
                        aria-label="Yazı tipi ara"
                      />
                    </div>

                    <div className="studio-editor-font-categories" role="tablist" aria-label="Font kategorileri">
                      {(['Tümü', 'Favoriler', 'Sade', 'Kitap', 'Kod'] as const).map(cat => (
                        <button
                          key={cat}
                          type="button"
                          role="tab"
                          aria-selected={fontCategory === cat}
                          className={fontCategory === cat ? 'is-active' : ''}
                          onClick={() => setFontCategory(cat)}
                        >
                          {cat === 'Favoriler' ? (
                            <span className="studio-editor-font-cat-fav">
                              <Star className="w-3 h-3 fill-current" />
                              Favoriler{favoriteFonts.length > 0 ? ` (${favoriteFonts.length})` : ''}
                            </span>
                          ) : cat}
                        </button>
                      ))}
                    </div>

                    <div className="studio-editor-font-list" role="listbox" aria-label="Yazı tipleri">
                      {filteredFontOptions.map(font => {
                        const selected = note.font === font.id;
                        const isFav = favoriteFonts.includes(font.id);
                        return (
                          <div
                            key={font.id}
                            className={`studio-editor-font-row ${selected ? 'is-selected' : ''}`}
                          >
                            <button
                              type="button"
                              className={`studio-editor-font-fav ${isFav ? 'is-fav' : ''}`}
                              onClick={e => handleToggleFavoriteFont(e, font.id)}
                              title={isFav ? 'Favori fontlardan çıkar' : 'Favori fontlara ekle'}
                              aria-label={isFav ? `${font.label} fontunu favorilerden çıkar` : `${font.label} fontunu favorilere ekle`}
                              aria-pressed={isFav}
                            >
                              <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                            <button
                              type="button"
                              role="option"
                              aria-selected={selected}
                              className="studio-editor-font-option"
                              onClick={() => handleFontSelect(font.id)}
                            >
                              <div className="studio-editor-font-option-main">
                                <div className="studio-editor-font-option-title">
                                  <strong style={{ fontFamily: font.family }}>{font.label}</strong>
                                </div>
                              </div>
                              <span className="studio-editor-font-option-meta">
                                <i>{font.category}</i>
                                {selected && <Check className="w-3.5 h-3.5" />}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                      {filteredFontOptions.length === 0 && (
                        <div className="studio-editor-font-empty">
                          {fontCategory === 'Favoriler'
                            ? 'Henüz favori font eklemedin. Fontların yanındaki yıldız ikonuna tıklayarak buraya ekleyebilirsin.'
                            : 'Eşleşen yazı tipi bulunamadı.'}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Desktop Font Size Stepper (hidden on <=1024px where Font trigger combines both) */}
              <div className="studio-editor-fontsize-wrap" ref={fontSizeMenuRef}>
                <div className="studio-editor-fontsize-group" role="group" aria-label="Yazı boyutu">
                  <button
                    type="button"
                    className="studio-editor-fontsize-btn"
                    onClick={() => handleFontSizeChange(currentFontSize - 1)}
                    disabled={currentFontSize <= 12}
                    title="Yazı Boyutunu Küçült (Alt + -)"
                    aria-label="Yazı boyutunu küçült"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className={`studio-editor-fontsize-trigger ${fontSizeMenuOpen ? 'is-open' : ''}`}
                    onClick={() => {
                      const next = !fontSizeMenuOpen;
                      closeAllToolbarMenus();
                      setFontSizeMenuOpen(next);
                    }}
                    aria-expanded={fontSizeMenuOpen}
                    aria-haspopup="listbox"
                    aria-label={`Yazı boyutu: ${currentFontSize}px`}
                    title="Yazı Boyutu Seçenekleri (Alt + +/-)"
                  >
                    <span>{currentFontSize}px</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    className="studio-editor-fontsize-btn"
                    onClick={() => handleFontSizeChange(currentFontSize + 1)}
                    disabled={currentFontSize >= 32}
                    title="Yazı Boyutunu Büyüt (Alt + +)"
                    aria-label="Yazı boyutunu büyüt"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {fontSizeMenuOpen && (
                  <div className="studio-editor-fontsize-popover" data-viewport-aware-menu role="listbox" aria-label="Yazı boyutu seçenekleri">
                    <div className="studio-editor-fontsize-head">
                      <span>Yazı Boyutu</span>
                      <small>{currentFontSize}px</small>
                    </div>
                    {FONT_SIZE_PRESETS.map((preset) => {
                      const isSelected = currentFontSize === preset.size;
                      return (
                        <button
                          key={preset.size}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`studio-editor-fontsize-option ${isSelected ? 'is-selected' : ''}`}
                          onClick={() => handleFontSizeChange(preset.size)}
                        >
                          <strong>{preset.label}</strong>
                          <span>{preset.size}px</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <span className="studio-toolbar-divider" aria-hidden="true" />

            {/* Group 3: Quick Block Menu */}
            <div className="studio-editor-block-wrap" ref={blockMenuRef}>
              <button
                type="button"
                className={`studio-editor-block-trigger ${blockMenuOpen ? 'is-open' : ''}`}
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const next = !blockMenuOpen;
                  closeAllToolbarMenus();
                  setBlockMenuOpen(next);
                }}
                aria-expanded={blockMenuOpen}
                aria-haspopup="menu"
                aria-label="Başlık ve blok menüsü"
                title="Başlık ve blok ekle"
              >
                <Pilcrow className="studio-editor-block-icon" />
                <span className="studio-editor-block-label">Başlık &amp; Blok</span>
                <ChevronDown className="studio-editor-font-chevron" />
              </button>

              {blockMenuOpen && (
                <div className="studio-editor-block-popover" role="menu" aria-label="Başlık ve blok seçenekleri">
                  <div className="studio-editor-block-head">Başlık &amp; Blok</div>
                  {QUICK_BLOCK_OPTIONS.map((item) => {
                    const ItemIcon = item.Icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        className="studio-editor-block-option"
                        onPointerDown={(e) => e.preventDefault()}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => applyBlockFormat(item.id)}
                      >
                        <ItemIcon className="w-3.5 h-3.5 shrink-0" />
                        <strong>{item.label}</strong>
                        <span>{item.hint}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <span className="studio-toolbar-divider studio-toolbar-divider--format" aria-hidden="true" />

            {/* Group 4: Inline Formatting Strip */}
            <div className={`studio-editor-format-scroll-wrap ${formatCanScrollRight ? 'has-scroll-right' : ''}`}>
              <div
                ref={formatBarRef}
                onScroll={updateFormatScrollHint}
                className="studio-editor-format-bar"
                role="group"
                aria-label="Metin biçimlendirme"
              >
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToolbarFormat('bold')}
                  className={`studio-editor-format-btn font-bold ${activeMarks.bold ? 'is-active' : ''}`}
                  aria-pressed={activeMarks.bold}
                  title="Kalın (Ctrl+B)"
                  aria-label="Kalın (Ctrl+B)"
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToolbarFormat('italic')}
                  className={`studio-editor-format-btn italic ${activeMarks.italic ? 'is-active' : ''}`}
                  aria-pressed={activeMarks.italic}
                  title="İtalik (Ctrl+I)"
                  aria-label="İtalik (Ctrl+I)"
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToolbarFormat('underline')}
                  className={`studio-editor-format-btn underline ${activeMarks.underline ? 'is-active' : ''}`}
                  aria-pressed={activeMarks.underline}
                  title="Altı Çizili (Ctrl+U)"
                  aria-label="Altı Çizili (Ctrl+U)"
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToolbarFormat('strike')}
                  className={`studio-editor-format-btn line-through ${activeMarks.strike ? 'is-active' : ''}`}
                  aria-pressed={activeMarks.strike}
                  title="Üstü Çizili (Ctrl+Shift+S)"
                  aria-label="Üstü Çizili (Ctrl+Shift+S)"
                >
                  <Strikethrough className="w-3.5 h-3.5" />
                </button>
                <span className="studio-editor-format-divider" aria-hidden="true" />
                <div className="studio-hl-split" ref={highlightMenuRef}>
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyToolbarFormat('highlight')}
                    className={`studio-editor-format-btn studio-hl-main-btn ${activeMarks.highlight ? 'is-active' : ''}`}
                    aria-pressed={activeMarks.highlight}
                    title="Fosforlu Vurgu (Ctrl+Shift+H)"
                    aria-label="Fosforlu Vurgu (Ctrl+Shift+H)"
                  >
                    <Highlighter className="w-3.5 h-3.5" />
                    <span
                      className="studio-hl-color-bar"
                      aria-hidden="true"
                      style={{ backgroundColor: `var(--hl-${activeMarks.highlight && activeMarks.highlightColor ? activeMarks.highlightColor : highlightColor}-swatch)` }}
                    />
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={toggleHighlightPopover}
                    className="studio-hl-caret-btn"
                    aria-haspopup="menu"
                    aria-expanded={highlightMenuOpen}
                    aria-label="Vurgu rengi seç"
                    title="Vurgu rengi seç"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToolbarFormat('code')}
                  className={`studio-editor-format-btn font-mono ${activeMarks.code ? 'is-active' : ''}`}
                  aria-pressed={activeMarks.code}
                  title="Satır İçi Kod (Ctrl+E)"
                  aria-label="Satır İçi Kod (Ctrl+E)"
                >
                  <Code className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToolbarFormat('link')}
                  className={`studio-editor-format-btn ${activeMarks.link ? 'is-active' : ''}`}
                  aria-pressed={activeMarks.link}
                  title="Bağlantı (Ctrl+K)"
                  aria-label="Bağlantı (Ctrl+K)"
                >
                  <Link2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Group 5: Right-Aligned Note Actions */}
          <div className="studio-editor-note-actions" role="group" aria-label="Not işlemleri">
            <span className="studio-toolbar-divider studio-toolbar-divider--actions" aria-hidden="true" />
            <button
              type="button"
              onClick={handleToggleFavorite}
              className={`studio-editor-action-btn studio-editor-mobile-hide ${note.isFavorite ? 'is-active' : ''}`}
              aria-pressed={note.isFavorite}
              aria-label={note.isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              title={note.isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}
            >
              <Star className={`w-3.5 h-3.5 ${note.isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleTogglePin}
              className={`studio-editor-action-btn studio-editor-secondary-inline ${note.isPinned ? 'is-active' : ''}`}
              aria-pressed={note.isPinned}
              aria-label={note.isPinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}
              title={note.isPinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
            {onOpenGraph && (
              <button
                type="button"
                onClick={onOpenGraph}
                className="studio-editor-action-btn studio-editor-secondary-inline"
                aria-label="Bağlantı grafiğini aç"
                title="Bağlantılar / Zihin Ağı"
              >
                <Network className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Compact viewport overflow popover (<=767px / <=720px container) */}
            <div className="studio-editor-overflow-wrap" ref={overflowMenuRef}>
              <button
                type="button"
                className={`studio-editor-action-btn ${overflowMenuOpen ? 'is-active' : ''}`}
                onClick={() => {
                  const next = !overflowMenuOpen;
                  closeAllToolbarMenus();
                  if (next) {
                    const focusBtn = document.querySelector<HTMLButtonElement>('.personal-top-focus-btn');
                    setIsFocusActive(focusBtn?.getAttribute('aria-pressed') === 'true');
                  }
                  setOverflowMenuOpen(next);
                }}
                aria-expanded={overflowMenuOpen}
                aria-haspopup="menu"
                aria-label="Diğer not işlemleri"
                title="Diğer not işlemleri"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
              {overflowMenuOpen && (
                <div className="studio-editor-overflow-popover" role="menu" aria-label="Diğer not işlemleri">
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={note.isFavorite}
                    className={`studio-editor-overflow-option studio-editor-overflow-mobile-only ${note.isFavorite ? 'is-active' : ''}`}
                    onClick={() => {
                      handleToggleFavorite();
                      setOverflowMenuOpen(false);
                    }}
                  >
                    <Star className={`w-3.5 h-3.5 shrink-0 ${note.isFavorite ? 'fill-current' : ''}`} />
                    <span>{note.isFavorite ? 'Favorilerden çıkar' : 'Favorilere ekle'}</span>
                    {note.isFavorite && <Check className="w-3.5 h-3.5 ml-auto shrink-0" />}
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={note.isPinned}
                    className={`studio-editor-overflow-option ${note.isPinned ? 'is-active' : ''}`}
                    onClick={() => {
                      handleTogglePin();
                      setOverflowMenuOpen(false);
                    }}
                  >
                    <Pin className="w-3.5 h-3.5 shrink-0" />
                    <span>{note.isPinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}</span>
                    {note.isPinned && <Check className="w-3.5 h-3.5 ml-auto shrink-0" />}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={`studio-editor-overflow-option studio-editor-overflow-mobile-only ${isInspectorOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      setOverflowMenuOpen(false);
                      onOpenInspector();
                    }}
                  >
                    <Info className="w-3.5 h-3.5 shrink-0" />
                    <span>Not Özeti</span>
                  </button>
                  {onOpenGraph && (
                    <button
                      type="button"
                      role="menuitem"
                      className="studio-editor-overflow-option"
                      onClick={() => {
                        setOverflowMenuOpen(false);
                        onOpenGraph();
                      }}
                    >
                      <Network className="w-3.5 h-3.5 shrink-0" />
                      <span>Bağlantılar / Zihin Ağı</span>
                    </button>
                  )}
                  {canToggleFocus && (
                    <button
                      type="button"
                      role="menuitem"
                      className={`studio-editor-overflow-option studio-editor-overflow-mobile-only ${isFocusActive ? 'is-active' : ''}`}
                      onClick={() => {
                        setOverflowMenuOpen(false);
                        handleToggleFocusAction();
                      }}
                    >
                      {isFocusActive ? <Minimize2 className="w-3.5 h-3.5 shrink-0" /> : <Maximize2 className="w-3.5 h-3.5 shrink-0" />}
                      <span>{isFocusActive ? 'Odak görünümünü kapat' : 'Odak'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="studio-editor-overflow-option studio-editor-overflow-mobile-only"
                    onClick={() => {
                      setOverflowMenuOpen(false);
                      handleExportMarkdown();
                    }}
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>Dışa Aktar</span>
                  </button>
                  {onDeleteNote && (
                    <button
                      type="button"
                      role="menuitem"
                      className="studio-editor-overflow-option studio-editor-overflow-mobile-only is-danger"
                      onClick={() => {
                        setOverflowMenuOpen(false);
                        onDeleteNote(note.id);
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Sil</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenInspector}
              className={`studio-editor-action-btn studio-editor-mobile-hide ${isInspectorOpen ? 'is-active' : ''}`}
              aria-pressed={isInspectorOpen}
              aria-label="Not özetini aç"
              title="Not özeti ve bağlantılar"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        </div>
        <div className="studio-document-scroll flex-1 overflow-y-auto z-10">
          <article
            className={`studio-document ${fullWidthEditor ? 'is-wide' : ''} ${editMode === 'split' ? 'is-split' : ''} ${note.accentColor ? 'has-accent' : ''}`}
            style={{
              ['--doc-font-size' as string]: `${currentFontSize}px`,
              ...(note.accentColor ? { ['--note-accent' as string]: note.accentColor } : {}),
            }}
          >
            <header className="studio-document-heading">
              {(currentFolder || note.isLocked) && (
                <div className="studio-document-kicker">
                  {currentFolder && <span className="studio-document-folder"><FolderIcon />{currentFolder.name}</span>}
                  {note.isLocked && <span className="studio-document-lock"><Lock />Korumalı</span>}
                </div>
              )}

              <textarea
                ref={titleRef}
                id="note-title-textarea"
                name="noteTitle"
                aria-label="Not Başlığı"
                rows={1}
                value={title}
                onChange={(e) => handleTitleChange(e.target.value.replace(/[\r\n]+/g, ' '))}
                onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                placeholder="Başlıksız not"
                className="studio-document-title"
                style={{ ...(note.font && note.font !== 'sans' ? { fontFamily: getFontFamily(note.font) } : {}), overflowWrap: 'anywhere' }}
              />

              <div className="studio-document-details">
                <span>{stats.words} kelime</span><i />
                <span>{stats.readMinutes} dk okuma</span><i />
                <span><Clock3 />{new Date(note.updatedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              </div>

              {note.tags.length > 0 && <div className="studio-document-tags">{note.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>}
            </header>

            {editMode === 'visual' ? (
              <section key="section-visual" className="studio-document-editor">
                <div className="studio-document-editor-body">
                  <div
                    ref={visualEditorRef}
                    contentEditable
                    suppressContentEditableWarning
                    data-placeholder={
                      typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
                        ? 'Bir şeyler yazmaya başla…'
                        : 'Bir şeyler yazmaya başla… Seçili metni Ctrl+B ile kalın, Ctrl+I ile italik, Ctrl+U ile altı çizili yapabilirsin.'
                    }
                    className="studio-document-visual-editor studio-document-textarea outline-none min-h-[500px]"
                    style={{
                      fontFamily: getFontFamily(note.font),
                      fontSize: `${currentFontSize}px`,
                      color: 'var(--text-primary)',
                      lineHeight: 1.8,
                      whiteSpace: 'pre-wrap',
                      overflowWrap: 'break-word',
                    }}
                    onInput={() => handleVisualInput()}
                    onKeyDown={handleVisualKeyDown}
                    onPaste={handleVisualPaste}
                  />
                </div>
              </section>
            ) : editMode === 'split' ? (
              <div key="section-split" className="studio-document-split">
                <section className="studio-document-pane">
                  <div className="studio-document-pane-title"><span><PenTool />Markdown</span><small>{content.length.toLocaleString('tr-TR')} karakter</small></div>
                  <div className="studio-document-editor-body">
                    <div className="studio-document-line-tools hidden sm:flex" style={{ top: `${activeLineTop}px` }}>
                      <button type="button" onClick={(e) => { e.stopPropagation(); openLineMenu(e.currentTarget, 'insert'); }} title="Altına blok ekle"><Plus /></button>
                      <button type="button" onClick={(e) => { e.stopPropagation(); openLineMenu(e.currentTarget, 'line'); }} title="Satır eylemleri"><GripVertical /></button>
                    </div>
                    <textarea ref={textareaRef} id="note-split-textarea" name="noteContent" aria-label="Not İçeriği (Markdown)" value={content}
                      onChange={handleTextareaChange} onKeyUp={updateActiveLinePosition} onClick={updateActiveLinePosition} onScroll={updateActiveLinePosition} onKeyDown={handleKeyDown} onPaste={handlePaste}
                      placeholder="Bir şeyler yaz. / ile blok ekleyebilirsin…" className="studio-document-textarea" style={{ fontFamily: getFontFamily(note.font), fontSize: `${currentFontSize}px` }} />
                  </div>
                </section>
                <section className="studio-document-pane studio-document-preview-pane">
                  <div className="studio-document-pane-title"><span><Eye />Canlı önizleme</span><small>Senkronize</small></div>
                  <div className="studio-document-rich-body"><RichDocumentView content={content} onChange={handleContentChange} allNotes={allNotes} onSelectNote={onSelectNote} onCreateNoteWithTitle={onCreateNoteWithTitle} fontFamily={note.font} fontSize={currentFontSize} /></div>
                </section>
              </div>
            ) : editMode === 'rich' ? (
              <section key="section-rich" className="studio-document-reading" onClick={(e) => {
                const target = e.target as HTMLElement;
                if (!target.closest('button, input, a, [role="button"], [data-interactive="true"]')) {
                  switchEditMode('visual');
                }
              }}>
                {!content.trim() ? (
                  <button type="button" className="studio-document-empty" onClick={() => switchEditMode('visual')}>
                    <span><PenTool /></span><strong>İlk satırı yaz</strong><small>Boş bir sayfadasın. Yazmaya başla veya <kbd>/</kbd> ile bir blok ekle.</small>
                  </button>
                ) : <div className="studio-document-rich-body"><RichDocumentView content={content} onChange={handleContentChange} allNotes={allNotes} onSelectNote={onSelectNote} onCreateNoteWithTitle={onCreateNoteWithTitle} fontFamily={note.font} fontSize={currentFontSize} /></div>}
              </section>
            ) : (
              <section key="section-raw" className="studio-document-editor">
                <div className="studio-document-editor-body">
                  <div className="studio-document-line-tools hidden sm:flex" style={{ top: `${activeLineTop}px` }}>
                    <button type="button" onClick={(e) => { e.stopPropagation(); openLineMenu(e.currentTarget, 'insert'); }} title="Altına blok ekle"><Plus /></button>
                    <button type="button" onClick={(e) => { e.stopPropagation(); openLineMenu(e.currentTarget, 'line'); }} title="Satır eylemleri"><GripVertical /></button>
                  </div>
                  <textarea ref={textareaRef} id="note-raw-textarea" name="noteContent" aria-label="Not İçeriği (Markdown)" value={content}
                    onChange={handleTextareaChange} onKeyUp={updateActiveLinePosition} onClick={updateActiveLinePosition} onScroll={updateActiveLinePosition} onKeyDown={handleKeyDown} onPaste={handlePaste}
                    placeholder="Bir şeyler yaz. / ile blok ekleyebilir, [[ ile başka bir nota bağlanabilirsin…" className="studio-document-textarea" style={{ fontFamily: getFontFamily(note.font), fontSize: `${currentFontSize}px` }} />
                </div>
              </section>
            )}
          </article>
        </div>
        </>
      )}

      {/* Popups */}
      {slashMenu?.open && (
        <SlashCommandMenu
          position={{ top: slashMenu.top, left: slashMenu.left }}
          onSelectCommand={handleSlashSelect}
          onClose={() => {
            setSlashMenu(null);
            scheduleTimeout(() => textareaRef.current?.focus(), 0);
          }}
          isLineMode={slashMenu.isLineMode}
        />
      )}

      {wikiPopup?.open && (
        <WikiLinkAutocomplete
          position={{ top: wikiPopup.top, left: wikiPopup.left }}
          notes={allNotes}
          searchQuery={wikiPopup.query}
          onSelectNote={handleWikiSelect}
          onClose={() => setWikiPopup(null)}
        />
      )}

      {linkPopover?.open && (
        <div
          ref={linkPopoverRef}
          role="dialog"
          aria-label={linkPopover.mode === 'edit' ? 'Bağlantıyı düzenle' : 'Bağlantı ekle'}
          style={{
            position: 'fixed',
            top: `${linkPopover.top}px`,
            left: `${linkPopover.left}px`,
            zIndex: 80,
            width: 'min(328px, calc(100vw - 24px))',
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-lg)',
            padding: '12px',
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setLinkPopover(null);
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              applyLinkPopover();
            }
          }}
        >
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Görünen metin
              <input
                type="text"
                value={linkPopover.label}
                onChange={(e) => setLinkPopover((prev) => (prev ? { ...prev, label: e.target.value, error: '' } : prev))}
                placeholder="Örn: Kaynak döküman"
                className="w-full px-2.5 py-1.5 text-[13px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-main)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Bağlantı adresi (URL)
              <input
                ref={linkUrlInputRef}
                type="text"
                value={linkPopover.url}
                onChange={(e) => setLinkPopover((prev) => (prev ? { ...prev, url: e.target.value, error: '' } : prev))}
                placeholder="https://example.com"
                className="w-full px-2.5 py-1.5 text-[13px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-main)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
            {linkPopover.error && (
              <p className="text-[11px]" style={{ color: 'var(--danger-text, var(--accent-warm))' }}>
                {linkPopover.error}
              </p>
            )}
            <div className="flex items-center justify-between gap-2 pt-1">
              {linkPopover.mode === 'edit' ? (
                <button
                  type="button"
                  onClick={removeLinkFromPopover}
                  className="px-2.5 py-1 text-[12px] font-medium cursor-pointer"
                  style={{
                    color: 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  Kaldır
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLinkPopover(null)}
                  className="px-2.5 py-1 text-[12px] font-medium cursor-pointer"
                  style={{
                    color: 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={applyLinkPopover}
                  className="px-3 py-1 text-[12px] font-medium cursor-pointer"
                  style={{
                    color: 'var(--on-accent, var(--text-strong))',
                    backgroundColor: 'var(--accent-button)',
                    border: '1px solid transparent',
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  {linkPopover.mode === 'edit' ? 'Güncelle' : 'Ekle'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {highlightMenuOpen && highlightMenuPos && (
        <div
          ref={highlightPopoverRef}
          role="menu"
          aria-label="Vurgu rengi"
          className="studio-hl-popover"
          style={{ top: highlightMenuPos.top, left: highlightMenuPos.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="studio-hl-popover-title">Fosforlu Vurgu Rengi</div>
          <div className="studio-hl-swatches">
            {HIGHLIGHT_COLORS.map((item) => {
              const selected = (activeMarks.highlight && activeMarks.highlightColor ? activeMarks.highlightColor : highlightColor) === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  aria-pressed={selected}
                  aria-label={item.label}
                  title={item.label}
                  className="studio-hl-swatch"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => applyHighlightChoice(item.id)}
                >
                  <span
                    className="studio-hl-swatch-dot"
                    style={{ backgroundColor: `var(${item.swatchVar})` }}
                  />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            role="menuitem"
            className="studio-hl-remove-btn"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => applyHighlightChoice('remove')}
          >
            Vurguyu Kaldır
          </button>
        </div>
      )}
      <SelectionQuickMenu
        visible={selectionMenu.visible && editMode === 'visual' && !highlightMenuOpen && !linkPopover?.open}
        selectedText={selectionMenu.text}
        anchorRect={selectionMenu.rect}
        minTop={selectionMenu.minTop}
        activeMarks={activeMarks}
        highlightColor={highlightColor}
        onHighlightColor={(choice) => {
          applyHighlightChoice(choice);
          scheduleSelectionMenuSync();
        }}
        onFormat={(fmt) => {
          if (fmt === 'link') hideSelectionMenu();
          applyToolbarFormat(fmt);
          if (fmt !== 'link') scheduleSelectionMenuSync();
        }}
        onClearFormatting={clearVisualSelectionFormatting}
        onToggleWikiLink={toggleVisualWikiLink}
        onCreateTask={onCreateTaskFromSelection ? handleSelectionCreateTask : undefined}
        onExtractToNote={onExtractSelectionToNote ? handleSelectionExtractToNote : undefined}
      />
    </div>
  );
};



