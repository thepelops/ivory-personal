import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import type { Note } from '../../types/note';
import { resolveNotebookFont } from '../../utils/fonts';
import type { PageRegion } from './notebookModel';
import {
  isNotebookTextEmpty,
  notebookHtmlToPlainText,
  parseNotebookBlocks,
  plainTextToNotebookHtml,
  sanitizeNotebookHtml,
  serializeNotebookBlocks,
} from './notebookRichText';
import {
  computeNotebookPageMetrics,
  DEFAULT_NOTEBOOK_FONT_SIZE,
  isDarkPaper,
  NOTEBOOK_HIGHLIGHT_PRESETS,
  resolveNotebookInkColor,
} from './notebookTypography';

export type NotebookFormatCommand =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'highlight'
  | 'color'
  | 'bullet'
  | 'todo';

export interface ActiveFormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  highlight: boolean;
  bullet: boolean;
  todo: boolean;
  hasSelection: boolean;
}

export interface NotebookPageEditorHandle {
  flush: () => void;
  focusPage: (pageNumber: number, edge?: 'start' | 'end') => void;
  applyFormat: (cmd: NotebookFormatCommand, value?: string) => void;
  undo: () => boolean;
  redo: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;
  setDrawingActive: (pageNumber: number, active: boolean, committed?: boolean) => void;
}

interface NotebookPageEditorProps {
  layerRef: React.RefObject<HTMLDivElement | null>;
  notebook: Note;
  regions: PageRegion[];
  pages: ReadonlyMap<number, Note>;
  drawnPages?: ReadonlySet<number>;
  zoom: number;
  interactive: boolean;
  sessionId: string;
  fontVersion: number;
  pendingFocusPage?: { pageNumber: number; edge: 'start' | 'end'; token: number } | null;
  onClearPendingFocus?: () => void;
  onPageTextChange: (pageNumber: number, content: string, richContent: string) => void;
  onOverflowToNextPage: (fromPageNumber: number, overflowHtml: string, moveFocus: boolean) => void;
  onNavigatePage: (targetPageNumber: number, edge: 'start' | 'end') => void;
  onActiveFormatChange?: (state: ActiveFormatState) => void;
  onActivePageChange?: (pageNumber: number) => void;
  onHistoryChange?: () => void;
  onUpdateNotebookInkColor?: (color: string) => void;
  onExitWriteMode?: () => void;
}

const EMPTY_FORMAT_STATE: ActiveFormatState = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  highlight: false,
  bullet: false,
  todo: false,
  hasSelection: false,
};

function placeCaretAtEdge(el: HTMLElement, edge: 'start' | 'end') {
  el.focus({ preventScroll: true });
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  if (el.childNodes.length === 0) {
    range.setStart(el, 0);
    range.collapse(true);
  } else if (edge === 'start') {
    const first = el.firstElementChild || el.firstChild!;
    range.setStart(first, 0);
    range.collapse(true);
  } else {
    const last = el.lastElementChild || el.lastChild!;
    if (last instanceof HTMLElement) {
      const walker = document.createTreeWalker(last, NodeFilter.SHOW_TEXT);
      let lastText: Node | null = null;
      let curr: Node | null;
      while ((curr = walker.nextNode())) lastText = curr;
      if (lastText) {
        range.setStart(lastText, lastText.textContent?.length || 0);
      } else {
        range.setStart(last, 0);
      }
    } else {
      range.setStart(last, last.textContent?.length || 0);
    }
    range.collapse(true);
  }
  selection.removeAllRanges();
  selection.addRange(range);
}

function findLineBlock(node: Node | null, root: HTMLElement): HTMLElement | null {
  let curr: Node | null = node;
  while (curr && curr !== root) {
    if (curr instanceof HTMLElement && curr.parentElement === root) return curr;
    curr = curr.parentNode;
  }
  return null;
}

function getCaretOffsetInBlock(block: HTMLElement, range: Range): number {
  const pre = document.createRange();
  pre.selectNodeContents(block);
  pre.setEnd(range.startContainer, range.startOffset);
  return pre.toString().length;
}

function setCaretOffsetInBlock(block: HTMLElement, targetOffset: number) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, targetOffset);
  let node: Node | null = null;
  let lastText: Node | null = null;

  while ((node = walker.nextNode())) {
    lastText = node;
    const len = node.textContent?.length || 0;
    if (remaining <= len) {
      range.setStart(node, remaining);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
      return;
    }
    remaining -= len;
  }

  if (lastText) {
    range.setStart(lastText, lastText.textContent?.length || 0);
  } else {
    range.setStart(block, 0);
  }
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

function isSelectionAtPageStart(root: HTMLElement, range: Range): boolean {
  if (!range.collapsed) return false;
  const first = root.firstElementChild;
  if (!first) return true;
  const block = findLineBlock(range.startContainer, root);
  if (!block || block !== first) return false;
  return getCaretOffsetInBlock(block, range) === 0;
}

const ROOT_BLOCK_TAGS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE']);

