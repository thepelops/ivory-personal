import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleDot,
  Eraser,
  Highlighter,
  MousePointer2,
  Palette,
  PenTool,
  Undo2,
} from 'lucide-react';
import { QUICK_COLORS, type CanvasTool } from './CanvasPopovers';

const FAST_POS_KEY = 'ivory-fast-toolbar-pos';
const TOOL_R = 66;
const SWATCH_R = 120;
const COMPACT_TOOL_R = 58;
const COMPACT_SWATCH_R = 102;
const IDLE_DIM_MS = 2800;
const DOUBLE_TAP_MS = 260;

/**
 * Custom Geometric Shape Assistant Icon (Circle + Square + Axis Line),
 * immediately communicating automatic line, circle, and square recognition.
 */
export const ShapeAssistIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* Top-left square */}
    <rect x="3" y="3" width="7.5" height="7.5" rx="1.2" />
    {/* Bottom-left triangle */}
    <path d="M3.2 20.5 L6.8 13.8 L10.4 20.5 Z" />
    {/* Bottom-right circle */}
    <circle cx="16.5" cy="16.5" r="4.2" />
    {/* Top-right 4-point snap sparkle */}
    <path d="M17 3.2 L17.9 5.6 L20.3 6.5 L17.9 7.4 L17 9.8 L16.1 7.4 L13.7 6.5 L16.1 5.6 Z" fill="currentColor" stroke="none" />
  </svg>
);

export interface FloatingFastToolbarProps {
  tool: CanvasTool;
  activeColor: string;
  penWidth: number;
  highlighterWidth: number;
  shapeAssistEnabled: boolean;
  canUndo: boolean;
  savedColors: string[];
  recentColors: string[];
  presetSlots?: Array<string | null>;
  onSelectTool: (tool: CanvasTool) => void;
  onChooseColor: (color: string, remember?: boolean) => void;
  onChangeWidth: (width: number) => void;
  onToggleShapeAssist: (enabled: boolean) => void;
  onUndo: () => void;
  onOpenFullColorPicker: () => void;
}

/** Converts polar angle (0° = top, clockwise) and radius to CSS (--x, --y) translation variables. */
function makePolarStyle(deg: number, radius: number, index: number): React.CSSProperties {
  const rad = (deg * Math.PI) / 180;
  const x = Math.round(radius * Math.sin(rad));
  const y = Math.round(-radius * Math.cos(rad));
  return {
    '--x': `${x}px`,
    '--y': `${y}px`,
    '--i': index,
  } as React.CSSProperties;
}

// Pre-computed static polar coordinates for the 8 ring tools (zero allocation during render)
const RING_TOOL_STYLES: readonly React.CSSProperties[] = [0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) =>
  makePolarStyle(deg, TOOL_R, idx),
);
const COMPACT_RING_TOOL_STYLES: readonly React.CSSProperties[] = [0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) =>
  makePolarStyle(deg, COMPACT_TOOL_R, idx),
);

const ARC_UP_STYLES: readonly React.CSSProperties[] = [-66, -44, -22, 0, 22, 44, 66].map((deg, idx) =>
  makePolarStyle(deg, SWATCH_R, idx),
);
const COMPACT_ARC_UP_STYLES: readonly React.CSSProperties[] = [-66, -44, -22, 0, 22, 44, 66].map((deg, idx) =>
  makePolarStyle(deg, COMPACT_SWATCH_R, idx),
);

const ARC_DOWN_STYLES: readonly React.CSSProperties[] = [246, 224, 202, 180, 158, 136, 114].map((deg, idx) =>
  makePolarStyle(deg, SWATCH_R, idx),
);
const COMPACT_ARC_DOWN_STYLES: readonly React.CSSProperties[] = [246, 224, 202, 180, 158, 136, 114].map((deg, idx) =>
  makePolarStyle(deg, COMPACT_SWATCH_R, idx),
);

