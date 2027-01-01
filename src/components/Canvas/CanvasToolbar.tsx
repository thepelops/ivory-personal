import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenterHorizontal,
  ArrowLeft,
  Bold,
  BookOpen,
  BringToFront,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleDot,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePenLine,
  FileUp,
  Hand,
  Highlighter,
  ImagePlus,
  Italic,
  Lasso,
  LayoutGrid,
  List,
  ListTodo,
  Maximize2,
  Menu,
  Minus,
  MoreVertical,
  MousePointer2,
  MoveRight,
  PanelLeft,
  PanelRight,
  PanelTop,
  PenTool,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  SendToBack,
  Settings2,
  Sparkles,
  Square,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Note } from '../../types/note';
import type { ActiveFormatState, NotebookFormatCommand } from '../Notebook/NotebookPageEditor';
import { NOTEBOOK_FONT_SIZES } from '../Notebook/notebookTypography';
import {
  ERASER_SIZE_PRESETS,
  PEN_KIND_CALIBRATION,
  PEN_KIND_LIST,
  PRESSURE_CURVE_OPTIONS,
  type CanvasTool,
  type EraserMode,
  type PenKind,
  type PressureCurve,
} from './CanvasPopovers';
import { DEFAULT_PRESET_SLOTS, MAX_PRESET_SLOTS } from './colorPresets';
import { ShapeAssistIcon } from './FloatingFastToolbar';
import {
  EraserBlock,
  HighlighterNib,
  PenKindNib,
  ShapesRulerIcon,
} from './CanvasNibIcons';

export const STICKERS_LIST = ['🎀', '⭐', '💖', '📌', '✨', '💡', '🌸', '🐱', '🔥', '☕', '🎯', '🚀', '🍀', '🎨', '🧁'];
const SHAPE_TOOLS: readonly CanvasTool[] = ['rect', 'circle', 'line', 'arrow'];

const PEN_SIZES = [
  { value: 1.2, label: 'İnce', dot: 5 },
  { value: 2.2, label: 'Orta', dot: 8 },
  { value: 4.0, label: 'Kalın', dot: 12 },
] as const;

const HIGHLIGHTER_SIZES = [
  { value: 8, label: 'İnce', dot: 7 },
  { value: 14, label: 'Orta', dot: 11 },
  { value: 22, label: 'Kalın', dot: 15 },
] as const;

type LocalCanvasPdf = NonNullable<Note['localPdfs']>[number];
export type CanvasBarMenu = 'pen' | 'eraser' | 'shapes' | 'insert' | 'more' | null;
export type ToolbarDock = 'top' | 'left' | 'right';

const TOOLBAR_DOCK_STORAGE_KEY = 'ivory:canvas-toolbar-dock';

function readToolbarDock(): ToolbarDock {
  try {
    const saved = localStorage.getItem(TOOLBAR_DOCK_STORAGE_KEY);
    if (saved === 'left' || saved === 'right' || saved === 'top') return saved;
  } catch {
    /* ignore storage errors */
  }
  return 'top';
}

function writeToolbarDock(dock: ToolbarDock) {
  try {
    localStorage.setItem(TOOLBAR_DOCK_STORAGE_KEY, dock);
  } catch {
    /* ignore storage errors */
  }
}

const DOCK_OPTIONS: ReadonlyArray<{
  value: ToolbarDock;
  label: string;
  ariaLabel: string;
  title: string;
}> = [
  { value: 'top', label: 'Üst', ariaLabel: 'Araç çubuğunu üste al', title: 'Üste al' },
  { value: 'left', label: 'Sol', ariaLabel: 'Araç çubuğunu sola al', title: 'Sola al' },
  { value: 'right', label: 'Sağ', ariaLabel: 'Araç çubuğunu sağa al', title: 'Sağa al' },
];

function renderDockIcon(dock: ToolbarDock, className = 'w-3.5 h-3.5') {
  if (dock === 'left') return <PanelLeft className={className} aria-hidden="true" />;
  if (dock === 'right') return <PanelRight className={className} aria-hidden="true" />;
  return <PanelTop className={className} aria-hidden="true" />;
}

export interface NotebookToolbarNav {
  pageLabel: string;
  currentPage: number;
  totalPages: number;
  canPrev: boolean;
  canNext: boolean;
  disabled: boolean;
  showPages: boolean;
  onPrev: () => void;
  onNext: () => void;
  onJumpToPage: (targetPage: number) => void;
  onAddPages: () => void;
  onTogglePages: () => void;
  onOpenFont: () => void;
  onOpenPaper: () => void;
}

export interface CanvasToolbarProps {
  tool: CanvasTool;
  penKind: PenKind;
  penWidth: number;
  highlighterWidth: number;
  penPressure: boolean;
  pressureCurve: PressureCurve;
  stylusOnlyDraw: boolean;
  strokeSmoothing: number;
  shapeAssistEnabled: boolean;
  eraserMode?: EraserMode;
  eraserSize?: number;
  selectedPenColor: string;
  selectedStickyColor: string;
  rulerEnabled: boolean;
  multiSelectMode: boolean;
  lassoMode: boolean;
  selectedIds: string[];
  isSingleStickySelected: boolean;
  hasSelectedText: boolean;
  hasSelectedDrawing: boolean;
  hasElements: boolean;
  canUndo: boolean;
  canRedo: boolean;
  isNotebookMode: boolean;
  notebookNav?: NotebookToolbarNav;
  isPdfStudyMode?: boolean;
  activeFormat?: ActiveFormatState;
  notebookFontSize?: number;
  notebookTextColor?: string | null;
  zoom: number;
  pdfBusy: boolean;
  localPdfs: LocalCanvasPdf[];
  activePdf: string | null;
  activePdfPage: number;
  showColorPicker: boolean;
  showCanvasAppearance: boolean;
  openMenu: CanvasBarMenu;
  colorPickerButtonRef: React.RefObject<HTMLButtonElement | null>;

  // Immersive Architectural Rail props
  onBack?: () => void;
  onToggleNav?: () => void;
  title?: string;
  onChangeTitle?: (value: string) => void;
  railHidden?: boolean;
  onToggleRailHidden?: () => void;

  onSetOpenMenu: (menu: CanvasBarMenu) => void;
  onSelectTool: (tool: CanvasTool) => void;
  onFormatText?: (cmd: NotebookFormatCommand, value?: string) => void;
  onChangeNotebookFontSize?: (size: number) => void;
  onSelectPenKind: (kind: PenKind) => void;
  onChangePenWidth: (width: number) => void;
  onChangeHighlighterWidth: (width: number) => void;
  onTogglePenPressure: (enabled: boolean) => void;
  onChangePressureCurve: (curve: PressureCurve) => void;
  onToggleStylusOnlyDraw: (enabled: boolean) => void;
  onChangeStrokeSmoothing: (value: number) => void;
  onToggleShapeAssist: (enabled: boolean) => void;
  onChangeEraserMode?: (mode: EraserMode) => void;
  onChangeEraserSize?: (size: number) => void;
  onChooseQuickColor: (color: string) => void;
  onOpenColorPicker: () => void;
  presetSlots?: Array<string | null>;
  editingPresetSlotIndex?: number | null;
  onSelectPresetSlot?: (index: number) => void;
  onAddPresetSlot?: () => void;
  onEditPresetSlotColor?: (index: number, color: string) => void;
  onRemovePresetSlot?: (index: number) => void;
  onToggleRuler: () => void;
  onSetSelectionMode: (mode: 'single' | 'multi' | 'lasso') => void;

  onAddNoteEmbed: () => void;
  onChooseImage: () => void;
  onChoosePdf: () => void;
  onAddSticker: (emoji: string) => void;
  onGoToPdfPage: (pdfId: string, page: number, fitPage?: boolean) => void;
  onRemovePdf: (pdfId: string) => void;

  onUndo: () => void;
  onRedo: () => void;
  onToggleAppearance: () => void;
  onExportCanvas: () => void;
  onOpenPenSettings: () => void;
  onClearCanvas: () => void;

  onDuplicateSelection: () => void;
  onDeleteSelection: () => void;
  onReorderSelection: (front: boolean) => void;
  onRotateSelection: (degrees: number) => void;
  onAlignSelection: (axis: 'x' | 'y') => void;
  onResizeSelectedText: (delta: number) => void;
  onConvertInkToText: () => void;

  onZoomOut: () => void;
  onZoomReset: () => void;
  onZoomIn: () => void;
  onFitToView: () => void;
}

function useRovingToolbar(toolbarRef: React.RefObject<HTMLDivElement | null>, deps: readonly unknown[]) {
  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const buttons = Array.from(toolbar.querySelectorAll<HTMLButtonElement>('[data-bar-btn]'));
    if (!buttons.length) return;
    const hasFocusable = buttons.some(btn => !btn.disabled && btn.tabIndex === 0);
    if (!hasFocusable) {
      const firstEnabled = buttons.find(btn => !btn.disabled);
      buttons.forEach(btn => {
        btn.tabIndex = btn === firstEnabled ? 0 : -1;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolbarRef, ...deps]);

  const handleFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-bar-btn]');
    const toolbar = toolbarRef.current;
    if (!target || !toolbar) return;
    const buttons = Array.from(toolbar.querySelectorAll<HTMLButtonElement>('[data-bar-btn]'));
    buttons.forEach(btn => {
      btn.tabIndex = btn === target ? 0 : -1;
    });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const enabled = Array.from(toolbar.querySelectorAll<HTMLButtonElement>('[data-bar-btn]:not(:disabled)'));
    if (!enabled.length) return;
    const current = document.activeElement instanceof HTMLButtonElement ? enabled.indexOf(document.activeElement) : -1;
    let nextIndex = 0;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = current >= 0 ? (current + 1) % enabled.length : 0;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = current >= 0 ? (current - 1 + enabled.length) % enabled.length : enabled.length - 1;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = enabled.length - 1;

    event.preventDefault();
    event.stopPropagation();
    enabled.forEach((btn, idx) => {
      btn.tabIndex = idx === nextIndex ? 0 : -1;
    });
    enabled[nextIndex].focus();
  };

  return { handleFocus, handleKeyDown };
}

