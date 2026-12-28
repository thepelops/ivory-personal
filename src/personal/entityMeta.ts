import type { Note } from '../types/note';

export type EntityKind = 'note' | 'canvas' | 'notebook' | 'pdf';

export function getEntityKind(note: Note): EntityKind {
  if (note.kind === 'notebook') return 'notebook';
  if (note.kind === 'pdf') return 'pdf';
  if (note.mode === 'canvas') return 'canvas';
  return 'note';
}

export function getEntityLabel(kind: EntityKind): string {
  switch (kind) {
    case 'notebook':
      return 'Defter';
    case 'pdf':
      return 'PDF';
    case 'canvas':
      return 'Tuval';
    case 'note':
    default:
      return 'Not';
  }
}

export function getEntityOpenLabel(kind: EntityKind): string {
  switch (kind) {
    case 'notebook':
      return 'Defteri Aç';
    case 'pdf':
      return "PDF'i Aç";
    case 'canvas':
      return 'Tuvali Aç';
    case 'note':
    default:
      return 'Notu Aç';
  }
}

export function getEntityDisplayTitle(note: Note): string {
  const raw = note.title?.trim();
  if (raw) return raw;
  const kind = getEntityKind(note);
  if (kind === 'pdf') return note.localPdfs?.[0]?.name || 'İsimsiz PDF';
  if (kind === 'canvas') return 'Başlıksız tuval';
  if (kind === 'notebook') return 'Başlıksız defter';
  return 'Başlıksız not';
}

export function getEntitySnippet(note: Note): string {
  if (note.isLocked) return 'Kilitli içerik';
  const kind = getEntityKind(note);
  if (kind === 'pdf') {
    const total = note.localPdfs?.[0]?.pageCount || 1;
    return `PDF · Sayfa ${note.pdfLastPage || 1} / ${total}`;
  }
  if (kind === 'notebook') {
    return `Defter · ${note.notebookPageCount || 2} sayfa`;
  }
  if (kind === 'canvas') {
    return `Tuval · ${note.canvasElements?.length || 0} öğe`;
  }
  return note.content.replace(/[#*`[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Boş not';
}

export function areItemsManuallyLinked(a: Note, b: Note): boolean {
  if (a.id === b.id) return false;
  return Boolean(
    a.linkedIds?.includes(b.id) ||
    b.linkedIds?.includes(a.id) ||
    a.sourceNoteId === b.id ||
    b.sourceNoteId === a.id,
  );
}