function normalizeEditorDomInPlace(root: HTMLElement): void {
  const selection = window.getSelection();
  let savedSelection: {
    startContainer: Node;
    startOffset: number;
    endContainer: Node;
    endOffset: number;
  } | null = null;
  if (selection && selection.rangeCount > 0 && root.contains(selection.anchorNode)) {
    const r = selection.getRangeAt(0);
    savedSelection = {
      startContainer: r.startContainer,
      startOffset: r.startOffset,
      endContainer: r.endContainer,
      endOffset: r.endOffset,
    };
  }

  let mutated = false;
  let inlineBatch: ChildNode[] = [];

  const flushInlineBatch = () => {
    if (inlineBatch.length === 0) return;
    const line = document.createElement('div');
    line.className = 'nb-line';
    line.dataset.block = 'paragraph';
    root.insertBefore(line, inlineBatch[0]);
    for (const node of inlineBatch) {
      if (node instanceof HTMLElement) {
        node.classList.remove('nb-line');
        delete node.dataset.block;
      }
      line.appendChild(node);
    }
    inlineBatch = [];
    mutated = true;
  };

  const children = Array.from(root.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (!child.textContent) {
        child.remove();
        mutated = true;
        continue;
      }
      inlineBatch.push(child);
    } else if (child instanceof HTMLElement) {
      const tag = child.tagName;
      if (tag === 'BR') {
        flushInlineBatch();
        child.remove();
        mutated = true;
        continue;
      }
      if (tag === 'UL' || tag === 'OL') {
        flushInlineBatch();
        for (const li of Array.from(child.children)) {
          if (li instanceof HTMLElement && li.tagName === 'LI') {
            const line = document.createElement('div');
            line.className = 'nb-line';
            line.dataset.block = 'bullet';
            while (li.firstChild) {
              line.appendChild(li.firstChild);
            }
            root.insertBefore(line, child);
          }
        }
        child.remove();
        mutated = true;
        continue;
      }
      if (ROOT_BLOCK_TAGS.has(tag)) {
        flushInlineBatch();
        if (!child.classList.contains('nb-line')) {
          child.classList.add('nb-line');
          mutated = true;
        }
        if (!child.dataset.block) {
          child.dataset.block = 'paragraph';
          mutated = true;
        }
        continue;
      }
      inlineBatch.push(child);
    }
  }
  flushInlineBatch();

  if (
    mutated &&
    selection &&
    savedSelection &&
    savedSelection.startContainer !== root &&
    savedSelection.endContainer !== root &&
    root.contains(savedSelection.startContainer) &&
    root.contains(savedSelection.endContainer)
  ) {
    const clampOffset = (node: Node, offset: number): number => {
      const max = node.nodeType === Node.TEXT_NODE ? (node.textContent?.length ?? 0) : node.childNodes.length;
      return Math.max(0, Math.min(offset, max));
    };
    const nextRange = document.createRange();
    nextRange.setStart(
      savedSelection.startContainer,
      clampOffset(savedSelection.startContainer, savedSelection.startOffset),
    );
    nextRange.setEnd(
      savedSelection.endContainer,
      clampOffset(savedSelection.endContainer, savedSelection.endOffset),
    );
    selection.removeAllRanges();
    selection.addRange(nextRange);
  }

  const hasDrawings = root.dataset.hasDrawings === 'true';
  root.dataset.empty = !hasDrawings && isNotebookTextEmpty(root.innerHTML) ? 'true' : 'false';
}

function readPersistedHtml(page: Note | undefined): string {
  if (!page) return '';
  if (page.notebookRichContent) {
    const sanitized = sanitizeNotebookHtml(page.notebookRichContent);
    if (!isNotebookTextEmpty(sanitized)) return sanitized;
  }
  if (page.content) return plainTextToNotebookHtml(page.content);
  return '';
}

function unwrapMark(mark: HTMLElement): void {
  const parent = mark.parentNode;
  if (!parent) return;
  while (mark.firstChild) {
    parent.insertBefore(mark.firstChild, mark);
  }
  parent.removeChild(mark);
}