function clampCoords(x: number, y: number, vw: number, vh: number, expanded = false, round = true): { x: number; y: number } {
  const isCompact = vw < 480;
  const marginX = expanded
    ? (isCompact ? Math.min(112, Math.floor(vw * 0.31)) : 136)
    : 32;
  const marginY = expanded ? (isCompact ? 112 : 136) : 72;
  const minX = marginX;
  const maxX = Math.max(minX, vw - marginX);
  const minY = marginY;
  const maxY = Math.max(minY, vh - marginY);
  const cx = Math.max(minX, Math.min(x, maxX));
  const cy = Math.max(minY, Math.min(y, maxY));
  return round ? { x: Math.round(cx), y: Math.round(cy) } : { x: cx, y: cy };
}

function readInitialPos(): { x: number; y: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(FAST_POS_KEY) || 'null');
    if (raw && typeof raw.x === 'number' && typeof raw.y === 'number') {
      return { x: Math.max(32, Math.round(raw.x)), y: Math.max(72, Math.round(raw.y)) };
    }
  } catch {
    /* Use default position */
  }
  if (typeof window !== 'undefined' && window.innerWidth <= 767) {
    return {
      x: Math.max(32, window.innerWidth - 40),
      y: Math.max(72, window.innerHeight - 168),
    };
  }
  return { x: 104, y: 188 };
}

