export interface UndoAction {
  id: number;
  label: string;
  undo: () => void | Promise<void>;
  redo: () => void | Promise<void>;
  timestamp: number;
}

export interface UndoExecutionResult {
  action: UndoAction;
  direction: 'undo' | 'redo';
}

export class UndoManager {
  private readonly maxEntries: number;
  private undoStack: UndoAction[] = [];
  private redoStack: UndoAction[] = [];
  private nextId = 1;
  private inFlight = false;

  constructor(maxEntries = 50) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  push(entry: {
    label: string;
    undo: () => void | Promise<void>;
    redo: () => void | Promise<void>;
    timestamp?: number;
  }): UndoAction | null {
    // Ignore re-entrant pushes triggered as side effects of an active undo/redo.
    if (this.inFlight) return null;
    const action: UndoAction = {
      id: this.nextId++,
      label: entry.label,
      undo: entry.undo,
      redo: entry.redo,
      timestamp: entry.timestamp ?? Date.now(),
    };
    this.undoStack.push(action);
    if (this.undoStack.length > this.maxEntries) {
      this.undoStack.splice(0, this.undoStack.length - this.maxEntries);
    }
    this.redoStack = [];
    return action;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  peekUndo(): UndoAction | null {
    return this.undoStack.length > 0 ? this.undoStack[this.undoStack.length - 1] : null;
  }

  peekRedo(): UndoAction | null {
    return this.redoStack.length > 0 ? this.redoStack[this.redoStack.length - 1] : null;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  async undo(): Promise<UndoExecutionResult | null> {
    if (this.inFlight || this.undoStack.length === 0) return null;
    const action = this.undoStack.pop()!;
    this.inFlight = true;
    try {
      await action.undo();
      this.redoStack.push(action);
      return { action, direction: 'undo' };
    } catch (err) {
      // Put back on failure so user does not silently lose history
      this.undoStack.push(action);
      throw err;
    } finally {
      this.inFlight = false;
    }
  }

  async redo(): Promise<UndoExecutionResult | null> {
    if (this.inFlight || this.redoStack.length === 0) return null;
    const action = this.redoStack.pop()!;
    this.inFlight = true;
    try {
      await action.redo();
      this.undoStack.push(action);
      return { action, direction: 'redo' };
    } catch (err) {
      this.redoStack.push(action);
      throw err;
    } finally {
      this.inFlight = false;
    }
  }
}

export const formatUndoToast = (label: string, direction: 'undo' | 'redo'): string =>
  direction === 'undo' ? `Geri alındı: ${label}` : `Yinelendi: ${label}`;
