import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { NotebookToolbarNav } from '../Canvas/CanvasToolbar';
import type { CanvasElement, Note } from '../../types/note';
import { moveElement, type Viewport } from '../Canvas/canvasScene';
import { InfiniteCanvas, type CanvasHandle } from '../Canvas/InfiniteCanvas';
import { pageRegions, localElements, equalElement, PAGE_HEIGHT, PAGE_WIDTH, PAGE_GUTTER, PAGE_OFFSET, type PagePatch } from './notebookModel';
import { PageThumbnail } from './PageThumbnail';
import { renderPageCanvas } from './pagePreview';
import { PageTurn, type PageTurnState } from './PageTurn';
import { pageTurnTexture, pageTurnSize, PAGE_TURN_DURATION, VERTICAL_PAGE_TURN_DURATION, type PageTurnTexture } from './pageTurnTexture';
import { BINDING_Y, bindingStripMask, punchPageCanvas } from './spiralGeometry';
import { NotebookFontPopover } from './NotebookFontPopover';
import { mergeOverflowHtml } from './notebookRichText';
import { ensureAllCustomFontsLoaded, ensureCustomFontLoaded } from '../../utils/customFonts';
import { ensureFont } from '../../utils/fonts';
import { soundEngine } from '../../utils/soundEngine';

interface Props {
  notebook: Note; records: Note[]; onClose: () => void;
  onUpdateNotebook: (id: string, changes: Partial<Note>) => void;
  onUpdatePages: (id: string, patches: PagePatch[]) => void;
  onAppendElements: (id: string, pageNumber: number, elements: CanvasElement[]) => void;
  returnLabel?: string;
  hideBackButton?: boolean;
  statusSlot?: ReactNode;
  themeLabel?: string;
}
function readLastPage(id: string) { try { const n = Number(localStorage.getItem(`ivory-notebook-page:${id}`)); return Number.isSafeInteger(n) && n > 0 ? n : 1; } catch { return 1; } }
const compactNotebookQuery = '(max-width: 1023px), (pointer: coarse) and (max-width: 1366px)';
const mobileNotebookQuery = '(max-width: 767px)';
const PAPER_LAYOUTS: Array<{ id: NonNullable<Note['notebookPaper']>; label: string }> = [
  { id: 'ruled', label: 'Çizgili' },
  { id: 'grid', label: 'Kareli' },
  { id: 'dots', label: 'Noktalı' },
  { id: 'blank', label: 'Boş' },
];
const PAPER_COLOR_PRESETS = [
  { color: '#FFFEFA', label: 'Fildişi' },
  { color: '#FFFFFF', label: 'Beyaz' },
  { color: '#F4EFE4', label: 'Krem' },
  { color: '#1E2022', label: 'Koyu' },
  { color: '#141A16', label: 'Matrix' },
];
const RULE_COLOR_PRESETS = [
  { color: '#D6D9E0', label: 'Açık Gri' },
  { color: '#B5C4D8', label: 'Mavi' },
  { color: '#D2C2AD', label: 'Sepya' },
  { color: '#3A3A3A', label: 'Koyu Gri' },
  { color: '#2D5237', label: 'Matrix' },
];
interface RiffleState {
  fromPage: number;
  toPage: number;
  direction: 'next' | 'previous';
  axis: 'horizontal' | 'vertical';
  leafCount: number;
  staggerMs: number;
  leafDurMs: number;
  totalMs: number;
  x: number;
  y: number;
  pageWidth: number;
  spreadWidth: number;
  spreadHeight: number;
  gutter: number;
  paperColor: string;
  ruleColor: string;
  paperLayout: NonNullable<Note['notebookPaper']>;
}

function NotebookRiffleStage({ riffle, onCancel }: { riffle: RiffleState; onCancel: () => void }) {
  const tickerNumRef = useRef<HTMLSpanElement | null>(null);
  const progressBarRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const startAt = performance.now();
    let rafId = 0;
    const { fromPage, toPage, totalMs } = riffle;

    const tick = (now: number) => {
      const elapsed = Math.max(0, now - startAt);
      const t = totalMs > 0 ? Math.min(1, elapsed / totalMs) : 1;
      const eased = 1 - Math.pow(1 - t, 2.2);
      const displayPage = Math.round(fromPage + (toPage - fromPage) * eased);
      if (tickerNumRef.current) tickerNumRef.current.textContent = String(displayPage);
      if (progressBarRef.current) progressBarRef.current.style.transform = `scaleX(${t.toFixed(4)})`;
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [riffle]);

  const leaves = useMemo(() => Array.from({ length: riffle.leafCount }, (_, i) => i), [riffle.leafCount]);
  const holeMask = useMemo(
    () => (riffle.axis === 'vertical' ? bindingStripMask(false, true) : undefined),
    [riffle.axis],
  );
  const hingeY = (BINDING_Y / PAGE_HEIGHT) * riffle.spreadHeight;

  return (
    <div
      className={`notebook-riffle-stage is-${riffle.axis} is-${riffle.direction}`}
      data-paper-layout={riffle.paperLayout}
      aria-label={`Sayfa ${riffle.fromPage} → ${riffle.toPage} hızlı geçiş — iptal için dokun`}
      onPointerDown={event => {
        event.stopPropagation();
        onCancel();
      }}
      style={{
        left: riffle.x,
        top: riffle.y,
        width: riffle.spreadWidth,
        height: riffle.spreadHeight,
        '--riffle-paper': riffle.paperColor,
        '--riffle-rule': riffle.ruleColor,
        '--riffle-page-w': `${riffle.pageWidth}px`,
        '--riffle-gutter': `${riffle.gutter}px`,
        '--riffle-gutter-half': `${riffle.gutter / 2}px`,
        '--riffle-hinge-y': `${hingeY}px`,
        '--riffle-leaf-dur': `${riffle.leafDurMs}ms`,
        ...(holeMask ? { '--riffle-hole-mask': holeMask } : {}),
      } as CSSProperties}
    >
      {riffle.axis === 'horizontal' && <span className="notebook-riffle-spine" aria-hidden="true" />}
      {leaves.map(index => (
        <div
          key={index}
          className="notebook-riffle-leaf"
          aria-hidden="true"
          style={{
            animationDelay: `${index * riffle.staggerMs}ms`,
            zIndex: riffle.leafCount - index,
          }}
        />
      ))}
      <div className="notebook-riffle-ticker tabular-nums" aria-live="polite">
        <span className="notebook-riffle-ticker-current" ref={tickerNumRef}>{riffle.fromPage}</span>
        <span className="notebook-riffle-ticker-route">{riffle.fromPage} → {riffle.toPage}</span>
        <span className="notebook-riffle-progress-track" aria-hidden="true">
          <span className="notebook-riffle-progress-fill" ref={progressBarRef} />
        </span>
      </div>
    </div>
  );
}

