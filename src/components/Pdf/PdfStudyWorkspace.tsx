import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  AudioLines,
  BookOpen,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Eye,
  EyeOff,
  FileUp,
  Flame,
  Loader2,
  Lock,
  Maximize2,
  PanelLeft,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  Square,
  Timer,
  Trees,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CanvasElement, Note } from '../../types/note';
import type { Viewport } from '../Canvas/canvasScene';
import { InfiniteCanvas, type CanvasHandle } from '../Canvas/InfiniteCanvas';
import { PdfSinglePageIcon, PdfSpreadPagesIcon } from '../Canvas/CanvasNibIcons';
import { PdfRenderClient } from '../Canvas/pdfClient';
import { PDF_LARGE_DOC_PAGES, PDF_QUALITY_CHANGED_EVENT, PDF_QUALITY_OPTIONS, readPdfQualityPreference, writePdfQualityPreference, type PdfQualityMode } from '../Canvas/pdfQuality';
import {
  deleteLocalPdf,
  ensureLocalPdfDiskCopy,
  isTauriDesktop,
  pickNativePdfFiles,
  prepareLocalPdf,
  promptPdfOverwritePath,
  readLocalPdf,
  readLocalPdfPreview,
  saveLocalPdf,
  writeAnnotatedPdfBytes,
  type PreparedLocalPdfWithPath,
} from '../Canvas/pdfStore';
import { AMBIENT_TRACKS, focusAudio, isRecordedAmbient, type RecordedAmbient } from '../../utils/focusAudio';
import { recordStudyMinutes, setRecordStudyTime, useStudyStats } from '../../utils/studyStats';
import './pdf-study.css';

export interface PdfSaveOutcome {
  wroteSource: boolean;
  sourcePath?: string;
  annotationCount: number;
  message: string;
}

export interface PdfStudyWorkspaceProps {
  note: Note;
  onClose: () => void;
  onUpdateNote: (id: string, changes: Partial<Note>) => void;
  saveHandleRef?: React.MutableRefObject<(() => Promise<PdfSaveOutcome>) | null>;
  returnLabel?: string;
  topbarLeftSlot?: HTMLElement | null;
  topbarRightSlot?: HTMLElement | null;
  statusSlot?: React.ReactNode;
  themeLabel?: string;
}

type ReadingFilter = NonNullable<Note['pdfReadingFilter']>;
type LocalPdfMeta = NonNullable<Note['localPdfs']>[number];
type PdfPageLayout = 'single' | 'spread';
type AmbientChoice = 'none' | RecordedAmbient;

const FILTER_CARDS: readonly { id: ReadingFilter; label: string; title: string; swatch: string }[] = [
  { id: 'none', label: 'Normal', title: 'Açık / Normal görünüm', swatch: '#ffffff' },
  { id: 'sepia', label: 'Sepya', title: 'Sıcak sepya göz koruma filtresi', swatch: '#f3e5c8' },
  { id: 'dark', label: 'Gece', title: 'Koyu gece okuma filtresi', swatch: '#1e1e20' },
];

const POMODORO_PRESETS = [
  { minutes: 15, label: '15/3', hint: 'Kısa' },
  { minutes: 25, label: '25/5', hint: 'Klasik' },
  { minutes: 50, label: '50/10', hint: 'Derin' },
] as const;

const AMBIENT_TRACK_META: Record<RecordedAmbient, { shortLabel: string; Icon: React.FC<{ className?: string }> }> = {
  rain: { shortLabel: 'Yağmur', Icon: CloudRain },
  fireplace: { shortLabel: 'Şömine', Icon: Flame },
  forest: { shortLabel: 'Orman', Icon: Trees },
  exam: { shortLabel: 'Sınav Ortamı', Icon: AudioLines },
};

const FOCUS_AMBIENT_KEY = 'ivory-pdf-focus-ambient';
const FOCUS_VOLUME_KEY = 'ivory-pdf-focus-volume';
const FOCUS_AUTOLINK_KEY = 'ivory-pdf-focus-autolink';

function readStoredLayout(noteId: string): PdfPageLayout {
  try {
    return localStorage.getItem(`ivory-pdf-layout:${noteId}`) === 'spread' ? 'spread' : 'single';
  } catch {
    return 'single';
  }
}

function readStoredAmbient(): AmbientChoice {
  try {
    const raw = localStorage.getItem(FOCUS_AMBIENT_KEY);
    if (raw === 'none') return 'none';
    return isRecordedAmbient(raw) ? raw : 'rain';
  } catch {
    return 'rain';
  }
}

function readStoredVolume(): number {
  try {
    const parsed = Number(localStorage.getItem(FOCUS_VOLUME_KEY));
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0.45;
  } catch {
    return 0.45;
  }
}

function readStoredAutoLink(): boolean {
  try {
    const raw = localStorage.getItem(FOCUS_AUTOLINK_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function playPomodoroCompletionChime() {
  // Play a gentle, self-closing WebAudio double chime so Pomodoro completion is audible even if UI clicks are muted.
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (typeof AudioCtx !== 'function') return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0, now + idx * 0.12);
      gain.gain.linearRampToValueAtTime(0.14, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.42);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.45);
    });
    window.setTimeout(() => { void ctx.close().catch(() => undefined); }, 900);
  } catch {
    /* Audio playback may be unavailable in restricted contexts. */
  }
}

/**
 * Prepares, hashes, stores a PDF in local IndexedDB, reads page dimensions via PdfRenderClient,
 * and returns ready-to-save metadata for a `kind: 'pdf'` Note record.
 */
export async function importPreparedPdfToStore(
  prepared: PreparedLocalPdfWithPath,
): Promise<{
  title: string;
  localPdf: LocalPdfMeta;
}> {
  const local = await saveLocalPdf(prepared);
  const client = new PdfRenderClient(local.id);
  try {
    const opened = await client.open(prepared.bytes.slice(0));
    const first = opened.dimensions[0];
    if (!first || opened.pageCount < 1) {
      throw new Error('PDF sayfa ölçüleri okunamadı.');
    }
    const scale = 1.2;
    const title = prepared.name.replace(/\.pdf$/i, '').trim() || prepared.name;
    return {
      title,
      localPdf: {
        id: local.id,
        name: local.name,
        pageCount: opened.pageCount,
        addedAt: local.addedAt,
        width: Math.max(first.width, 200),
        height: first.height,
        pageDimensions: opened.dimensions,
        contentHash: prepared.contentHash,
        scale,
        x: 0,
        y: 0,
        ...(prepared.sourcePath ? { sourcePath: prepared.sourcePath } : {}),
      },
    };
  } catch (error) {
    try {
      await deleteLocalPdf(local.id);
    } catch {
      /* Ignore cleanup error after original load error. */
    }
    const message = error instanceof Error ? error.message : 'PDF açılamadı.';
    if (/password|passwordexception|parola/i.test(message)) {
      throw new Error('Bu PDF parola korumalı. Açmak için parolasız bir kopyasını yükleyin.');
    }
    throw new Error(message);
  } finally {
    client.close();
  }
}

