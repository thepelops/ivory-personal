/**
 * Lightweight LIFO back-layer stack for overlays (select menus, popovers, dialogs).
 * Ensures Android hardware/gesture back and Escape always dismiss only the
 * topmost open layer instead of closing parent modals or exiting the app.
 */

export type BackLayerClose = () => void;

export interface BackLayerEntry {
  id: number;
  kind: string;
  close: BackLayerClose;
}

declare global {
  interface Window {
    __ivoryHandleBackPress?: () => boolean;
  }
}

const stack: BackLayerEntry[] = [];
let nextLayerId = 1;
let bridgeInstalled = false;

function ensureGlobalBridge(): void {
  if (bridgeInstalled || typeof window === 'undefined') return;
  bridgeInstalled = true;
  window.__ivoryHandleBackPress = () => popTopBackLayer();
}

export function pushBackLayer(close: BackLayerClose, kind = 'layer'): () => void {
  ensureGlobalBridge();
  const id = nextLayerId++;
  stack.push({ id, kind, close });

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const idx = stack.findIndex(entry => entry.id === id);
    if (idx >= 0) {
      stack.splice(idx, 1);
    }
  };
}

export function popTopBackLayer(): boolean {
  const top = stack.pop();
  if (!top) return false;
  top.close();
  return true;
}

export function peekTopBackLayer(): BackLayerEntry | null {
  return stack.length > 0 ? stack[stack.length - 1] : null;
}

export function hasBackLayerAbove(entryId: number): boolean {
  const top = stack.length > 0 ? stack[stack.length - 1] : null;
  return top !== null && top.id !== entryId;
}

export function getBackLayerCount(): number {
  return stack.length;
}

export function pushBackLayerWithId(
  close: BackLayerClose,
  kind = 'layer',
): { id: number; unregister: () => void } {
  ensureGlobalBridge();
  const id = nextLayerId++;
  stack.push({ id, kind, close });

  let removed = false;
  return {
    id,
    unregister: () => {
      if (removed) return;
      removed = true;
      const idx = stack.findIndex(entry => entry.id === id);
      if (idx >= 0) {
        stack.splice(idx, 1);
      }
    },
  };
}
