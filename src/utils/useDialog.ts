import { useEffect, useRef, type RefObject } from 'react';
const openDialogs: HTMLElement[] = [];

export function useDialog(open: boolean, ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);
  const triggerRef = useRef<HTMLElement | null>(null);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (open) return;
    const remember = (event: PointerEvent) => {
      triggerRef.current = (event.target as HTMLElement)?.closest<HTMLElement>('button, summary, a[href]') || null;
    };
    const clear = () => { triggerRef.current = null; };
    document.addEventListener('pointerdown', remember, true);
    document.addEventListener('keydown', clear, true);
    return () => { document.removeEventListener('pointerdown', remember, true); document.removeEventListener('keydown', clear, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const previous = triggerRef.current || document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    if (dialog) openDialogs.push(dialog);
    const isVisibleFocusable = (element: HTMLElement) => element.tabIndex >= 0 && element.getClientRects().length > 0;
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]') || []).filter(isVisibleFocusable);
    const preferredInitialFocus = () => {
      const preferred = Array.from(dialog?.querySelectorAll<HTMLElement>('[autofocus]:not([disabled]), input:not([type="hidden"]):not([disabled]), textarea:not([disabled])') || []).filter(isVisibleFocusable);
      const autofocused = preferred.find(el => el.hasAttribute('autofocus'));
      return autofocused || preferred[0] || dialog;
    };
    const frame = requestAnimationFrame(() => preferredInitialFocus()?.focus({ preventScroll: true }));
    const keydown = (event: KeyboardEvent) => {
      if (dialog !== openDialogs.at(-1)) return;
      if (event.key === 'Escape') {
        if (document.querySelector('.personal-select-menu')) return;
        event.preventDefault(); event.stopImmediatePropagation(); closeRef.current();
      }
      if (event.key !== 'Tab') return;
      const items = focusable(), first = items[0], last = items.at(-1);
      if (!first) { event.preventDefault(); dialog?.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown, true);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('keydown', keydown, true); if (dialog) openDialogs.splice(openDialogs.indexOf(dialog), 1); if (previous?.isConnected) previous.focus(); };
  }, [open, ref]);
}
