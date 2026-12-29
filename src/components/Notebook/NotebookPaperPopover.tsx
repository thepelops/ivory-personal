import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { Note } from '../../types/note';

export interface PaperColorPreset { color: string; label: string }

interface ColorSectionProps {
  label: string;
  kind: 'Kâğıt' | 'Çizgi';
  presets: readonly PaperColorPreset[];
  value: string;
  placeholder: string;
  onChange: (color: string) => void;
}

/** Tek "Özel" tetikleyicisi; hex taslağı her dış değişiklikte (hazır renk, seçici) senkronlanır. */
function ColorSection({ label, kind, presets, value, placeholder, onChange }: ColorSectionProps) {
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const isPreset = presets.some(p => p.color.toLowerCase() === value.toLowerCase());
  const safeValue = /^#[0-9a-f]{6}$/i.test(value) ? value : placeholder;
  const displayDraft = draft ?? value.toUpperCase();

  return (
    <div className="notebook-paper-section">
      <div className="notebook-paper-section-head">
        <span className="notebook-paper-section-label">{label}</span>
        <button
          type="button"
          className="notebook-custom-toggle"
          aria-expanded={custom}
          data-active={!isPreset}
          onClick={() => setCustom(v => !v)}
        >
          {!custom && !isPreset && (
            <span
              className="notebook-custom-toggle-dot"
              style={{ backgroundColor: safeValue }}
              aria-hidden="true"
            />
          )}
          <span>Özel</span>
        </button>
      </div>
      <div className="notebook-swatch-row">
        {presets.map(preset => (
          <button
            key={preset.color}
            type="button"
            className="notebook-swatch-btn"
            aria-label={`${kind} rengi: ${preset.label}`}
            aria-pressed={value.toLowerCase() === preset.color.toLowerCase()}
            title={preset.label}
            style={{ backgroundColor: preset.color }}
            onClick={() => { setDraft(null); onChange(preset.color); }}
          />
        ))}
      </div>
      {custom && (
        <div className="notebook-custom-hex-row">
          <label className="notebook-custom-hex-picker" style={{ backgroundColor: safeValue }}>
            <input
              type="color"
              aria-label={`Özel ${kind.toLowerCase()} renk seçici`}
              value={safeValue}
              onChange={e => { setDraft(null); onChange(e.target.value); }}
            />
          </label>
          <input
            type="text"
            className="notebook-custom-hex-input"
            aria-label={`${kind} renk kodu`}
            placeholder={placeholder}
            maxLength={7}
            value={displayDraft}
            onChange={e => {
              const next = e.target.value;
              setDraft(next);
              if (/^#[0-9a-f]{6}$/i.test(next.trim())) onChange(next.trim());
            }}
            onBlur={() => setDraft(null)}
          />
        </div>
      )}
    </div>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  triggerRef?: RefObject<HTMLElement | null>;
  anchorRect?: DOMRect | null;
  singlePage: boolean;
  onChangeLayout: (layout: NonNullable<Note['notebookPageLayout']>) => void;
  paperLayouts: ReadonlyArray<{ id: NonNullable<Note['notebookPaper']>; label: string }>;
  paperColors: readonly PaperColorPreset[];
  ruleColors: readonly PaperColorPreset[];
  activePaper: NonNullable<Note['notebookPaper']>;
  activePaperColor: string;
  activeRuleColor: string;
  pageTurnAnimation: boolean;
  onUpdateNotebook: (changes: Partial<Note>) => void;
}

/** Defter tipi / kâğıt / çizgi popover'ı: portal + mobilde alt sayfa (NotebookFontPopover deseni). */
export function NotebookPaperPopover({
  open, onClose, triggerRef, anchorRect, singlePage, onChangeLayout, paperLayouts, paperColors, ruleColors,
  activePaper, activePaperColor, activeRuleColor, pageTurnAnimation, onUpdateNotebook,
}: Props) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const [isSheet, setIsSheet] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches);
  const [metrics, setMetrics] = useState<{ top: number; right: number; left: number | null; maxHeight: number; bottom: number }>({
    top: 56,
    right: 12,
    left: null,
    maxHeight: 560,
    bottom: 0,
  });

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const sync = () => setIsSheet(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    const update = () => {
      const vw = vv?.width || window.innerWidth;
      const vh = vv?.height || window.innerHeight;
      if (isSheet) {
        const keyboard = vv ? Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height))) : 0;
        setMetrics(m => ({ ...m, bottom: keyboard, maxHeight: Math.max(220, Math.round(vh * 0.82)) }));
      } else {
        const rect = triggerRef?.current?.getBoundingClientRect() ?? anchorRect ?? null;
        const popW = Math.min(332, vw - 20);
        if (rect && rect.width > 0 && rect.height > 0) {
          const top = Math.max(12, Math.min(Math.round(rect.bottom + 8), vh - 220));
          const left = Math.max(10, Math.min(Math.round(rect.right - popW), Math.round(vw - popW - 10)));
          setMetrics(m => ({ ...m, top, left, right: 12, maxHeight: Math.max(220, Math.round(vh - top - 16)) }));
        } else {
          const top = Math.max(12, Math.min(56, Math.round(vh * 0.08)));
          setMetrics(m => ({ ...m, top, left: null, right: 12, maxHeight: Math.max(220, Math.round(vh - top - 16)) }));
        }
      }
    };
    update();
    window.addEventListener('resize', update);
    vv?.addEventListener('resize', update);
    return () => { window.removeEventListener('resize', update); vv?.removeEventListener('resize', update); };
  }, [open, isSheet, triggerRef, anchorRect]);

  // Açılışta odağı popover içine al, kapanışta tetikleyiciye geri döndür.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      requestAnimationFrame(() => {
        const target = popoverRef.current?.querySelector<HTMLElement>('button[aria-pressed="true"], button') ?? popoverRef.current;
        target?.focus({ preventScroll: true });
      });
    } else if (!open && wasOpenRef.current) {
      const returnTo = triggerRef?.current ?? previousFocusRef.current;
      previousFocusRef.current = null;
      if (returnTo && returnTo.isConnected) {
        returnTo.focus({ preventScroll: true });
      }
    }
    wasOpenRef.current = open;
  }, [open, triggerRef]);

  // Escape ve dışarı tıklama (pointerdown) ile kapatma.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open, onClose, triggerRef]);

  if (!open || typeof document === 'undefined') return null;

  const style: CSSProperties & { '--nb-active-paper': string; '--nb-active-rule': string } = {
    '--nb-active-paper': activePaperColor,
    '--nb-active-rule': activeRuleColor,
    ...(isSheet
      ? { position: 'fixed', left: 0, right: 0, bottom: metrics.bottom, top: 'auto', width: 'auto', maxHeight: metrics.maxHeight }
      : metrics.left !== null
        ? { position: 'fixed', top: metrics.top, left: metrics.left, right: 'auto', maxHeight: metrics.maxHeight }
        : { position: 'fixed', top: metrics.top, right: metrics.right, left: 'auto', maxHeight: metrics.maxHeight }),
  };

  return createPortal(
    <>
      {isSheet && <div className="notebook-font-sheet-backdrop is-paper-sheet" data-canvas-ui aria-hidden="true" onClick={onClose} />}
      <div
        ref={popoverRef}
        tabIndex={-1}
        data-canvas-ui
        data-viewport-aware-menu
        className={`notebook-paper-popover${isSheet ? ' is-sheet' : ''}`}
        role="dialog"
        aria-label="Defter tipi ayarları"
        style={style}
      >
        <div className="notebook-paper-popover-title">
          <strong>Defter tipi</strong>
          <button type="button" aria-label="Defter tipi ayarlarını kapat" onClick={onClose}><X /></button>
        </div>
        <div className="notebook-type-options" role="group" aria-label="Defter tipi seçimi">
          <button type="button" aria-pressed={singlePage} onClick={() => onChangeLayout('single')}>
            <span className="notebook-type-preview type-single" aria-hidden="true"><i /></span>
            <strong>Tek sayfa</strong><span>Dikey defter</span>
          </button>
          <button type="button" aria-pressed={!singlePage} onClick={() => onChangeLayout('double')}>
            <span className="notebook-type-preview type-double" aria-hidden="true"><i /><i /></span>
            <strong>Çift sayfa</strong><span>Açık defter</span>
          </button>
        </div>
        <p className="notebook-type-note">{singlePage ? 'Sayfalar üstten arkaya katlanır.' : 'Sayfalar yana doğru çevrilir.'}</p>
        <div className="notebook-paper-section">
          <span className="notebook-paper-section-label">Kâğıt düzeni</span>
          <div className="notebook-paper-layout-grid" role="group" aria-label="Defter kâğıt düzeni">
            {paperLayouts.map(item => (
              <button key={item.id} type="button" aria-pressed={activePaper === item.id} onClick={() => onUpdateNotebook({ notebookPaper: item.id })}>
                <span className={`notebook-paper-mini paper-${item.id}`} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
        <ColorSection
          label="Kâğıt rengi" kind="Kâğıt" presets={paperColors} value={activePaperColor} placeholder="#FFFEFA"
          onChange={color => onUpdateNotebook({ notebookPaperColor: color })}
        />
        <ColorSection
          label="Çizgi rengi" kind="Çizgi" presets={ruleColors} value={activeRuleColor} placeholder="#D6D9E0"
          onChange={color => onUpdateNotebook({ notebookRuleColor: color })}
        />
        <div className="notebook-motion-setting">
          <span id="notebook-motion-label">Sayfa animasyonu</span>
          <button
            type="button" role="switch" aria-labelledby="notebook-motion-label" aria-checked={pageTurnAnimation}
            className="notebook-switch" onClick={() => onUpdateNotebook({ notebookPageTurnAnimation: !pageTurnAnimation })}
          >
            <span className="notebook-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
