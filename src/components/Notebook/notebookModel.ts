import type { CanvasElement, Note } from '../../types/note';
import { moveElement } from '../Canvas/canvasScene';

export const PAGE_WIDTH = 595;
export const PAGE_HEIGHT = 842;
export const PAGE_GUTTER = 34;
export const PAGE_OFFSET = PAGE_WIDTH + PAGE_GUTTER;
export type PagePatch = {
  pageNumber: number;
  canvasElements?: CanvasElement[];
  content?: string;
  notebookRichContent?: string;
};
export type PageRegion = { pageNumber: number; x: number; y: number; width: number; height: number };
export const covers = [
  { color: '#232220', name: 'Obsidyen' }, { color: '#EAE3D5', name: 'Fildişi' },
  { color: '#315C50', name: 'Adaçayı' }, { color: '#2E3E56', name: 'Gece mavisi' },
  { color: '#6B2D39', name: 'Bordo' }, { color: '#A67534', name: 'Kehribar' },
];
export function makePage(book: Note, pageNumber: number, now = Date.now()): Note {
  return { id: `${book.id}-page-${pageNumber}`, kind: 'notebook-page', notebookId: book.id, notebookPageNumber: pageNumber,
    title: `${book.title} · ${pageNumber}`, content: '', tags: [], isFavorite: false, isPinned: false, isLocked: false,
    createdAt: now, updatedAt: now, font: book.font, mode: 'canvas', canvasElements: [], canvasPaper: 'blank' };
}
/** One state transaction: missing pages are inserted and unrelated records retain identity. */
export function updatePages(records: Note[], notebookId: string, patches: PagePatch[], now = Date.now()): Note[] {
  const book = records.find(n => n.id === notebookId && n.kind === 'notebook' && !n.isTrashed);
  if (!book) return records;
  const byNumber = new Map(patches.filter(p => Number.isSafeInteger(p.pageNumber) && p.pageNumber > 0).map(p => [p.pageNumber, p]));
  if (!byNumber.size) return records;
  const seen = new Set<number>();
  let changed = false;
  const next = records.map(n => {
    const patch = n.kind === 'notebook-page' && n.notebookId === notebookId ? byNumber.get(n.notebookPageNumber!) : undefined;
    if (!patch) return n;
    seen.add(patch.pageNumber);
    const elementsChanged = patch.canvasElements !== undefined && patch.canvasElements !== n.canvasElements;
    const contentChanged = patch.content !== undefined && patch.content !== n.content;
    const richChanged = patch.notebookRichContent !== undefined && patch.notebookRichContent !== n.notebookRichContent;
    if (!elementsChanged && !contentChanged && !richChanged) return n;
    changed = true;
    return {
      ...n,
      ...(elementsChanged ? { canvasElements: patch.canvasElements } : {}),
      ...(contentChanged ? { content: patch.content } : {}),
      ...(richChanged ? { notebookRichContent: patch.notebookRichContent } : {}),
      updatedAt: now,
    };
  });
  for (const patch of byNumber.values()) if (!seen.has(patch.pageNumber)) {
    changed = true;
    next.push({
      ...makePage(book, patch.pageNumber, now),
      ...(patch.canvasElements ? { canvasElements: patch.canvasElements } : {}),
      ...(patch.content !== undefined ? { content: patch.content } : {}),
      ...(patch.notebookRichContent !== undefined ? { notebookRichContent: patch.notebookRichContent } : {}),
    });
  }
  const count = Math.max(book.notebookPageCount || 2, ...byNumber.keys());
  if (!changed && count === book.notebookPageCount) return records;
  return next.map(n => n.id === notebookId ? { ...n, notebookPageCount: count, updatedAt: now } : n);
}
export function setNotebookTrash(records: Note[], id: string, trashed: boolean, now = Date.now()): Note[] {
  return records.map(n => n.id === id || (n.kind === 'notebook-page' && n.notebookId === id) ? { ...n, isTrashed: trashed, updatedAt: now } : n);
}
export function deleteNotebook(records: Note[], id: string): Note[] {
  return records.filter(n => n.id !== id && !(n.kind === 'notebook-page' && n.notebookId === id));
}
export function pageRegions(start: number, count: 1 | 2): PageRegion[] {
  return Array.from({ length: count }, (_, i) => ({ pageNumber: start + i, x: i * PAGE_OFFSET, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT }));
}
export function owningPage(el: CanvasElement, regions: PageRegion[]): number {
  if (regions.some(r => r.pageNumber === el.notebookPageNumber)) return el.notebookPageNumber!;
  const x = el.points?.[0]?.x ?? el.x;
  return (regions.find(r => x >= r.x && x <= r.x + r.width) || regions.reduce((a, b) => Math.abs(x - a.x - a.width / 2) < Math.abs(x - b.x - b.width / 2) ? a : b)).pageNumber;
}
export function localElements(elements: CanvasElement[], region: PageRegion): CanvasElement[] {
  return elements.filter(e => e.notebookPageNumber === region.pageNumber).map(e => {
    const local = region.x ? moveElement(e, -region.x, 0) : e;
    return local;
  });
}

/** Histories use page-local coordinates, so single/spread layout changes are lossless. */
export class NotebookHistory {
  private pages = new Map<number, { entries: CanvasElement[][]; index: number }>();
  active = 1;
  record(before: CanvasElement[], next: CanvasElement[], regions: PageRegion[]) {
    for (const region of regions) {
      const a = localElements(before, region), b = localElements(next, region);
      // Reader roundtrips preserve element references for the left page; the right
      // page is translated. Compare values only at commits, never at pointer moves.
      if (a.length === b.length && a.every((e, i) => e === b[i] || equalElement(e, b[i]))) continue;
      const h = this.pages.get(region.pageNumber) || { entries: [a], index: 0 };
      h.entries[h.index] = a;
      h.entries = [...h.entries.slice(0, h.index + 1), b].slice(-30); h.index = h.entries.length - 1;
      this.pages.set(region.pageNumber, h); this.active = region.pageNumber;
    }
  }
  availability(page: number) { const h = this.pages.get(page); return { undo: !!h && h.index > 0, redo: !!h && h.index < h.entries.length - 1 }; }
  invalidate(page: number) { this.pages.delete(page); }
  move(elements: CanvasElement[], regions: PageRegion[], direction: -1 | 1): CanvasElement[] | null {
    const region = regions.find(r => r.pageNumber === this.active), h = this.pages.get(this.active);
    if (!region || !h || h.index + direction < 0 || h.index + direction >= h.entries.length) return null;
    h.index += direction;
    return [...elements.filter(e => e.notebookPageNumber !== this.active), ...h.entries[h.index].map(e => region.x ? moveElement(e, region.x, 0) : e)];
  }
}
export function equalElement(a: CanvasElement, b: CanvasElement): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof CanvasElement)[]);
  const equal = (x: unknown, y: unknown) => x === y || typeof x === 'number' && typeof y === 'number' && Math.abs(x - y) < 1e-8;
  return [...keys].every(k => {
    if (k === 'points') return a.points === b.points || !!a.points && !!b.points && a.points.length === b.points.length && a.points.every((p, i) => [...new Set([...Object.keys(p), ...Object.keys(b.points![i])])].every(key => equal(p[key as keyof typeof p], b.points![i][key as keyof typeof p])));
    if (k === 'pdfPageRef') return a.pdfPageRef === b.pdfPageRef || a.pdfPageRef?.id === b.pdfPageRef?.id && a.pdfPageRef?.page === b.pdfPageRef?.page;
    return equal(a[k], b[k]);
  });
}
