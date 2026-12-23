import type { Note } from '../../types/note';
import { pruneOrphanPdfPreviews } from '../../components/Canvas/pdfStore';

export interface WorkspaceOptimizationResult {
  pdfPreviewsRemoved: number;
  emptyStrokesRemoved: number;
  historyTrimmed: number;
  bytesSaved: number;
  notesOptimized: number;
}

export const MAX_NOTE_SNAPSHOTS = 20;
export const AUTO_SNAPSHOT_INTERVAL_MS = 15 * 60 * 1000;

const MAX_INLINE_HISTORY = MAX_NOTE_SNAPSHOTS;

function roughByteSize(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return 0;
  }
}

/**
 * Safely compacts workspace storage without touching immutable CRDT `records/*`
 * revisions (so folder/LAN sync tombstones and conflict resolution stay intact).
 */
export async function optimizeWorkspaceNotes(
  notes: Note[],
  saveNote: (note: Note) => Promise<void>,
): Promise<WorkspaceOptimizationResult> {
  const validPdfIds = new Set<string>();
  for (const note of notes) {
    for (const pdf of note.localPdfs || []) {
      if (pdf?.id) validPdfIds.add(pdf.id);
    }
  }

  let pdfPreviewsRemoved = 0;
  let bytesSaved = 0;
  try {
    const pruned = await pruneOrphanPdfPreviews(validPdfIds);
    pdfPreviewsRemoved = pruned.removed;
    bytesSaved += pruned.bytesSaved;
  } catch {
    // Ignore preview store cleanup error in restricted environments.
  }

  let emptyStrokesRemoved = 0;
  let historyTrimmed = 0;
  let notesOptimized = 0;

  for (const note of notes) {
    if (note.isLocked || note.isTrashed) continue;

    let changed = false;
    let nextElements = note.canvasElements;
    let nextHistory = note.history;

    if (Array.isArray(note.canvasElements) && note.canvasElements.length > 0) {
      const beforeCount = note.canvasElements.length;
      const filtered = note.canvasElements.filter(el => {
        if (el.type === 'drawing' && (!el.points || el.points.length === 0)) {
          return false;
        }
        return true;
      });
      const removed = beforeCount - filtered.length;
      if (removed > 0) {
        const removedBytes = roughByteSize(
          note.canvasElements.filter(el => el.type === 'drawing' && (!el.points || el.points.length === 0)),
        );
        emptyStrokesRemoved += removed;
        bytesSaved += removedBytes;
        nextElements = filtered;
        changed = true;
      }
    }

    if (Array.isArray(note.history) && note.history.length > MAX_INLINE_HISTORY) {
      const kept = note.history.slice(0, MAX_INLINE_HISTORY);
      const dropped = note.history.slice(MAX_INLINE_HISTORY);
      historyTrimmed += dropped.length;
      bytesSaved += roughByteSize(dropped);
      nextHistory = kept;
      changed = true;
    }

    if (changed) {
      await saveNote({
        ...note,
        ...(nextElements !== note.canvasElements ? { canvasElements: nextElements } : {}),
        ...(nextHistory !== note.history ? { history: nextHistory } : {}),
        updatedAt: Date.now(),
      });
      notesOptimized++;
    }
  }

  return {
    pdfPreviewsRemoved,
    emptyStrokesRemoved,
    historyTrimmed,
    bytesSaved,
    notesOptimized,
  };
}