/** Ensures ink colors that blend into the active Mora/Fildişi surface still have a visible border ring. */
function visibleRingColor(hex: string, colorMode: string): string {
  if (!/^#[\da-f]{6}$/i.test(hex)) return 'var(--accent-primary)';
  const clean = hex.slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (colorMode === 'light') return lum > 0.85 ? 'var(--accent-primary)' : `#${clean}`;
  return lum < 0.18 ? 'var(--accent-primary)' : `#${clean}`;
}

export const FloatingFastToolbar: React.FC<FloatingFastToolbarProps> = React.memo(({
  tool,
  activeColor,
  penWidth,
  highlighterWidth,
  shapeAssistEnabled,
  canUndo,
  savedColors,
  recentColors,
  presetSlots,
  onSelectTool,
  onChooseColor,
  onChangeWidth,
  onToggleShapeAssist,
  onUndo,
  onOpenFullColorPicker,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapTimeRef = useRef<number>(0);
  const lastToolRef = useRef<CanvasTool>(tool === 'eraser' ? 'pen' : 'eraser');
  const prevToolRef = useRef<CanvasTool>(tool);
  const dragRafRef = useRef<number | null>(null);
  const pendingDragPosRef = useRef<{ x: number; y: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(readInitialPos);
  const posRef = useRef<{ x: number; y: number }>(pos);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    vw: number;
    vh: number;
    moved: boolean;
    wasOpen: boolean;
  } | null>(null);

  const [isCompact, setIsCompact] = useState<boolean>(() => (typeof window !== 'undefined' ? window.innerWidth <= 767 : false));
  const [colorMode, setColorMode] = useState<string>(() => (typeof document !== 'undefined' ? document.documentElement.dataset.colorMode || 'dark' : 'dark'));
  const [isOpen, setIsOpen] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const [colorArcOpen, setColorArcOpen] = useState(false);
  const isOpenRef = useRef(isOpen);
  const colorArcOpenRef = useRef(colorArcOpen);
  useEffect(() => { isOpenRef.current = isOpen; }, [isOpen]);
  useEffect(() => { colorArcOpenRef.current = colorArcOpen; }, [colorArcOpen]);

  // Track last two distinct tools for double-tap quick switching
  useEffect(() => {
    const prev = prevToolRef.current;
    if (prev !== tool) {
      if (prev !== 'write') {
        lastToolRef.current = prev;
      }
      prevToolRef.current = tool;
    }
  }, [tool]);

  const scheduleIdleDim = () => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null;
      if (!isOpenRef.current && !dragRef.current) {
        setIsIdle(true);
      }
    }, IDLE_DIM_MS);
  };

  const bumpActivity = () => {
    setIsIdle(false);
    scheduleIdleDim();
  };

  useEffect(() => {
    if (isOpen) {
      setIsIdle(false);
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    } else {
      scheduleIdleDim();
    }
  }, [isOpen]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setColorMode(document.documentElement.dataset.colorMode || 'dark');
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
    return () => observer.disconnect();
  }, []);

  // Clamp position on mount, parent resize (ResizeObserver), and window resize/orientationchange
  useEffect(() => {
    const clampToParent = () => {
      if (dragRef.current) return;
      const parent = wrapRef.current?.parentElement;
      if (!parent || parent.clientWidth < 120 || parent.clientHeight < 120) return;
      setIsCompact(parent.clientWidth <= 767);
      const clamped = clampCoords(posRef.current.x, posRef.current.y, parent.clientWidth, parent.clientHeight, false, true);
      if (clamped.x !== posRef.current.x || clamped.y !== posRef.current.y) {
        posRef.current = clamped;
        if (wrapRef.current) {
          wrapRef.current.style.transform = `translate3d(${clamped.x}px, ${clamped.y}px, 0)`;
        }
        setPos(clamped);
      }
    };
    clampToParent();
    const parent = wrapRef.current?.parentElement;
    const ro = parent && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(clampToParent) : null;
    if (parent && ro) ro.observe(parent);
    window.addEventListener('resize', clampToParent);
    window.addEventListener('orientationchange', clampToParent);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', clampToParent);
      window.removeEventListener('orientationchange', clampToParent);
    };
  }, []);

  // Close when tapping/drawing outside on the canvas or pressing Escape
  useEffect(() => {
    if (!isOpen) return;
    const onOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || wrapRef.current?.contains(target)) return;
      if (target.closest('#canvas-color-picker-panel')) return;
      setColorArcOpen(false);
      setIsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setColorArcOpen(false);
        setIsOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onOutsidePointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  // Build 5 quick colors for the outer color arc (filled presetSlots first)
  const arcColors = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    const filledPresets = (presetSlots ?? []).filter((c): c is string => typeof c === 'string' && c.trim().length > 0);
    for (const c of [...filledPresets, ...savedColors, ...recentColors, '#FFFFFF', '#3B82F6', '#EF4444', '#10B981', '#F59E0B', ...QUICK_COLORS]) {
      const upper = c.toUpperCase();
      if (!seen.has(upper)) {
        seen.add(upper);
        merged.push(upper);
      }
      if (merged.length >= 5) break;
    }
    return merged;
  }, [presetSlots, savedColors, recentColors]);

  const clearOpenTimer = () => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  };

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleOpen = () => {
    clearCloseTimer();
    if (dragRef.current || isOpenRef.current || openTimerRef.current) return;
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      if (!dragRef.current && !isOpenRef.current) {
        setIsOpen(true);
      }
    }, 140);
  };

  const cancelDragRaf = () => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    pendingDragPosRef.current = null;
  };

  useEffect(() => () => {
    clearOpenTimer();
    clearCloseTimer();
    cancelDragRaf();
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    if (swapTimerRef.current) clearTimeout(swapTimerRef.current);
  }, []);

  const openOnPenHover = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'pen' || event.buttons !== 0 || dragRef.current) return;
    event.stopPropagation();
    scheduleOpen();
  };

  const handleCorePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    clearOpenTimer();
    clearCloseTimer();
    cancelDragRaf();
    event.stopPropagation();
    const parent = wrapRef.current?.parentElement;
    const vw = parent && parent.clientWidth > 0 ? parent.clientWidth : window.innerWidth;
    const vh = parent && parent.clientHeight > 0 ? parent.clientHeight : window.innerHeight;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: posRef.current.x,
      originY: posRef.current.y,
      vw,
      vh,
      moved: false,
      wasOpen: isOpenRef.current,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* Pointer capture is optional */
    }
  };

  const handleCorePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 5) {
      drag.moved = true;
      const wrap = wrapRef.current;
      if (wrap) {
        wrap.classList.add('is-dragging');
        // Update dataset directly to avoid synchronous React re-render mid-drag
        wrap.dataset.open = 'false';
        wrap.dataset.arcOpen = 'false';
      }
      isOpenRef.current = false;
      colorArcOpenRef.current = false;
    }
    if (!drag.moved) return;
    event.preventDefault();
    const next = clampCoords(drag.originX + dx, drag.originY + dy, drag.vw, drag.vh, false, false);
    posRef.current = next;
    pendingDragPosRef.current = next;
    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        const target = pendingDragPosRef.current;
        if (target && wrapRef.current) {
          wrapRef.current.style.transform = `translate3d(${target.x}px, ${target.y}px, 0)`;
        }
      });
    }
  };

  const handleCorePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    cancelDragRaf();
    wrapRef.current?.classList.remove('is-dragging');
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* ignore */
    }
    if (drag.moved) {
      const edgeX = drag.vw >= 120
        ? (posRef.current.x < drag.vw / 2 ? 36 : drag.vw - 36)
        : posRef.current.x;
      const snapped = clampCoords(edgeX, posRef.current.y, drag.vw, drag.vh, false, true);
      posRef.current = snapped;
      if (wrapRef.current) {
        wrapRef.current.classList.add('is-snapping');
        wrapRef.current.style.transform = `translate3d(${snapped.x}px, ${snapped.y}px, 0)`;
        if (snapTimerRef.current) clearTimeout(snapTimerRef.current);
        snapTimerRef.current = setTimeout(() => {
          wrapRef.current?.classList.remove('is-snapping');
          snapTimerRef.current = null;
        }, 240);
      }
      setColorArcOpen(false);
      setIsOpen(false);
      setPos(snapped);
      bumpActivity();
      try {
        localStorage.setItem(FAST_POS_KEY, JSON.stringify(snapped));
      } catch {
        /* ignore */
      }
      return;
    }

    bumpActivity();
    const now = performance.now();
    if (now - lastTapTimeRef.current <= DOUBLE_TAP_MS) {
      // Double-tap: quick-switch between the last two distinct tools
      lastTapTimeRef.current = 0;
      if (tapTimerRef.current) {
        clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      const nextTool = lastToolRef.current === tool ? (tool === 'eraser' ? 'pen' : 'eraser') : lastToolRef.current;
      onSelectTool(nextTool);
      if (wrapRef.current) {
        wrapRef.current.dataset.swapped = 'true';
        if (swapTimerRef.current) clearTimeout(swapTimerRef.current);
        swapTimerRef.current = setTimeout(() => {
          if (wrapRef.current) wrapRef.current.dataset.swapped = 'false';
          swapTimerRef.current = null;
        }, 220);
      }
      return;
    }

    lastTapTimeRef.current = now;
    if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    tapTimerRef.current = setTimeout(() => {
      tapTimerRef.current = null;
      // Single tap / click on center core button toggles open/close
      setIsOpen(open => {
        if (open) {
          setColorArcOpen(false);
          return false;
        }
        const next = clampCoords(posRef.current.x, posRef.current.y, drag.vw, drag.vh, true, true);
        if (next.x !== posRef.current.x || next.y !== posRef.current.y) {
          posRef.current = next;
          setPos(next);
        }
        return true;
      });
    }, DOUBLE_TAP_MS);
  };

  const currentWidth = tool === 'highlighter' ? highlighterWidth : penWidth;
  const cycleWidth = () => {
    if (tool === 'highlighter') {
      const next = highlighterWidth < 11 ? 14 : highlighterWidth < 18 ? 22 : 8;
      onChangeWidth(next);
    } else {
      const next = penWidth < 1.8 ? 2.2 : penWidth < 3.2 ? 4.0 : 1.2;
      onChangeWidth(next);
    }
  };

  const ActiveToolIcon =
    tool === 'highlighter'
      ? Highlighter
      : tool === 'eraser'
        ? Eraser
        : tool === 'laser'
          ? CircleDot
          : tool === 'select'
            ? MousePointer2
            : PenTool;

  const normalizedActiveColor = activeColor.toUpperCase();
  const ringBorderColor = visibleRingColor(activeColor, colorMode);

  // If the radial menu is near the top edge of the canvas, open the color swatch arc downward
  const flipArcDown = pos.y < (isCompact ? 140 : 155);
  const ringStyles = isCompact ? COMPACT_RING_TOOL_STYLES : RING_TOOL_STYLES;
  const arcStyles = flipArcDown
    ? (isCompact ? COMPACT_ARC_DOWN_STYLES : ARC_DOWN_STYLES)
    : (isCompact ? COMPACT_ARC_UP_STYLES : ARC_UP_STYLES);

  return (
    <div
      ref={wrapRef}
      data-canvas-ui
      data-open={isOpen ? 'true' : 'false'}
      data-arc-open={isOpen && colorArcOpen ? 'true' : 'false'}
      data-compact={isCompact ? 'true' : 'false'}
      data-idle={isIdle && !isOpen ? 'true' : 'false'}
      role="toolbar"
      aria-label="Halka hızlı araç çubuğu"
      className="radial-fast-wrap"
      style={
        {
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
          '--cur': activeColor,
          '--cur-ring': ringBorderColor,
        } as React.CSSProperties
      }
      onPointerDown={bumpActivity}
      onPointerEnter={event => {
        bumpActivity();
        if (event.pointerType === 'touch' || event.buttons !== 0) return;
        scheduleOpen();
      }}
      onPointerMove={openOnPenHover}
      onPointerLeave={event => {
        if (event.pointerType === 'touch') return;
        clearOpenTimer();
        if (!dragRef.current) {
          clearCloseTimer();
          closeTimerRef.current = setTimeout(() => {
            setColorArcOpen(false);
            setIsOpen(false);
          }, event.pointerType === 'pen' ? 350 : 260);
        }
      }}
    >
      {/* Expanding Dark Monochrome Ring */}
      <div className="radial-fast-ring" aria-hidden="true" />

      {/* 8 Radial Ring Tools (TOOL_R = 66px, every 45°) */}
      <div className="radial-fast-tools" aria-hidden={!isOpen}>
        {/* 0° Top: Color & Thickness Arc Trigger */}
        <button
          type="button"
          className="radial-fast-tool"
          style={ringStyles[0]}
          aria-label="Renk ve kalınlık yayını aç"
          aria-expanded={colorArcOpen}
          title="Renk & Kalınlık"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => setColorArcOpen(open => !open)}
        >
          <span className="radial-fast-color-dot" style={{ backgroundColor: activeColor }} />
        </button>

        {/* 45° Top-Right: Pen */}
        <button
          type="button"
          className="radial-fast-tool"
          style={ringStyles[1]}
          aria-pressed={tool === 'pen'}
          aria-label="Kalem"
          title="Kalem (P)"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => onSelectTool('pen')}
        >
          <PenTool />
        </button>

        {/* 90° Right: Highlighter */}
        <button
          type="button"
          className="radial-fast-tool"
          style={ringStyles[2]}
          aria-pressed={tool === 'highlighter'}
          aria-label="Fosforlu kalem"
          title="Fosforlu Kalem (H)"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => onSelectTool('highlighter')}
        >
          <Highlighter />
        </button>

        {/* 135° Bottom-Right: Eraser */}
        <button
          type="button"
          className="radial-fast-tool"
          style={ringStyles[3]}
          aria-pressed={tool === 'eraser'}
          aria-label="Silgi"
          title="Silgi (E)"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => onSelectTool('eraser')}
        >
          <Eraser />
        </button>

        {/* 180° Bottom: Laser Pointer */}
        <button
          type="button"
          className="radial-fast-tool"
          style={ringStyles[4]}
          aria-pressed={tool === 'laser'}
          aria-label="Lazer işaretçi"
          title="Lazer İşaretçi (Q)"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => onSelectTool('laser')}
        >
          <CircleDot />
        </button>

        {/* 225° Bottom-Left: Geometric Shape Assistant */}
        <button
          type="button"
          className="radial-fast-tool"
          style={ringStyles[5]}
          aria-pressed={shapeAssistEnabled}
          aria-label={shapeAssistEnabled ? 'Şekil asistanı açık' : 'Şekil asistanı kapalı'}
          title={shapeAssistEnabled ? 'Şekil Asistanı AÇIK (Çizgi, Daire, Kare)' : 'Şekil Asistanı KAPALI'}
          tabIndex={isOpen ? 0 : -1}
          onClick={() => onToggleShapeAssist(!shapeAssistEnabled)}
        >
          <ShapeAssistIcon className="w-[18px] h-[18px]" />
        </button>

        {/* 270° Left: Select / Move */}
        <button
          type="button"
          className="radial-fast-tool"
          style={ringStyles[6]}
          aria-pressed={tool === 'select'}
          aria-label="Seç ve taşı"
          title="Seçim Aracı (V)"
          tabIndex={isOpen ? 0 : -1}
          onClick={() => onSelectTool('select')}
        >
          <MousePointer2 />
        </button>

        {/* 315° Top-Left: Undo */}
        <button
          type="button"
          className="radial-fast-tool"
          style={ringStyles[7]}
          disabled={!canUndo}
          aria-label="Geri al"
          title="Geri Al (Ctrl+Z)"
          tabIndex={isOpen ? 0 : -1}
          onClick={onUndo}
        >
          <Undo2 />
        </button>
      </div>

      {/* Outer Arc: 5 Quick Colors + 1 Thickness Cycler + 1 Full Color Studio Trigger (SWATCH_R = 120px) */}
      <div
        className="radial-fast-pop"
        role="group"
        aria-label="Hızlı renk ve kalınlık yayı"
        data-open={isOpen && colorArcOpen ? 'true' : 'false'}
      >
        {arcColors.map((color, idx) => {
          const isSelected = normalizedActiveColor === color;
          return (
            <button
              key={color}
              type="button"
              className="radial-fast-sw"
              style={arcStyles[idx]}
              aria-pressed={isSelected}
              aria-label={`Renk ${color}`}
              title={`Renk ${color}`}
              tabIndex={isOpen && colorArcOpen ? 0 : -1}
              onClick={() => {
                onChooseColor(color, true);
                setColorArcOpen(false);
              }}
            >
              <i style={{ '--c': color } as React.CSSProperties} />
            </button>
          );
        })}

        {/* Arc Slot 6: Thickness Cycler */}
        <button
          type="button"
          className="radial-fast-sw is-action"
          style={arcStyles[5]}
          aria-label={`Çizgi kalınlığı ${currentWidth}px`}
          title={`Kalınlık: ${currentWidth}px (Değiştirmek için dokun)`}
          tabIndex={isOpen && colorArcOpen ? 0 : -1}
          onClick={cycleWidth}
        >
          <span
            className="radial-fast-size-indicator"
            style={{
              width: tool === 'highlighter'
                ? (currentWidth < 11 ? 6 : currentWidth < 18 ? 10 : 14)
                : (currentWidth < 1.8 ? 6 : currentWidth < 3.2 ? 10 : 14),
              height: tool === 'highlighter'
                ? (currentWidth < 11 ? 6 : currentWidth < 18 ? 10 : 14)
                : (currentWidth < 1.8 ? 6 : currentWidth < 3.2 ? 10 : 14),
            }}
          />
        </button>

        {/* Arc Slot 7: Open Full 2D Spectrum Color Studio */}
        <button
          type="button"
          className="radial-fast-sw is-action"
          style={arcStyles[6]}
          aria-label="Gelişmiş renk stüdyosunu aç"
          title="Tüm Renkler (Renk Stüdyosu)"
          tabIndex={isOpen && colorArcOpen ? 0 : -1}
          onClick={() => {
            setColorArcOpen(false);
            setIsOpen(false);
            onOpenFullColorPicker();
          }}
        >
          <Palette className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Center Core Circular Button (No pulsing/blinking glow when closed!) */}
      <button
        type="button"
        className="radial-fast-core"
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Halka araç çubuğunu kapat' : 'Halka araç çubuğunu aç (çift dokun: son iki araç arasında geçiş, taşımak için sürükle)'}
        title={isOpen ? 'Kapat (taşımak için sürükle)' : 'Hızlı Araçlar (çift dokun: son iki araç, sürükle: kenara yapıştır)'}
        onPointerEnter={openOnPenHover}
        onPointerDown={handleCorePointerDown}
        onPointerMove={event => {
          if (dragRef.current) {
            handleCorePointerMove(event);
          } else {
            openOnPenHover(event);
          }
        }}
        onPointerUp={handleCorePointerUp}
        onPointerCancel={handleCorePointerUp}
      >
        <ActiveToolIcon aria-hidden="true" />
      </button>
    </div>
  );
});
FloatingFastToolbar.displayName = 'FloatingFastToolbar';
