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
import { InfiniteCanvas } from '../Canvas/InfiniteCanvas';
import { RichDocumentView } from './RichDocumentView';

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

type ActiveMarks = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  highlight: boolean;
};

const EMPTY_ACTIVE_MARKS: ActiveMarks = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  highlight: false,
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

const isWrappedByPair = (line: string, relStart: number, relEnd: number, prefix: string, suffix: string): boolean => {
  const sel = line.slice(relStart, relEnd);
  if (relEnd - relStart >= prefix.length + suffix.length && sel.startsWith(prefix) && sel.endsWith(suffix)) {
    return true;
  }
  const before = line.slice(0, relStart);
  const after = line.slice(relEnd);
  if (before.endsWith(prefix) && after.startsWith(suffix)) return true;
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

const detectMarkdownMarks = (value: string, start: number, end: number): ActiveMarks => {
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

  return {
    bold,
    italic,
    underline: isWrappedByPair(line, relStart, relEnd, '<u>', '</u>'),
    strike: isWrappedByPair(line, relStart, relEnd, '~~', '~~'),
    highlight: isWrappedByPair(line, relStart, relEnd, '==', '=='),
    code: isWrappedByPair(line, relStart, relEnd, '`', '`'),
  };
};

const FONT_SIZE_PRESETS = [
  { size: 13, label: 'Çok Küçük' },
  { size: 15, label: 'Küçük' },
  { size: 17, label: 'Standart (Varsayılan)' },
  { size: 19, label: 'Orta' },
  { size: 22, label: 'Büyük' },
  { size: 26, label: 'Çok Büyük' },
  { size: 30, label: 'Ekstra Büyük' },
];

export const markdownToHtml = (md: string): string => {
  if (!md) return '';
  return md
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/gi, '<u>$1</u>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.*?)__/g, '<strong>$1</strong>')
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>')
    .replace(/==(.*?)==/g, '<mark style="background:var(--warn-soft);border:1px solid var(--warn-border);color:var(--text-strong);padding:1px 4px;border-radius:var(--radius-xs);">$1</mark>')
    .replace(/~~(.*?)~~/g, '<del>$1</del>')
    .replace(/`([^`]+)`/g, '<code style="background:var(--bg-elevated);border:1px solid var(--border-subtle);color:var(--text-strong);padding:2px 5px;border-radius:var(--radius-xs);font-family:var(--mono);font-size:0.9em;">$1</code>')
    .split('\n')
    .map(line => line ? `<div>${line}</div>` : '<div><br></div>')
    .join('');
};

export const htmlToMarkdown = (html: string): string => {
  if (!html) return '';
  const temp = html
    .replace(/<span [^>]*style="[^"]*font-weight:\s*(?:bold|[6-9]00)[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '**$1**')
    .replace(/<span [^>]*style="[^"]*font-style:\s*italic[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '*$1*')
    .replace(/<span [^>]*style="[^"]*text-decoration(?:-line)?:\s*underline[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '<u>$1</u>')
    .replace(/<span [^>]*style="[^"]*text-decoration(?:-line)?:\s*line-through[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '~~$1~~')
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**')
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*')
    .replace(/<u[^>]*>([\s\S]*?)<\/u>/gi, '<u>$1</u>')
    .replace(/<del[^>]*>([\s\S]*?)<\/del>/gi, '~~$1~~')
    .replace(/<s[^>]*>([\s\S]*?)<\/s>/gi, '~~$1~~')
    .replace(/<strike[^>]*>([\s\S]*?)<\/strike>/gi, '~~$1~~')
    .replace(/<mark[^>]*>([\s\S]*?)<\/mark>/gi, '==$1==')
    .replace(/<span style="[^"]*background[^"]*"[^>]*>([\s\S]*?)<\/span>/gi, '==$1==')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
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
  return temp.replace(/\n+$/, '');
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
  }, [note.id, note.title, note.content]);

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

  const handleContentChange = (val: string) => {
    latestContentRef.current = val;
    setContent(val);
    saveChanges({ content: val });
  };

  useEffect(() => {
    if (visualEditorRef.current && document.activeElement !== visualEditorRef.current) {
      const currentText = pendingRef.current?.id === note.id ? latestContentRef.current : note.content;
      visualEditorRef.current.innerHTML = markdownToHtml(currentText);
    }
  }, [note.id, note.content, editMode]);

  const handleVisualInput = useCallback(() => {
    if (!visualEditorRef.current) return;
    const md = htmlToMarkdown(visualEditorRef.current.innerHTML);
    latestContentRef.current = md;
    setContent(md);
    saveChanges({ content: md });
  }, [saveChanges]);

  const switchEditMode = useCallback((nextMode: 'visual' | 'split' | 'raw' | 'rich') => {
    if (editMode === 'visual' && visualEditorRef.current) {
      const md = htmlToMarkdown(visualEditorRef.current.innerHTML);
      if (md !== latestContentRef.current) {
        latestContentRef.current = md;
        setContent(md);
        saveChanges({ content: md });
      }
    }
    setEditMode(nextMode);
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      if (nextMode === 'visual') visualEditorRef.current?.focus();
      else if (nextMode === 'raw' || nextMode === 'split') textareaRef.current?.focus();
    }, 50);
  }, [editMode, setEditMode, saveChanges, scheduleTimeout]);

  const updateActiveMarks = useCallback(() => {
    const applyNext = (next: ActiveMarks) => {
      setActiveMarks((prev) =>
        prev.bold === next.bold &&
        prev.italic === next.italic &&
        prev.underline === next.underline &&
        prev.strike === next.strike &&
        prev.code === next.code &&
        prev.highlight === next.highlight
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
      let code = false;
      let highlight = false;
      let node: Node | null = sel.anchorNode;
      while (node && node !== el) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const elem = node as HTMLElement;
          const tag = elem.tagName.toLowerCase();
          if (tag === 'code') code = true;
          if (tag === 'mark') highlight = true;
          else if (tag === 'span' && elem.style.backgroundColor && elem.style.backgroundColor !== 'transparent') {
            highlight = true;
          }
        }
        node = node.parentNode;
      }
      let bold = false;
      let italic = false;
      let underline = false;
      let strike = false;
      try {
        bold = document.queryCommandState('bold');
        italic = document.queryCommandState('italic');
        underline = document.queryCommandState('underline');
        strike = document.queryCommandState('strikeThrough');
      } catch {
        // queryCommandState unsupported edge case
      }
      applyNext({ bold, italic, underline, strike, code, highlight });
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

  useEffect(() => {
    document.addEventListener('selectionchange', updateActiveMarks);
    updateActiveMarks();
    return () => document.removeEventListener('selectionchange', updateActiveMarks);
  }, [updateActiveMarks]);

  const handleVisualPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const plainText = e.clipboardData.getData('text/plain');
    if (!plainText) return;
    document.execCommand('insertText', false, plainText);
    handleVisualInput();
  };

  const handleVisualKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    const isMod = e.ctrlKey || e.metaKey;

    if (isMod && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        document.execCommand('bold', false);
        handleVisualInput();
        soundEngine.playActionChime('high');
        return;
      }
      if (key === 'i') {
        e.preventDefault();
        document.execCommand('italic', false);
        handleVisualInput();
        soundEngine.playActionChime('high');
        return;
      }
      if (key === 'u') {
        e.preventDefault();
        document.execCommand('underline', false);
        handleVisualInput();
        soundEngine.playActionChime('high');
        return;
      }
      if (e.shiftKey && (key === 's' || key === 'x')) {
        e.preventDefault();
        document.execCommand('strikeThrough', false);
        handleVisualInput();
        soundEngine.playActionChime('high');
        return;
      }
      if (e.shiftKey && key === 'h') {
        e.preventDefault();
        const sel = window.getSelection();
        const selectedText = sel?.toString() || 'vurgu';
        const escaped = selectedText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        document.execCommand('insertHTML', false, `<mark style="background:var(--warn-soft);border:1px solid var(--warn-border);color:var(--text-strong);padding:1px 4px;border-radius:var(--radius-xs);">${escaped}</mark>`);
        handleVisualInput();
        soundEngine.playActionChime('high');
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

  const applyToolbarFormat = (format: 'bold' | 'italic' | 'underline' | 'strike' | 'highlight' | 'code' | 'link') => {
    if (editMode === 'visual') {
      const el = visualEditorRef.current;
      if (!el) return;
      el.focus();
      if (format === 'bold') document.execCommand('bold', false);
      else if (format === 'italic') document.execCommand('italic', false);
      else if (format === 'underline') document.execCommand('underline', false);
      else if (format === 'strike') document.execCommand('strikeThrough', false);
      else if (format === 'highlight') {
        const sel = window.getSelection();
        const selectedText = sel?.toString() || 'vurgu';
        const escaped = selectedText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        document.execCommand('insertHTML', false, `<mark style="background:var(--warn-soft);border:1px solid var(--warn-border);color:var(--text-strong);padding:1px 4px;border-radius:var(--radius-xs);">${escaped}</mark>`);
      } else if (format === 'code') {
        const sel = window.getSelection();
        const selectedText = sel?.toString() || 'kod';
        const escaped = selectedText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        document.execCommand('insertHTML', false, `<code style="background:var(--bg-elevated);border:1px solid var(--border-subtle);color:var(--text-strong);padding:2px 5px;border-radius:var(--radius-xs);font-family:var(--mono);font-size:0.9em;">${escaped}</code>`);
      } else if (format === 'link') {
        const sel = window.getSelection();
        const selectedText = sel?.toString() || 'bağlantı';
        document.execCommand('insertText', false, `[${selectedText}](https://)`);
      }
      handleVisualInput();
      updateActiveMarks();
      soundEngine.playActionChime('high');
    } else {
      applyFormatting(format);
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
      latestContentRef.current = newContent;
      setContent(newContent);
      saveChanges({ content: newContent });
      const cursorPos = start + lead.length + 4 + selected.length;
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

    // Formatting shortcuts (Ctrl+B: bold, Ctrl+I: italic, Ctrl+U: underline, etc.)
    if (isMod && !e.altKey) {
      const key = e.key.toLowerCase();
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
            setContent(newContent);
            saveChanges({ content: newContent });
            const newPos = pos - prefix.length;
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
          setContent(newContent);
          saveChanges({ content: newContent });
          scheduleTimeout(() => {
            textarea.focus();
            const newCursor = Math.max(lineStart, pos - 2);
            textarea.setSelectionRange(newCursor, newCursor);
            updateActiveLinePosition();
          }, 0);
        }
      } else {
        // Tab: Insert 2 spaces at start of line
        const newContent = val.slice(0, lineStart) + '  ' + val.slice(lineStart);
        setContent(newContent);
        saveChanges({ content: newContent });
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
        setContent(updated);
        saveChanges({ content: updated });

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
        setContent(updated);
        saveChanges({ content: updated });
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
        setContent(newContent);
        saveChanges({ content: newContent });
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
    latestContentRef.current = newContent;
    setContent(newContent);
    saveChanges({ content: newContent });
    soundEngine.playActionChime('high');

    scheduleTimeout(() => {
      textarea.focus();
      const newCursor = lineStart + newLine.length;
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
    setContent(newContent);
    saveChanges({ content: newContent });
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      textarea.focus();
      const newPos = lineEnd + 1 + currentLine.length;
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
    setContent(newContent);
    saveChanges({ content: newContent });
    soundEngine.playActionChime('low');
    scheduleTimeout(() => {
      textarea.focus();
      const safeCursor = Math.min(cursor, newContent.length);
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
    setContent(newContent);
    saveChanges({ content: newContent });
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
    setContent(newContent);
    saveChanges({ content: newContent });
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
    setContent(newContent);
    saveChanges({ content: newContent });

    scheduleTimeout(() => {
      textarea.focus();
      textarea.selectionStart = start + insertion.length;
      textarea.selectionEnd = start + insertion.length;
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
    setContent(newContent);
    saveChanges({ content: newContent });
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
    setContent(newContent);
    saveChanges({ content: newContent });

    const newCursor = cutStart + insertion.length;
    scheduleTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(newCursor, newCursor);
    }, 20);
    soundEngine.playActionChime('high');
  };

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    handleContentChange(val);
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
      latestContentRef.current = newContent;
      setContent(newContent);
      saveChanges({ content: newContent });
      const newCursor = lastOpen + 2 + insertion.length;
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

  const applyFormatting = (format: 'bold' | 'italic' | 'underline' | 'strike' | 'highlight' | 'code' | 'link') => {
    let textarea = textareaRef.current;
    if (!textarea) {
      if (editMode === 'rich') {
        setEditMode('split');
        scheduleTimeout(() => applyFormatting(format), 60);
      }
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;

    const rules = {
      bold: { prefix: '**', suffix: '**' },
      italic: { prefix: '*', suffix: '*' },
      underline: { prefix: '<u>', suffix: '</u>' },
      strike: { prefix: '~~', suffix: '~~' },
      highlight: { prefix: '==', suffix: '==' },
      code: { prefix: '`', suffix: '`' },
      link: { prefix: '[', suffix: '](https://)' },
    };

    const { prefix, suffix } = rules[format];
    const prefixLen = prefix.length;
    const suffixLen = suffix.length;

    // 1. Text is selected
    if (start !== end) {
      const rawSelected = val.substring(start, end);

      // Subcase 1a: Selection itself is wrapped with prefix and suffix
      if (rawSelected.startsWith(prefix) && rawSelected.endsWith(suffix) && rawSelected.length >= prefixLen + suffixLen) {
        const unwrapped = rawSelected.substring(prefixLen, rawSelected.length - suffixLen);
        const newContent = val.substring(0, start) + unwrapped + val.substring(end);
        setContent(newContent);
        saveChanges({ content: newContent });
        soundEngine.playActionChime('high');
        scheduleTimeout(() => {
          textarea?.focus();
          textarea?.setSelectionRange(start, start + unwrapped.length);
          updateActiveLinePosition();
        }, 0);
        return;
      }

      // Subcase 1b: Selection is surrounded by prefix and suffix outside selection
      const beforeSelection = val.substring(Math.max(0, start - prefixLen), start);
      const afterSelection = val.substring(end, end + suffixLen);
      if (beforeSelection === prefix && afterSelection === suffix) {
        const newContent = val.substring(0, start - prefixLen) + rawSelected + val.substring(end + suffixLen);
        setContent(newContent);
        saveChanges({ content: newContent });
        soundEngine.playActionChime('high');
        scheduleTimeout(() => {
          textarea?.focus();
          textarea?.setSelectionRange(start - prefixLen, end - prefixLen);
          updateActiveLinePosition();
        }, 0);
        return;
      }

      // Subcase 1c: Wrap selection cleanly keeping outer spaces outside delimiters
      const leadingSpaces = rawSelected.match(/^\s*/)?.[0] || '';
      const trailingSpaces = rawSelected.match(/\s*$/)?.[0] || '';
      const coreText = rawSelected.substring(leadingSpaces.length, rawSelected.length - trailingSpaces.length);

      if (coreText.length === 0) {
        const wrapped = prefix + suffix;
        const newContent = val.substring(0, start) + wrapped + val.substring(end);
        setContent(newContent);
        saveChanges({ content: newContent });
        soundEngine.playActionChime('high');
        scheduleTimeout(() => {
          textarea?.focus();
          textarea?.setSelectionRange(start + prefixLen, start + prefixLen);
          updateActiveLinePosition();
        }, 0);
        return;
      }

      const wrapped = leadingSpaces + prefix + coreText + suffix + trailingSpaces;
      const newContent = val.substring(0, start) + wrapped + val.substring(end);
      setContent(newContent);
      saveChanges({ content: newContent });
      soundEngine.playActionChime('high');
      scheduleTimeout(() => {
        textarea?.focus();
        const selStart = start + leadingSpaces.length + prefixLen;
        const selEnd = selStart + coreText.length;
        textarea?.setSelectionRange(selStart, selEnd);
        updateActiveLinePosition();
      }, 0);
      return;
    }

    // 2. No text selected: check if inside empty wrapper e.g. **|**
    const beforeCursor = val.substring(Math.max(0, start - prefixLen), start);
    const afterCursor = val.substring(start, start + suffixLen);
    if (beforeCursor === prefix && afterCursor === suffix) {
      // Toggle off empty wrapper
      const newContent = val.substring(0, start - prefixLen) + val.substring(start + suffixLen);
      setContent(newContent);
      saveChanges({ content: newContent });
      soundEngine.playActionChime('high');
      scheduleTimeout(() => {
        textarea?.focus();
        textarea?.setSelectionRange(start - prefixLen, start - prefixLen);
        updateActiveLinePosition();
      }, 0);
      return;
    }

    // 3. Smart Word Selection: if cursor is on/inside a word, format that word!
    const getWordAtPos = (v: string, pos: number) => {
      if (pos < v.length && /\S/.test(v[pos])) {
        let s = pos, e = pos;
        while (s > 0 && /\S/.test(v[s - 1])) s--;
        while (e < v.length && /\S/.test(v[e])) e++;
        return { start: s, end: e, text: v.substring(s, e) };
      }
      if (pos > 0 && /\S/.test(v[pos - 1])) {
        let s = pos - 1, e = pos;
        while (s > 0 && /\S/.test(v[s - 1])) s--;
        while (e < v.length && /\S/.test(v[e])) e++;
        return { start: s, end: e, text: v.substring(s, e) };
      }
      return null;
    };

    const wordInfo = getWordAtPos(val, start);
    if (wordInfo && wordInfo.text.length > 0) {
      const { start: wStart, end: wEnd, text: wText } = wordInfo;

      // Word already wrapped with prefix/suffix
      if (wText.startsWith(prefix) && wText.endsWith(suffix) && wText.length >= prefixLen + suffixLen) {
        const unwrapped = wText.substring(prefixLen, wText.length - suffixLen);
        const newContent = val.substring(0, wStart) + unwrapped + val.substring(wEnd);
        setContent(newContent);
        saveChanges({ content: newContent });
        soundEngine.playActionChime('high');
        scheduleTimeout(() => {
          textarea?.focus();
          textarea?.setSelectionRange(Math.max(wStart, start - prefixLen), Math.max(wStart, start - prefixLen));
          updateActiveLinePosition();
        }, 0);
        return;
      }

      // Word has prefix before and suffix after
      const wBefore = val.substring(Math.max(0, wStart - prefixLen), wStart);
      const wAfter = val.substring(wEnd, wEnd + suffixLen);
      if (wBefore === prefix && wAfter === suffix) {
        const newContent = val.substring(0, wStart - prefixLen) + wText + val.substring(wEnd + suffixLen);
        setContent(newContent);
        saveChanges({ content: newContent });
        soundEngine.playActionChime('high');
        scheduleTimeout(() => {
          textarea?.focus();
          textarea?.setSelectionRange(Math.max(wStart - prefixLen, start - prefixLen), Math.max(wStart - prefixLen, start - prefixLen));
          updateActiveLinePosition();
        }, 0);
        return;
      }

      // Wrap current word
      const wrapped = prefix + wText + suffix;
      const newContent = val.substring(0, wStart) + wrapped + val.substring(wEnd);
      setContent(newContent);
      saveChanges({ content: newContent });
      soundEngine.playActionChime('high');
      scheduleTimeout(() => {
        textarea?.focus();
        textarea?.setSelectionRange(wStart + prefixLen, wStart + prefixLen + wText.length);
        updateActiveLinePosition();
      }, 0);
      return;
    }

    // 4. Cursor on empty space: insert empty wrapper and put cursor directly between them
    const wrapped = prefix + suffix;
    const newContent = val.substring(0, start) + wrapped + val.substring(end);
    setContent(newContent);
    saveChanges({ content: newContent });
    soundEngine.playActionChime('high');
    scheduleTimeout(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + prefixLen, start + prefixLen);
      updateActiveLinePosition();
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
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyToolbarFormat('highlight')}
                  className={`studio-editor-format-btn ${activeMarks.highlight ? 'is-active' : ''}`}
                  aria-pressed={activeMarks.highlight}
                  title="Fosforlu Vurgu (Ctrl+Shift+H)"
                  aria-label="Fosforlu Vurgu (Ctrl+Shift+H)"
                >
                  <Highlighter className="w-3.5 h-3.5" />
                </button>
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
                  className="studio-editor-format-btn"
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
                    onInput={handleVisualInput}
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
    </div>
  );
};



