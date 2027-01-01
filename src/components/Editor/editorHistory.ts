export type EditorHistoryMode = 'visual' | 'markdown';

export interface EditorHistorySnapshot {
  content: string;
  selectionStart: number;
  selectionEnd: number;
  mode: EditorHistoryMode;
  groupKey?: string;
  label?: string;
  timestamp: number;
}

export interface EditorHistoryPushOptions {
  /** Force a new undo step instead of coalescing with the previous snapshot. */
  forceNew?: boolean;
  /** Group key for coalescing contiguous edits (e.g. `'type'`, `'erase'`). */
  groupKey?: string;
  /** Human-readable Turkish label for debugging or optional toast feedback. */
  label?: string;
  /** Override timestamp for deterministic unit tests. */
  timestamp?: number;
}

export class EditorHistory {
  private readonly maxEntries: number;
  private readonly coalesceMs: number;
  private entries: EditorHistorySnapshot[] = [];
  private index = -1;

  constructor(options: { maxEntries?: number; coalesceMs?: number } = {}) {
    this.maxEntries = Math.max(2, options.maxEntries ?? 120);
    this.coalesceMs = Math.max(0, options.coalesceMs ?? 500);
  }

  /** Reset the stack to a single initial snapshot (e.g. when switching notes). */
  reset(
    content: string,
    selectionStart = content.length,
    selectionEnd = selectionStart,
    mode: EditorHistoryMode = 'visual',
    timestamp = Date.now(),
  ): void {
    this.entries = [
      {
        content,
        selectionStart,
        selectionEnd,
        mode,
        timestamp,
      },
    ];
    this.index = 0;
  }

  clear(): void {
    this.entries = [];
    this.index = -1;
  }

  get current(): EditorHistorySnapshot | null {
    return this.index >= 0 && this.index < this.entries.length ? this.entries[this.index] : null;
  }

  get length(): number {
    return this.entries.length;
  }

  get cursorIndex(): number {
    return this.index;
  }

  canUndo(): boolean {
    return this.index > 0;
  }

  canRedo(): boolean {
    return this.index >= 0 && this.index < this.entries.length - 1;
  }

  /**
   * Update the selection of the current top snapshot without creating an undo step.
   * Useful right before an atomic action so undoing restores the user's caret.
   */
  syncSelection(selectionStart: number, selectionEnd: number, mode?: EditorHistoryMode): void {
    const top = this.current;
    if (!top) return;
    top.selectionStart = selectionStart;
    top.selectionEnd = selectionEnd;
    if (mode) top.mode = mode;
  }

  /** Record a new state snapshot, coalescing rapid typing bursts when appropriate. */
  push(
    content: string,
    selectionStart: number,
    selectionEnd: number,
    mode: EditorHistoryMode,
    options: EditorHistoryPushOptions = {},
  ): boolean {
    const timestamp = options.timestamp ?? Date.now();
    const top = this.current;

    if (top && top.content === content) {
      top.selectionStart = selectionStart;
      top.selectionEnd = selectionEnd;
      top.mode = mode;
      return false;
    }

    // Truncate redo branch when diverging from history
    if (this.index < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.index + 1);
    }

    const canCoalesce =
      Boolean(top) &&
      !options.forceNew &&
      Boolean(options.groupKey) &&
      top!.groupKey === options.groupKey &&
      top!.mode === mode &&
      timestamp - top!.timestamp <= this.coalesceMs &&
      // Break coalescing when a newline was added or removed so paragraph edits undo cleanly
      Math.abs(countNewlines(content) - countNewlines(top!.content)) === 0;

    if (canCoalesce && top) {
      top.content = content;
      top.selectionStart = selectionStart;
      top.selectionEnd = selectionEnd;
      top.timestamp = timestamp;
      return true;
    }

    this.entries.push({
      content,
      selectionStart,
      selectionEnd,
      mode,
      groupKey: options.groupKey,
      label: options.label,
      timestamp,
    });

    if (this.entries.length > this.maxEntries) {
      const overflow = this.entries.length - this.maxEntries;
      this.entries = this.entries.slice(overflow);
    }
    this.index = this.entries.length - 1;
    return true;
  }

  undo(): EditorHistorySnapshot | null {
    if (!this.canUndo()) return null;
    this.index -= 1;
    return { ...this.entries[this.index] };
  }

  redo(): EditorHistorySnapshot | null {
    if (!this.canRedo()) return null;
    this.index += 1;
    return { ...this.entries[this.index] };
  }
}

function countNewlines(value: string): number {
  let count = 0;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) === 10) count++;
  }
  return count;
}