export async function importPdfFileToStore(file: File): Promise<{
  title: string;
  localPdf: LocalPdfMeta;
}> {
  const prepared = await prepareLocalPdf(file);
  return importPreparedPdfToStore(prepared);
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function snapPageForLayout(page: number, pageCount: number, layout: PdfPageLayout): number {
  const clamped = Math.max(1, Math.min(pageCount, Math.floor(page)));
  if (layout === 'spread' && pageCount > 1) {
    return Math.max(1, Math.floor((clamped - 1) / 2) * 2 + 1);
  }
  return clamped;
}

const PdfThumbnailRow: React.FC<{
  pdfMeta: LocalPdfMeta;
  pageNumber: number;
  active: boolean;
  bookmarked: boolean;
  annotationCount: number;
  onSelect: (page: number) => void;
}> = ({ pdfMeta, pageNumber, active, bookmarked, annotationCount, onSelect }) => {
  const itemRef = useRef<HTMLButtonElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    const node = itemRef.current;
    if (!node || visible) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    let objectUrl: string | null = null;
    void readLocalPdfPreview(pdfMeta.id, pdfMeta.contentHash || pdfMeta.id, pageNumber)
      .then(blob => {
        if (!alive || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [visible, pdfMeta.id, pdfMeta.contentHash, pageNumber]);

  return (
    <button
      ref={itemRef}
      type="button"
      className="pdf-thumb-item"
      aria-current={active ? 'page' : undefined}
      onClick={() => onSelect(pageNumber)}
    >
      <div className="pdf-thumb-preview">
        {previewUrl ? (
          <img src={previewUrl} alt={`Sayfa ${pageNumber}`} loading="lazy" />
        ) : (
          <span className="pdf-thumb-preview-num">{pageNumber}</span>
        )}
      </div>
      <div className="pdf-thumb-meta">
        <span>Sayfa {pageNumber}</span>
        <span className="pdf-thumb-badges">
          {annotationCount > 0 && <span title={`${annotationCount} çizim / not`}>• {annotationCount}</span>}
          {bookmarked && <Bookmark className="w-3 h-3 text-[var(--warn)] fill-current" aria-label="Yer imli" />}
        </span>
      </div>
    </button>
  );
};

export const PdfStudyWorkspace: React.FC<PdfStudyWorkspaceProps> = ({
  note,
  onClose,
  onUpdateNote,
  saveHandleRef,
  returnLabel = "PDF'ler",
  topbarLeftSlot = null,
  topbarRightSlot = null,
}) => {
  const canvasRef = useRef<CanvasHandle | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const timerWrapRef = useRef<HTMLDivElement | null>(null);
  const viewWrapRef = useRef<HTMLDivElement | null>(null);

  const primaryPdf = note.localPdfs?.[0] || null;
  const pageCount = Math.max(1, primaryPdf?.pageCount || 1);

  const [pdfPageLayout, setPdfPageLayout] = useState<PdfPageLayout>(() => readStoredLayout(note.id));
  const [viewportLocked, setViewportLocked] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [editingPageNum, setEditingPageNum] = useState(false);
  const [currentPage, setCurrentPage] = useState<number>(() =>
    snapPageForLayout(note.pdfLastPage || 1, pageCount, readStoredLayout(note.id)),
  );
  const [jumpInput, setJumpInput] = useState('');
  const [showSidebar, setShowSidebar] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'pages' | 'bookmarks'>('pages');
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState('');

  // Study Timer / Pomodoro & Focus Ambient Audio Studio State
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerMode, setTimerMode] = useState<'pomodoro' | 'stopwatch'>('pomodoro');
  const [pomodoroMinutes, setPomodoroMinutes] = useState<number>(25);
  const [timerSeconds, setTimerSeconds] = useState<number>(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerCompleted, setTimerCompleted] = useState(false);
  const [editingDuration, setEditingDuration] = useState(false);
  const [durationDraft, setDurationDraft] = useState('25');
  const studyStats = useStudyStats();
  const accruedStudySecondsRef = useRef(0);
  const timerModeRef = useRef(timerMode);
  timerModeRef.current = timerMode;

  const flushStudyMinutes = useCallback((source: 'pomodoro' | 'stopwatch', completed = false) => {
    const wholeMinutes = Math.floor(accruedStudySecondsRef.current / 60);
    if (wholeMinutes > 0) {
      accruedStudySecondsRef.current -= wholeMinutes * 60;
      recordStudyMinutes(wholeMinutes, source);
    } else if (completed && source === 'pomodoro') {
      accruedStudySecondsRef.current = 0;
      recordStudyMinutes(0, 'pomodoro');
    }
  }, []);

  const [sidebarScrollTop, setSidebarScrollTop] = useState(0);
  const [sidebarViewportHeight, setSidebarViewportHeight] = useState(640);
  const sidebarListRef = useRef<HTMLDivElement | null>(null);

  const [selectedAmbient, setSelectedAmbient] = useState<AmbientChoice>(readStoredAmbient);
  const [ambientVolume, setAmbientVolume] = useState<number>(readStoredVolume);
  const [autoLinkAudio, setAutoLinkAudio] = useState<boolean>(readStoredAutoLink);
  const audioState = useSyncExternalStore(focusAudio.subscribe, focusAudio.getSnapshot);
  const pomodoroStartedAudioRef = useRef(false);
  const autoLinkRef = useRef(autoLinkAudio);
  autoLinkRef.current = autoLinkAudio;

  const readingFilter: ReadingFilter = note.pdfReadingFilter || 'none';
  const pdfMode: 'reading' | 'study' = note.pdfMode ?? 'study';
  const isReadingMode = pdfMode === 'reading';
  const [chromeHidden, setChromeHidden] = useState(false);
  const [pdfQuality, setPdfQuality] = useState<PdfQualityMode>(readPdfQualityPreference);
  const isLargePdf = pageCount >= PDF_LARGE_DOC_PAGES;

  useEffect(() => {
    const onQualityChanged = (event: Event) => {
      const next = (event as CustomEvent<{ mode?: PdfQualityMode }>).detail?.mode;
      setPdfQuality(next || readPdfQualityPreference());
    };
    window.addEventListener(PDF_QUALITY_CHANGED_EVENT, onQualityChanged);
    return () => window.removeEventListener(PDF_QUALITY_CHANGED_EVENT, onQualityChanged);
  }, []);

  const handleSelectPdfQuality = (next: PdfQualityMode) => {
    if (next === pdfQuality) return;
    setPdfQuality(next);
    writePdfQualityPreference(next);
  };

  // Debounce heavy canvasElements persistence so rapid strokes on large test books
  // don't trigger full Revision-DAG canonicalization + SHA-256 on every pen lift.
  const pendingElementsRef = useRef<{ noteId: string; elements: CanvasElement[] } | null>(null);
  const elementsSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushPendingElements = useCallback(() => {
    if (elementsSaveTimerRef.current) {
      clearTimeout(elementsSaveTimerRef.current);
      elementsSaveTimerRef.current = null;
    }
    const pending = pendingElementsRef.current;
    if (!pending) return;
    pendingElementsRef.current = null;
    onUpdateNoteRef.current(pending.noteId, { canvasElements: pending.elements });
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushPendingElements();
    };
    window.addEventListener('pagehide', flushPendingElements);
    window.addEventListener('beforeunload', flushPendingElements);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushPendingElements);
      window.removeEventListener('beforeunload', flushPendingElements);
      document.removeEventListener('visibilitychange', onVisibility);
      flushPendingElements();
    };
  }, [flushPendingElements]);

  // Reset Zen chrome hide when switching out of Reading Mode or changing PDF
  useEffect(() => {
    if (!isReadingMode) setChromeHidden(false);
  }, [isReadingMode, note.id]);

  // Ensure a raw PDF copy exists inside the app's local pdfs/ folder for existing notes
  const primaryPdfId = note.localPdfs?.[0]?.id;
  useEffect(() => {
    if (!primaryPdfId) return;
    void ensureLocalPdfDiskCopy(primaryPdfId);
  }, [primaryPdfId]);

  const setPdfMode = (next: 'reading' | 'study') => {
    if (next === pdfMode) return;
    canvasRef.current?.finish();
    flushPendingElements();
    onUpdateNote(note.id, { pdfMode: next });
    if (next === 'reading') {
      setTimerOpen(false);
    } else {
      setChromeHidden(false);
    }
  };
  const bookmarks = useMemo(
    () =>
      [...new Set((note.pdfBookmarks || []).filter(p => Number.isInteger(p) && p >= 1 && p <= pageCount))].sort(
        (a, b) => a - b,
      ),
    [note.pdfBookmarks, pageCount],
  );
  const isSpreadActive = pdfPageLayout === 'spread' && currentPage < pageCount;
  const isCurrentBookmarked = bookmarks.includes(currentPage);

  // Sync layout & page when switching to a different PDF note
  useEffect(() => {
    const nextLayout = readStoredLayout(note.id);
    setPdfPageLayout(nextLayout);
    setCurrentPage(snapPageForLayout(note.pdfLastPage || 1, pageCount, nextLayout));
  }, [note.id]);

  // Persist layout preference per PDF note
  useEffect(() => {
    try {
      localStorage.setItem(`ivory-pdf-layout:${note.id}`, pdfPageLayout);
    } catch {
      /* Session layout still works. */
    }
  }, [note.id, pdfPageLayout]);

  // Register with the app-level ref-counted focus audio singleton
  useEffect(() => {
    return focusAudio.acquire();
  }, []);

  // Sync focus audio volume & persist preferences
  useEffect(() => {
    focusAudio.configure(ambientVolume, 0.2, 60, 'woodblock');
    try {
      localStorage.setItem(FOCUS_VOLUME_KEY, String(ambientVolume));
    } catch {
      /* Ignore storage error. */
    }
  }, [ambientVolume]);

  useEffect(() => {
    try {
      localStorage.setItem(FOCUS_AMBIENT_KEY, selectedAmbient);
    } catch {
      /* Ignore storage error. */
    }
  }, [selectedAmbient]);

  useEffect(() => {
    try {
      localStorage.setItem(FOCUS_AUTOLINK_KEY, autoLinkAudio ? 'true' : 'false');
    } catch {
      /* Ignore storage error. */
    }
  }, [autoLinkAudio]);

  // Stop Pomodoro-linked ambient playback and flush accrued study minutes on unmount
  useEffect(() => {
    return () => {
      flushStudyMinutes(timerModeRef.current);
      if (pomodoroStartedAudioRef.current) {
        pomodoroStartedAudioRef.current = false;
        focusAudio.stopAmbient();
      }
    };
  }, [flushStudyMinutes]);

  // Measure sidebar scroll container for thumbnail virtualization
  useEffect(() => {
    if (!showSidebar) return;
    const el = sidebarListRef.current;
    if (!el) return;
    const updateSize = () => setSidebarViewportHeight(el.clientHeight || 640);
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showSidebar]);

  // Clamp currentPage when pageCount updates
  useEffect(() => {
    if (currentPage > pageCount) setCurrentPage(snapPageForLayout(pageCount, pageCount, pdfPageLayout));
  }, [currentPage, pageCount, pdfPageLayout]);

  // Study Timer ticking loop
  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => {
      accruedStudySecondsRef.current += 1;
      setTimerSeconds(prev => {
        if (timerMode === 'pomodoro') {
          if (prev <= 1) {
            setTimerRunning(false);
            setTimerCompleted(true);
            flushStudyMinutes('pomodoro', true);
            if (autoLinkRef.current && pomodoroStartedAudioRef.current) {
              pomodoroStartedAudioRef.current = false;
              focusAudio.stopAmbient();
            }
            playPomodoroCompletionChime();
            return 0;
          }
          return prev - 1;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning, timerMode, flushStudyMinutes]);

  // Close timer / view popovers on outside pointerdown or Escape
  useEffect(() => {
    if (!timerOpen && !viewMenuOpen) return;
    const onOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (timerOpen && timerWrapRef.current && !timerWrapRef.current.contains(target)) {
        setTimerOpen(false);
      }
      if (viewMenuOpen && viewWrapRef.current && !viewWrapRef.current.contains(target)) {
        setViewMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTimerOpen(false);
        setViewMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [timerOpen, viewMenuOpen]);

  // Annotation counts per page for sidebar badges (computed lazily only when sidebar is open).
  const annotationsByPage = useMemo(() => {
    const counts = new Map<number, number>();
    if (!showSidebar) return counts;
    for (const el of note.canvasElements || []) {
      const p = el.pdfPageRef?.page;
      if (p) counts.set(p, (counts.get(p) || 0) + 1);
    }
    return counts;
  }, [showSidebar, note.canvasElements]);

  const goToPage = useCallback(
    (target: number) => {
      const snapped = snapPageForLayout(target, pageCount, pdfPageLayout);
      canvasRef.current?.finish();
      flushPendingElements();
      setCurrentPage(snapped);
      if (note.pdfLastPage !== snapped) {
        onUpdateNote(note.id, { pdfLastPage: snapped });
      }
    },
    [pageCount, pdfPageLayout, note.id, note.pdfLastPage, onUpdateNote, flushPendingElements],
  );

  const togglePageLayout = () => {
    canvasRef.current?.finish();
    flushPendingElements();
    const nextLayout: PdfPageLayout = pdfPageLayout === 'spread' ? 'single' : 'spread';
    setPdfPageLayout(nextLayout);
    if (nextLayout === 'spread') {
      const snapped = snapPageForLayout(currentPage, pageCount, 'spread');
      if (snapped !== currentPage) {
        setCurrentPage(snapped);
        if (note.pdfLastPage !== snapped) onUpdateNote(note.id, { pdfLastPage: snapped });
      }
    }
    (document.activeElement as HTMLElement | null)?.blur?.();
    const canvasRoot = stageRef.current?.querySelector<HTMLElement>('.canvas-workspace, .infinite-canvas-root, [role="application"], [tabindex="-1"]');
    canvasRoot?.focus({ preventScroll: true });
  };

  // PageUp / PageDown & ArrowLeft / ArrowRight keyboard navigation
  const pageStep = pdfPageLayout === 'spread' ? 2 : 1;
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const pageStepRef = useRef(pageStep);
  pageStepRef.current = pageStep;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest('input, textarea, [contenteditable="true"]')) return;
      if (event.key === 'PageDown' || (event.key === 'ArrowRight' && !event.ctrlKey && !event.metaKey && !event.altKey)) {
        event.preventDefault();
        goToPage(currentPage + pageStep);
      } else if (event.key === 'PageUp' || (event.key === 'ArrowLeft' && !event.ctrlKey && !event.metaKey && !event.altKey)) {
        event.preventDefault();
        goToPage(currentPage - pageStep);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPage, pageStep, goToPage]);

  const handleReadingSwipePage = useCallback(
    (delta: -1 | 1) => {
      goToPage(currentPageRef.current + delta * pageStepRef.current);
    },
    [goToPage],
  );

  const toggleBookmark = () => {
    const next = isCurrentBookmarked
      ? bookmarks.filter(p => p !== currentPage)
      : [...bookmarks, currentPage].sort((a, b) => a - b);
    onUpdateNote(note.id, { pdfBookmarks: next });
  };

  const setFilter = (next: ReadingFilter) => {
    if (next === readingFilter) return;
    onUpdateNote(note.id, { pdfReadingFilter: next });
  };

  const stopPomodoroLinkedAudio = () => {
    if (autoLinkAudio && pomodoroStartedAudioRef.current) {
      pomodoroStartedAudioRef.current = false;
      focusAudio.stopAmbient();
    }
  };

  const switchTimerMode = (mode: 'pomodoro' | 'stopwatch') => {
    flushStudyMinutes(timerMode);
    stopPomodoroLinkedAudio();
    setTimerRunning(false);
    setTimerCompleted(false);
    setEditingDuration(false);
    setTimerMode(mode);
    setTimerSeconds(mode === 'pomodoro' ? pomodoroMinutes * 60 : 0);
  };

  const selectPomodoroPreset = (mins: number) => {
    flushStudyMinutes(timerMode);
    stopPomodoroLinkedAudio();
    setTimerRunning(false);
    setTimerCompleted(false);
    setEditingDuration(false);
    setTimerMode('pomodoro');
    setPomodoroMinutes(mins);
    setTimerSeconds(mins * 60);
  };

  const beginEditDuration = () => {
    if (timerMode !== 'pomodoro') return;
    if (timerRunning) {
      setTimerRunning(false);
      flushStudyMinutes(timerMode);
      stopPomodoroLinkedAudio();
    }
    setDurationDraft(String(pomodoroMinutes));
    setEditingDuration(true);
  };

  const commitDurationEdit = () => {
    setEditingDuration(false);
    const parsed = Number.parseInt(durationDraft, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(1, Math.min(180, parsed));
    setTimerCompleted(false);
    setPomodoroMinutes(clamped);
    setTimerSeconds(clamped * 60);
    accruedStudySecondsRef.current = 0;
  };

  const resetTimer = () => {
    flushStudyMinutes(timerMode);
    accruedStudySecondsRef.current = 0;
    stopPomodoroLinkedAudio();
    setTimerRunning(false);
    setTimerCompleted(false);
    setEditingDuration(false);
    setTimerSeconds(timerMode === 'pomodoro' ? pomodoroMinutes * 60 : 0);
  };

  const toggleTimerRunning = () => {
    if (timerRunning) {
      setTimerRunning(false);
      flushStudyMinutes(timerMode);
      stopPomodoroLinkedAudio();
      return;
    }
    setEditingDuration(false);
    if (timerCompleted) {
      setTimerCompleted(false);
      accruedStudySecondsRef.current = 0;
      setTimerSeconds(timerMode === 'pomodoro' ? pomodoroMinutes * 60 : 0);
    }
    setTimerRunning(true);
    if (autoLinkAudio && selectedAmbient !== 'none') {
      pomodoroStartedAudioRef.current = true;
      focusAudio.configure(ambientVolume, 0.2, 60, 'woodblock');
      void focusAudio.playAmbient(selectedAmbient);
    }
  };

  const handleSelectAmbient = (choice: AmbientChoice) => {
    setSelectedAmbient(choice);
    if (choice === 'none') {
      pomodoroStartedAudioRef.current = false;
      focusAudio.stopAmbient();
      return;
    }
    if ((timerRunning && autoLinkAudio) || audioState.ambientPlaying) {
      if (timerRunning && autoLinkAudio) pomodoroStartedAudioRef.current = true;
      focusAudio.configure(ambientVolume, 0.2, 60, 'woodblock');
      void focusAudio.playAmbient(choice);
    }
  };

  const handleManualPreviewToggle = () => {
    if (audioState.ambientPlaying) {
      pomodoroStartedAudioRef.current = false;
      focusAudio.stopAmbient();
      return;
    }
    if (selectedAmbient === 'none') return;
    focusAudio.configure(ambientVolume, 0.2, 60, 'woodblock');
    void focusAudio.playAmbient(selectedAmbient);
  };

  const handleClose = () => {
    canvasRef.current?.finish();
    flushPendingElements();
    onClose();
  };

  const handleUpdateElements = useCallback(
    (elements: CanvasElement[]) => {
      pendingElementsRef.current = { noteId: noteIdRef.current, elements };
      if (elementsSaveTimerRef.current) clearTimeout(elementsSaveTimerRef.current);
      elementsSaveTimerRef.current = setTimeout(() => {
        elementsSaveTimerRef.current = null;
        const pending = pendingElementsRef.current;
        if (!pending) return;
        pendingElementsRef.current = null;
        onUpdateNoteRef.current(pending.noteId, { canvasElements: pending.elements });
      }, 1200);
    },
    [],
  );

  const handleUpdateViewport = useCallback(
    (viewport: Viewport) => {
      onUpdateNote(note.id, { canvasViewport: viewport });
    },
    [note.id, onUpdateNote],
  );

  const handleUpdatePaper = useCallback(
    (paper: NonNullable<Note['canvasPaper']>) => {
      onUpdateNote(note.id, { canvasPaper: paper });
    },
    [note.id, onUpdateNote],
  );

  const handleUpdateCanvasColors = useCallback(
    (backgroundColor: string | null, ruleColor: string | null) => {
      onUpdateNote(note.id, {
        canvasBackgroundColor: backgroundColor || undefined,
        canvasRuleColor: ruleColor || undefined,
      });
    },
    [note.id, onUpdateNote],
  );

  const noteIdRef = useRef(note.id);
  noteIdRef.current = note.id;
  const pdfLastPageRef = useRef(note.pdfLastPage);
  pdfLastPageRef.current = note.pdfLastPage;
  const pageCountRef = useRef(pageCount);
  pageCountRef.current = pageCount;
  const pdfPageLayoutRef = useRef(pdfPageLayout);
  pdfPageLayoutRef.current = pdfPageLayout;
  const onUpdateNoteRef = useRef(onUpdateNote);
  onUpdateNoteRef.current = onUpdateNote;

  const handleActivePdfPageChange = useCallback((page: number) => {
    const snapped = snapPageForLayout(page, pageCountRef.current, pdfPageLayoutRef.current);
    setCurrentPage(snapped);
    if (pdfLastPageRef.current !== snapped) {
      onUpdateNoteRef.current(noteIdRef.current, { pdfLastPage: snapped });
    }
  }, []);

  const handleUpdateLocalPdfs = useCallback(
    (pdfs: NonNullable<Note['localPdfs']>) => {
      onUpdateNote(note.id, { localPdfs: pdfs });
    },
    [note.id, onUpdateNote],
  );

  const noteRef = useRef(note);
  noteRef.current = note;

  useEffect(() => {
    if (!saveHandleRef) return;
    saveHandleRef.current = async (): Promise<PdfSaveOutcome> => {
      canvasRef.current?.finish();
      if (elementsSaveTimerRef.current) {
        clearTimeout(elementsSaveTimerRef.current);
        elementsSaveTimerRef.current = null;
      }
      const pending = pendingElementsRef.current;
      pendingElementsRef.current = null;
      const activeNote = noteRef.current;
      const latestElements = pending && pending.noteId === activeNote.id
        ? pending.elements
        : activeNote.canvasElements || [];

      if (pending) {
        onUpdateNoteRef.current(pending.noteId, { canvasElements: pending.elements });
      }

      const pdfMeta = activeNote.localPdfs?.[0];
      if (!pdfMeta) {
        return {
          wroteSource: false,
          annotationCount: 0,
          message: 'Çalışma alanı kaydedildi',
        };
      }

      const baseLocal = await readLocalPdf(pdfMeta.id, undefined, pdfMeta.sourcePath);
      if (!baseLocal || !baseLocal.bytes.byteLength) {
        throw new Error('PDF verisi bulunamadı; yalnızca çalışma alanı kaydedildi.');
      }

      const { exportAnnotatedPdfBytes } = await import('../Canvas/pdfExport');
      const exported = await exportAnnotatedPdfBytes({
        baseBytes: baseLocal.bytes,
        pdf: pdfMeta,
        elements: latestElements,
      });

      let targetPath = pdfMeta.sourcePath;
      let cancelledPrompt = false;
      if (!targetPath && isTauriDesktop()) {
        const picked = await promptPdfOverwritePath(pdfMeta.name || activeNote.title || 'belge.pdf');
        if (picked) {
          targetPath = picked;
        } else {
          cancelledPrompt = true;
        }
      }

      const written = await writeAnnotatedPdfBytes({
        id: pdfMeta.id,
        name: pdfMeta.name,
        sourcePath: targetPath,
        bytes: exported.bytes,
      });

      if (written.cancelledPrompt) {
        cancelledPrompt = true;
      }

      const resolvedPath = written.sourcePath ?? targetPath;
      const metaChanged =
        (resolvedPath && resolvedPath !== pdfMeta.sourcePath) ||
        written.exportedHash !== pdfMeta.exportedHash;
      if (metaChanged) {
        const nextPdfs = (activeNote.localPdfs || []).map((item, idx) =>
          idx === 0
            ? {
                ...item,
                ...(resolvedPath ? { sourcePath: resolvedPath } : {}),
                exportedHash: written.exportedHash,
              }
            : item,
        );
        onUpdateNoteRef.current(activeNote.id, { localPdfs: nextPdfs });
      }

      if (written.wroteSource) {
        return {
          wroteSource: true,
          sourcePath: resolvedPath,
          annotationCount: exported.annotationCount,
          message:
            exported.annotationCount > 0
              ? `PDF dosyasına kaydedildi (${exported.annotationCount} değişiklik)`
              : 'PDF dosyası güncellendi',
        };
      }

      if (cancelledPrompt) {
        return {
          wroteSource: false,
          annotationCount: exported.annotationCount,
          message: 'Çalışma alanına kaydedildi',
        };
      }

      return {
        wroteSource: false,
        annotationCount: exported.annotationCount,
        message: 'PDF ve çalışma alanı cihaza kaydedildi',
      };
    };
    return () => {
      saveHandleRef.current = null;
    };
  }, [saveHandleRef]);

  const handleAttachFallbackPdf = async (file?: File) => {
    if (!file || attaching) return;
    setAttaching(true);
    setAttachError('');
    try {
      const imported = await importPdfFileToStore(file);
      onUpdateNote(note.id, {
        title: note.title || imported.title,
        localPdfs: [imported.localPdf],
        pdfLastPage: 1,
      });
      setCurrentPage(1);
    } catch (error) {
      setAttachError(error instanceof Error ? error.message : 'PDF yüklenemedi.');
    } finally {
      setAttaching(false);
    }
  };

  const handlePickAttachFallbackPdf = () => {
    if (attaching) return;
    setAttachError('');
    void pickNativePdfFiles(false)
      .then(async nativeFiles => {
        if (nativeFiles === null) {
          attachInputRef.current?.click();
          return;
        }
        const picked = nativeFiles[0];
        if (!picked) return;
        setAttaching(true);
        try {
          const imported = await importPreparedPdfToStore(picked);
          onUpdateNote(note.id, {
            title: note.title || imported.title,
            localPdfs: [imported.localPdf],
            pdfLastPage: 1,
          });
          setCurrentPage(1);
        } finally {
          setAttaching(false);
        }
      })
      .catch(error => {
        setAttachError(error instanceof Error ? error.message : 'PDF yüklenemedi.');
      });
  };

  const sidebarPages = useMemo(
    () =>
      sidebarTab === 'bookmarks'
        ? bookmarks
        : Array.from({ length: pageCount }, (_, idx) => idx + 1),
    [sidebarTab, bookmarks, pageCount],
  );

  const displayTitle = note.title || primaryPdf?.name || 'PDF Çalışma Alanı';
  const isNextDisabled = pdfPageLayout === 'spread' ? currentPage + 1 >= pageCount : currentPage >= pageCount;
  const isZenHidden = isReadingMode && chromeHidden;

  const headerLeftContent = (
    <div className="pdf-study-header-left">
      <button
        type="button"
        className="pdf-study-btn"
        onClick={handleClose}
        aria-label={`${returnLabel} alanına dön`}
        title={`${returnLabel} alanına dön`}
      >
        <ArrowLeft aria-hidden="true" />
        <span className="pdf-btn-label-sm">{returnLabel}</span>
      </button>

      {!isZenHidden && (
        <button
          type="button"
          className="pdf-study-btn"
          aria-expanded={showSidebar}
          aria-label="Sayfa önizlemeleri ve yer imleri"
          title="Sayfalar ve yer imleri"
          onClick={() => setShowSidebar(open => !open)}
        >
          <PanelLeft aria-hidden="true" />
        </button>
      )}

      <strong className="pdf-study-title" title={displayTitle}>
        {displayTitle}
      </strong>
    </div>
  );

  const headerRightContent = isZenHidden ? (
    <div className="pdf-study-header-right">
      <button
        type="button"
        className="pdf-study-btn"
        onClick={() => setChromeHidden(false)}
        aria-label="Okuma araçlarını göster"
        title="Araçları göster"
      >
        <Eye aria-hidden="true" />
        <span className="pdf-btn-label-md">Araçları göster</span>
      </button>
    </div>
  ) : (
        <div className="pdf-study-header-right">
          {/* 1. Sayfa Kilidi (Viewport Lock) — Test Kitabı / Çalışma Modu */}
          {!isReadingMode && (
            <button
              type="button"
              className="pdf-study-btn"
              aria-pressed={viewportLocked}
              onClick={() => setViewportLocked(locked => !locked)}
              aria-label={viewportLocked ? 'Sayfa kilidini aç' : 'Sayfayı kilitle'}
              title={viewportLocked ? 'Sayfa kilidini aç (kaydırma ve yakınlaştırma kilitli)' : 'Sayfayı kilitle (çizim sırasında kaydırmayı engelle)'}
            >
              {viewportLocked ? <Lock aria-hidden="true" /> : <Unlock aria-hidden="true" />}
              <span className="pdf-btn-label-md">{viewportLocked ? 'Kilitli' : 'Kilitle'}</span>
            </button>
          )}

          {/* 2. Tek / İkili Sayfa Toggle */}
          {pageCount > 1 && (
            <button
              type="button"
              className="pdf-study-btn pdf-study-spread-btn"
              aria-pressed={pdfPageLayout === 'spread'}
              onClick={togglePageLayout}
              aria-label={pdfPageLayout === 'spread' ? 'Tek sayfa görünümüne geç' : 'İkili sayfa (yan yana) görünümüne geç'}
              title={pdfPageLayout === 'spread' ? 'İkili Sayfa — Tek sayfaya geçmek için tıkla' : 'Tek Sayfa — İkili yan yana görünüm için tıkla'}
            >
              {pdfPageLayout === 'spread' ? <PdfSpreadPagesIcon aria-hidden="true" /> : <PdfSinglePageIcon aria-hidden="true" />}
              <span className="pdf-btn-label-md">{pdfPageLayout === 'spread' ? 'İkili' : 'Tekli'}</span>
            </button>
          )}

          {/* 3. Görünüm Menüsü (Reading Filter + Genişliğe Sığdır + Yer İmi) */}
          <div ref={viewWrapRef} className="pdf-view-wrap">
            <button
              type="button"
              className="pdf-study-btn"
              aria-expanded={viewMenuOpen}
              aria-label="Görünüm menüsü"
              title="Görünüm, göz koruma filtresi ve yer imi"
              onClick={() => {
                setTimerOpen(false);
                setViewMenuOpen(open => !open);
              }}
            >
              <Eye aria-hidden="true" />
              <span className="pdf-btn-label-md">Görünüm</span>
            </button>

            {viewMenuOpen && (
              <div className="pdf-view-popover" role="dialog" aria-label="Görünüm ayarları">
                <div className="pdf-focus-section-head">
                  <span className="pdf-focus-section-title">Okuma Filtresi</span>
                  <button
                    type="button"
                    className="pdf-study-btn"
                    style={{ height: 24, minHeight: 24, minWidth: 24, padding: 0 }}
                    onClick={() => setViewMenuOpen(false)}
                    aria-label="Görünüm menüsünü kapat"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="pdf-filter-cards" role="group" aria-label="Göz koruma okuma filtresi">
                  {FILTER_CARDS.map(card => (
                    <button
                      key={card.id}
                      type="button"
                      className="pdf-filter-card"
                      aria-pressed={readingFilter === card.id}
                      title={card.title}
                      onClick={() => setFilter(card.id)}
                    >
                      <span
                        className="pdf-filter-swatch"
                        style={{ backgroundColor: card.swatch }}
                        aria-hidden="true"
                      />
                      <span>{card.label}</span>
                    </button>
                  ))}
                </div>

                <div className="pdf-focus-divider" role="separator" />

                <div className="pdf-focus-section-head">
                  <span className="pdf-focus-section-title">PDF Modu</span>
                </div>
                <div className="pdf-mode-segment" role="group" aria-label="PDF çalışma modu">
                  <button
                    type="button"
                    aria-pressed={pdfMode === 'reading'}
                    onClick={() => setPdfMode('reading')}
                  >
                    <BookOpen aria-hidden="true" />
                    <span>Kitap</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={pdfMode === 'study'}
                    onClick={() => setPdfMode('study')}
                  >
                    <PenTool aria-hidden="true" />
                    <span>Test Kitabı</span>
                  </button>
                </div>

                <div className="pdf-focus-divider" role="separator" />

                <div className="pdf-focus-section-head">
                  <span className="pdf-focus-section-title">Görüntü Kalitesi</span>
                </div>
                <div className="pdf-quality-segment" role="group" aria-label="PDF görüntü kalitesi">
                  {PDF_QUALITY_OPTIONS.map(option => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={pdfQuality === option.id}
                      title={option.shortDesc}
                      onClick={() => handleSelectPdfQuality(option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="pdf-quality-hint">
                  {pdfQuality === 'raw'
                    ? isLargePdf
                      ? `Aktif sayfa ve zoom bölgesi 1:1 ham; çizimde bekler. Büyük kitap kuralı etkin (${pageCount} sayfa).`
                      : 'Aktif sayfa ve zoom bölgesi 1:1 ham; çizim sırasında dengeli modda bekler.'
                    : pdfQuality === 'high'
                      ? 'Net tam sayfa görünümü; yakınlaştırma bölgesi (tile) kapalıdır.'
                      : 'En düşük RAM/CPU tüketimi; hızlı sayfa geçişi için önerilir.'}
                </p>

                <div className="pdf-focus-divider" role="separator" />

                <button
                  type="button"
                  className="pdf-view-action-btn"
                  onClick={() => {
                    canvasRef.current?.fitPdfWidth?.();
                    setViewMenuOpen(false);
                  }}
                >
                  <Maximize2 aria-hidden="true" />
                  <span>Genişliğe Sığdır</span>
                </button>

                <button
                  type="button"
                  className={`pdf-view-action-btn${isCurrentBookmarked ? ' is-bookmarked' : ''}`}
                  aria-pressed={isCurrentBookmarked}
                  onClick={toggleBookmark}
                >
                  <Bookmark className={isCurrentBookmarked ? 'fill-current' : ''} aria-hidden="true" />
                  <span>{isCurrentBookmarked ? 'Sayfadaki Yer İmini Kaldır' : 'Sayfaya Yer İmi Ekle'}</span>
                </button>
                {pageCount > 1 && (
                  <button
                    type="button"
                    className={`pdf-view-action-btn${pdfPageLayout === 'spread' ? ' is-layout-active' : ''}`}
                    aria-pressed={pdfPageLayout === 'spread'}
                    onClick={() => {
                      togglePageLayout();
                      setViewMenuOpen(false);
                    }}
                  >
                    {pdfPageLayout === 'spread' ? <PdfSpreadPagesIcon aria-hidden="true" /> : <PdfSinglePageIcon aria-hidden="true" />}
                    <span>{pdfPageLayout === 'spread' ? 'Tek Sayfa Görünümüne Geç' : 'İkili Sayfa Görünümüne Geç'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 4. Reading Mode Zen Toggle */}
          {isReadingMode && (
            <button
              type="button"
              className="pdf-study-btn"
              onClick={() => {
                setViewMenuOpen(false);
                setChromeHidden(true);
              }}
              aria-label="Tam ekran okuma (çubukları gizle)"
              title="Çubukları gizle"
            >
              <EyeOff aria-hidden="true" />
              <span className="pdf-btn-label-md">Gizle</span>
            </button>
          )}

          {/* 5. Odak (Pomodoro & Ortam Sesi Studio) — Test Kitabı / Çalışma Modu */}
          {!isReadingMode && <div ref={timerWrapRef} className="pdf-timer-wrap">
            <button
              type="button"
              className={`pdf-study-btn tabular-nums${timerRunning || audioState.ambientPlaying ? ' is-timer-running' : ''}${timerCompleted ? ' is-timer-done' : ''}`}
              aria-expanded={timerOpen}
              aria-label="Odak sayacı ve ortam sesi stüdyosu"
              title="Odak & Ortam Sesi (Pomodoro / Kronometre)"
              onClick={() => {
                setViewMenuOpen(false);
                setTimerOpen(open => !open);
              }}
            >
              <Timer aria-hidden="true" />
              <span className={timerRunning || timerCompleted ? 'pdf-timer-readout is-active' : 'pdf-timer-readout'}>
                {timerCompleted ? 'Bitti!' : formatClock(timerSeconds)}
              </span>
              {audioState.ambientPlaying && (
                <AudioLines className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-label="Ortam sesi çalıyor" />
              )}
            </button>

            {timerOpen && (
              <div
                className="pdf-timer-popover"
                role="dialog"
                aria-label="Odak ve ortam sesi stüdyosu"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-strong)',
                  borderTop: '2px solid var(--accent-primary)',
                  borderRadius: 'var(--radius-lg)',
                  boxShadow: 'var(--shadow-elevated)',
                }}
              >
                <div className="pdf-timer-header">
                  <div className="pdf-timer-header-title">
                    <Timer className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>Odak &amp; Ortam Sesi</span>
                  </div>
                  <button
                    type="button"
                    className="pdf-timer-close-btn"
                    style={{ borderRadius: 'var(--radius-md)' }}
                    onClick={() => setTimerOpen(false)}
                    aria-label="Odak panelini kapat"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div
                  className="pdf-timer-modes"
                  role="tablist"
                  aria-label="Sayaç modu"
                  style={{ borderRadius: 'var(--radius-md)' }}
                >
                  <button
                    type="button"
                    role="tab"
                    style={{ borderRadius: 'var(--radius-md)' }}
                    aria-selected={timerMode === 'pomodoro'}
                    aria-pressed={timerMode === 'pomodoro'}
                    onClick={() => switchTimerMode('pomodoro')}
                  >
                    Pomodoro
                  </button>
                  <button
                    type="button"
                    role="tab"
                    style={{ borderRadius: 'var(--radius-md)' }}
                    aria-selected={timerMode === 'stopwatch'}
                    aria-pressed={timerMode === 'stopwatch'}
                    onClick={() => switchTimerMode('stopwatch')}
                  >
                    Kronometre
                  </button>
                </div>

                <div
                  className={`pdf-timer-display-card${timerRunning ? ' is-running' : ''}${timerCompleted ? ' is-completed' : ''}`}
                  style={{
                    background: timerCompleted ? 'var(--good-soft)' : 'var(--bg-elevated)',
                    borderRadius: 'var(--radius-lg)',
                  }}
                >
                  <span className="pdf-timer-status-label">
                    {timerCompleted
                      ? 'Süre tamamlandı'
                      : timerRunning
                        ? timerMode === 'pomodoro'
                          ? 'Odaklanılıyor'
                          : 'Sayaç çalışıyor'
                        : timerMode === 'pomodoro'
                          ? 'Odak süresi'
                          : 'Kronometre'}
                  </span>

                  {editingDuration && timerMode === 'pomodoro' ? (
                    <form
                      className="pdf-timer-edit-form"
                      onSubmit={event => {
                        event.preventDefault();
                        commitDurationEdit();
                      }}
                    >
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={180}
                        autoFocus
                        value={durationDraft}
                        aria-label="Pomodoro süresi (dakika)"
                        onChange={event => setDurationDraft(event.target.value)}
                        onBlur={commitDurationEdit}
                        onKeyDown={event => {
                          if (event.key === 'Escape') {
                            event.stopPropagation();
                            setEditingDuration(false);
                          }
                        }}
                      />
                      <span>dk</span>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className={`pdf-timer-readout tabular-nums${timerMode === 'pomodoro' ? ' is-editable' : ''}`}
                      aria-live="off"
                      title={timerMode === 'pomodoro' ? 'Süreyi düzenlemek için tıkla' : undefined}
                      aria-label={timerMode === 'pomodoro' ? `${formatClock(timerSeconds)} — Süreyi düzenlemek için tıkla` : formatClock(timerSeconds)}
                      onClick={beginEditDuration}
                    >
                      {formatClock(timerSeconds)}
                    </button>
                  )}

                  {timerMode === 'pomodoro' && (
                    <div className="pdf-timer-progress" aria-hidden="true">
                      <span
                        className="pdf-timer-progress-fill"
                        style={{
                          width: `${Math.max(
                            0,
                            Math.min(
                              100,
                              pomodoroMinutes > 0
                                ? ((pomodoroMinutes * 60 - timerSeconds) / (pomodoroMinutes * 60)) * 100
                                : 0,
                            ),
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                </div>

                {timerMode === 'pomodoro' && (
                  <div className="pdf-timer-presets" role="group" aria-label="Pomodoro süresi">
                    {POMODORO_PRESETS.map(preset => (
                      <button
                        key={preset.minutes}
                        type="button"
                        style={{ borderRadius: 'var(--radius-md)' }}
                        aria-pressed={pomodoroMinutes === preset.minutes}
                        aria-label={`${preset.minutes} dakika Pomodoro (${preset.label})`}
                        onClick={() => selectPomodoroPreset(preset.minutes)}
                      >
                        <strong className="tabular-nums">{preset.label}</strong>
                        <span>{preset.hint}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="pdf-timer-controls">
                  <button
                    type="button"
                    className="is-primary"
                    style={{ borderRadius: 'var(--radius-md)' }}
                    onClick={toggleTimerRunning}
                  >
                    {timerRunning ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
                    <span>{timerRunning ? 'Duraklat' : timerCompleted ? 'Tekrar Başlat' : 'Başlat'}</span>
                  </button>
                  <button
                    type="button"
                    className="is-reset"
                    style={{ borderRadius: 'var(--radius-md)' }}
                    onClick={resetTimer}
                    aria-label="Sayacı sıfırla"
                    title="Sıfırla"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sıfırla</span>
                  </button>
                </div>

                <label className="pdf-timer-save-optin">
                  <input
                    type="checkbox"
                    checked={studyStats.recordStudyTime}
                    onChange={event => setRecordStudyTime(event.target.checked)}
                  />
                  <span>
                    <strong>Süreyi kaydet</strong>
                    <small>Çalışma süren profil istatistiklerine eklenir.</small>
                  </span>
                </label>

                <div className="pdf-focus-divider" role="separator" />

                <div className="pdf-focus-section-head">
                  <span className="pdf-focus-section-title">Ortam Sesi</span>
                  <button
                    type="button"
                    className="pdf-focus-preview-btn"
                    aria-pressed={audioState.ambientPlaying}
                    disabled={selectedAmbient === 'none' && !audioState.ambientPlaying}
                    onClick={handleManualPreviewToggle}
                    title={audioState.ambientPlaying ? 'Ortam sesini durdur' : 'Seçili ortam sesini dinle'}
                  >
                    {audioState.loading ? (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : audioState.ambientPlaying ? (
                      <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                    )}
                    <span>{audioState.ambientPlaying ? 'Durdur' : 'Dinle'}</span>
                  </button>
                </div>

                <div className="pdf-ambient-grid" role="group" aria-label="Ortam sesi seçimi">
                  <button
                    type="button"
                    className="pdf-ambient-track-btn is-full"
                    aria-pressed={selectedAmbient === 'none'}
                    onClick={() => handleSelectAmbient('none')}
                  >
                    <VolumeX aria-hidden="true" />
                    <span>Sessiz</span>
                  </button>
                  {AMBIENT_TRACKS.map(track => {
                    const meta = AMBIENT_TRACK_META[track.id];
                    const TrackIcon = meta.Icon;
                    const active = selectedAmbient === track.id;
                    return (
                      <button
                        key={track.id}
                        type="button"
                        className="pdf-ambient-track-btn"
                        aria-pressed={active}
                        title={track.description}
                        onClick={() => handleSelectAmbient(track.id)}
                      >
                        <TrackIcon aria-hidden="true" />
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>

                <label className="pdf-ambient-volume">
                  <span className="pdf-ambient-volume-row">
                    <span className="inline-flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ses düzeyi</span>
                    </span>
                    <output className="tabular-nums">{Math.round(ambientVolume * 100)}%</output>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(ambientVolume * 100)}
                    onChange={event => setAmbientVolume(Number(event.target.value) / 100)}
                    aria-label="Ortam sesi düzeyi"
                  />
                </label>

                <label className="pdf-ambient-autolink">
                  <span>Pomodoro ile sesi otomatik başlat/durdur</span>
                  <input
                    type="checkbox"
                    checked={autoLinkAudio}
                    onChange={event => setAutoLinkAudio(event.target.checked)}
                  />
                </label>

                {audioState.error && (
                  <div className="pdf-ambient-error" role="status">
                    {audioState.error}
                  </div>
                )}
              </div>
            )}
          </div>}
        </div>
  );

  const hasExternalTopbar = Boolean(topbarLeftSlot && topbarRightSlot);

  return (
    <section
      className={`pdf-study-workspace${isReadingMode ? ' is-reading-mode' : ' is-study-mode'}${isZenHidden ? ' is-zen-hidden' : ''}`}
      aria-label={`${displayTitle} PDF ${isReadingMode ? 'okuma alanı' : 'çalışma alanı'}`}
    >
      {hasExternalTopbar ? (
        <>
          {createPortal(headerLeftContent, topbarLeftSlot!)}
          {createPortal(headerRightContent, topbarRightSlot!)}
        </>
      ) : (
        <header className="pdf-study-header">
          {headerLeftContent}
          <div className="pdf-study-header-center" />
          {headerRightContent}
        </header>
      )}

      {/* Main Body: Optional Thumbnail Sidebar + Dedicated PDF Canvas */}
      <div className="pdf-study-body">
        {showSidebar && !isZenHidden && primaryPdf && (
          <aside className="pdf-study-sidebar" aria-label="PDF sayfa listesi ve yer imleri">
            <div className="pdf-sidebar-header">
              <div className="pdf-sidebar-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === 'pages'}
                  onClick={() => setSidebarTab('pages')}
                >
                  Sayfalar ({pageCount})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === 'bookmarks'}
                  onClick={() => setSidebarTab('bookmarks')}
                >
                  Yer İmi ({bookmarks.length})
                </button>
              </div>
              <button
                type="button"
                className="pdf-study-btn"
                onClick={() => setShowSidebar(false)}
                aria-label="Kenar çubuğunu kapat"
              >
                <X aria-hidden="true" />
              </button>
            </div>

            <div
              ref={sidebarListRef}
              className="pdf-sidebar-list"
              onScroll={event => setSidebarScrollTop(event.currentTarget.scrollTop)}
            >
              {sidebarPages.length > 0 ? (() => {
                const ROW_ESTIMATE = 282;
                const OVERSCAN = 6;
                const startIdx = Math.max(0, Math.floor(sidebarScrollTop / ROW_ESTIMATE) - OVERSCAN);
                const visibleCount = Math.ceil(sidebarViewportHeight / ROW_ESTIMATE) + OVERSCAN * 2;
                const endIdx = Math.min(sidebarPages.length, startIdx + visibleCount);
                const topSpacer = startIdx * ROW_ESTIMATE;
                const bottomSpacer = Math.max(0, (sidebarPages.length - endIdx) * ROW_ESTIMATE);
                return (
                  <>
                    {topSpacer > 0 && <div style={{ height: topSpacer, flexShrink: 0 }} aria-hidden="true" />}
                    {sidebarPages.slice(startIdx, endIdx).map(pageNum => (
                      <PdfThumbnailRow
                        key={pageNum}
                        pdfMeta={primaryPdf}
                        pageNumber={pageNum}
                        active={pageNum === currentPage || (isSpreadActive && pageNum === currentPage + 1)}
                        bookmarked={bookmarks.includes(pageNum)}
                        annotationCount={annotationsByPage.get(pageNum) || 0}
                        onSelect={targetPage => {
                          goToPage(targetPage);
                          if (window.innerWidth < 768) setShowSidebar(false);
                        }}
                      />
                    ))}
                    {bottomSpacer > 0 && <div style={{ height: bottomSpacer, flexShrink: 0 }} aria-hidden="true" />}
                  </>
                );
              })() : (
                <div className="pdf-sidebar-empty">
                  Henüz yer imi eklenmedi. Üst çubuktaki yer imi simgesiyle önemli sayfaları işaretleyebilirsiniz.
                </div>
              )}
            </div>
          </aside>
        )}

        <div ref={stageRef} className="pdf-study-stage">
          {primaryPdf ? (
            <InfiniteCanvas
              note={note}
              controllerRef={canvasRef}
              pdfStudyMode={true}
              pdfMode={pdfMode}
              pdfPageLayout={pdfPageLayout}
              viewportLocked={viewportLocked}
              controlledPdfPage={currentPage}
              onActivePdfPageChange={handleActivePdfPageChange}
              onReadingSwipePage={handleReadingSwipePage}
              pdfReadingFilter={readingFilter}
              onUpdateElements={handleUpdateElements}
              onUpdateViewport={handleUpdateViewport}
              onUpdatePaper={handleUpdatePaper}
              onUpdateCanvasColors={handleUpdateCanvasColors}
              onUpdateLocalPdfs={handleUpdateLocalPdfs}
            />
          ) : (
            <div className="pdf-missing-stage">
              <input
                ref={attachInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                aria-label="PDF dosyası bağla"
                onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void handleAttachFallbackPdf(file);
                  event.currentTarget.value = '';
                }}
              />
              <h2>PDF dosyası henüz eklenmemiş</h2>
              <p>Çalışmaya başlamak için bu çalışma alanına bir PDF belgesi yükleyin.</p>
              {attachError && <p className="text-[var(--bad-strong)]">{attachError}</p>}
              <button
                type="button"
                className="pdf-upload-primary"
                disabled={attaching}
                onClick={handlePickAttachFallbackPdf}
              >
                {attaching ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <FileUp className="w-4 h-4" aria-hidden="true" />}
                <span>{attaching ? 'Yükleniyor…' : 'PDF Seç'}</span>
              </button>
            </div>
          )}

          {primaryPdf && (
            <div
              className={`pdf-floating-pager${isZenHidden ? ' is-zen' : ''}`}
              role="group"
              aria-label="Sayfa gezinme"
            >
              <button
                type="button"
                className="pdf-page-step-btn"
                disabled={currentPage <= 1}
                onClick={() => goToPage(currentPage - pageStep)}
                aria-label={pdfPageLayout === 'spread' ? 'Önceki ikili sayfa' : 'Önceki sayfa'}
                title="Önceki sayfa (← / PageUp)"
              >
                <ChevronLeft aria-hidden="true" />
              </button>

              {editingPageNum ? (
                <form
                  className="pdf-page-inline-form"
                  onSubmit={event => {
                    event.preventDefault();
                    if (jumpInput.trim()) {
                      goToPage(Number(jumpInput));
                    }
                    setJumpInput('');
                    setEditingPageNum(false);
                  }}
                >
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={pageCount}
                    className="pdf-page-inline-input tabular-nums"
                    value={jumpInput}
                    placeholder={String(currentPage)}
                    onChange={event => setJumpInput(event.target.value)}
                    onBlur={() => { setJumpInput(''); setEditingPageNum(false); }}
                    onKeyDown={event => {
                      if (event.key === 'Escape') {
                        setJumpInput('');
                        setEditingPageNum(false);
                      }
                    }}
                    aria-label="Sayfa numarası"
                    autoFocus
                  />
                  <span className="pdf-page-inline-total tabular-nums">/ {pageCount}</span>
                </form>
              ) : (
                <button
                  type="button"
                  className="pdf-page-count-btn tabular-nums"
                  onClick={() => {
                    setJumpInput(String(currentPage));
                    setEditingPageNum(true);
                  }}
                  aria-label={`Sayfa ${isSpreadActive ? `${currentPage}–${currentPage + 1}` : currentPage} / ${pageCount} — sayfa numarası yazmak için tıkla`}
                  title="Sayfa numarası yazıp Enter ile atla"
                >
                  {isSpreadActive ? `${currentPage}–${currentPage + 1}` : currentPage} / {pageCount}
                </button>
              )}

              <button
                type="button"
                className="pdf-page-step-btn"
                disabled={isNextDisabled}
                onClick={() => goToPage(currentPage + pageStep)}
                aria-label={pdfPageLayout === 'spread' ? 'Sonraki ikili sayfa' : 'Sonraki sayfa'}
                title="Sonraki sayfa (→ / PageDown)"
              >
                <ChevronRight aria-hidden="true" />
              </button>

              <span className="pdf-pager-divider" aria-hidden="true" />

              <button
                type="button"
                className={`pdf-page-step-btn pdf-page-bm-btn${isCurrentBookmarked ? ' is-bookmarked' : ''}`}
                aria-pressed={isCurrentBookmarked}
                onClick={toggleBookmark}
                aria-label={isCurrentBookmarked ? 'Yer imini kaldır' : 'Yer imi ekle'}
                title={isCurrentBookmarked ? 'Yer imini kaldır' : 'Yer imi ekle'}
              >
                <Bookmark className={isCurrentBookmarked ? 'fill-current' : ''} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