export function NotebookReader({ notebook, records, onClose, onUpdateNotebook, onUpdatePages, onAppendElements, hideBackButton = false }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<CanvasHandle | null>(null);
  const [currentPage, setCurrentPage] = useState(() => readLastPage(notebook.id));
  const [compactLayout, setCompactLayout] = useState(() => window.matchMedia(compactNotebookQuery).matches);
  const [mobileViewport, setMobileViewport] = useState(() => window.matchMedia(mobileNotebookQuery).matches);
  const [mobileLayout, setMobileLayout] = useState<NonNullable<Note['notebookPageLayout']> | null>(null);
  const singlePage = mobileViewport
    ? (mobileLayout ?? 'single') === 'single'
    : notebook.notebookPageLayout ? notebook.notebookPageLayout === 'single' : compactLayout;
  const [showPages, setShowPages] = useState(false);
  const [showPaper, setShowPaper] = useState(false);
  const [showFont, setShowFont] = useState(false);
  const [showCustomPaperColor, setShowCustomPaperColor] = useState(false);
  const [showCustomRuleColor, setShowCustomRuleColor] = useState(false);
  const [customPaperDraft, setCustomPaperDraft] = useState('');
  const [customRuleDraft, setCustomRuleDraft] = useState('');
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const [fontVersion, setFontVersion] = useState(0);
  const [pendingFocusPage, setPendingFocusPage] = useState<{ pageNumber: number; edge: 'start' | 'end'; token: number } | null>(null);
  const fontButtonRef = useRef<HTMLButtonElement | null>(null);
  const latestPageTextsRef = useRef(new Map<number, { content?: string; richContent?: string }>());
  const [localElementsMap, setLocalElementsMap] = useState<Map<number, CanvasElement[]>>(() => new Map());
  const pendingPatchesRef = useRef<Map<number, CanvasElement[]>>(new Map());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onUpdatePagesRef = useRef(onUpdatePages);
  onUpdatePagesRef.current = onUpdatePages;
  const notebookIdRef = useRef(notebook.id);
  notebookIdRef.current = notebook.id;
  const flushPendingPages = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (pendingPatchesRef.current.size === 0) return;
    const patches: PagePatch[] = Array.from(pendingPatchesRef.current.entries()).map(([pageNumber, canvasElements]) => ({ pageNumber, canvasElements }));
    pendingPatchesRef.current.clear();
    onUpdatePagesRef.current(notebookIdRef.current, patches);
  }, []);
  const scheduleFlushPendingPages = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      flushPendingPages();
    }, 600);
  }, [flushPendingPages]);
  const [viewport, setViewport] = useState<Viewport>({ zoom: 0, panX: 0, panY: 0 });
  const viewportRef = useRef<Viewport>(viewport);
  viewportRef.current = viewport;
  const [pageTurnDebug, setPageTurnDebug] = useState(false);
  // Notebook toggle controls preference; OS reduced-motion overrides playback cleanly.
  const pageTurnAnimation = notebook.notebookPageTurnAnimation ?? true;
  const effectivePageTurnAnimation = pageTurnAnimation && !reducedMotion;
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const [turn, setTurn] = useState<PageTurnState | null>(null);
  const [riffle, setRiffle] = useState<RiffleState | null>(null);
  const [preparing, setPreparing] = useState(false);
  const turnAbort = useRef<AbortController | null>(null);
  const pendingPage = useRef<number | null>(null);
  const queuedTarget = useRef<number | null>(null);
  const stageSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const compactLayoutRef = useRef(compactLayout);
  compactLayoutRef.current = compactLayout;
  const textures = useRef(new Set<PageTurnTexture>());
  const releaseImages = useRef<(() => void) | null>(null);
  const turnGeneration = useRef(0);
  const riffleSwitchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const locked = useRef(false), timer = useRef<ReturnType<typeof setTimeout> | null>(null), alive = useRef(true);
  const [thumbnailCache] = useState(() => new Map());
  const pages = useMemo(() => new Map(records.filter(r => r.kind === 'notebook-page' && r.notebookId === notebook.id && !r.isTrashed).map(p => [p.notebookPageNumber!, p])), [records, notebook.id]);
  const prevPagesRef = useRef(pages);
  useEffect(() => {
    const prevPages = prevPagesRef.current;
    prevPagesRef.current = pages;
    setLocalElementsMap(prev => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Map(prev);
      for (const [pageNumber, localEls] of prev) {
        if (pendingPatchesRef.current.has(pageNumber)) continue;
        const currEls = pages.get(pageNumber)?.canvasElements;
        const prevEls = prevPages.get(pageNumber)?.canvasElements;
        if (currEls === localEls || currEls !== prevEls) {
          next.delete(pageNumber);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [pages]);
  useEffect(() => {
    const handleBeforeSyncPull = () => flushPendingPages();
    window.addEventListener('ivory:before-sync-pull', handleBeforeSyncPull);
    return () => {
      window.removeEventListener('ivory:before-sync-pull', handleBeforeSyncPull);
      flushPendingPages();
    };
  }, [flushPendingPages]);
  useEffect(() => {
    for (const [pageNumber, record] of pages) {
      latestPageTextsRef.current.set(pageNumber, { content: record.content, richContent: record.notebookRichContent });
    }
  }, [pages]);
  useEffect(() => {
    ensureFont(notebook.font);
    void ensureCustomFontLoaded(notebook.notebookCustomFontId).then(() => setFontVersion(v => v + 1));
    void ensureAllCustomFontsLoaded().then(() => setFontVersion(v => v + 1));
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => setFontVersion(v => v + 1));
    }
  }, [notebook.font, notebook.notebookCustomFontId]);
  useEffect(() => {
    const onCustomFontsChanged = () => setFontVersion(v => v + 1);
    window.addEventListener('ivory:custom-fonts-changed', onCustomFontsChanged);
    return () => window.removeEventListener('ivory:custom-fonts-changed', onCustomFontsChanged);
  }, []);
  const count = Math.max(2, notebook.notebookPageCount || 2, ...pages.keys());
  const page = Math.min(currentPage, count);
  const start = singlePage ? page : Math.floor((page - 1) / 2) * 2 + 1;
  const visibleCount: 1 | 2 = singlePage ? 1 : 2;
  const regions = useMemo(() => pageRegions(start, visibleCount), [start, visibleCount]);
  const left = pages.get(start), right = visibleCount === 2 ? pages.get(start + 1) : undefined;
  const leftElements = localElementsMap.get(start) ?? left?.canvasElements;
  const rightElements = visibleCount === 2 ? (localElementsMap.get(start + 1) ?? right?.canvasElements) : undefined;
  const mergedElements = useMemo(() => regions.flatMap((r, i) => ((i === 0 ? leftElements : rightElements) || []).map(e => ({ ...(r.x ? moveElement(e, r.x, 0) : e), notebookPageNumber: r.pageNumber }))), [leftElements, rightElements, regions]);
  const canvasNote = useMemo<Note>(() => ({ ...notebook, mode: 'canvas', kind: 'notebook', canvasViewport: undefined, canvasElements: mergedElements, notebookPageNumber: start, notebookVisiblePageCount: visibleCount }), [notebook, mergedElements, start, visibleCount]);
  const releaseTurnResources = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (riffleSwitchTimer.current) clearTimeout(riffleSwitchTimer.current);
    riffleSwitchTimer.current = null;
    turnGeneration.current++; turnAbort.current?.abort(); turnAbort.current = null;
    for (const texture of textures.current) texture.dispose(); textures.current.clear();
    releaseImages.current?.(); releaseImages.current = null;
  }, []);
  const finishTurn = useCallback(() => {
    releaseTurnResources();
    if (pendingPage.current !== null) { setCurrentPage(pendingPage.current); pendingPage.current = null; }
    locked.current = false; setPreparing(false); setTurn(null); setRiffle(null);
    const nextQueued = queuedTarget.current;
    queuedTarget.current = null;
    if (nextQueued !== null && alive.current) {
      requestAnimationFrame(() => {
        if (alive.current && !locked.current) {
          void goToRef.current(nextQueued);
        }
      });
    }
  }, [releaseTurnResources]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; queuedTarget.current = null; releaseTurnResources(); };
  }, [releaseTurnResources]);
  useEffect(() => { soundEngine.preparePageTurn(); }, []);
  useEffect(() => {
    const root = stageRef.current; if (!root) return;
    const query = window.matchMedia(compactNotebookQuery);
    const mobileQuery = window.matchMedia(mobileNotebookQuery);
    stageSizeRef.current = { w: root.clientWidth, h: root.clientHeight };
    const update = () => {
      const w = root.clientWidth;
      const h = root.clientHeight;
      const prev = stageSizeRef.current;
      stageSizeRef.current = { w, h };
      const next = query.matches || w < 700;
      const layoutFlipped = !notebook.notebookPageLayout && next !== compactLayoutRef.current;
      const significantResize = prev.w > 0 && (Math.abs(w - prev.w) > 64 || Math.abs(h - prev.h) > 160);
      // Avoid cancelling an active page turn on minor chrome/scrollbar/IME pixel jitters.
      if (locked.current && (layoutFlipped || significantResize)) finishTurn();
      if (!notebook.notebookPageLayout && layoutFlipped) canvasRef.current?.finish();
      setCompactLayout(next);
      setMobileViewport(mobileQuery.matches);
    };
    const observer = new ResizeObserver(update);
    observer.observe(root); query.addEventListener('change', update); mobileQuery.addEventListener('change', update);
    return () => { observer.disconnect(); query.removeEventListener('change', update); mobileQuery.removeEventListener('change', update); };
  }, [finishTurn, notebook.notebookPageLayout]);
  useEffect(() => {
    try { localStorage.setItem(`ivory-notebook-page:${notebook.id}`, String(page)); } catch { /* Session navigation still works. */ }
  }, [notebook.id, page]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) {
        queuedTarget.current = null;
        finishTurn();
      }
    };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); };
  }, [finishTurn]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const toggleDebug = (event: KeyboardEvent) => {
      if (event.key !== 'F8' || locked.current) return;
      event.preventDefault(); setPageTurnDebug(value => !value);
    };
    window.addEventListener('keydown', toggleDebug);
    return () => window.removeEventListener('keydown', toggleDebug);
  }, []);
  const handleElements = (elements: CanvasElement[]) => {
    const updates: Array<[number, CanvasElement[]]> = [];
    for (const r of regions) {
      const next = localElements(elements, r);
      const old = pendingPatchesRef.current.get(r.pageNumber) ?? localElementsMap.get(r.pageNumber) ?? pages.get(r.pageNumber)?.canvasElements;
      // Reuse unchanged page arrays so persistence and thumbnail caches skip them.
      if (old && old.length === next.length && old.every((e, i) => equalElement({ ...e, notebookPageNumber: r.pageNumber }, next[i]))) continue;
      pendingPatchesRef.current.set(r.pageNumber, next);
      updates.push([r.pageNumber, next]);
    }
    if (updates.length === 0) return;
    setLocalElementsMap(prev => {
      const next = new Map(prev);
      for (const [pageNumber, canvasElements] of updates) {
        next.set(pageNumber, canvasElements);
      }
      return next;
    });
    scheduleFlushPendingPages();
  };
  const updateNotebook = (changes: Partial<Note>) => onUpdateNotebook(notebook.id, changes);
  const clearPendingFocus = useCallback(() => setPendingFocusPage(null), []);
  const handlePageTextChange = useCallback((pageNumber: number, content: string, richContent: string) => {
    latestPageTextsRef.current.set(pageNumber, { content, richContent });
    onUpdatePages(notebook.id, [{ pageNumber, content, notebookRichContent: richContent }]);
  }, [notebook.id, onUpdatePages]);
  const getPageText = (pageNumber: number) => {
    const latest = latestPageTextsRef.current.get(pageNumber);
    if (latest) return latest;
    const record = pages.get(pageNumber);
    return record ? { content: record.content, richContent: record.notebookRichContent } : undefined;
  };
  const changeLayout = (layout: NonNullable<Note['notebookPageLayout']>) => {
    canvasRef.current?.finish(); flushPendingPages(); finishTurn();
    if (window.matchMedia(mobileNotebookQuery).matches) {
      setMobileLayout(layout);
      return;
    }
    updateNotebook({ notebookPageLayout: layout });
  };
  const goTo = async (target: number, knownMaxCount?: number) => {
    const effectiveCount = Math.max(count, knownMaxCount || 0);
    target = Math.max(1, Math.min(effectiveCount, target));
    if (locked.current) {
      // Queue the latest requested page so rapid clicks feel responsive instead of being dropped.
      queuedTarget.current = target;
      return;
    }
    if (target === page) return;
    canvasRef.current?.finish();
    flushPendingPages();
    const nextStart = singlePage ? target : Math.floor((target - 1) / 2) * 2 + 1;
    const nextVisibleCount: 1 | 2 = singlePage ? 1 : 2;
    if (!effectivePageTurnAnimation || nextStart === start || nextVisibleCount !== visibleCount) { setCurrentPage(target); return; }

    let activeViewport = canvasRef.current?.getViewport?.() ?? viewportRef.current;
    if (!activeViewport.zoom || activeViewport.zoom <= 0) {
      // Wait briefly for InfiniteCanvas's initial fitNotebook measurement before falling back.
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        if (!alive.current) return;
        activeViewport = canvasRef.current?.getViewport?.() ?? viewportRef.current;
        if (activeViewport.zoom > 0) break;
      }
      if (!activeViewport.zoom || activeViewport.zoom <= 0) {
        setCurrentPage(target);
        return;
      }
      viewportRef.current = activeViewport;
    }

    const distance = Math.abs(target - page);
    if (distance > visibleCount) {
      const direction: 'next' | 'previous' = target > page ? 'next' : 'previous';
      const leafCount = Math.min(11, Math.max(4, Math.round(Math.log2(distance + 1) * 2.1)));
      const staggerMs = 42;
      const leafDurMs = 210;
      const totalMs = (leafCount - 1) * staggerMs + leafDurMs;
      const pageWidth = PAGE_WIDTH * activeViewport.zoom;
      const gutter = singlePage ? 0 : PAGE_GUTTER * activeViewport.zoom;
      const spreadWidth = singlePage ? pageWidth : (PAGE_OFFSET + PAGE_WIDTH) * activeViewport.zoom;
      const spreadHeight = PAGE_HEIGHT * activeViewport.zoom;
      const riffleId = ++turnGeneration.current;

      locked.current = true;
      pendingPage.current = target;
      setTurn(null);
      setPreparing(false);
      setRiffle({
        fromPage: page,
        toPage: target,
        direction,
        axis: singlePage ? 'vertical' : 'horizontal',
        leafCount,
        staggerMs,
        leafDurMs,
        totalMs,
        x: activeViewport.panX,
        y: activeViewport.panY,
        pageWidth,
        spreadWidth,
        spreadHeight,
        gutter,
        paperColor: notebook.notebookPaperColor || '#FFFEFA',
        ruleColor: notebook.notebookRuleColor || '#D6D9E0',
        paperLayout: notebook.notebookPaper || 'ruled',
      });
      soundEngine.playPageRiffle(leafCount, totalMs / 1000);
      riffleSwitchTimer.current = setTimeout(() => {
        if (!alive.current || turnGeneration.current !== riffleId) return;
        riffleSwitchTimer.current = null;
        if (pendingPage.current !== null) {
          setCurrentPage(pendingPage.current);
          pendingPage.current = null;
        }
      }, Math.round(totalMs * 0.5));
      timer.current = setTimeout(() => {
        if (!alive.current || turnGeneration.current !== riffleId) return;
        finishTurn();
      }, totalMs + 140);
      return;
    }
    locked.current = true;
    pendingPage.current = target;
    setPreparing(true);
    const turnId = ++turnGeneration.current;
    const controller = new AbortController(); turnAbort.current = controller;
    const direction = target > page ? 'next' : 'previous';
    const region = direction === 'next' ? regions.at(-1)! : regions[0];
    const width = PAGE_WIDTH * activeViewport.zoom, height = PAGE_HEIGHT * activeViewport.zoom;
    const size = pageTurnSize(width, window.devicePixelRatio || 1, singlePage);
    // The live source remains beneath the leaf until landing. The destination
    // underneath the departing leaf is a fixed snapshot, visible from mount.
    const underneath = direction === 'next' ? nextStart + 1 : nextStart;
    const x = activeViewport.panX + region.x * activeViewport.zoom, y = activeViewport.panY;
    const backside = direction === 'next' ? nextStart : nextStart + (singlePage ? 0 : 1);
    const blankReverseSide = singlePage;
    const backPage = backside;
    const own = async (canvas: HTMLCanvasElement) => {
      const texture = await pageTurnTexture(canvas, controller.signal);
      if (controller.signal.aborted) { texture.dispose(); controller.signal.throwIfAborted(); }
      textures.current.add(texture); return texture;
    };
    // Generous guard so cold image/font decode doesn't silently skip valid turns.
    timer.current = setTimeout(() => { if (alive.current && turnGeneration.current === turnId) { setCurrentPage(target); finishTurn(); } }, 3500);
    try {
      const destinationElements = pageRegions(nextStart, nextVisibleCount).flatMap(r => pages.get(r.pageNumber)?.canvasElements || []);
      const lease = await canvasRef.current!.prepareImages([...mergedElements, ...destinationElements], controller.signal);
      if (!alive.current || controller.signal.aborted || turnGeneration.current !== turnId) { lease.release(); return; }
      releaseImages.current = lease.release;
      const returningVertical = singlePage && direction === 'previous';
      const frontCanvas = returningVertical
        ? await renderPageCanvas(pages.get(nextStart), notebook, size.width, controller.signal, { zoom: activeViewport.zoom, pageNumber: nextStart, singlePage, images: lease.images, pageText: getPageText(nextStart) })
        : canvasRef.current?.snapshot(region, size.width);
      if (!frontCanvas) { finishTurn(); return; }
      if (singlePage) punchPageCanvas(frontCanvas);
      const [front, back, stationary] = await Promise.all([
        own(frontCanvas),
        renderPageCanvas(blankReverseSide ? undefined : pages.get(backPage), blankReverseSide ? { ...notebook, notebookCoverColor: undefined } : notebook, size.width, controller.signal, { zoom: activeViewport.zoom, pageNumber: backPage, singlePage, side: singlePage ? undefined : (direction === 'next' ? 'left' : 'right'), images: lease.images, pageText: blankReverseSide ? undefined : getPageText(backPage) }).then(canvas => { if (singlePage) punchPageCanvas(canvas); return own(canvas); }),
        singlePage && direction === 'previous' ? undefined : renderPageCanvas(pages.get(singlePage ? nextStart : underneath), notebook, size.width, controller.signal, { zoom: activeViewport.zoom, pageNumber: singlePage ? nextStart : underneath, singlePage, side: singlePage ? undefined : (direction === 'next' ? 'right' : 'left'), images: lease.images, pageText: getPageText(singlePage ? nextStart : underneath) }).then(canvas => { if (singlePage) punchPageCanvas(canvas); return own(canvas); }),
      ]);
      if (!alive.current || controller.signal.aborted || turnGeneration.current !== turnId) return;
      if (timer.current) clearTimeout(timer.current);
      void soundEngine.playPageTurn((singlePage ? VERTICAL_PAGE_TURN_DURATION : PAGE_TURN_DURATION) / 1000).catch(() => { /* Sound never blocks navigation. */ });
      if (!alive.current || controller.signal.aborted || turnGeneration.current !== turnId) return;
      setPreparing(false);
      setTurn({ direction, axis: singlePage ? 'vertical' : 'horizontal', front, back, stationary, x, y, width, height,
        paperColor: notebook.notebookPaperColor || '#FFFEFA',
        stationaryX: x,
        gutter: singlePage ? 0 : PAGE_GUTTER * activeViewport.zoom });
      if (!(import.meta.env.DEV && pageTurnDebug)) timer.current = setTimeout(finishTurn, (singlePage ? VERTICAL_PAGE_TURN_DURATION : PAGE_TURN_DURATION) + 520);
    } catch { if (alive.current && turnGeneration.current === turnId) { setCurrentPage(target); finishTurn(); } }
  };
  const addPage = () => {
    if (locked.current) return;
    canvasRef.current?.finish(); flushPendingPages(); onUpdatePages(notebook.id, [{ pageNumber: count + 1 }, { pageNumber: count + 2 }]); setCurrentPage(singlePage ? count + 1 : count + 2);
  };
  const close = () => {
    canvasRef.current?.finish();
    flushPendingPages();
    // Persist before unmounting; the state effect may not run for a pending destination.
    if (pendingPage.current !== null) { try { localStorage.setItem(`ivory-notebook-page:${notebook.id}`, String(pendingPage.current)); } catch { /* Storage may be unavailable. */ } }
    finishTurn(); onClose();
  };
  useEffect(() => {
    if (!showPaper && !showFont) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowPaper(false);
        setShowFont(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPaper, showFont]);
  const handlePageOverflow = (fromPageNumber: number, overflowHtml: string, moveFocus: boolean) => {
    const targetPage = fromPageNumber + 1;
    const existingTarget = pages.get(targetPage);
    const latestTarget = latestPageTextsRef.current.get(targetPage);
    const merged = mergeOverflowHtml(
      overflowHtml,
      latestTarget?.richContent ?? existingTarget?.notebookRichContent,
      latestTarget?.content ?? existingTarget?.content,
    );
    latestPageTextsRef.current.set(targetPage, { content: merged.content, richContent: merged.html });
    const patches: PagePatch[] = [{ pageNumber: targetPage, content: merged.content, notebookRichContent: merged.html }];
    let newMax = count;
    if (targetPage > count) {
      newMax = Math.max(count + 2, targetPage % 2 === 1 ? targetPage + 1 : targetPage);
      for (let p = count + 1; p <= newMax; p++) {
        if (p !== targetPage) patches.push({ pageNumber: p });
      }
    }
    onUpdatePages(notebook.id, patches);
    if (moveFocus) {
      setPendingFocusPage({ pageNumber: targetPage, edge: 'start', token: Date.now() });
      if (!regions.some(r => r.pageNumber === targetPage)) {
        void goTo(targetPage, newMax);
      }
    }
  };
  const handlePageNavigate = (targetPage: number, edge: 'start' | 'end') => {
    if (targetPage < 1 || targetPage > count) return;
    setPendingFocusPage({ pageNumber: targetPage, edge, token: Date.now() });
    if (!regions.some(r => r.pageNumber === targetPage)) {
      void goTo(targetPage);
    }
  };
  const disabled = preparing || !!turn || !!riffle;
  const goToRef = useRef(goTo); goToRef.current = goTo;
  const addPageRef = useRef(addPage); addPageRef.current = addPage;
  const handleToolbarPrev = useCallback(() => { void goToRef.current(start - 1); }, [start]);
  const handleToolbarNext = useCallback(() => { void goToRef.current(start + visibleCount); }, [start, visibleCount]);
  const handleToolbarJumpToPage = useCallback((targetPage: number) => { void goToRef.current(targetPage); }, []);
  const handleToolbarAddPages = useCallback(() => { addPageRef.current(); }, []);
  const handleToolbarTogglePages = useCallback(() => { canvasRef.current?.finish(); setShowPages(v => !v); }, []);
  const handleToolbarOpenFont = useCallback(() => { setShowPaper(false); setShowFont(v => !v); }, []);
  const handleToolbarOpenPaper = useCallback(() => { setShowFont(false); setShowPaper(v => !v); }, []);
  const notebookToolbarNav = useMemo<NotebookToolbarNav>(() => ({
    pageLabel: visibleCount === 1 ? `${page}/${count}` : `${start}–${Math.min(start + 1, count)}/${count}`,
    currentPage: page,
    totalPages: count,
    canPrev: start > 1,
    canNext: start + visibleCount <= count,
    disabled,
    showPages,
    onPrev: handleToolbarPrev,
    onNext: handleToolbarNext,
    onJumpToPage: handleToolbarJumpToPage,
    onAddPages: handleToolbarAddPages,
    onTogglePages: handleToolbarTogglePages,
    onOpenFont: handleToolbarOpenFont,
    onOpenPaper: handleToolbarOpenPaper,
  }), [visibleCount, page, count, start, disabled, showPages, handleToolbarPrev, handleToolbarNext, handleToolbarJumpToPage, handleToolbarAddPages, handleToolbarTogglePages, handleToolbarOpenFont, handleToolbarOpenPaper]);
  const activePaperLayout = notebook.notebookPaper || 'ruled';
  const activePaperColor = notebook.notebookPaperColor || '#FFFEFA';
  const activeRuleColor = notebook.notebookRuleColor || '#D6D9E0';
  return <section
    className="notebook-reader flex flex-col flex-1 min-h-0"
    aria-label={`${notebook.title} defteri`}
    style={{
      '--nb-active-paper': activePaperColor,
      '--nb-active-rule': activeRuleColor,
    } as CSSProperties}
  >
    <NotebookFontPopover
      open={showFont}
      triggerRef={fontButtonRef}
      notebook={notebook}
      fontVersion={fontVersion}
      onClose={() => setShowFont(false)}
      onUpdateNotebook={updateNotebook}
    />
    {showPaper && <div data-viewport-aware-menu className="notebook-paper-popover" role="region" aria-label="Defter tipi ayarları">
      <div className="notebook-paper-popover-title"><strong>Defter tipi</strong><button type="button" aria-label="Defter tipi ayarlarını kapat" onClick={() => setShowPaper(false)}><X /></button></div>
      <div className="notebook-type-options" role="group" aria-label="Defter tipi seçimi">
        <button type="button" aria-pressed={singlePage} onClick={() => changeLayout('single')}><span className="notebook-type-preview type-single" aria-hidden="true"><i /></span><strong>Tek sayfa</strong><span>Dikey defter</span></button>
        <button type="button" aria-pressed={!singlePage} onClick={() => changeLayout('double')}><span className="notebook-type-preview type-double" aria-hidden="true"><i /><i /></span><strong>Çift sayfa</strong><span>Açık defter</span></button>
      </div>
      <p className="notebook-type-note">{singlePage ? 'Sayfalar üstten arkaya katlanır.' : 'Sayfalar yana doğru çevrilir.'}</p>
      <div className="notebook-paper-section">
        <span className="notebook-paper-section-label">Kâğıt düzeni</span>
        <div className="notebook-paper-layout-grid" role="group" aria-label="Defter kâğıt düzeni">
          {PAPER_LAYOUTS.map(item => (
            <button key={item.id} type="button" aria-pressed={activePaperLayout === item.id} onClick={() => updateNotebook({ notebookPaper: item.id })}>
              <span className={`notebook-paper-mini paper-${item.id}`} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="notebook-paper-section">
        <div className="notebook-paper-section-head">
          <span className="notebook-paper-section-label">Kâğıt rengi</span>
          <button
            type="button"
            className="notebook-custom-toggle"
            aria-expanded={showCustomPaperColor}
            onClick={() => {
              setCustomPaperDraft(activePaperColor.toUpperCase());
              setShowCustomPaperColor(v => !v);
            }}
          >
            Özel renk
          </button>
        </div>
        <div className="notebook-swatch-row">
          {PAPER_COLOR_PRESETS.map(preset => (
            <button key={preset.color} type="button" className="notebook-swatch-btn" aria-label={`Kâğıt rengi: ${preset.label}`} aria-pressed={activePaperColor.toLowerCase() === preset.color.toLowerCase()} title={preset.label} style={{ backgroundColor: preset.color }} onClick={() => updateNotebook({ notebookPaperColor: preset.color })} />
          ))}
          <label className="notebook-swatch-custom" title="Özel kâğıt rengi" style={{ '--swatch-custom': activePaperColor } as CSSProperties}>
            <input aria-label="Defter kâğıt rengi" type="color" value={activePaperColor} onChange={e => updateNotebook({ notebookPaperColor: e.target.value })} />
            <span>+</span>
          </label>
        </div>
        {showCustomPaperColor && (
          <div className="notebook-custom-hex-row">
            <label className="notebook-custom-hex-picker" style={{ backgroundColor: activePaperColor }}>
              <input
                type="color"
                aria-label="Özel kâğıt renk seçici"
                value={activePaperColor}
                onChange={e => {
                  setCustomPaperDraft(e.target.value.toUpperCase());
                  updateNotebook({ notebookPaperColor: e.target.value });
                }}
              />
            </label>
            <input
              type="text"
              className="notebook-custom-hex-input"
              aria-label="Kâğıt renk kodu"
              placeholder="#FFFEFA"
              maxLength={7}
              value={customPaperDraft}
              onChange={e => {
                const value = e.target.value;
                setCustomPaperDraft(value);
                if (/^#[0-9a-f]{6}$/i.test(value.trim())) updateNotebook({ notebookPaperColor: value.trim() });
              }}
            />
          </div>
        )}
      </div>
      <div className="notebook-paper-section">
        <div className="notebook-paper-section-head">
          <span className="notebook-paper-section-label">Çizgi rengi</span>
          <button
            type="button"
            className="notebook-custom-toggle"
            aria-expanded={showCustomRuleColor}
            onClick={() => {
              setCustomRuleDraft(activeRuleColor.toUpperCase());
              setShowCustomRuleColor(v => !v);
            }}
          >
            Özel renk
          </button>
        </div>
        <div className="notebook-swatch-row">
          {RULE_COLOR_PRESETS.map(preset => (
            <button key={preset.color} type="button" className="notebook-swatch-btn" aria-label={`Çizgi rengi: ${preset.label}`} aria-pressed={activeRuleColor.toLowerCase() === preset.color.toLowerCase()} title={preset.label} style={{ backgroundColor: preset.color }} onClick={() => updateNotebook({ notebookRuleColor: preset.color })} />
          ))}
          <label className="notebook-swatch-custom" title="Özel çizgi rengi" style={{ '--swatch-custom': activeRuleColor } as CSSProperties}>
            <input aria-label="Defter Çizgi rengi" type="color" value={activeRuleColor} onChange={e => updateNotebook({ notebookRuleColor: e.target.value })} />
            <span>+</span>
          </label>
        </div>
        {showCustomRuleColor && (
          <div className="notebook-custom-hex-row">
            <label className="notebook-custom-hex-picker" style={{ backgroundColor: activeRuleColor }}>
              <input
                type="color"
                aria-label="Özel çizgi renk seçici"
                value={activeRuleColor}
                onChange={e => {
                  setCustomRuleDraft(e.target.value.toUpperCase());
                  updateNotebook({ notebookRuleColor: e.target.value });
                }}
              />
            </label>
            <input
              type="text"
              className="notebook-custom-hex-input"
              aria-label="Çizgi renk kodu"
              placeholder="#D6D9E0"
              maxLength={7}
              value={customRuleDraft}
              onChange={e => {
                const value = e.target.value;
                setCustomRuleDraft(value);
                if (/^#[0-9a-f]{6}$/i.test(value.trim())) updateNotebook({ notebookRuleColor: value.trim() });
              }}
            />
          </div>
        )}
      </div>
      <div className="notebook-motion-setting">
        <span id="notebook-motion-label">Sayfa animasyonu</span>
        <button
          type="button"
          role="switch"
          aria-labelledby="notebook-motion-label"
          aria-checked={pageTurnAnimation}
          className="notebook-switch"
          onClick={() => updateNotebook({ notebookPageTurnAnimation: !pageTurnAnimation })}
        >
          <span className="notebook-switch-thumb" aria-hidden="true" />
        </button>
      </div>
    </div>}
    <div className="notebook-reader-body">
      {showPages && <aside className="notebook-page-list" aria-label="Defter sayfa listesi"><header><strong>{count} sayfa</strong><button aria-label="Sayfa listesini kapat" onClick={() => setShowPages(false)}><X /></button></header><div className="notebook-thumbnails">{Array.from({ length: count }, (_, i) => <PageThumbnail key={i + 1} number={i + 1} page={pages.get(i + 1)} book={notebook} active={page === i + 1} fontVersion={fontVersion} onSelect={() => goTo(i + 1)} cache={thumbnailCache} />)}</div></aside>}
      <div ref={stageRef} className="notebook-open-book" style={{ '--page-turn-duration': `${singlePage ? VERTICAL_PAGE_TURN_DURATION : PAGE_TURN_DURATION}ms` } as CSSProperties} data-notebook-type={singlePage ? 'single' : 'double'} data-page-turn-motion={effectivePageTurnAnimation ? 'on' : 'off'} data-turn-direction={turn?.direction ?? riffle?.direction} data-zoom={viewport.zoom} data-pan-x={viewport.panX} data-pan-y={viewport.panY} data-spread-start={start} data-page-count={visibleCount} data-turning={disabled} aria-busy={disabled}>
        <InfiniteCanvas
          notebookOverlay={
            riffle
              ? <NotebookRiffleStage riffle={riffle} onCancel={finishTurn} />
              : turn
                ? <PageTurn turn={turn} onFinish={finishTurn} debug={import.meta.env.DEV && pageTurnDebug} />
                : undefined
          }
          note={canvasNote}
          notebookRegions={regions}
          notebookPagesMap={pages}
          notebookLatestTextsRef={latestPageTextsRef}
          notebookFontVersion={fontVersion}
          notebookPendingFocus={pendingFocusPage}
          onClearNotebookPendingFocus={clearPendingFocus}
          onNotebookPageTextChange={handlePageTextChange}
          onNotebookOverflowToNextPage={handlePageOverflow}
          onNotebookNavigatePage={handlePageNavigate}
          onUpdateNotebookFontSize={size => updateNotebook({ notebookFontSize: size })}
          onUpdateNotebookTextColor={color => updateNotebook({ notebookTextColor: color })}
          sessionId={`${start}:${visibleCount}`}
          controllerRef={canvasRef}
          interactionDisabled={disabled}
          onUpdateElements={handleElements}
          onAppendNotebookElements={(number, elements) => onAppendElements(notebook.id, number, elements)}
          onUpdateViewport={setViewport}
          onUpdatePaper={paper => updateNotebook({ notebookPaper: paper })}
          onUpdateCanvasColors={(paperColor, ruleColor) => updateNotebook({ notebookPaperColor: paperColor || '#FFFEFA', notebookRuleColor: ruleColor || '#D6D9E0' })}
          onBack={hideBackButton ? undefined : close}
          notebookToolbarNav={notebookToolbarNav}
          onUpdateLocalPdfs={pdfs => updateNotebook({ localPdfs: pdfs })}
        />
        {disabled && (
          <div
            className="notebook-input-shield"
            style={riffle ? { cursor: 'pointer' } : undefined}
            onPointerDown={riffle ? finishTurn : undefined}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  </section>;
}