const NotebookPageEditorInner = forwardRef<NotebookPageEditorHandle, NotebookPageEditorProps>(
  (
    {
      layerRef,
      notebook,
      regions,
      pages,
      drawnPages,
      zoom,
      interactive,
      sessionId,
      fontVersion,
      pendingFocusPage,
      onClearPendingFocus,
      onPageTextChange,
      onOverflowToNextPage,
      onNavigatePage,
      onActiveFormatChange,
      onActivePageChange,
      onHistoryChange,
      onUpdateNotebookInkColor,
      onExitWriteMode,
    },
    ref,
  ) => {
    const editorMapRef = useRef(new Map<number, HTMLDivElement>());
    const lastSyncedHtmlRef = useRef(new Map<number, string>());
    const saveTimersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());
    const pendingPayloadsRef = useRef(new Map<number, { content: string; richContent: string }>());
    const undoMapRef = useRef(new Map<number, { entries: string[]; index: number }>());
    const typingUndoTimersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());
    const activePageRef = useRef<number>(regions[0]?.pageNumber || 1);
    const composingPageRef = useRef<number | null>(null);
    const overflowGuardRef = useRef(false);
    const activeTouchPointersRef = useRef<Set<number>>(new Set());
    const pagesRef = useRef(pages);
    pagesRef.current = pages;
    const drawnPagesRef = useRef(drawnPages);
    drawnPagesRef.current = drawnPages;
    const activeDrawingPagesRef = useRef<Set<number>>(new Set());
    const hasCommittedDrawings = useCallback((pageNumber: number, page: Note | undefined): boolean => {
      if (drawnPagesRef.current !== undefined) return drawnPagesRef.current.has(pageNumber);
      return (page?.canvasElements?.length ?? 0) > 0;
    }, []);
    const isPageDrawn = useCallback(
      (pageNumber: number, page: Note | undefined): boolean =>
        activeDrawingPagesRef.current.has(pageNumber) || hasCommittedDrawings(pageNumber, page),
      [hasCommittedDrawings],
    );
    const interactiveRef = useRef(interactive);
    interactiveRef.current = interactive;

    const callbacksRef = useRef({
      onPageTextChange,
      onOverflowToNextPage,
      onNavigatePage,
      onActiveFormatChange,
      onActivePageChange,
      onHistoryChange,
      onUpdateNotebookInkColor,
      onExitWriteMode,
    });
    callbacksRef.current = {
      onPageTextChange,
      onOverflowToNextPage,
      onNavigatePage,
      onActiveFormatChange,
      onActivePageChange,
      onHistoryChange,
      onUpdateNotebookInkColor,
      onExitWriteMode,
    };

    const resolvedFont = useMemo(
      () => resolveNotebookFont(notebook),
      [notebook.font, notebook.notebookCustomFontId, notebook.notebookCustomFontName, notebook.notebookCustomFontFamily, fontVersion],
    );
    const paper = notebook.notebookPaper || 'ruled';
    const paperColor = notebook.notebookPaperColor || '#FFFEFA';
    const fontSize = notebook.notebookFontSize || DEFAULT_NOTEBOOK_FONT_SIZE;
    const inkColor = resolveNotebookInkColor(paperColor, notebook.notebookTextColor);
    const dark = isDarkPaper(paperColor);

    const isDoubleSpread = regions.length === 2;
    const metrics = useMemo(
      () => computeNotebookPageMetrics(paper, fontSize, resolvedFont.family, resolvedFont.scale, isDoubleSpread ? 'left' : 'single'),
      [paper, fontSize, resolvedFont.family, resolvedFont.scale, fontVersion, isDoubleSpread],
    );
    const rightMetrics = useMemo(
      () => (isDoubleSpread ? computeNotebookPageMetrics(paper, fontSize, resolvedFont.family, resolvedFont.scale, 'right') : metrics),
      [isDoubleSpread, paper, fontSize, resolvedFont.family, resolvedFont.scale, fontVersion, metrics],
    );

    const metricsRef = useRef(metrics);
    metricsRef.current = metrics;

    const getEditor = useCallback((pageNumber: number) => editorMapRef.current.get(pageNumber) || null, []);

    const ensureUndoSeed = useCallback((pageNumber: number, html: string) => {
      if (!undoMapRef.current.has(pageNumber)) {
        undoMapRef.current.set(pageNumber, { entries: [html], index: 0 });
      }
    }, []);

    const pushUndoSnapshot = useCallback((pageNumber: number, html: string, immediate: boolean) => {
      const existingTimer = typingUndoTimersRef.current.get(pageNumber);
      if (existingTimer) {
        clearTimeout(existingTimer);
        typingUndoTimersRef.current.delete(pageNumber);
      }

      const commitSnapshot = () => {
        const state = undoMapRef.current.get(pageNumber) || { entries: [lastSyncedHtmlRef.current.get(pageNumber) || ''], index: 0 };
        if (state.entries[state.index] === html) return;
        state.entries = [...state.entries.slice(0, state.index + 1), html].slice(-40);
        state.index = state.entries.length - 1;
        undoMapRef.current.set(pageNumber, state);
        callbacksRef.current.onHistoryChange?.();
      };

      if (immediate) {
        commitSnapshot();
      } else {
        const timer = setTimeout(() => {
          typingUndoTimersRef.current.delete(pageNumber);
          commitSnapshot();
        }, 550);
        typingUndoTimersRef.current.set(pageNumber, timer);
      }
    }, []);

    const flushPage = useCallback((pageNumber: number) => {
      const timer = saveTimersRef.current.get(pageNumber);
      if (timer) {
        clearTimeout(timer);
        saveTimersRef.current.delete(pageNumber);
      }
      const pending = pendingPayloadsRef.current.get(pageNumber);
      if (pending) {
        pendingPayloadsRef.current.delete(pageNumber);
        callbacksRef.current.onPageTextChange(pageNumber, pending.content, pending.richContent);
      }
    }, []);

    const flushAll = useCallback(() => {
      for (const pageNumber of [...pendingPayloadsRef.current.keys()]) {
        flushPage(pageNumber);
      }
    }, [flushPage]);

    const scheduleSave = useCallback(
      (pageNumber: number, cleanHtml: string, immediate = false) => {
        const plainText = notebookHtmlToPlainText(cleanHtml);
        lastSyncedHtmlRef.current.set(pageNumber, cleanHtml);
        pendingPayloadsRef.current.set(pageNumber, { content: plainText, richContent: cleanHtml });

        const existing = saveTimersRef.current.get(pageNumber);
        if (existing) clearTimeout(existing);

        if (immediate) {
          saveTimersRef.current.delete(pageNumber);
          pendingPayloadsRef.current.delete(pageNumber);
          callbacksRef.current.onPageTextChange(pageNumber, plainText, cleanHtml);
          return;
        }

        const timer = setTimeout(() => {
          saveTimersRef.current.delete(pageNumber);
          const pending = pendingPayloadsRef.current.get(pageNumber);
          if (pending) {
            pendingPayloadsRef.current.delete(pageNumber);
            callbacksRef.current.onPageTextChange(pageNumber, pending.content, pending.richContent);
          }
        }, 250);
        saveTimersRef.current.set(pageNumber, timer);
      },
      [],
    );

    const emitActiveFormatState = useCallback(
      (pageNumber?: number) => {
        const targetPage = pageNumber ?? activePageRef.current;
        const el = getEditor(targetPage);
        const selection = window.getSelection();
        if (!el || !selection || selection.rangeCount === 0 || !el.contains(selection.anchorNode)) {
          callbacksRef.current.onActiveFormatChange?.(EMPTY_FORMAT_STATE);
          return;
        }
        const range = selection.getRangeAt(0);
        const block = findLineBlock(range.startContainer, el);
        const blockKind = block?.dataset.block;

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
          // Ignore environments without queryCommandState
        }

        const anchorEl =
          range.startContainer instanceof HTMLElement ? range.startContainer : range.startContainer.parentElement;
        if (blockKind === 'todo' && block?.dataset.checked === 'true') {
          strike = !!anchorEl?.closest('s, strike, del');
        }
        const highlight = !!anchorEl?.closest('mark');

        callbacksRef.current.onActiveFormatChange?.({
          bold,
          italic,
          underline,
          strike,
          highlight,
          bullet: blockKind === 'bullet',
          todo: blockKind === 'todo',
          hasSelection: !range.collapsed,
        });
      },
      [getEditor],
    );

    const checkOverflow = useCallback(
      (pageNumber: number) => {
        if (overflowGuardRef.current) return;
        const el = getEditor(pageNumber);
        if (!el) return;
        const currentMetrics = metricsRef.current;
        if (el.scrollHeight <= currentMetrics.height + 2) return;

        overflowGuardRef.current = true;
        try {
          const selection = window.getSelection();
          const activeRange =
            selection && selection.rangeCount > 0 && el.contains(selection.anchorNode)
              ? selection.getRangeAt(0)
              : null;
          const activeBlock = activeRange ? findLineBlock(activeRange.startContainer, el) : null;

          const poppedElements: HTMLElement[] = [];
          let caretMovedToOverflow = false;

          while (el.scrollHeight > currentMetrics.height + 2 && el.children.length > 1) {
            const last = el.lastElementChild as HTMLElement | null;
            if (!last) break;
            if (activeBlock && (last === activeBlock || last.contains(activeBlock))) {
              caretMovedToOverflow = true;
            }
            el.removeChild(last);
            poppedElements.unshift(last);
          }

          let overflowHtml = poppedElements.map(node => node.outerHTML).join('');

          // If a single remaining block still overflows, split trailing words/chars so it fits.
          if (el.scrollHeight > currentMetrics.height + 2 && el.children.length === 1) {
            const onlyBlock = el.firstElementChild as HTMLElement;
            const fullText = onlyBlock.textContent || '';
            const kind = (onlyBlock.dataset.block as 'paragraph' | 'bullet' | 'todo') || 'paragraph';
            const checked = onlyBlock.dataset.checked === 'true';
            const caretOffset =
              activeRange && activeBlock === onlyBlock ? getCaretOffsetInBlock(onlyBlock, activeRange) : -1;

            const words = fullText.match(/\S+\s*/g) || [fullText];
            if (words.length > 1) {
              let keepCount = words.length - 1;
              const removedWords: string[] = [words[words.length - 1]];
              onlyBlock.textContent = words.slice(0, keepCount).join('');

              while (el.scrollHeight > currentMetrics.height + 2 && keepCount > 1) {
                keepCount--;
                removedWords.unshift(words[keepCount]);
                onlyBlock.textContent = words.slice(0, keepCount).join('');
              }

              const keptText = onlyBlock.textContent || '';
              if (!keptText.trim()) onlyBlock.innerHTML = '<br>';
              if (caretOffset >= keptText.length) caretMovedToOverflow = true;

              const tailText = removedWords.join('').trimStart();
              const tailBlocks = tailText
                ? [{ kind: 'paragraph' as const, runs: [{ text: tailText }] }]
                : [];
              const extraBlocks = parseNotebookBlocks(overflowHtml);
              overflowHtml = serializeNotebookBlocks([...tailBlocks, ...extraBlocks]);
            } else if (fullText.length > 1) {
              const chars = Array.from(fullText);
              let keep = chars.length - 1;
              onlyBlock.textContent = chars.slice(0, keep).join('');
              while (el.scrollHeight > currentMetrics.height + 2 && keep > 1) {
                keep--;
                onlyBlock.textContent = chars.slice(0, keep).join('');
              }
              const keptText = onlyBlock.textContent || '';
              if (caretOffset >= keptText.length) caretMovedToOverflow = true;
              const tailText = chars.slice(keep).join('');
              const extraBlocks = parseNotebookBlocks(overflowHtml);
              overflowHtml = serializeNotebookBlocks([{ kind, checked, runs: [{ text: tailText }] }, ...extraBlocks]);
            }
          }

          normalizeEditorDomInPlace(el);
          const trimmedCleanHtml = sanitizeNotebookHtml(el.innerHTML);
          scheduleSave(pageNumber, trimmedCleanHtml, true);
          pushUndoSnapshot(pageNumber, trimmedCleanHtml, true);

          const cleanOverflow = sanitizeNotebookHtml(overflowHtml);
          callbacksRef.current.onOverflowToNextPage(pageNumber, cleanOverflow, caretMovedToOverflow);
        } finally {
          overflowGuardRef.current = false;
        }
      },
      [getEditor, pushUndoSnapshot, scheduleSave],
    );

    const syncPageFromDom = useCallback(
      (pageNumber: number, immediateSave = false, immediateUndo = false) => {
        const el = getEditor(pageNumber);
        if (!el) return;
        normalizeEditorDomInPlace(el);
        const cleanHtml = sanitizeNotebookHtml(el.innerHTML);
        scheduleSave(pageNumber, cleanHtml, immediateSave);
        pushUndoSnapshot(pageNumber, cleanHtml, immediateUndo);
        checkOverflow(pageNumber);
        emitActiveFormatState(pageNumber);
      },
      [checkOverflow, emitActiveFormatState, getEditor, pushUndoSnapshot, scheduleSave],
    );

    const applyHtmlSnapshot = useCallback(
      (pageNumber: number, html: string) => {
        const el = getEditor(pageNumber);
        if (!el) return;
        const page = pagesRef.current.get(pageNumber);
        const hasDrawings = isPageDrawn(pageNumber, page);
        el.innerHTML = html;
        el.dataset.hasDrawings = hasDrawings ? 'true' : 'false';
        el.dataset.empty = !hasDrawings && isNotebookTextEmpty(html, page?.content) ? 'true' : 'false';
        lastSyncedHtmlRef.current.set(pageNumber, html);
        scheduleSave(pageNumber, html, true);
        placeCaretAtEdge(el, 'end');
        emitActiveFormatState(pageNumber);
        callbacksRef.current.onHistoryChange?.();
      },
      [emitActiveFormatState, getEditor, isPageDrawn, scheduleSave],
    );

    const undoPage = useCallback(
      (pageNumber?: number): boolean => {
        const target = pageNumber ?? activePageRef.current;
        const pendingTimer = typingUndoTimersRef.current.get(target);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          typingUndoTimersRef.current.delete(target);
          const el = getEditor(target);
          if (el) {
            const current = sanitizeNotebookHtml(el.innerHTML);
            pushUndoSnapshot(target, current, true);
          }
        }
        const stack = undoMapRef.current.get(target);
        if (!stack || stack.index <= 0) return false;
        stack.index--;
        applyHtmlSnapshot(target, stack.entries[stack.index]);
        return true;
      },
      [applyHtmlSnapshot, getEditor, pushUndoSnapshot],
    );

    const redoPage = useCallback(
      (pageNumber?: number): boolean => {
        const target = pageNumber ?? activePageRef.current;
        const stack = undoMapRef.current.get(target);
        if (!stack || stack.index >= stack.entries.length - 1) return false;
        stack.index++;
        applyHtmlSnapshot(target, stack.entries[stack.index]);
        return true;
      },
      [applyHtmlSnapshot],
    );

    const applyFormat = useCallback(
      (cmd: NotebookFormatCommand, value?: string) => {
        const targetPage = activePageRef.current;
        const el = getEditor(targetPage);
        if (!el || !interactive) return;

        if (document.activeElement !== el) {
          placeCaretAtEdge(el, 'end');
        }

        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || !el.contains(selection.anchorNode)) return;
        const range = selection.getRangeAt(0);

        if (cmd === 'color') {
          if (range.collapsed) {
            if (value) callbacksRef.current.onUpdateNotebookInkColor?.(value);
            return;
          }
          if (value) {
            document.execCommand('styleWithCSS', false, 'true');
            document.execCommand('foreColor', false, value);
            syncPageFromDom(targetPage, true, true);
          }
          return;
        }

        if (cmd === 'bullet' || cmd === 'todo') {
          normalizeEditorDomInPlace(el);
          if (el.children.length === 0) {
            const line = document.createElement('div');
            line.className = 'nb-line';
            line.dataset.block = cmd;
            if (cmd === 'todo') line.dataset.checked = 'false';
            line.innerHTML = '<br>';
            el.appendChild(line);
            placeCaretAtEdge(el, 'start');
            syncPageFromDom(targetPage, true, true);
            return;
          }

          const allLines = Array.from(el.children) as HTMLElement[];
          const intersecting = allLines.filter(line => range.intersectsNode(line));
          const targetLines = intersecting.length
            ? intersecting
            : [findLineBlock(range.startContainer, el) || allLines[0]].filter(Boolean);

          const allMatch = targetLines.every(line => line.dataset.block === cmd);
          for (const line of targetLines) {
            if (allMatch) {
              line.dataset.block = 'paragraph';
              delete line.dataset.checked;
            } else {
              line.dataset.block = cmd;
              if (cmd === 'todo') {
                line.dataset.checked = line.dataset.checked === 'true' ? 'true' : 'false';
              } else {
                delete line.dataset.checked;
              }
            }
          }
          syncPageFromDom(targetPage, true, true);
          return;
        }

        if (cmd === 'highlight') {
          normalizeEditorDomInPlace(el);
          const currentSelection = window.getSelection();
          if (!currentSelection || currentSelection.rangeCount === 0 || !el.contains(currentSelection.anchorNode)) {
            return;
          }
          const activeRange = currentSelection.getRangeAt(0);

          const anchorEl =
            activeRange.startContainer instanceof HTMLElement
              ? activeRange.startContainer
              : activeRange.startContainer.parentElement;
          const existingMark = anchorEl?.closest('mark');
          if (existingMark && el.contains(existingMark)) {
            unwrapMark(existingMark);
            syncPageFromDom(targetPage, true, true);
            return;
          }
          if (activeRange.collapsed) return;

          const hlPreset = NOTEBOOK_HIGHLIGHT_PRESETS.find(p => p.id === value) || NOTEBOOK_HIGHLIGHT_PRESETS[0];
          const allLines = Array.from(el.children).filter(
            (child): child is HTMLElement => child instanceof HTMLElement && child.classList.contains('nb-line'),
          );
          const intersectingLines = allLines.filter(line => activeRange.intersectsNode(line));
          const fallbackBlock = findLineBlock(activeRange.startContainer, el);
          const targetLines = intersectingLines.length > 0 ? intersectingLines : fallbackBlock ? [fallbackBlock] : [];

          const subRanges: Range[] = [];
          for (const line of targetLines) {
            const lineRange = document.createRange();
            lineRange.selectNodeContents(line);

            const subRange = document.createRange();
            if (activeRange.compareBoundaryPoints(Range.START_TO_START, lineRange) > 0) {
              subRange.setStart(activeRange.startContainer, activeRange.startOffset);
            } else {
              subRange.setStart(lineRange.startContainer, lineRange.startOffset);
            }
            if (activeRange.compareBoundaryPoints(Range.END_TO_END, lineRange) < 0) {
              subRange.setEnd(activeRange.endContainer, activeRange.endOffset);
            } else {
              subRange.setEnd(lineRange.endContainer, lineRange.endOffset);
            }

            if (!subRange.collapsed) {
              subRanges.push(subRange);
            }
          }

          let lastMark: HTMLElement | null = null;
          for (const subRange of subRanges) {
            if (subRange.collapsed) continue;
            try {
              const extracted = subRange.extractContents();
              for (const br of Array.from(extracted.querySelectorAll('br'))) {
                br.remove();
              }
              if (!extracted.textContent) continue;
              const mark = document.createElement('mark');
              mark.dataset.hl = hlPreset.id;
              mark.style.backgroundColor = hlPreset.color;
              mark.appendChild(extracted);
              subRange.insertNode(mark);
              lastMark = mark;
            } catch {
              // Ignore malformed cross-boundary range fallback
            }
          }
          if (lastMark) {
            currentSelection.removeAllRanges();
            const nextRange = document.createRange();
            nextRange.selectNodeContents(lastMark);
            currentSelection.addRange(nextRange);
          }
          syncPageFromDom(targetPage, true, true);
          return;
        }

        const execMap: Record<'bold' | 'italic' | 'underline' | 'strike', string> = {
          bold: 'bold',
          italic: 'italic',
          underline: 'underline',
          strike: 'strikeThrough',
        };
        if (el.children.length === 0 || selection.anchorNode === el) {
          let line = el.firstElementChild as HTMLElement | null;
          if (!line || !line.classList.contains('nb-line')) {
            line = document.createElement('div');
            line.className = 'nb-line';
            line.dataset.block = 'paragraph';
            line.innerHTML = '<br>';
            el.appendChild(line);
          }
          const caretRange = document.createRange();
          caretRange.setStart(line, 0);
          caretRange.collapse(true);
          selection.removeAllRanges();
          selection.addRange(caretRange);
        }
        const activeRange = selection.rangeCount > 0 ? selection.getRangeAt(0) : range;
        const wasCollapsed = activeRange.collapsed;
        document.execCommand('styleWithCSS', false, 'false');
        document.execCommand(execMap[cmd], false);
        if (wasCollapsed) {
          emitActiveFormatState(targetPage);
        } else {
          syncPageFromDom(targetPage, true, true);
        }
      },
      [emitActiveFormatState, getEditor, interactive, syncPageFromDom],
    );

    useImperativeHandle(
      ref,
      () => ({
        flush: flushAll,
        focusPage: (pageNumber: number, edge: 'start' | 'end' = 'end') => {
          const el = getEditor(pageNumber);
          if (!el) return;
          activePageRef.current = pageNumber;
          callbacksRef.current.onActivePageChange?.(pageNumber);
          placeCaretAtEdge(el, edge);
          emitActiveFormatState(pageNumber);
        },
        applyFormat,
        undo: () => undoPage(),
        redo: () => redoPage(),
        canUndo: () => {
          const stack = undoMapRef.current.get(activePageRef.current);
          return !!stack && stack.index > 0;
        },
        canRedo: () => {
          const stack = undoMapRef.current.get(activePageRef.current);
          return !!stack && stack.index < stack.entries.length - 1;
        },
        setDrawingActive: (pageNumber: number, active: boolean, committed = false) => {
          const el = getEditor(pageNumber);
          if (active) {
            activeDrawingPagesRef.current.add(pageNumber);
            if (el) {
              el.dataset.hasDrawings = 'true';
              el.dataset.empty = 'false';
              el.dataset.placeholder = '';
            }
            return;
          }
          activeDrawingPagesRef.current.delete(pageNumber);
          if (committed || !el) return;
          const page = pagesRef.current.get(pageNumber);
          const hasDrawings = hasCommittedDrawings(pageNumber, page);
          el.dataset.hasDrawings = hasDrawings ? 'true' : 'false';
          el.dataset.empty =
            !hasDrawings &&
            isNotebookTextEmpty(lastSyncedHtmlRef.current.get(pageNumber) ?? readPersistedHtml(page), page?.content)
              ? 'true'
              : 'false';
          el.dataset.placeholder = pageNumber === 1 && interactiveRef.current && !hasDrawings ? 'Yazmaya başla…' : '';
        },
      }),
      [applyFormat, emitActiveFormatState, flushAll, getEditor, hasCommittedDrawings, redoPage, undoPage],
    );

    // Clear any in-flight drawing marker when switching notebooks or page sessions
    useLayoutEffect(() => {
      activeDrawingPagesRef.current.clear();
    }, [notebook.id, sessionId]);

    // Sync incoming persisted page content into DOM only when safe (not clobbering active typing)
    useLayoutEffect(() => {
      for (const region of regions) {
        const el = getEditor(region.pageNumber);
        if (!el) continue;
        const page = pages.get(region.pageNumber);
        const incomingHtml = readPersistedHtml(page);
        const hasDrawings = isPageDrawn(region.pageNumber, page);
        const lastSynced = lastSyncedHtmlRef.current.get(region.pageNumber);
        const hasPendingSave = pendingPayloadsRef.current.has(region.pageNumber);
        const isFocused = document.activeElement === el;

        el.dataset.hasDrawings = hasDrawings ? 'true' : 'false';
        ensureUndoSeed(region.pageNumber, incomingHtml);

        if (lastSynced === undefined || (!isFocused && !hasPendingSave && lastSynced !== incomingHtml)) {
          el.innerHTML = incomingHtml;
          el.dataset.empty = !hasDrawings && isNotebookTextEmpty(incomingHtml, page?.content) ? 'true' : 'false';
          lastSyncedHtmlRef.current.set(region.pageNumber, incomingHtml);
          undoMapRef.current.set(region.pageNumber, { entries: [incomingHtml], index: 0 });
        } else if (!isFocused && !hasPendingSave) {
          el.dataset.empty = !hasDrawings && isNotebookTextEmpty(lastSynced, page?.content) ? 'true' : 'false';
        }
      }
    }, [regions, pages, drawnPages, sessionId, ensureUndoSeed, getEditor, isPageDrawn]);

    // Fulfill pending focus requests after page turns or overflow creation
    useEffect(() => {
      if (!pendingFocusPage || !interactive) return;
      const el = getEditor(pendingFocusPage.pageNumber);
      if (!el) return;
      activePageRef.current = pendingFocusPage.pageNumber;
      callbacksRef.current.onActivePageChange?.(pendingFocusPage.pageNumber);
      placeCaretAtEdge(el, pendingFocusPage.edge);
      emitActiveFormatState(pendingFocusPage.pageNumber);
      onClearPendingFocus?.();
    }, [pendingFocusPage, interactive, regions, getEditor, emitActiveFormatState, onClearPendingFocus]);

    // Track selection changes to keep toolbar active formatting state accurate
    useEffect(() => {
      if (!interactive) {
        callbacksRef.current.onActiveFormatChange?.(EMPTY_FORMAT_STATE);
        return;
      }
      const onSelectionChange = () => {
        emitActiveFormatState();
      };
      document.addEventListener('selectionchange', onSelectionChange);
      return () => document.removeEventListener('selectionchange', onSelectionChange);
    }, [interactive, emitActiveFormatState]);

    // Track touch pointer releases so pinch passthrough never stays stuck.
    useEffect(() => {
      const clearPointer = (event: PointerEvent) => {
        if (event.pointerType !== 'touch') return;
        activeTouchPointersRef.current.delete(event.pointerId);
        if (activeTouchPointersRef.current.size === 0 && layerRef.current) {
          delete layerRef.current.dataset.pinchActive;
        }
      };
      const resetAll = () => {
        activeTouchPointersRef.current.clear();
        if (layerRef.current) delete layerRef.current.dataset.pinchActive;
      };
      window.addEventListener('pointerup', clearPointer, true);
      window.addEventListener('pointercancel', clearPointer, true);
      window.addEventListener('blur', resetAll);
      return () => {
        window.removeEventListener('pointerup', clearPointer, true);
        window.removeEventListener('pointercancel', clearPointer, true);
        window.removeEventListener('blur', resetAll);
        resetAll();
      };
    }, [layerRef]);

    // Flush pending edits on sync pull or unmount
    useEffect(() => {
      const handleBeforeSyncPull = () => flushAll();
      window.addEventListener('ivory:before-sync-pull', handleBeforeSyncPull);
      return () => {
        window.removeEventListener('ivory:before-sync-pull', handleBeforeSyncPull);
        flushAll();
        for (const timer of typingUndoTimersRef.current.values()) clearTimeout(timer);
        typingUndoTimersRef.current.clear();
      };
    }, [flushAll]);

    const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, pageNumber: number) => {
      if (!interactive) return;
      // IME safety: never intercept composition-confirming Enter or shortcuts
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;

      const el = event.currentTarget;
      const mod = event.ctrlKey || event.metaKey;

      if (event.key === 'Escape') {
        event.preventDefault();
        flushPage(pageNumber);
        el.blur();
        callbacksRef.current.onExitWriteMode?.();
        return;
      }

      if (mod) {
        const lower = event.key.toLowerCase();
        if (lower === 'b') {
          event.preventDefault();
          applyFormat('bold');
          return;
        }
        if (lower === 'i') {
          event.preventDefault();
          applyFormat('italic');
          return;
        }
        if (lower === 'u') {
          event.preventDefault();
          applyFormat('underline');
          return;
        }
        if (lower === 'x' && event.shiftKey) {
          event.preventDefault();
          applyFormat('strike');
          return;
        }
        if (lower === 'h' && event.shiftKey) {
          event.preventDefault();
          applyFormat('highlight');
          return;
        }
        if (lower === 'z') {
          event.preventDefault();
          if (event.shiftKey) redoPage(pageNumber);
          else undoPage(pageNumber);
          return;
        }
        if (lower === 'y') {
          event.preventDefault();
          redoPage(pageNumber);
          return;
        }
      }

      if (event.key === 'Tab') {
        event.preventDefault();
        document.execCommand('insertText', false, '    ');
        syncPageFromDom(pageNumber, false, false);
        return;
      }

      const selection = window.getSelection();
      const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

      if (event.key === 'Enter' && !event.shiftKey) {
        normalizeEditorDomInPlace(el);
        const block = range ? findLineBlock(range.startContainer, el) : null;
        const blockKind = block?.dataset.block;

        if (block && (blockKind === 'bullet' || blockKind === 'todo') && !(block.textContent || '').trim()) {
          event.preventDefault();
          block.dataset.block = 'paragraph';
          delete block.dataset.checked;
          if (!block.firstChild) block.innerHTML = '<br>';
          setCaretOffsetInBlock(block, 0);
          syncPageFromDom(pageNumber, true, true);
          return;
        }

        const isLastBlock = !block || block === el.lastElementChild;
        const lastChild = el.lastElementChild as HTMLElement | null;
        const contentBottom = lastChild ? lastChild.offsetTop + lastChild.offsetHeight : 0;
        if (isLastBlock && contentBottom + metricsRef.current.lineHeight > metricsRef.current.height + 2) {
          const atBlockEnd =
            !block || !range || getCaretOffsetInBlock(block, range) >= (block.textContent?.length || 0);
          if (atBlockEnd) {
            event.preventDefault();
            const cleanHtml = sanitizeNotebookHtml(el.innerHTML);
            scheduleSave(pageNumber, cleanHtml, true);
            pushUndoSnapshot(pageNumber, cleanHtml, true);
            callbacksRef.current.onOverflowToNextPage(pageNumber, '', true);
            return;
          }
        }

        if (block && (blockKind === 'bullet' || blockKind === 'todo') && range) {
          event.preventDefault();
          const tailRange = document.createRange();
          tailRange.setStart(range.endContainer, range.endOffset);
          tailRange.setEndAfter(block.lastChild || block);
          const extracted = tailRange.extractContents();
          if (!(block.textContent || '').length) block.innerHTML = '<br>';

          const nextLine = document.createElement('div');
          nextLine.className = 'nb-line';
          nextLine.dataset.block = blockKind;
          if (blockKind === 'todo') nextLine.dataset.checked = 'false';
          nextLine.appendChild(extracted);
          if (!(nextLine.textContent || '').length) nextLine.innerHTML = '<br>';

          el.insertBefore(nextLine, block.nextSibling);
          setCaretOffsetInBlock(nextLine, 0);
          syncPageFromDom(pageNumber, true, true);
          return;
        }
      }

      if (event.key === 'Backspace' && range && range.collapsed) {
        const block = findLineBlock(range.startContainer, el);
        if (block && (block.dataset.block === 'bullet' || block.dataset.block === 'todo') && getCaretOffsetInBlock(block, range) === 0) {
          event.preventDefault();
          block.dataset.block = 'paragraph';
          delete block.dataset.checked;
          syncPageFromDom(pageNumber, true, true);
          return;
        }
        if (pageNumber > 1 && isSelectionAtPageStart(el, range) && isNotebookTextEmpty(el.innerHTML)) {
          event.preventDefault();
          flushPage(pageNumber);
          callbacksRef.current.onNavigatePage(pageNumber - 1, 'end');
          return;
        }
      }

      if (event.key === 'ArrowDown' && range && range.collapsed && regions.length === 2) {
        const regionIndex = regions.findIndex(r => r.pageNumber === pageNumber);
        if (regionIndex === 0) {
          const block = findLineBlock(range.startContainer, el);
          const atLastBlock = !block || block === el.lastElementChild;
          const atEnd =
            atLastBlock && (!block || getCaretOffsetInBlock(block, range) >= (block.textContent?.length || 0));
          if (atEnd) {
            event.preventDefault();
            callbacksRef.current.onNavigatePage(regions[1].pageNumber, 'start');
          }
        }
      }

      if (event.key === 'ArrowUp' && range && range.collapsed && regions.length === 2) {
        const regionIndex = regions.findIndex(r => r.pageNumber === pageNumber);
        if (regionIndex === 1 && isSelectionAtPageStart(el, range)) {
          event.preventDefault();
          callbacksRef.current.onNavigatePage(regions[0].pageNumber, 'end');
        }
      }
    };

    const handleEditorInput = (event: React.FormEvent<HTMLDivElement>, pageNumber: number) => {
      if (!interactive) return;
      const el = event.currentTarget;
      const nativeEvent = event.nativeEvent as InputEvent;
      if (composingPageRef.current === pageNumber || nativeEvent.isComposing) return;

      normalizeEditorDomInPlace(el);

      // Auto-markdown triggers on Space: "- " -> bullet, "[] " or "[ ] " -> todo
      if (nativeEvent.inputType === 'insertText' && (nativeEvent.data === ' ' || nativeEvent.data === '\u00A0')) {
        const selection = window.getSelection();
        const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        const block = range ? findLineBlock(range.startContainer, el) : null;
        if (block && block.dataset.block === 'paragraph') {
          const text = (block.textContent || '').replace(/\u00A0/g, ' ');
          if (text === '- ') {
            block.dataset.block = 'bullet';
            block.innerHTML = '<br>';
            setCaretOffsetInBlock(block, 0);
          } else if (text === '[] ' || text === '[ ] ') {
            block.dataset.block = 'todo';
            block.dataset.checked = 'false';
            block.innerHTML = '<br>';
            setCaretOffsetInBlock(block, 0);
          }
        }
      }

      syncPageFromDom(pageNumber, false, false);
    };

    const handleEditorPaste = (event: React.ClipboardEvent<HTMLDivElement>, pageNumber: number) => {
      if (!interactive) return;
      event.preventDefault();
      const text = event.clipboardData.getData('text/plain');
      if (!text) return;
      const el = event.currentTarget;
      normalizeEditorDomInPlace(el);

      const lines = text.replace(/\r\n?/g, '\n').split('\n');
      if (lines.length === 1) {
        document.execCommand('insertText', false, lines[0]);
      } else {
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0 && el.contains(selection.anchorNode)) {
          const range = selection.getRangeAt(0);
          range.deleteContents();
          const currentBlock = findLineBlock(range.startContainer, el);
          if (currentBlock) {
            const tailRange = document.createRange();
            tailRange.setStart(range.startContainer, range.startOffset);
            tailRange.setEndAfter(currentBlock.lastChild || currentBlock);
            const tailFrag = tailRange.extractContents();

            const firstSpan = document.createTextNode(lines[0]);
            range.insertNode(firstSpan);

            let insertAfter: HTMLElement = currentBlock;
            for (let i = 1; i < lines.length; i++) {
              const nextLine = document.createElement('div');
              nextLine.className = 'nb-line';
              nextLine.dataset.block = 'paragraph';
              if (lines[i]) nextLine.textContent = lines[i];
              else nextLine.innerHTML = '<br>';
              el.insertBefore(nextLine, insertAfter.nextSibling);
              insertAfter = nextLine;
            }
            if (tailFrag.textContent) {
              if (insertAfter.innerHTML === '<br>') insertAfter.innerHTML = '';
              insertAfter.appendChild(tailFrag);
            }
            setCaretOffsetInBlock(insertAfter, lines[lines.length - 1].length);
          } else {
            document.execCommand('insertText', false, text);
          }
        }
      }

      syncPageFromDom(pageNumber, true, true);
    };

    const handleEditorPointerDown = (event: React.PointerEvent<HTMLDivElement>, pageNumber: number) => {
      if (!interactive) return;
      if (event.pointerType === 'touch') {
        activeTouchPointersRef.current.add(event.pointerId);
        if (activeTouchPointersRef.current.size >= 2) {
          if (layerRef.current) layerRef.current.dataset.pinchActive = 'true';
          event.preventDefault();
          return;
        }
      }
      activePageRef.current = pageNumber;
      callbacksRef.current.onActivePageChange?.(pageNumber);

      const el = event.currentTarget;
      const target = event.target as HTMLElement | null;
      const todoLine = target?.closest<HTMLElement>('.nb-line[data-block="todo"]');
      if (todoLine && el.contains(todoLine)) {
        const rect = todoLine.getBoundingClientRect();
        const localX = (event.clientX - rect.left) / Math.max(0.08, zoom);
        if (localX >= 0 && localX <= metricsRef.current.indent) {
          event.preventDefault();
          event.stopPropagation();
          todoLine.dataset.checked = todoLine.dataset.checked === 'true' ? 'false' : 'true';
          syncPageFromDom(pageNumber, true, true);
          return;
        }
      }
    };

    const handleSheetHitPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
      if (!interactive) return;
      if (event.pointerType !== 'touch') return;
      activeTouchPointersRef.current.add(event.pointerId);
      if (activeTouchPointersRef.current.size >= 2) {
        if (layerRef.current) layerRef.current.dataset.pinchActive = 'true';
        event.preventDefault();
      }
    };

    const handleSheetHitMouseDown = (event: React.MouseEvent<HTMLDivElement>, pageNumber: number) => {
      if (!interactive) return;
      if (layerRef.current?.dataset.pinchActive === 'true') return;
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      const el = getEditor(pageNumber);
      if (!el) return;
      activePageRef.current = pageNumber;
      callbacksRef.current.onActivePageChange?.(pageNumber);
      placeCaretAtEdge(el, 'end');
      emitActiveFormatState(pageNumber);
    };

    return (
      <div
        ref={layerRef}
        className="notebook-page-text-layer"
        data-spread={isDoubleSpread ? 'double' : 'single'}
        style={{ pointerEvents: 'none' }}
      >
        {regions.map((region, index) => {
          const side: 'single' | 'left' | 'right' = isDoubleSpread ? (index === 0 ? 'left' : 'right') : 'single';
          const regionMetrics = side === 'right' ? rightMetrics : metrics;
          const page = pages.get(region.pageNumber);
          const hasDrawings = isPageDrawn(region.pageNumber, page);
          const isPageEmpty =
            !hasDrawings &&
            isNotebookTextEmpty(
              lastSyncedHtmlRef.current.get(region.pageNumber) ?? readPersistedHtml(page),
              page?.content,
            );
          return (
            <React.Fragment key={region.pageNumber}>
              <div
                className="notebook-page-sheet-hit"
                style={{
                  left: region.x,
                  top: region.y,
                  width: region.width,
                  height: region.height,
                  pointerEvents: interactive ? 'auto' : 'none',
                }}
                onPointerDown={handleSheetHitPointerDown}
                onMouseDown={e => handleSheetHitMouseDown(e, region.pageNumber)}
              />
              <div
                ref={node => {
                  if (node) editorMapRef.current.set(region.pageNumber, node);
                  else editorMapRef.current.delete(region.pageNumber);
                }}
                data-notebook-page-editor={region.pageNumber}
                data-paper={paper}
                data-side={side}
                data-has-drawings={hasDrawings ? 'true' : 'false'}
                data-empty={isPageEmpty ? 'true' : 'false'}
                data-placeholder={region.pageNumber === 1 && interactive && !hasDrawings ? 'Yazmaya başla…' : ''}
                role="textbox"
                aria-multiline="true"
                aria-label={`Sayfa ${region.pageNumber} metin alanı`}
                contentEditable={interactive}
                suppressContentEditableWarning
                spellCheck
                className="notebook-page-editor"
                style={
                  {
                    left: region.x + regionMetrics.left,
                    top: region.y + regionMetrics.top,
                    width: regionMetrics.width,
                    height: regionMetrics.height,
                    pointerEvents: interactive ? 'auto' : 'none',
                    '--nb-font-family': resolvedFont.family,
                    '--nb-font-size': `${metrics.effectiveFontSize}px`,
                    '--nb-line-height': `${metrics.lineHeight}px`,
                    '--nb-ink-color': inkColor,
                    '--nb-paper-bg': paperColor,
                    '--nb-indent': `${metrics.indent}px`,
                    '--nb-selection-bg': dark ? 'rgba(200, 189, 255, 0.28)' : 'rgba(94, 75, 156, 0.20)',
                  } as React.CSSProperties
                }
                onFocus={() => {
                  activePageRef.current = region.pageNumber;
                  callbacksRef.current.onActivePageChange?.(region.pageNumber);
                  emitActiveFormatState(region.pageNumber);
                }}
                onBlur={() => flushPage(region.pageNumber)}
                onPointerDown={e => handleEditorPointerDown(e, region.pageNumber)}
                onCompositionStart={() => {
                  composingPageRef.current = region.pageNumber;
                }}
                onCompositionEnd={e => {
                  composingPageRef.current = null;
                  handleEditorInput(e as unknown as React.FormEvent<HTMLDivElement>, region.pageNumber);
                }}
                onInput={e => handleEditorInput(e, region.pageNumber)}
                onKeyDown={e => handleEditorKeyDown(e, region.pageNumber)}
                onPaste={e => handleEditorPaste(e, region.pageNumber)}
                onKeyUp={() => emitActiveFormatState(region.pageNumber)}
                onMouseUp={() => emitActiveFormatState(region.pageNumber)}
              />
            </React.Fragment>
          );
        })}
      </div>
    );
  },
);

NotebookPageEditorInner.displayName = 'NotebookPageEditor';
export const NotebookPageEditor = React.memo(NotebookPageEditorInner);