export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  tool,
  penKind,
  penWidth,
  highlighterWidth,
  penPressure,
  pressureCurve,
  stylusOnlyDraw,
  strokeSmoothing,
  shapeAssistEnabled,
  eraserMode = 'partial',
  eraserSize = 16,
  selectedPenColor,
  selectedStickyColor,
  rulerEnabled,
  multiSelectMode,
  lassoMode,
  selectedIds,
  isSingleStickySelected,
  hasSelectedText,
  hasSelectedDrawing,
  hasElements,
  canUndo,
  canRedo,
  isNotebookMode,
  notebookNav,
  isPdfStudyMode = false,
  activeFormat,
  notebookFontSize = 16,
  notebookTextColor,
  zoom,
  pdfBusy,
  localPdfs,
  activePdf,
  activePdfPage,
  showColorPicker,
  openMenu,
  colorPickerButtonRef,
  onBack,
  onToggleNav,
  title,
  onChangeTitle,
  railHidden = false,
  onToggleRailHidden,
  onSetOpenMenu,
  onSelectTool,
  onFormatText,
  onChangeNotebookFontSize,
  onSelectPenKind,
  onChangePenWidth,
  onChangeHighlighterWidth,
  onTogglePenPressure,
  onChangePressureCurve,
  onToggleStylusOnlyDraw,
  onChangeStrokeSmoothing,
  onToggleShapeAssist,
  onChangeEraserMode,
  onChangeEraserSize,
  onChooseQuickColor,
  onOpenColorPicker,
  presetSlots,
  editingPresetSlotIndex = null,
  onSelectPresetSlot,
  onAddPresetSlot,
  onToggleRuler,
  onSetSelectionMode,
  onAddNoteEmbed,
  onChooseImage,
  onChoosePdf,
  onAddSticker,
  onGoToPdfPage,
  onRemovePdf,
  onUndo,
  onRedo,
  onToggleAppearance,
  onExportCanvas,
  onOpenPenSettings,
  onClearCanvas,
  onDuplicateSelection,
  onDeleteSelection,
  onReorderSelection,
  onRotateSelection,
  onAlignSelection,
  onResizeSelectedText,
  onConvertInkToText,
  onZoomOut,
  onZoomReset,
  onZoomIn,
  onFitToView,
}) => {
  const barRef = useRef<HTMLDivElement | null>(null);
  const penButtonRefs = useRef<Partial<Record<PenKind, HTMLButtonElement | null>>>({});
  const eraserButtonRef = useRef<HTMLButtonElement | null>(null);
  const shapesButtonRef = useRef<HTMLButtonElement | null>(null);
  const insertButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const pageJumpButtonRef = useRef<HTMLButtonElement | null>(null);
  const pageJumpPopoverRef = useRef<HTMLDivElement | null>(null);
  const pageJumpInputRef = useRef<HTMLInputElement | null>(null);
  const scrubActiveRef = useRef(false);
  const scrubDirtyRef = useRef(false);

  const [showStickersInMenu, setShowStickersInMenu] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{ left: number; top: number }>({ left: 12, top: 52 });
  const [showPageJump, setShowPageJump] = useState(false);
  const [jumpInput, setJumpInput] = useState('1');
  const [scrubPage, setScrubPage] = useState(1);
  const [pageJumpPos, setPageJumpPos] = useState<{ left: number; top: number }>({ left: 12, top: 52 });
  const [availableWidth, setAvailableWidth] = useState<number>(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [dock, setDock] = useState<ToolbarDock>(() => readToolbarDock());
  const effectiveDock: ToolbarDock = dock;
  const isVerticalDock = effectiveDock === 'left' || effectiveDock === 'right';
  const handleSelectDock = useCallback((next: ToolbarDock) => {
    setDock(next);
    writeToolbarDock(next);
    onSetOpenMenu(null);
    setShowPageJump(false);
  }, [onSetOpenMenu]);
  const handleRevealAtDock = useCallback((next: ToolbarDock) => {
    setDock(next);
    writeToolbarDock(next);
    onSetOpenMenu(null);
    setShowPageJump(false);
    if (railHidden && onToggleRailHidden) onToggleRailHidden();
  }, [onSetOpenMenu, railHidden, onToggleRailHidden]);
  const isPhone = availableWidth <= 767;
  const isCompactLayout = isPhone;
  const { handleFocus, handleKeyDown } = useRovingToolbar(barRef, [isCompactLayout, isPdfStudyMode, isNotebookMode, tool, railHidden, effectiveDock]);

  useEffect(() => {
    const host = barRef.current?.parentElement;
    if (!host) return;
    const syncWidth = () => {
      const next = host.clientWidth || window.innerWidth;
      setAvailableWidth(prev => (Math.abs(prev - next) >= 4 ? next : prev));
    };
    syncWidth();
    const observer = new ResizeObserver(syncWidth);
    observer.observe(host);
    window.addEventListener('resize', syncWidth);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncWidth);
    };
  }, [railHidden]);

  const isShapeTool = SHAPE_TOOLS.includes(tool);
  const isWriteMode = isNotebookMode && tool === 'write';
  const isNarrowToolbar = availableWidth <= 1180;
  const showDesktopTitle = !isVerticalDock && availableWidth >= 1024 && !isNotebookMode && !isPdfStudyMode && typeof onChangeTitle === 'function';
  const showInlineSizeDots = !isWriteMode && availableWidth > 1180 && (tool === 'pen' || tool === 'highlighter' || isShapeTool);
  const showInsertButton = !isPhone;
  const isPanActive = tool === 'select' && !lassoMode && !multiSelectMode;
  const isLassoActive = tool === 'select' && lassoMode;
  const slots = presetSlots && presetSlots.length > 0 ? presetSlots.slice(0, MAX_PRESET_SLOTS) : DEFAULT_PRESET_SLOTS;

  const anchorColorPickerTo = (el: HTMLButtonElement) => {
    try {
      (colorPickerButtonRef as React.MutableRefObject<HTMLButtonElement | null>).current = el;
    } catch {
      /* ignore readonly ref */
    }
  };

  const activeColor = isWriteMode
    ? notebookTextColor || selectedPenColor
    : tool === 'sticky'
      ? selectedStickyColor
      : selectedPenColor;

  const keepEditorSelection = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (isWriteMode) event.preventDefault();
  };

  const stepNotebookFontSize = (delta: -1 | 1) => {
    if (!onChangeNotebookFontSize) return;
    const idx = NOTEBOOK_FONT_SIZES.indexOf(notebookFontSize as (typeof NOTEBOOK_FONT_SIZES)[number]);
    if (idx >= 0) {
      const nextIdx = Math.max(0, Math.min(NOTEBOOK_FONT_SIZES.length - 1, idx + delta));
      onChangeNotebookFontSize(NOTEBOOK_FONT_SIZES[nextIdx]);
      return;
    }
    const candidate = NOTEBOOK_FONT_SIZES.find(size => (delta > 0 ? size > notebookFontSize : size < notebookFontSize));
    if (candidate) onChangeNotebookFontSize(candidate);
  };

  const isHighlighter = tool === 'highlighter';
  const sizePresets = isHighlighter ? HIGHLIGHTER_SIZES : PEN_SIZES;
  const currentWidth = isHighlighter ? highlighterWidth : penWidth;
  const selectedPdf = localPdfs.find(pdf => pdf.id === activePdf) || localPdfs[0] || null;
  const showSelectionPill = selectedIds.length > 0 && !isSingleStickySelected;

  const updateMenuPosition = useCallback(() => {
    if (!openMenu) return;
    const penTrigger = penButtonRefs.current[penKind] || penButtonRefs.current.fineliner || null;
    const triggerMap: Record<Exclude<CanvasBarMenu, null>, HTMLButtonElement | null> = {
      pen: penTrigger,
      eraser: eraserButtonRef.current,
      shapes: shapesButtonRef.current,
      insert: insertButtonRef.current,
      more: moreButtonRef.current,
    };
    const trigger = triggerMap[openMenu] || moreButtonRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const menuEl = popoverRef.current;
    const vv = window.visualViewport;
    const vw = vv?.width || window.innerWidth;
    const vh = vv?.height || window.innerHeight;
    const ox = vv?.offsetLeft || 0;
    const oy = vv?.offsetTop || 0;

    const menuWidth = menuEl?.offsetWidth || (openMenu === 'pen' ? 320 : openMenu === 'eraser' ? 248 : 228);
    const menuHeight = menuEl?.offsetHeight || 240;

    let rawLeft: number;
    let top: number;
    if (isVerticalDock) {
      rawLeft = effectiveDock === 'left' ? rect.right + 8 : rect.left - menuWidth - 8;
      const centeredTop = rect.top + rect.height / 2 - menuHeight / 2;
      top = oy + Math.max(8, Math.min(centeredTop - oy, vh - menuHeight - 8));
    } else {
      const alignRight = openMenu === 'insert' || openMenu === 'more';
      rawLeft = alignRight ? rect.right - menuWidth : rect.left;
      top = rect.bottom + 6;
      if (top + menuHeight > oy + vh - 12 && rect.top - 6 - menuHeight >= oy + 12) {
        top = rect.top - 6 - menuHeight;
      } else {
        top = oy + Math.max(8, Math.min(top - oy, vh - menuHeight - 8));
      }
    }
    const left = ox + Math.max(8, Math.min(rawLeft - ox, vw - menuWidth - 8));

    setMenuPosition({ left, top });
  }, [openMenu, penKind, isVerticalDock, effectiveDock]);

  useLayoutEffect(() => {
    if (!openMenu) return;
    updateMenuPosition();
    const menuEl = popoverRef.current;
    const observer = menuEl ? new ResizeObserver(updateMenuPosition) : null;
    if (menuEl && observer) observer.observe(menuEl);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [openMenu, updateMenuPosition]);

  useEffect(() => {
    if (!openMenu) return;
    setShowPageJump(false);
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.canvas-menu-popover') || target.closest('.ivory-canvas-rail')) return;
      onSetOpenMenu(null);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSetOpenMenu(null);
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [openMenu, onSetOpenMenu]);

  useEffect(() => {
    if (!notebookNav || notebookNav.showPages || railHidden) {
      setShowPageJump(false);
    }
  }, [notebookNav?.showPages, notebookNav, railHidden]);

  const updatePageJumpPosition = useCallback(() => {
    if (!showPageJump) return;
    const trigger = pageJumpButtonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popEl = pageJumpPopoverRef.current;
    const vv = window.visualViewport;
    const vw = vv?.width || window.innerWidth;
    const vh = vv?.height || window.innerHeight;
    const ox = vv?.offsetLeft || 0;
    const oy = vv?.offsetTop || 0;
    const popWidth = popEl?.offsetWidth || 276;
    const popHeight = popEl?.offsetHeight || 196;

    let rawLeft: number;
    let top: number;
    if (isVerticalDock) {
      rawLeft = effectiveDock === 'left' ? rect.right + 8 : rect.left - popWidth - 8;
      const centeredTop = rect.top + rect.height / 2 - popHeight / 2;
      top = oy + Math.max(8, Math.min(centeredTop - oy, vh - popHeight - 8));
    } else {
      rawLeft = rect.left + rect.width / 2 - popWidth / 2;
      top = rect.bottom + 8;
      if (top + popHeight > oy + vh - 12 && rect.top - 8 - popHeight >= oy + 12) {
        top = rect.top - 8 - popHeight;
      } else {
        top = oy + Math.max(8, Math.min(top - oy, vh - popHeight - 8));
      }
    }
    const left = ox + Math.max(8, Math.min(rawLeft - ox, vw - popWidth - 8));
    setPageJumpPos({ left, top });
  }, [showPageJump, isVerticalDock, effectiveDock]);

  useLayoutEffect(() => {
    if (!showPageJump) return;
    updatePageJumpPosition();
    const popEl = pageJumpPopoverRef.current;
    const observer = popEl ? new ResizeObserver(updatePageJumpPosition) : null;
    if (popEl && observer) observer.observe(popEl);
    window.addEventListener('resize', updatePageJumpPosition);
    window.addEventListener('scroll', updatePageJumpPosition, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updatePageJumpPosition);
      window.removeEventListener('scroll', updatePageJumpPosition, true);
    };
  }, [showPageJump, updatePageJumpPosition]);

  useEffect(() => {
    if (!showPageJump) return;
    const current = notebookNav?.currentPage ?? 1;
    setJumpInput(String(current));
    setScrubPage(current);
    scrubActiveRef.current = false;
    scrubDirtyRef.current = false;
    const raf = requestAnimationFrame(() => {
      pageJumpInputRef.current?.focus();
      pageJumpInputRef.current?.select();
    });
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('.notebook-quick-jump-popover') || target.closest('.ivory-nb-pager-jump-btn')) return;
      setShowPageJump(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setShowPageJump(false);
        pageJumpButtonRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
    // Intentionally sync only when opening the popover.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPageJump]);

  const commitPageJump = useCallback((rawPage: number, closeAfter = true) => {
    if (!notebookNav) return;
    const maxPages = Math.max(1, notebookNav.totalPages);
    const clamped = Math.max(1, Math.min(maxPages, Math.round(rawPage)));
    if (closeAfter) setShowPageJump(false);
    setJumpInput(String(clamped));
    setScrubPage(clamped);
    scrubActiveRef.current = false;
    scrubDirtyRef.current = false;
    if (clamped !== notebookNav.currentPage) {
      notebookNav.onJumpToPage(clamped);
    }
  }, [notebookNav]);

  const handleJumpFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = Number.parseInt(jumpInput, 10);
    commitPageJump(Number.isFinite(parsed) ? parsed : scrubPage, true);
  };

  const commitScrubIfDirty = useCallback((targetValue?: number) => {
    if (!scrubDirtyRef.current) {
      scrubActiveRef.current = false;
      return;
    }
    const next = targetValue ?? scrubPage;
    commitPageJump(next, false);
  }, [commitPageJump, scrubPage]);

  const handleSelectShape = (shape: CanvasTool) => {
    onSelectTool(shape);
    onSetOpenMenu(null);
  };

  const handlePenDockClick = (kind: PenKind) => {
    if (tool === 'pen' && penKind === kind) {
      onSetOpenMenu(openMenu === 'pen' ? null : 'pen');
    } else {
      onSelectPenKind(kind);
      onSetOpenMenu(null);
    }
  };

  const handleEraserDockClick = () => {
    if (tool !== 'eraser') {
      onSelectTool('eraser');
      onSetOpenMenu(null);
    } else {
      onSetOpenMenu(openMenu === 'eraser' ? null : 'eraser');
    }
  };

  return (
    <>
      {railHidden ? (
        (onBack || onToggleRailHidden) && (
          <div className="ivory-rail-reveal-bar" role="toolbar" aria-label="Hızlı geri dön ve araç çubuğu">
            {onBack && (
              <button
                type="button"
                className="ivory-rail-reveal-btn"
                onClick={() => { onSetOpenMenu(null); onBack(); }}
                aria-label="Geri dön"
                title="Listeye dön"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            {onToggleRailHidden && (
              <button
                type="button"
                className="ivory-rail-reveal-btn"
                onClick={onToggleRailHidden}
                aria-label="Araç çubuğunu göster"
                title="Araç çubuğunu göster"
              >
                <Eye className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <span className="ivory-rail-reveal-sep" aria-hidden="true" />
            <div className="ivory-rail-reveal-docks" role="group" aria-label="Araç çubuğu konumu">
              {DOCK_OPTIONS.map(option => {
                const isActive = effectiveDock === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    className="ivory-rail-reveal-btn is-dock"
                    aria-pressed={isActive}
                    data-active={isActive ? 'true' : undefined}
                    onClick={() => handleRevealAtDock(option.value)}
                    aria-label={option.ariaLabel}
                    title={isActive ? `${option.label} — aç` : option.title}
                  >
                    {renderDockIcon(option.value, 'w-3.5 h-3.5')}
                  </button>
                );
              })}
            </div>
          </div>
        )
      ) : (
        <div
          ref={barRef}
          className={`ivory-canvas-rail${openMenu ? ' has-open-menu' : ''}${isNotebookMode || isPdfStudyMode ? ' is-embedded' : ''}${effectiveDock === 'left' ? ' is-dock-left is-dock-vertical' : effectiveDock === 'right' ? ' is-dock-right is-dock-vertical' : ''}`}
          data-dock={effectiveDock}
          role="toolbar"
          aria-orientation={isVerticalDock ? 'vertical' : 'horizontal'}
          aria-label="Tuval araç çubuğu"
          onFocus={handleFocus}
          onKeyDown={event => {
            if (event.key === 'Escape' && openMenu) {
              event.preventDefault();
              event.stopPropagation();
              onSetOpenMenu(null);
              return;
            }
            handleKeyDown(event);
          }}
        >
          {/* Zone 1: Left Navigation & Context */}
          <div className="ivory-rail-zone is-left">
            {onBack && (
              <button
                type="button"
                data-bar-btn
                className="ivory-rail-action"
                onClick={() => { onSetOpenMenu(null); onBack(); }}
                aria-label="Geri dön"
                title="Listeye dön"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            {onToggleNav && (
              <button
                type="button"
                data-bar-btn
                className="ivory-rail-action"
                onClick={() => { onSetOpenMenu(null); onToggleNav(); }}
                aria-label="Gezinmeyi aç"
                title="Çalışma alanı menüsü"
              >
                <Menu className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            {showDesktopTitle && (
              <input
                type="text"
                className="ivory-rail-title"
                aria-label="Tuval başlığı"
                value={title || ''}
                placeholder="Tuval başlığı"
                onChange={e => onChangeTitle(e.target.value.replace(/[\r\n]+/g, ' '))}
              />
            )}
            {notebookNav && (
              <div className="ivory-nb-pager" role="group" aria-label="Defter sayfa kontrolleri">
                <button
                  type="button"
                  data-bar-btn
                  className="ivory-rail-action ivory-nb-pager-btn"
                  disabled={notebookNav.disabled || !notebookNav.canPrev}
                  onClick={() => { onSetOpenMenu(null); notebookNav.onPrev(); }}
                  aria-label="Önceki sayfa"
                  title="Önceki sayfa"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  ref={pageJumpButtonRef}
                  data-bar-btn
                  className="ivory-nb-pager-label ivory-nb-pager-jump-btn tabular-nums"
                  disabled={notebookNav.disabled}
                  aria-expanded={showPageJump}
                  aria-haspopup="dialog"
                  aria-live="polite"
                  aria-label={`Sayfa ${notebookNav.pageLabel} — hızlı sayfa atla`}
                  title="Hızlı sayfa atla"
                  onClick={() => {
                    onSetOpenMenu(null);
                    setShowPageJump(prev => !prev);
                  }}
                >
                  {notebookNav.pageLabel}
                </button>
                <button
                  type="button"
                  data-bar-btn
                  className="ivory-rail-action ivory-nb-pager-btn"
                  disabled={notebookNav.disabled || !notebookNav.canNext}
                  onClick={() => { onSetOpenMenu(null); notebookNav.onNext(); }}
                  aria-label="Sonraki sayfa"
                  title="Sonraki sayfa"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-bar-btn
                  className="ivory-rail-action ivory-nb-pager-btn"
                  disabled={notebookNav.disabled}
                  onClick={() => { onSetOpenMenu(null); notebookNav.onAddPages(); }}
                  aria-label="Yeni 2 sayfa ekle"
                  title="Yeni 2 sayfa ekle"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {/* Zone 2: Center Architectural Nib Dock OR Notebook Write Controls */}
          <div className="ivory-rail-zone is-center">
            {isWriteMode ? (
              <>
                <div className="canvas-bar-group" role="group" aria-label="Defter modu">
                  <button
                    type="button"
                    data-bar-btn
                    className="ivory-rail-action"
                    aria-pressed={true}
                    data-active="true"
                    onClick={() => { onSetOpenMenu(null); onSelectTool('write'); }}
                    aria-label="Yaz"
                    title="Klavye ile yaz (W)"
                  >
                    <FilePenLine className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-bar-btn
                    className="ivory-rail-action"
                    aria-pressed={false}
                    onClick={() => { onSetOpenMenu(null); onSelectTool('pen'); }}
                    aria-label="Çizim moduna geç"
                    title="Çizim araçlarına geç (P)"
                  >
                    <PenTool className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-bar-btn
                    className="ivory-rail-action"
                    aria-pressed={false}
                    onClick={() => { onSetOpenMenu(null); onSelectTool('select'); }}
                    aria-label="Seç"
                    title="Seç ve taşı (V)"
                  >
                    <MousePointer2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {onFormatText && (
                  <div className="canvas-bar-group" role="group" aria-label="Metin stilleri">
                    <button type="button" data-bar-btn className="ivory-rail-action is-compact" aria-pressed={!!activeFormat?.bold} data-active={activeFormat?.bold ? 'true' : undefined} onMouseDown={keepEditorSelection} onClick={() => onFormatText('bold')} aria-label="Kalın" title="Kalın (Ctrl+B)"><Bold className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    <button type="button" data-bar-btn className="ivory-rail-action is-compact" aria-pressed={!!activeFormat?.italic} data-active={activeFormat?.italic ? 'true' : undefined} onMouseDown={keepEditorSelection} onClick={() => onFormatText('italic')} aria-label="İtalik" title="İtalik (Ctrl+I)"><Italic className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    <button type="button" data-bar-btn className="ivory-rail-action is-compact" aria-pressed={!!activeFormat?.underline} data-active={activeFormat?.underline ? 'true' : undefined} onMouseDown={keepEditorSelection} onClick={() => onFormatText('underline')} aria-label="Altı çizili" title="Altı çizili (Ctrl+U)"><Underline className="w-3.5 h-3.5" aria-hidden="true" /></button>
                    {!isPhone && (
                      <>
                        <button type="button" data-bar-btn className="ivory-rail-action is-compact" aria-pressed={!!activeFormat?.strike} data-active={activeFormat?.strike ? 'true' : undefined} onMouseDown={keepEditorSelection} onClick={() => onFormatText('strike')} aria-label="Üstü çizili" title="Üstü çizili"><Strikethrough className="w-3.5 h-3.5" aria-hidden="true" /></button>
                        <button type="button" data-bar-btn className="ivory-rail-action is-compact" aria-pressed={!!activeFormat?.highlight} data-active={activeFormat?.highlight ? 'true' : undefined} onMouseDown={keepEditorSelection} onClick={() => onFormatText('highlight', 'yellow')} aria-label="Metni vurgula" title="Vurgula"><Highlighter className="w-3.5 h-3.5" aria-hidden="true" /></button>
                        <button type="button" data-bar-btn className="ivory-rail-action is-compact" aria-pressed={!!activeFormat?.bullet} data-active={activeFormat?.bullet ? 'true' : undefined} onMouseDown={keepEditorSelection} onClick={() => onFormatText('bullet')} aria-label="Madde listesi" title="Madde listesi"><List className="w-3.5 h-3.5" aria-hidden="true" /></button>
                        <button type="button" data-bar-btn className="ivory-rail-action is-compact" aria-pressed={!!activeFormat?.todo} data-active={activeFormat?.todo ? 'true' : undefined} onMouseDown={keepEditorSelection} onClick={() => onFormatText('todo')} aria-label="Yapılacak kutusu" title="Yapılacak kutusu"><ListTodo className="w-3.5 h-3.5" aria-hidden="true" /></button>
                      </>
                    )}
                  </div>
                )}

                {onChangeNotebookFontSize && (
                  <div className="canvas-bar-group" role="group" aria-label="Yazı boyutu">
                    <button type="button" data-bar-btn className="ivory-rail-action is-compact" disabled={notebookFontSize <= NOTEBOOK_FONT_SIZES[0]} onMouseDown={keepEditorSelection} onClick={() => stepNotebookFontSize(-1)} aria-label="Yazı boyutunu küçült">A−</button>
                    <span className="ivory-rail-readout tabular-nums">{notebookFontSize}</span>
                    <button type="button" data-bar-btn className="ivory-rail-action is-compact" disabled={notebookFontSize >= NOTEBOOK_FONT_SIZES[NOTEBOOK_FONT_SIZES.length - 1]} onMouseDown={keepEditorSelection} onClick={() => stepNotebookFontSize(1)} aria-label="Yazı boyutunu büyüt">A+</button>
                  </div>
                )}
              </>
            ) : (
              <>
                {isNotebookMode && (
                  <button
                    type="button"
                    data-bar-btn
                    className="ivory-rail-action"
                    aria-pressed={false}
                    onClick={() => { onSetOpenMenu(null); onSelectTool('write'); }}
                    aria-label="Klavye ile yaz"
                    title="Klavye ile yaz (W)"
                  >
                    <FilePenLine className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}

                {/* Precision Architectural Nib Dock — mobile single-row order (T-15 / K-01), full 5 nibs on tablet/desktop */}
                <div className="ivory-nib-dock" role="group" aria-label="Çizim araçları">
                  {isPhone ? (
                    <>
                      <button
                        type="button"
                        data-bar-btn
                        className="ivory-rail-action"
                        aria-pressed={isPanActive}
                        data-active={isPanActive ? 'true' : undefined}
                        onClick={() => { onSetOpenMenu(null); onSetSelectionMode('single'); }}
                        aria-label="El / Kaydır"
                        title="El / Kaydır (V)"
                      >
                        <Hand className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        data-bar-btn
                        className="ivory-rail-action"
                        aria-pressed={isLassoActive}
                        data-active={isLassoActive ? 'true' : undefined}
                        onClick={() => { onSetOpenMenu(null); onSetSelectionMode(isLassoActive ? 'single' : 'lasso'); }}
                        aria-label="Seç / Kement"
                        title="Seç / Kement"
                      >
                        <Lasso className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        ref={node => { penButtonRefs.current[penKind] = node; }}
                        data-bar-btn
                        className="ivory-nib-btn"
                        aria-pressed={tool === 'pen'}
                        aria-expanded={openMenu === 'pen'}
                        aria-haspopup="menu"
                        data-active={tool === 'pen' ? 'true' : undefined}
                        onClick={() => handlePenDockClick(penKind)}
                        aria-label={`Kalem (${PEN_KIND_CALIBRATION[penKind].label})`}
                        title={`Kalem (${PEN_KIND_CALIBRATION[penKind].label}) — ayarlar için tekrar dokun`}
                      >
                        <PenKindNib kind={penKind} inkColor={selectedPenColor} className="ivory-nib-svg" />
                      </button>

                      <button
                        type="button"
                        data-bar-btn
                        className="ivory-nib-btn"
                        aria-pressed={tool === 'highlighter'}
                        data-active={tool === 'highlighter' ? 'true' : undefined}
                        onClick={() => { onSetOpenMenu(null); onSelectTool('highlighter'); }}
                        aria-label="Fosforlu kalem"
                        title="Fosforlu kalem (H)"
                      >
                        <HighlighterNib inkColor={selectedPenColor} className="ivory-nib-svg" />
                      </button>

                      <button
                        type="button"
                        ref={eraserButtonRef}
                        data-bar-btn
                        className="ivory-nib-btn"
                        aria-pressed={tool === 'eraser'}
                        aria-expanded={tool === 'eraser' && openMenu === 'eraser'}
                        aria-haspopup="menu"
                        data-active={tool === 'eraser' ? 'true' : undefined}
                        onClick={handleEraserDockClick}
                        aria-label="Silgi"
                        title="Silgi (E) — mod ve boyut için tekrar dokun"
                      >
                        <EraserBlock className="ivory-nib-svg" />
                      </button>

                      <button
                        type="button"
                        ref={shapesButtonRef}
                        data-bar-btn
                        className="ivory-rail-action"
                        aria-pressed={isShapeTool}
                        data-active={isShapeTool || openMenu === 'shapes' ? 'true' : undefined}
                        aria-expanded={openMenu === 'shapes'}
                        aria-haspopup="menu"
                        onClick={() => onSetOpenMenu(openMenu === 'shapes' ? null : 'shapes')}
                        aria-label="Şekiller ve cetvel"
                        title="Şekiller & Cetvel"
                      >
                        <ShapesRulerIcon className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        data-bar-btn
                        className="ivory-rail-action"
                        aria-pressed={tool === 'text'}
                        data-active={tool === 'text' ? 'true' : undefined}
                        onClick={() => { onSetOpenMenu(null); onSelectTool('text'); }}
                        aria-label="Metin kutusu"
                        title="Metin kutusu (T)"
                      >
                        <Type className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        data-bar-btn
                        className="ivory-rail-action"
                        aria-pressed={tool === 'sticky'}
                        data-active={tool === 'sticky' ? 'true' : undefined}
                        onClick={() => { onSetOpenMenu(null); onSelectTool('sticky'); }}
                        aria-label="Yapışkan not"
                        title="Yapışkan not"
                      >
                        <StickyNote className="w-4 h-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        ref={insertButtonRef}
                        data-bar-btn
                        className="ivory-rail-action"
                        data-active={openMenu === 'insert' ? 'true' : undefined}
                        aria-expanded={openMenu === 'insert'}
                        aria-haspopup="menu"
                        onClick={() => {
                          setShowStickersInMenu(false);
                          onSetOpenMenu(openMenu === 'insert' ? null : 'insert');
                        }}
                        aria-label="Ekle"
                        title="Ekle (Görsel, PDF, Çıkartma, Not)"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <>
                      {PEN_KIND_LIST.map(kind => {
                        const info = PEN_KIND_CALIBRATION[kind];
                        const isActive = tool === 'pen' && penKind === kind;
                        return (
                          <button
                            key={kind}
                            type="button"
                            ref={node => { penButtonRefs.current[kind] = node; }}
                            data-bar-btn
                            className="ivory-nib-btn"
                            aria-pressed={isActive}
                            aria-expanded={isActive && openMenu === 'pen'}
                            aria-haspopup="menu"
                            data-active={isActive ? 'true' : undefined}
                            onClick={() => handlePenDockClick(kind)}
                            aria-label={info.label}
                            title={`${info.label} — ayarlar için tekrar tıkla`}
                          >
                            <PenKindNib kind={kind} inkColor={selectedPenColor} className="ivory-nib-svg" />
                          </button>
                        );
                      })}

                      {/* Highlighter */}
                      <button
                        type="button"
                        data-bar-btn
                        className="ivory-nib-btn"
                        aria-pressed={tool === 'highlighter'}
                        data-active={tool === 'highlighter' ? 'true' : undefined}
                        onClick={() => { onSetOpenMenu(null); onSelectTool('highlighter'); }}
                        aria-label="Fosforlu kalem"
                        title="Fosforlu kalem (H)"
                      >
                        <HighlighterNib inkColor={selectedPenColor} className="ivory-nib-svg" />
                      </button>

                      {/* Eraser (click when active opens eraser mode & size popover) */}
                      <button
                        type="button"
                        ref={eraserButtonRef}
                        data-bar-btn
                        className="ivory-nib-btn"
                        aria-pressed={tool === 'eraser'}
                        aria-expanded={tool === 'eraser' && openMenu === 'eraser'}
                        aria-haspopup="menu"
                        data-active={tool === 'eraser' ? 'true' : undefined}
                        onClick={handleEraserDockClick}
                        aria-label="Silgi"
                        title="Silgi (E) — mod ve boyut için tekrar tıkla"
                      >
                        <EraserBlock className="ivory-nib-svg" />
                      </button>

                      {/* Select / Pan */}
                      <button
                        type="button"
                        data-bar-btn
                        className="ivory-rail-action"
                        aria-pressed={isPanActive}
                        data-active={isPanActive ? 'true' : undefined}
                        onClick={() => { onSetOpenMenu(null); onSetSelectionMode('single'); }}
                        aria-label="Seç ve taşı"
                        title="Seç ve taşı / El (V)"
                      >
                        <MousePointer2 className="w-4 h-4" aria-hidden="true" />
                      </button>

                      {/* Lasso selection */}
                      <button
                        type="button"
                        data-bar-btn
                        className="ivory-rail-action"
                        aria-pressed={isLassoActive}
                        data-active={isLassoActive ? 'true' : undefined}
                        onClick={() => { onSetOpenMenu(null); onSetSelectionMode(isLassoActive ? 'single' : 'lasso'); }}
                        aria-label="Kement seçim"
                        title="Kement seçim (serbest çizerek seç)"
                      >
                        <Lasso className="w-4 h-4" aria-hidden="true" />
                      </button>

                      {/* Shapes & Ruler */}
                      <button
                        type="button"
                        ref={shapesButtonRef}
                        data-bar-btn
                        className="ivory-rail-action"
                        aria-pressed={isShapeTool}
                        data-active={isShapeTool || openMenu === 'shapes' ? 'true' : undefined}
                        aria-expanded={openMenu === 'shapes'}
                        aria-haspopup="menu"
                        onClick={() => onSetOpenMenu(openMenu === 'shapes' ? null : 'shapes')}
                        aria-label="Şekiller ve cetvel"
                        title="Şekiller & Cetvel (R, O, L, A)"
                      >
                        <ShapesRulerIcon className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>

                <span className="ivory-rail-sep" role="separator" aria-orientation={isVerticalDock ? 'horizontal' : 'vertical'} />

                {/* Circular Color Preset Wells */}
                <div className="ivory-ink-wells" role="group" aria-label="Mürekkep renkleri">
                  {!isPhone && slots.map((slot, index) => {
                    const isEditing = editingPresetSlotIndex === index && showColorPicker;
                    if (slot === null) {
                      return (
                        <button
                          key={`empty-slot-${index}`}
                          type="button"
                          data-bar-btn
                          className={`ivory-ink-well is-empty${isEditing ? ' is-editing' : ''}`}
                          aria-label={`Boş renk ön ayarı #${index + 1}`}
                          title={`Boş ön ayar #${index + 1} — renk seçmek için tıkla`}
                          aria-pressed={isEditing}
                          onMouseDown={keepEditorSelection}
                          onClick={event => {
                            anchorColorPickerTo(event.currentTarget);
                            onSelectPresetSlot?.(index);
                            if (!showColorPicker) onOpenColorPicker();
                          }}
                        >
                          <Plus className="w-2.5 h-2.5" aria-hidden="true" />
                        </button>
                      );
                    }
                    const isActive = activeColor.toUpperCase() === slot.toUpperCase();
                    return (
                      <button
                        key={`preset-slot-${index}`}
                        type="button"
                        data-bar-btn
                        className={`ivory-ink-well${isEditing ? ' is-editing' : ''}`}
                        style={{ backgroundColor: slot }}
                        aria-pressed={isActive}
                        data-active={isActive ? 'true' : undefined}
                        onMouseDown={keepEditorSelection}
                        onClick={event => {
                          if (!isActive) {
                            if (onSelectPresetSlot) onSelectPresetSlot(index);
                            else onChooseQuickColor(slot);
                          } else {
                            anchorColorPickerTo(event.currentTarget);
                            onSelectPresetSlot?.(index);
                            if (!showColorPicker) onOpenColorPicker();
                          }
                        }}
                        aria-label={`Renk ön ayarı #${index + 1} (${slot})`}
                        title={isActive ? `${slot} — rengi düzenlemek için tıkla` : slot}
                      />
                    );
                  })}
                  {slots.length < MAX_PRESET_SLOTS && (
                    <button
                      type="button"
                      data-bar-btn
                      className="ivory-ink-well is-add"
                      onMouseDown={keepEditorSelection}
                      onClick={event => {
                        anchorColorPickerTo(event.currentTarget);
                        onAddPresetSlot?.();
                        if (!showColorPicker) onOpenColorPicker();
                      }}
                      aria-label="Renk ön ayarı ekle"
                      title="Renk ön ayarı ekle"
                    >
                      <Plus className="w-2.5 h-2.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    data-bar-btn
                    ref={colorPickerButtonRef}
                    data-canvas-color-trigger
                    className="ivory-ink-well is-spectrum"
                    style={isPhone ? { backgroundColor: activeColor } : undefined}
                    aria-expanded={showColorPicker}
                    onMouseDown={keepEditorSelection}
                    onClick={event => {
                      anchorColorPickerTo(event.currentTarget);
                      onOpenColorPicker();
                    }}
                    aria-label="Renk stüdyosu"
                    title="Renk stüdyosu"
                  />
                </div>

                {/* Inline Size Presets (Desktop >= 1040px) */}
                {showInlineSizeDots && (
                  <div className="ivory-size-group" role="group" aria-label="Çizgi kalınlığı">
                    {sizePresets.map((preset, idx) => {
                      const prevMid = idx === 0 ? -Infinity : (sizePresets[idx - 1].value + preset.value) / 2;
                      const nextMid = idx === sizePresets.length - 1 ? Infinity : (preset.value + sizePresets[idx + 1].value) / 2;
                      const isSelected = currentWidth >= prevMid && currentWidth < nextMid;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          data-bar-btn
                          className="ivory-size-btn"
                          aria-pressed={isSelected}
                          data-active={isSelected ? 'true' : undefined}
                          onClick={() => (isHighlighter ? onChangeHighlighterWidth(preset.value) : onChangePenWidth(preset.value))}
                          aria-label={`${preset.label} kalınlık (${preset.value}px)`}
                          title={`${preset.label} (${preset.value}px)`}
                        >
                          <span style={{ width: preset.dot, height: preset.dot }} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Zone 3: Right Actions */}
          <div className="ivory-rail-zone is-right">
            <button
              type="button"
              data-bar-btn
              className="ivory-rail-action"
              onMouseDown={keepEditorSelection}
              onClick={() => { onSetOpenMenu(null); onUndo(); }}
              disabled={!canUndo}
              aria-label="Geri al"
              title="Geri Al (Ctrl+Z)"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-bar-btn
              className="ivory-rail-action"
              onMouseDown={keepEditorSelection}
              onClick={() => { onSetOpenMenu(null); onRedo(); }}
              disabled={!canRedo}
              aria-label="Yinele"
              title="Yinele (Ctrl+Y)"
            >
              <Redo2 className="w-4 h-4" aria-hidden="true" />
            </button>

            {showInsertButton && (
              <button
                type="button"
                ref={insertButtonRef}
                data-bar-btn
                className="ivory-rail-action"
                data-active={openMenu === 'insert' ? 'true' : undefined}
                aria-expanded={openMenu === 'insert'}
                aria-haspopup="menu"
                onClick={() => {
                  setShowStickersInMenu(false);
                  onSetOpenMenu(openMenu === 'insert' ? null : 'insert');
                }}
                aria-label="Ekle"
                title="Ekle (Metin, Görsel, Not, PDF)"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            {notebookNav && (
              <button
                type="button"
                data-bar-btn
                className="ivory-rail-action"
                aria-pressed={notebookNav.showPages}
                data-active={notebookNav.showPages ? 'true' : undefined}
                onClick={() => { onSetOpenMenu(null); notebookNav.onTogglePages(); }}
                aria-label="Sayfalar"
                title="Sayfalar"
              >
                <BookOpen className="w-4 h-4" aria-hidden="true" />
              </button>
            )}

            {(!isNarrowToolbar || isVerticalDock) && (
              <div className="ivory-dock-switcher" role="group" aria-label="Araç çubuğu konumu">
                {DOCK_OPTIONS.map(option => {
                  const isActive = effectiveDock === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      data-bar-btn
                      className="ivory-rail-action ivory-dock-btn"
                      aria-pressed={isActive}
                      data-active={isActive ? 'true' : undefined}
                      onClick={() => handleSelectDock(option.value)}
                      aria-label={option.ariaLabel}
                      title={option.title}
                    >
                      {renderDockIcon(option.value, 'w-3.5 h-3.5')}
                    </button>
                  );
                })}
              </div>
            )}

            {onToggleRailHidden && (!isNarrowToolbar || isVerticalDock) && (
              <button
                type="button"
                data-bar-btn
                className="ivory-rail-action ivory-rail-zen-btn"
                onClick={() => { onSetOpenMenu(null); onToggleRailHidden(); }}
                aria-label="Araç çubuğunu gizle"
                title="Araç çubuğunu gizle (Zen)"
              >
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              ref={moreButtonRef}
              data-bar-btn
              className="ivory-rail-action"
              data-active={openMenu === 'more' ? 'true' : undefined}
              aria-expanded={openMenu === 'more'}
              aria-haspopup="menu"
              onClick={() => onSetOpenMenu(openMenu === 'more' ? null : 'more')}
              aria-label="Diğer araçlar"
              title="Diğer araçlar ve ayarlar"
            >
              <MoreVertical className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Quiet Bottom-Left Micro-HUD (Zoom - / % / + / Fit + Stylus / Shape Assist badges) */}
      <div className="ivory-canvas-hud" role="group" aria-label="Tuval durumu">
        <button
          type="button"
          className="ivory-hud-btn ivory-hud-zoom-step"
          onClick={onZoomOut}
          aria-label="Uzaklaştır"
          title="Uzaklaştır (Ctrl -)"
        >
          <Minus className="w-3 h-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ivory-hud-btn tabular-nums"
          onClick={zoom === 1 ? onFitToView : onZoomReset}
          aria-label={`Yakınlaştırma yüzde ${Math.round(zoom * 100)} — sıfırlamak için dokun`}
          title="100% / Sığdır (Ctrl 0)"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          className="ivory-hud-btn ivory-hud-zoom-step"
          onClick={onZoomIn}
          aria-label="Yakınlaştır"
          title="Yakınlaştır (Ctrl +)"
        >
          <Plus className="w-3 h-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ivory-hud-btn ivory-hud-zoom-step"
          onClick={onFitToView}
          aria-label="Sayfayı veya içeriği sığdır"
          title="Sığdır (Ctrl 1)"
        >
          <Maximize2 className="w-3 h-3" aria-hidden="true" />
        </button>
        {stylusOnlyDraw && (
          <button
            type="button"
            className="ivory-hud-btn is-accent"
            onClick={() => onToggleStylusOnlyDraw(false)}
            aria-label="Yalnızca kalem modu açık — kapatmak için dokun"
            title="Avuç Reddi (Yalnızca Kalem) AÇIK"
          >
            <Hand className="w-3 h-3" aria-hidden="true" />
            <span>Kalem</span>
          </button>
        )}
        {shapeAssistEnabled && (
          <button
            type="button"
            className="ivory-hud-btn is-accent"
            onClick={() => onToggleShapeAssist(false)}
            aria-label="Şekil asistanı açık — kapatmak için dokun"
            title="Şekil Asistanı AÇIK"
          >
            <ShapeAssistIcon className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Portaled Dropdown Menus */}
      {showPageJump && notebookNav && createPortal(
        <div
          ref={pageJumpPopoverRef}
          data-canvas-ui
          className="notebook-quick-jump-popover"
          role="dialog"
          aria-label="Hızlı Sayfa Atlama"
          style={{
            position: 'fixed',
            left: pageJumpPos.left,
            top: pageJumpPos.top,
            zIndex: 10000,
            background: 'var(--chrome)',
            border: '1px solid var(--border-strong)',
            borderTop: '2px solid var(--accent-primary)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          <div className="notebook-quick-jump-head">
            <strong>Hızlı Sayfa Atlama</strong>
            <span className="tabular-nums">{notebookNav.pageLabel}</span>
          </div>

          <form className="notebook-quick-jump-form" onSubmit={handleJumpFormSubmit}>
            <input
              ref={pageJumpInputRef}
              type="number"
              inputMode="numeric"
              min={1}
              max={Math.max(1, notebookNav.totalPages)}
              value={jumpInput}
              onChange={event => {
                const raw = event.target.value;
                setJumpInput(raw);
                const parsed = Number.parseInt(raw, 10);
                if (Number.isFinite(parsed)) {
                  setScrubPage(Math.max(1, Math.min(Math.max(1, notebookNav.totalPages), parsed)));
                }
              }}
              aria-label="Atlanacak sayfa numarası"
              className="notebook-quick-jump-input tabular-nums"
            />
            <button
              type="submit"
              className="notebook-quick-jump-go"
              disabled={notebookNav.disabled}
            >
              Git
            </button>
          </form>

          <div className="notebook-quick-jump-scrubber">
            <div className="notebook-quick-jump-scrubber-head">
              <span>Sayfa Kaydırıcı</span>
              <output className="tabular-nums">{scrubPage} / {notebookNav.totalPages}</output>
            </div>
            <input
              type="range"
              min={1}
              max={Math.max(1, notebookNav.totalPages)}
              step={1}
              value={Math.max(1, Math.min(Math.max(1, notebookNav.totalPages), scrubPage))}
              disabled={notebookNav.disabled || notebookNav.totalPages <= 1}
              aria-label="Sayfa kaydırıcı"
              className="notebook-quick-jump-range"
              onPointerDown={() => { scrubActiveRef.current = true; }}
              onKeyDown={event => {
                if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
                  scrubActiveRef.current = true;
                }
              }}
              onChange={event => {
                const next = Number(event.target.value);
                if (!Number.isFinite(next)) return;
                setScrubPage(next);
                setJumpInput(String(next));
                scrubDirtyRef.current = true;
              }}
              onPointerUp={event => {
                const next = Number((event.target as HTMLInputElement).value);
                commitScrubIfDirty(Number.isFinite(next) ? next : undefined);
              }}
              onPointerCancel={() => {
                scrubActiveRef.current = false;
                scrubDirtyRef.current = false;
              }}
              onKeyUp={event => {
                if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
                  const next = Number((event.target as HTMLInputElement).value);
                  commitScrubIfDirty(Number.isFinite(next) ? next : undefined);
                }
              }}
              onBlur={() => {
                if (scrubDirtyRef.current) commitScrubIfDirty();
              }}
            />
          </div>

          <div className="notebook-quick-jump-shortcuts" role="group" aria-label="Hızlı atlama kısayolları">
            <button
              type="button"
              className="notebook-quick-jump-shortcut tabular-nums"
              disabled={notebookNav.disabled || !notebookNav.canPrev}
              onClick={() => commitPageJump(1, true)}
            >
              İlk (1)
            </button>
            <button
              type="button"
              className="notebook-quick-jump-shortcut tabular-nums"
              disabled={notebookNav.disabled || !notebookNav.canNext}
              onClick={() => commitPageJump(notebookNav.totalPages, true)}
            >
              Son ({notebookNav.totalPages})
            </button>
          </div>
        </div>,
        document.body
      )}

      {openMenu === 'pen' && createPortal(
        <div
          ref={popoverRef}
          data-canvas-ui
          className="canvas-menu-popover canvas-pen-popover"
          role="menu"
          aria-label="Kalem seçenekleri"
          style={{ position: 'fixed', left: menuPosition.left, top: menuPosition.top, zIndex: 9999 }}
        >
          <div className="canvas-menu-section-title">Kalem Ucu</div>
          <div className="canvas-pen-kind-grid-5" role="group" aria-label="Kalem türleri">
            {PEN_KIND_LIST.map(kind => {
              const info = PEN_KIND_CALIBRATION[kind];
              const active = penKind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  aria-label={info.label}
                  data-active={active ? 'true' : undefined}
                  className="canvas-pen-tile"
                  onClick={() => onSelectPenKind(kind)}
                >
                  <PenKindNib kind={kind} inkColor={selectedPenColor} className="canvas-pen-tile-nib" />
                  <span>{info.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="canvas-menu-sep" role="separator" />

          <div className="canvas-menu-control">
            <div className="flex items-center justify-between text-xs mb-1">
              <span>Kalınlık</span>
              <output className="tabular-nums text-[var(--text-muted)]">{Number(penWidth.toFixed(2))}px</output>
            </div>
            <input
              type="range"
              min={PEN_KIND_CALIBRATION[penKind]?.minWidth ?? 0.5}
              max={PEN_KIND_CALIBRATION[penKind]?.maxWidth ?? 12}
              step={0.25}
              value={penWidth}
              onChange={event => onChangePenWidth(Number(event.target.value))}
              aria-label="Hassas kalem kalınlığı"
              className="w-full accent-[var(--accent-primary)]"
            />
          </div>

          <div className="canvas-menu-control">
            <div className="flex items-center justify-between text-xs mb-1">
              <span>Yumuşatma</span>
              <span className="text-[var(--text-muted)]">{['Kapalı', 'Orta', 'Güçlü'][strokeSmoothing]}</span>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={1}
              value={strokeSmoothing}
              onChange={event => onChangeStrokeSmoothing(Number(event.target.value))}
              aria-label="Çizgi yumuşatma"
              className="w-full accent-[var(--accent-primary)]"
            />
          </div>

          <label className="canvas-menu-toggle">
            <span>Basınç hassasiyeti</span>
            <input
              type="checkbox"
              checked={penPressure}
              onChange={event => onTogglePenPressure(event.target.checked)}
              className="canvas-sharp-check"
            />
          </label>

          {penPressure && (
            <div className="canvas-menu-control" style={{ paddingTop: 2 }}>
              <div className="canvas-curve-row" role="group" aria-label="Basınç eğrisi">
                {PRESSURE_CURVE_OPTIONS.map(option => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={pressureCurve === option.value}
                    data-active={pressureCurve === option.value ? 'true' : undefined}
                    className="canvas-segment-btn"
                    onClick={() => onChangePressureCurve(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="canvas-menu-sep" role="separator" />

          <div className="canvas-menu-compact-toggles">
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={stylusOnlyDraw}
              data-active={stylusOnlyDraw ? 'true' : undefined}
              className="canvas-segment-btn"
              onClick={() => onToggleStylusOnlyDraw(!stylusOnlyDraw)}
            >
              Avuç Reddi
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={shapeAssistEnabled}
              data-active={shapeAssistEnabled ? 'true' : undefined}
              className="canvas-segment-btn"
              onClick={() => onToggleShapeAssist(!shapeAssistEnabled)}
            >
              Şekil Asistanı
            </button>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => { onOpenPenSettings(); onSetOpenMenu(null); }}
          >
            <Settings2 className="w-4 h-4" aria-hidden="true" />
            <span>Kısayollar ve stylus ayarları…</span>
          </button>
        </div>,
        document.body
      )}

      {openMenu === 'eraser' && createPortal(
        <div
          ref={popoverRef}
          data-canvas-ui
          className="canvas-menu-popover canvas-eraser-popover"
          role="menu"
          aria-label="Silgi seçenekleri"
          style={{ position: 'fixed', left: menuPosition.left, top: menuPosition.top, zIndex: 9999 }}
        >
          <div className="canvas-menu-section-title">Silgi Modu</div>
          <div className="canvas-eraser-modes" role="group" aria-label="Silgi modu">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={eraserMode === 'object'}
              data-active={eraserMode === 'object' ? 'true' : undefined}
              className="canvas-eraser-mode-btn"
              onClick={() => onChangeEraserMode?.('object')}
            >
              <strong>Nesne Silgisi</strong>
              <span>Tüm çizgiyi siler</span>
            </button>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={eraserMode === 'partial'}
              data-active={eraserMode === 'partial' ? 'true' : undefined}
              className="canvas-eraser-mode-btn"
              onClick={() => onChangeEraserMode?.('partial')}
            >
              <strong>Kısmi Silgi</strong>
              <span>Dokunulan kısmı siler</span>
            </button>
          </div>

          <div className="canvas-menu-sep" role="separator" />

          <div className="canvas-menu-section-title">Boyut</div>
          <div className="canvas-eraser-sizes" role="group" aria-label="Silgi boyutu">
            {ERASER_SIZE_PRESETS.map(preset => {
              const active = Math.abs(eraserSize - preset.value) < 2;
              const dotPx = Math.max(8, Math.min(26, Math.round(preset.value * 0.56)));
              return (
                <button
                  key={preset.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  data-active={active ? 'true' : undefined}
                  className="canvas-eraser-size-btn"
                  onClick={() => onChangeEraserSize?.(preset.value)}
                >
                  <span className="canvas-eraser-dot-slot" aria-hidden="true">
                    <span className="canvas-eraser-dot" style={{ width: dotPx, height: dotPx }} />
                  </span>
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>,
        document.body
      )}

      {openMenu === 'shapes' && createPortal(
        <div
          ref={popoverRef}
          data-canvas-ui
          className="canvas-menu-popover"
          role="menu"
          aria-label="Şekil seçenekleri"
          style={{ position: 'fixed', left: menuPosition.left, top: menuPosition.top, zIndex: 9999 }}
        >
          <button type="button" role="menuitem" data-active={tool === 'rect' ? 'true' : undefined} onClick={() => handleSelectShape('rect')}>
            <Square className="w-4 h-4" aria-hidden="true" />
            <span>Dikdörtgen<span className="canvas-shortcut-hint"> (R)</span></span>
          </button>
          <button type="button" role="menuitem" data-active={tool === 'circle' ? 'true' : undefined} onClick={() => handleSelectShape('circle')}>
            <Circle className="w-4 h-4" aria-hidden="true" />
            <span>Elips<span className="canvas-shortcut-hint"> (O)</span></span>
          </button>
          <button type="button" role="menuitem" data-active={tool === 'line' ? 'true' : undefined} onClick={() => handleSelectShape('line')}>
            <Minus className="w-4 h-4" aria-hidden="true" />
            <span>Çizgi<span className="canvas-shortcut-hint"> (L)</span></span>
          </button>
          <button type="button" role="menuitem" data-active={tool === 'arrow' ? 'true' : undefined} onClick={() => handleSelectShape('arrow')}>
            <MoveRight className="w-4 h-4" aria-hidden="true" />
            <span>Ok<span className="canvas-shortcut-hint"> (A)</span></span>
          </button>
          <div className="canvas-menu-sep" role="separator" />
          <button type="button" role="menuitemcheckbox" aria-checked={rulerEnabled} data-active={rulerEnabled ? 'true' : undefined} onClick={() => { onToggleRuler(); onSetOpenMenu(null); }}>
            <Ruler className="w-4 h-4" aria-hidden="true" />
            <span>15° Cetvel</span>
          </button>
          <button type="button" role="menuitem" aria-pressed={tool === 'laser'} data-active={tool === 'laser' ? 'true' : undefined} onClick={() => { onSelectTool('laser'); onSetOpenMenu(null); }}>
            <CircleDot className="w-4 h-4" aria-hidden="true" />
            <span>Lazer İşaretçi<span className="canvas-shortcut-hint"> (Q)</span></span>
          </button>
        </div>,
        document.body
      )}

      {openMenu === 'insert' && createPortal(
        <div
          ref={popoverRef}
          data-canvas-ui
          className="canvas-menu-popover is-right"
          role="menu"
          aria-label="Ekleme seçenekleri"
          style={{ position: 'fixed', left: menuPosition.left, top: menuPosition.top, zIndex: 9999 }}
        >
          <button type="button" role="menuitem" data-active={tool === 'text' ? 'true' : undefined} onClick={() => { onSelectTool('text'); onSetOpenMenu(null); }}>
            <Type className="w-4 h-4" aria-hidden="true" />
            <span>Metin kutusu<span className="canvas-shortcut-hint"> (T)</span></span>
          </button>
          <button type="button" role="menuitem" data-active={tool === 'sticky' ? 'true' : undefined} onClick={() => { onSelectTool('sticky'); onSetOpenMenu(null); }}>
            <StickyNote className="w-4 h-4" aria-hidden="true" />
            <span>Yapışkan not</span>
          </button>
          <div className="canvas-menu-sep" role="separator" />
          <button type="button" role="menuitem" onClick={() => { onChooseImage(); onSetOpenMenu(null); }}>
            <ImagePlus className="w-4 h-4" aria-hidden="true" />
            <span>Görsel</span>
          </button>
          {!isPdfStudyMode && (
            <button type="button" role="menuitem" disabled={pdfBusy} onClick={() => { onChoosePdf(); onSetOpenMenu(null); }}>
              <FileUp className="w-4 h-4" aria-hidden="true" />
              <span>{pdfBusy ? 'PDF açılıyor…' : 'PDF'}</span>
            </button>
          )}
          <button type="button" role="menuitem" aria-expanded={showStickersInMenu} onClick={() => setShowStickersInMenu(prev => !prev)}>
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>Çıkartma</span>
          </button>
          {showStickersInMenu && (
            <div className="canvas-menu-stickers" role="group" aria-label="Çıkartma seç">
              {STICKERS_LIST.map(emoji => (
                <button key={emoji} type="button" onClick={() => { onAddSticker(emoji); onSetOpenMenu(null); }} aria-label={`Çıkartma ${emoji}`} title={`Çıkartma ${emoji}`}>
                  {emoji}
                </button>
              ))}
            </div>
          )}
          {!isPdfStudyMode && (
            <button type="button" role="menuitem" onClick={() => { onAddNoteEmbed(); onSetOpenMenu(null); }}>
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              <span>Canlı Not</span>
            </button>
          )}

          {!isPdfStudyMode && localPdfs.length > 0 && selectedPdf && (
            <>
              <div className="canvas-menu-sep" role="separator" />
              <div className="canvas-menu-pdfs" role="group" aria-label="Açık PDF belgeleri">
                {localPdfs.map(pdf => (
                  <div key={pdf.id} className="canvas-menu-pdf-item">
                    <button
                      type="button"
                      onClick={() => {
                        onGoToPdfPage(pdf.id, activePdf === pdf.id ? activePdfPage : 1, true);
                        onSetOpenMenu(null);
                      }}
                      aria-label={`${pdf.name} (${pdf.pageCount} sayfa)`}
                      title={pdf.name}
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{pdf.name}</span>
                    </button>
                    <button type="button" className="is-danger" onClick={() => onRemovePdf(pdf.id)} aria-label={`${pdf.name} PDF dosyasını kaldır`} title="PDF’yi kaldır">
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <div className="canvas-menu-pdf-pager">
                  <button type="button" onClick={() => onGoToPdfPage(selectedPdf.id, activePdfPage - 1)} disabled={activePdfPage <= 1} aria-label="Önceki PDF sayfası">
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="tabular-nums text-xs" aria-live="polite">
                    {activePdfPage} / {selectedPdf.pageCount}
                  </span>
                  <button type="button" onClick={() => onGoToPdfPage(selectedPdf.id, activePdfPage + 1)} disabled={activePdfPage >= selectedPdf.pageCount} aria-label="Sonraki PDF sayfası">
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>,
        document.body
      )}

      {openMenu === 'more' && createPortal(
        <div
          ref={popoverRef}
          data-canvas-ui
          className="canvas-menu-popover is-right"
          role="menu"
          aria-label="Diğer işlemler"
          style={{ position: 'fixed', left: menuPosition.left, top: menuPosition.top, zIndex: 9999 }}
        >
          {/* Phone-only workspace nav shortcut */}
          {isPhone && onToggleNav && (
            <>
              <button type="button" role="menuitem" onClick={() => { onToggleNav(); onSetOpenMenu(null); }}>
                <Menu className="w-4 h-4" aria-hidden="true" />
                <span>Çalışma Alanı Menüsü</span>
              </button>
              <div className="canvas-menu-sep" role="separator" />
            </>
          )}

          {/* Quick Zoom Row — omit on narrow/notebook views where the bottom-left HUD already displays zoom */}
          {!isNotebookMode && !isNarrowToolbar && (
            <>
              <div className="canvas-menu-control">
                <div className="flex items-center justify-between gap-1">
                  <button type="button" className="ivory-menu-mini-btn" onClick={onZoomOut} aria-label="Uzaklaştır" title="Uzaklaştır"><ZoomOut className="w-3.5 h-3.5" /></button>
                  <button type="button" className="ivory-menu-mini-btn flex-1 tabular-nums" onClick={onZoomReset} aria-label="Yüzde 100">{Math.round(zoom * 100)}%</button>
                  <button type="button" className="ivory-menu-mini-btn" onClick={onZoomIn} aria-label="Yakınlaştır" title="Yakınlaştır"><ZoomIn className="w-3.5 h-3.5" /></button>
                  {!isPdfStudyMode && (
                    <button type="button" className="ivory-menu-mini-btn" onClick={() => { onFitToView(); onSetOpenMenu(null); }} aria-label="Sığdır" title="Sığdır"><Maximize2 className="w-3.5 h-3.5" /></button>
                  )}
                </div>
              </div>
              <div className="canvas-menu-sep" role="separator" />
            </>
          )}

          <button type="button" role="menuitemcheckbox" aria-checked={isLassoActive} data-active={isLassoActive ? 'true' : undefined} onClick={() => { onSetSelectionMode(isLassoActive ? 'single' : 'lasso'); onSetOpenMenu(null); }}>
            <Lasso className="w-4 h-4" aria-hidden="true" />
            <span>Kement Seçim</span>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={tool === 'select' && multiSelectMode} data-active={tool === 'select' && multiSelectMode ? 'true' : undefined} onClick={() => { onSetSelectionMode(tool === 'select' && multiSelectMode ? 'single' : 'multi'); onSetOpenMenu(null); }}>
            <MousePointer2 className="w-4 h-4" aria-hidden="true" />
            <span>Çoklu Seçim</span>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={rulerEnabled} data-active={rulerEnabled ? 'true' : undefined} onClick={() => { onToggleRuler(); onSetOpenMenu(null); }}>
            <Ruler className="w-4 h-4" aria-hidden="true" />
            <span>15° Cetvel</span>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={stylusOnlyDraw} data-active={stylusOnlyDraw ? 'true' : undefined} onClick={() => onToggleStylusOnlyDraw(!stylusOnlyDraw)}>
            <Hand className="w-4 h-4" aria-hidden="true" />
            <span>Yalnızca Kalem (Avuç Reddi)</span>
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={shapeAssistEnabled} data-active={shapeAssistEnabled ? 'true' : undefined} onClick={() => onToggleShapeAssist(!shapeAssistEnabled)}>
            <ShapeAssistIcon className="w-4 h-4" />
            <span>Şekil Asistanı</span>
          </button>
          <button type="button" role="menuitem" aria-pressed={tool === 'laser'} data-active={tool === 'laser' ? 'true' : undefined} onClick={() => { onSelectTool('laser'); onSetOpenMenu(null); }}>
            <CircleDot className="w-4 h-4" aria-hidden="true" />
            <span>Lazer İşaretçi<span className="canvas-shortcut-hint"> (Q)</span></span>
          </button>

          {onToggleRailHidden && (
            <button type="button" role="menuitem" onClick={() => { onToggleRailHidden(); onSetOpenMenu(null); }}>
              <EyeOff className="w-4 h-4" aria-hidden="true" />
              <span>Üst Çubuğu Gizle (Zen)</span>
            </button>
          )}

          <div className="canvas-menu-sep" role="separator" />

          {notebookNav && (
            <>
              <button type="button" role="menuitem" onClick={() => { onSetOpenMenu(null); notebookNav.onOpenFont(); }}>
                <Type className="w-4 h-4" aria-hidden="true" />
                <span>Yazı Tipi</span>
              </button>
              <button type="button" role="menuitem" onClick={() => { onSetOpenMenu(null); notebookNav.onOpenPaper(); }}>
                <BookOpen className="w-4 h-4" aria-hidden="true" />
                <span>Defter Tipi &amp; Kâğıt</span>
              </button>
              <div className="canvas-menu-sep" role="separator" />
            </>
          )}

          {!isNotebookMode && !isPdfStudyMode && (
            <button type="button" role="menuitem" onClick={() => { onToggleAppearance(); onSetOpenMenu(null); }}>
              <LayoutGrid className="w-4 h-4" aria-hidden="true" />
              <span>Kâğıt Görünümü</span>
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => { onExportCanvas(); onSetOpenMenu(null); }}>
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>PNG İndir</span>
          </button>
          <button type="button" role="menuitem" onClick={() => { onOpenPenSettings(); onSetOpenMenu(null); }}>
            <Settings2 className="w-4 h-4" aria-hidden="true" />
            <span>Kalem &amp; Kısayollar</span>
          </button>

          {hasElements && (
            <>
              <div className="canvas-menu-sep" role="separator" />
              <button type="button" role="menuitem" className="is-danger" onClick={() => { onClearCanvas(); onSetOpenMenu(null); }}>
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>Tuvali Temizle</span>
              </button>
            </>
          )}
        </div>,
        document.body
      )}

      {/* Floating Selection Capsule (only when items are selected, excluding single sticky note) */}
      {showSelectionPill && (
        <div className="canvas-selection-pill" role="toolbar" aria-label="Seçim işlemleri">
          <button type="button" className="canvas-tool-btn is-compact" onClick={onDuplicateSelection} aria-label="Seçimi çoğalt" title="Seçimi çoğalt (Ctrl+D)">
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Çoğalt</span>
          </button>
          <button type="button" className="canvas-tool-btn is-compact" onClick={() => onReorderSelection(true)} aria-label="Seçilenleri öne getir" title="Öne getir">
            <BringToFront className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Öne Getir</span>
          </button>
          <button type="button" className="canvas-tool-btn is-compact" onClick={() => onReorderSelection(false)} aria-label="Seçilenleri arkaya gönder" title="Arkaya gönder">
            <SendToBack className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Arkaya Gönder</span>
          </button>
          <button type="button" className="canvas-tool-btn is-compact" onClick={() => onRotateSelection(90)} aria-label="Seçimi 90 derece döndür" title="90° döndür">
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Döndür</span>
          </button>
          {selectedIds.length >= 2 && (
            <button type="button" className="canvas-tool-btn is-compact" onClick={() => onAlignSelection('x')} aria-label="Seçilenleri yatay hizala" title="Yatay hizala">
              <AlignCenterHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Hizala</span>
            </button>
          )}
          {hasSelectedText && (
            <>
              <button type="button" className="canvas-tool-btn is-compact" onClick={() => onResizeSelectedText(-2)} aria-label="Yazıyı küçült" title="Yazıyı küçült">A−</button>
              <button type="button" className="canvas-tool-btn is-compact" onClick={() => onResizeSelectedText(2)} aria-label="Yazıyı büyüt" title="Yazıyı büyüt">A+</button>
            </>
          )}
          {hasSelectedDrawing && (
            <button type="button" className="canvas-tool-btn is-compact" onClick={onConvertInkToText} aria-label="El yazısını metne çevir" title="El yazısını metne çevir">
              <Type className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Yazıya Çevir</span>
            </button>
          )}
          <button type="button" className="canvas-tool-btn is-compact is-danger" onClick={onDeleteSelection} aria-label="Seçimi sil" title="Seçimi sil">
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sil</span>
          </button>
        </div>
      )}
    </>
  );
};
