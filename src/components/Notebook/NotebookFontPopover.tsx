import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Search, Star, Trash2, Upload, X } from 'lucide-react';
import type { Note, NoteFont } from '../../types/note';
import {
  deleteCustomFont,
  listCustomFonts,
  saveCustomFontFile,
  saveSystemFont,
  type CustomFontRecord,
} from '../../utils/customFonts';
import {
  FONT_OPTIONS,
  ensureFont,
  readFavoriteFonts,
  resolveNotebookFont,
  toggleFavoriteFont,
} from '../../utils/fonts';
import {
  computeNotebookPageMetrics,
  DEFAULT_NOTEBOOK_FONT_SIZE,
  NOTEBOOK_FONT_SIZES,
  NOTEBOOK_INK_PRESETS,
} from './notebookTypography';

const CATEGORIES = ['Tümü', 'Favoriler', 'Özel', 'Sade', 'Kitap', 'El yazısı', 'Kod', 'Yuvarlak', 'Karakter'] as const;

const normalize = (value: string) =>
  value
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');

interface NotebookFontPopoverProps {
  open: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  notebook: Note;
  fontVersion: number;
  onClose: () => void;
  onUpdateNotebook: (changes: Partial<Note>) => void;
}

export const NotebookFontPopover: React.FC<NotebookFontPopoverProps> = ({
  open,
  triggerRef,
  notebook,
  fontVersion,
  onClose,
  onUpdateNotebook,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const fontListRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('Tümü');
  const [favorites, setFavorites] = useState<NoteFont[]>(() => readFavoriteFonts());
  const [customFonts, setCustomFonts] = useState<CustomFontRecord[]>([]);
  const [systemFontName, setSystemFontName] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCustomInk, setShowCustomInk] = useState(false);
  const [fallbackPos, setFallbackPos] = useState<{ left: number; top: number; maxHeight?: number }>({ left: 12, top: 64 });
  const [isSheet, setIsSheet] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 640px)').matches : false,
  );
  const [sheetMetrics, setSheetMetrics] = useState<{ bottom: number; maxHeight: number }>({
    bottom: 0,
    maxHeight: 560,
  });

  const resolveTrigger = () =>
    triggerRef.current ??
    (typeof document !== 'undefined'
      ? document.querySelector<HTMLElement>('[data-nb-font-trigger], .notebook-font-button')
      : null);

  const supportsAnchor =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('position-area', 'block-end');
  const hasCssAnchor =
    open && typeof document !== 'undefined' && Boolean(document.querySelector('.notebook-font-button'));
  const useAnchor = supportsAnchor && !isSheet && hasCssAnchor;

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const syncSheet = () => setIsSheet(mq.matches);
    syncSheet();
    mq.addEventListener('change', syncSheet);
    return () => mq.removeEventListener('change', syncSheet);
  }, []);

  useEffect(() => {
    const syncFavorites = () => setFavorites(readFavoriteFonts());
    window.addEventListener('ivory:favorite-fonts-changed', syncFavorites);
    return () => window.removeEventListener('ivory:favorite-fonts-changed', syncFavorites);
  }, []);

  useEffect(() => {
    if (!open) return;
    ensureFont(notebook.font);
    void listCustomFonts().then(setCustomFonts).catch(() => undefined);
    const raf = requestAnimationFrame(() => {
      setErrorMessage('');
      setStatusMessage('');
      if (window.matchMedia('(pointer: fine) and (hover: hover)').matches) {
        searchInputRef.current?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [open, notebook.font]);

  useEffect(() => {
    if (!open) return;
    const syncCustom = () => {
      void listCustomFonts().then(setCustomFonts).catch(() => undefined);
    };
    window.addEventListener('ivory:custom-fonts-changed', syncCustom);
    return () => window.removeEventListener('ivory:custom-fonts-changed', syncCustom);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    const updatePosition = () => {
      const vw = vv?.width || window.innerWidth;
      const vh = vv?.height || window.innerHeight;
      const ox = vv?.offsetLeft || 0;
      const oy = vv?.offsetTop || 0;

      if (isSheet) {
        const keyboardOffset = vv ? Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height))) : 0;
        const maxHeight = Math.max(220, Math.min(Math.round(vh * 0.82), Math.round(vh - 24)));
        setSheetMetrics({ bottom: keyboardOffset, maxHeight });
        return;
      }

      if (useAnchor) return;

      const trigger = resolveTrigger();
      const panel = panelRef.current;
      const maxHeight = Math.max(220, Math.min(560, Math.round(vh - 24)));
      const panelWidth = panel?.offsetWidth || Math.min(368, vw - 24);
      const panelHeight = Math.min(panel?.offsetHeight || Math.min(520, vh - 80), maxHeight);

      if (!trigger) {
        // Anchor cleanly near the top-center of the workspace when no button ref is attached.
        const centeredLeft = ox + Math.max(12, Math.round((vw - panelWidth) / 2));
        const safeTop = oy + Math.max(58, Math.min(72, Math.round(vh * 0.08)));
        setFallbackPos({ left: centeredLeft, top: safeTop, maxHeight: Math.max(220, Math.min(maxHeight, Math.round(vh - safeTop + oy - 16))) });
        return;
      }
      const rect = trigger.getBoundingClientRect();

      const left = ox + Math.max(12, Math.min(rect.right - panelWidth - ox, vw - panelWidth - 12));
      let top = rect.bottom + 8;
      if (top + panelHeight > oy + vh - 12 && rect.top - 8 - panelHeight >= oy + 12) {
        top = rect.top - 8 - panelHeight;
      } else {
        top = oy + Math.max(12, Math.min(top - oy, vh - panelHeight - 12));
      }
      setFallbackPos({ left, top, maxHeight });
    };

    updatePosition();
    const panel = panelRef.current;
    const observer = panel && !isSheet && !useAnchor ? new ResizeObserver(updatePosition) : null;
    if (panel && observer) observer.observe(panel);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    vv?.addEventListener('resize', updatePosition);
    vv?.addEventListener('scroll', updatePosition);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      vv?.removeEventListener('resize', updatePosition);
      vv?.removeEventListener('scroll', updatePosition);
    };
  }, [open, isSheet, useAnchor, triggerRef]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const trigger = resolveTrigger();
      if (panelRef.current?.contains(target) || trigger?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        resolveTrigger()?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose, triggerRef]);

  const normalizedQuery = normalize(query.trim());

  const visibleCustomFonts = useMemo(() => {
    if (category !== 'Tümü' && category !== 'Özel') return [];
    if (!normalizedQuery) return customFonts;
    return customFonts.filter(font =>
      normalize(`${font.name} özel ${font.source === 'file' ? 'dosya' : 'sistem'}`).includes(normalizedQuery),
    );
  }, [customFonts, category, normalizedQuery]);

  const visibleBuiltinFonts = useMemo(() => {
    if (category === 'Özel') return [];
    return FONT_OPTIONS.filter(font => {
      if (category === 'Favoriler' && !favorites.includes(font.id)) return false;
      if (category !== 'Tümü' && category !== 'Favoriler' && font.category !== category) return false;
      if (!normalizedQuery) return true;
      return normalize(`${font.label} ${font.category} ${font.character || ''} ${font.description || ''}`).includes(
        normalizedQuery,
      );
    });
  }, [category, favorites, normalizedQuery]);

  useEffect(() => {
    if (!open) return;
    // Load the first small batch immediately, then lazily load remaining font previews on scroll.
    visibleBuiltinFonts.slice(0, 8).forEach(font => ensureFont(font.id));
    const listEl = fontListRef.current;
    if (!listEl || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const fontId = (entry.target as HTMLElement).dataset.fontId;
          if (fontId) ensureFont(fontId);
          observer.unobserve(entry.target);
        }
      },
      { root: listEl, rootMargin: '120px 0px' },
    );
    listEl.querySelectorAll<HTMLElement>('[data-font-id]').forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [open, visibleBuiltinFonts]);

  if (!open) return null;

  const activeFont = resolveNotebookFont(notebook);
  const activePaper = notebook.notebookPaper || 'ruled';
  const activeFontSize = notebook.notebookFontSize || DEFAULT_NOTEBOOK_FONT_SIZE;
  const activeInkColor = notebook.notebookTextColor || null;
  const metrics = computeNotebookPageMetrics(activePaper, activeFontSize, activeFont.family, activeFont.scale);

  const selectBuiltinFont = (fontId: NoteFont) => {
    ensureFont(fontId);
    onUpdateNotebook({
      font: fontId,
      notebookCustomFontId: null,
      notebookCustomFontName: null,
      notebookCustomFontFamily: null,
    });
  };

  const selectCustomFont = (record: CustomFontRecord) => {
    onUpdateNotebook({
      notebookCustomFontId: record.id,
      notebookCustomFontName: record.name,
      notebookCustomFontFamily: record.family,
    });
  };

  const handleUploadFontFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const saved = await saveCustomFontFile(file);
      setCustomFonts(await listCustomFonts());
      selectCustomFont(saved);
      setStatusMessage(`“${saved.name}” yüklendi ve uygulandı.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Font yüklenemedi.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddSystemFont = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!systemFontName.trim() || busy) return;
    setBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const saved = await saveSystemFont(systemFontName);
      setCustomFonts(await listCustomFonts());
      selectCustomFont(saved);
      setSystemFontName('');
      setStatusMessage(`“${saved.name}” eklendi ve uygulandı.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Sistem fontu eklenemedi.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCustomFont = async (record: CustomFontRecord) => {
    await deleteCustomFont(record.id);
    setCustomFonts(await listCustomFonts());
    if (notebook.notebookCustomFontId === record.id) {
      onUpdateNotebook({
        notebookCustomFontId: null,
        notebookCustomFontName: null,
        notebookCustomFontFamily: null,
      });
    }
    setStatusMessage(`“${record.name}” kaldırıldı.`);
  };

  const panelStyle: React.CSSProperties | undefined = isSheet
    ? {
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: sheetMetrics.bottom,
        top: 'auto',
        maxHeight: sheetMetrics.maxHeight,
      }
    : useAnchor
      ? undefined
      : {
          position: 'fixed',
          left: fallbackPos.left,
          top: fallbackPos.top,
          maxHeight: fallbackPos.maxHeight,
        };

  return createPortal(
    <>
      {isSheet && (
        <div
          className="notebook-font-sheet-backdrop"
          data-canvas-ui
          aria-hidden="true"
          onClick={onClose}
        />
      )}
      <div
        ref={panelRef}
        data-canvas-ui
        data-viewport-aware-menu
        role="dialog"
        aria-label="Defter yazı tipi ve satır ayarları"
        className={`notebook-font-popover${isSheet ? ' is-sheet' : ''}`}
        style={panelStyle}
      >
      <div className="notebook-font-popover-head">
        <div>
          <strong>Yazı tipi ve satır</strong>
          <span>
            Seçili: <b style={{ fontFamily: activeFont.family }}>{activeFont.label}</b>
          </span>
        </div>
        <button type="button" aria-label="Yazı tipi ayarlarını kapat" onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="notebook-font-search">
        <Search size={14} aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="search"
          aria-label="Defter yazı tipi ara"
          placeholder="Yazı tipi ara…"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        {query && (
          <button type="button" aria-label="Aramayı temizle" onClick={() => setQuery('')}>
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="notebook-font-categories" role="tablist" aria-label="Yazı tipi kategorileri">
        {CATEGORIES.map(cat => (
          <button
            key={cat}
            type="button"
            role="tab"
            aria-selected={category === cat}
            className={category === cat ? 'is-active' : ''}
            onClick={() => setCategory(cat)}
          >
            {cat === 'Favoriler' && favorites.length > 0
              ? `Favoriler (${favorites.length})`
              : cat === 'Özel' && customFonts.length > 0
                ? `Özel (${customFonts.length})`
                : cat}
          </button>
        ))}
      </div>

      <div ref={fontListRef} className="notebook-font-list" role="listbox" aria-label="Yazı tipleri">
        {visibleCustomFonts.map(font => {
          const isSelected = notebook.notebookCustomFontId === font.id;
          return (
            <div key={font.id} className={`notebook-font-row${isSelected ? ' is-selected' : ''}`}>
              <button
                type="button"
                role="option"
                aria-selected={isSelected}
                className="notebook-font-option"
                onClick={() => selectCustomFont(font)}
              >
                <strong style={{ fontFamily: font.family }}>{font.name}</strong>
                <span>{font.source === 'file' ? 'Özel dosya' : 'Sistem'}</span>
                {isSelected && <Check size={14} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="notebook-font-row-action is-danger"
                aria-label={`${font.name} özel fontunu sil`}
                title="Özel fontu kaldır"
                onClick={() => void handleDeleteCustomFont(font)}
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
          );
        })}

        {visibleBuiltinFonts.map(font => {
          const isSelected = !notebook.notebookCustomFontId && notebook.font === font.id;
          const isFav = favorites.includes(font.id);
          return (
            <div key={font.id} data-font-id={font.id} className={`notebook-font-row${isSelected ? ' is-selected' : ''}`}>
              <button
                type="button"
                className={`notebook-font-row-action${isFav ? ' is-fav' : ''}`}
                aria-label={isFav ? `${font.label} favorilerden çıkar` : `${font.label} favorilere ekle`}
                aria-pressed={isFav}
                onClick={() => setFavorites(toggleFavoriteFont(font.id))}
              >
                <Star size={13} className={isFav ? 'fill-current' : ''} aria-hidden="true" />
              </button>
              <button
                type="button"
                role="option"
                aria-selected={isSelected}
                className="notebook-font-option"
                onClick={() => selectBuiltinFont(font.id)}
              >
                <strong style={{ fontFamily: font.family }}>{font.label}</strong>
                <span>{font.category}</span>
                {isSelected && <Check size={14} aria-hidden="true" />}
              </button>
            </div>
          );
        })}

        {visibleCustomFonts.length === 0 && visibleBuiltinFonts.length === 0 && (
          <p className="notebook-font-empty">
            {category === 'Özel'
              ? 'Henüz özel font eklemedin. Aşağıdan bilgisayarından font yükleyebilir veya sistem fontu adı ekleyebilirsin.'
              : 'Aramaya uygun yazı tipi bulunamadı.'}
          </p>
        )}
      </div>

      <div className="notebook-font-custom-box">
        <input
          ref={fileInputRef}
          type="file"
          accept=".ttf,.otf,.woff,.woff2"
          className="hidden"
          aria-label="Özel font dosyası yükle"
          onChange={handleUploadFontFile}
        />
        <button
          type="button"
          className="notebook-font-upload-btn"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={14} aria-hidden="true" />
          <span>Özel font yükle (.ttf, .otf, .woff2)</span>
        </button>

        <form className="notebook-system-font-form" onSubmit={handleAddSystemFont}>
          <input
            type="text"
            value={systemFontName}
            onChange={e => setSystemFontName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                e.preventDefault();
              }
            }}
            placeholder="Sistem fontu adı (ör. Georgia)"
            aria-label="Sistem fontu adı"
            maxLength={80}
          />
          <button type="submit" disabled={busy || !systemFontName.trim()} aria-label="Sistem fontunu ekle">
            <Plus size={14} aria-hidden="true" />
            <span>Ekle</span>
          </button>
        </form>
        {(statusMessage || errorMessage) && (
          <p role="status" className={`notebook-font-feedback${errorMessage ? ' is-error' : ''}`}>
            {errorMessage || statusMessage}
          </p>
        )}
      </div>

      <div className="notebook-paper-section">
        <div className="notebook-paper-section-head">
          <span className="notebook-paper-section-label">Yazı boyutu</span>
          <span className="notebook-font-align-badge">
            {metrics.ruleSnap
              ? `Çizgi uyumu: ${metrics.lineHeight}px · ${metrics.rowSpan} satır`
              : `Boş sayfa · ${metrics.lineHeight}px aralık`}
          </span>
        </div>
        <div className="notebook-font-size-pills" role="group" aria-label="Defter yazı boyutu">
          {NOTEBOOK_FONT_SIZES.map(size => (
            <button
              key={size}
              type="button"
              aria-pressed={activeFontSize === size}
              onClick={() => onUpdateNotebook({ notebookFontSize: size })}
            >
              {size}
            </button>
          ))}
        </div>
      </div>

      <div className="notebook-paper-section">
        <div className="notebook-paper-section-head">
          <span className="notebook-paper-section-label">Varsayılan mürekkep</span>
          <button
            type="button"
            className="notebook-custom-toggle"
            aria-expanded={showCustomInk}
            onClick={() => setShowCustomInk(v => !v)}
          >
            Özel renk
          </button>
        </div>
        <div className="notebook-ink-swatches">
          {NOTEBOOK_INK_PRESETS.map(preset => {
            const pressed = (activeInkColor || null) === preset.color;
            return (
              <button
                key={preset.label}
                type="button"
                className={`notebook-ink-btn${preset.color === null ? ' is-auto' : ''}`}
                aria-label={`Mürekkep rengi: ${preset.label}`}
                aria-pressed={pressed}
                title={preset.label}
                style={preset.color ? { backgroundColor: preset.color } : undefined}
                onClick={() => onUpdateNotebook({ notebookTextColor: preset.color })}
              >
                {preset.color === null ? 'Oto' : null}
              </button>
            );
          })}
          <label className="notebook-swatch-custom" title="Özel mürekkep rengi" style={{ '--swatch-custom': activeInkColor || '#23201D' } as React.CSSProperties}>
            <input
              type="color"
              aria-label="Özel mürekkep rengi"
              value={activeInkColor && /^#[\da-f]{6}$/i.test(activeInkColor) ? activeInkColor : '#23201D'}
              onChange={e => onUpdateNotebook({ notebookTextColor: e.target.value })}
            />
            <span>+</span>
          </label>
        </div>
        {showCustomInk && (
          <div className="notebook-custom-hex-row">
            <label className="notebook-custom-hex-picker" style={{ backgroundColor: activeInkColor || '#23201D' }}>
              <input
                type="color"
                aria-label="Özel mürekkep renk seçici"
                value={activeInkColor && /^#[\da-f]{6}$/i.test(activeInkColor) ? activeInkColor : '#23201D'}
                onChange={e => onUpdateNotebook({ notebookTextColor: e.target.value })}
              />
            </label>
            <input
              type="text"
              className="notebook-custom-hex-input"
              aria-label="Mürekkep renk kodu"
              placeholder="#23201D"
              maxLength={7}
              value={activeInkColor || ''}
              onChange={e => {
                const value = e.target.value.trim();
                if (!value) onUpdateNotebook({ notebookTextColor: null });
                else if (/^#[0-9a-f]{6}$/i.test(value)) onUpdateNotebook({ notebookTextColor: value });
              }}
            />
            <span className="notebook-custom-hex-hint">{activeInkColor ? activeInkColor.toUpperCase() : 'Oto'}</span>
          </div>
        )}
      </div>
    </div>
    </>,
    document.body,
  );
};
