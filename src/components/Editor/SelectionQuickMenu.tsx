import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bold,
  Brackets,
  Check,
  Code,
  Copy,
  FilePlus2,
  Italic,
  Link2,
  ListTodo,
  MoreHorizontal,
  RemoveFormatting,
} from 'lucide-react';
import { HIGHLIGHT_COLORS, type ActiveMarks, type HighlightColor, type InlineFormat } from './inlineFormat';
import {
  computeSelectionMenuPosition,
  isWrappedInWikiLink,
  type SelectionRectLike,
} from './selectionQuickMenuHelpers';

export interface SelectionQuickMenuProps {
  visible: boolean;
  selectedText: string;
  anchorRect: SelectionRectLike | null;
  minTop?: number;
  activeMarks: ActiveMarks;
  highlightColor: HighlightColor;
  onHighlightColor: (color: HighlightColor | 'remove') => void;
  onFormat: (format: InlineFormat) => void;
  onClearFormatting: () => void;
  onToggleWikiLink: () => void;
  onCreateTask?: () => void;
  onExtractToNote?: () => void;
}

export const SelectionQuickMenu: React.FC<SelectionQuickMenuProps> = ({
  visible,
  selectedText,
  anchorRect,
  minTop = 8,
  activeMarks,
  highlightColor,
  onHighlightColor,
  onFormat,
  onClearFormatting,
  onToggleWikiLink,
  onCreateTask,
  onExtractToNote,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copied, setCopied] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'above' | 'below' }>({
    top: -9999,
    left: -9999,
    placement: 'above',
  });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!visible) {
      setCopied(false);
      setMoreOpen(false);
    }
  }, [visible, selectedText]);

  useLayoutEffect(() => {
    if (!visible || !anchorRect) return;
    const isCoarse =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 640);
    const measuredWidth = menuRef.current?.offsetWidth || 268;
    const measuredHeight = menuRef.current?.offsetHeight || 38;
    const next = computeSelectionMenuPosition(
      anchorRect,
      { width: measuredWidth, height: measuredHeight },
      { width: window.innerWidth, height: window.innerHeight },
      {
        minTop,
        gap: isCoarse ? 14 : 9,
        margin: 8,
        preferBelow: isCoarse,
      },
    );
    setCoords((prev) =>
      prev.top === next.top && prev.left === next.left && prev.placement === next.placement
        ? prev
        : next,
    );
  }, [visible, anchorRect, minTop, selectedText]);

  if (!visible || !anchorRect || typeof document === 'undefined') return null;

  const wikiActive = isWrappedInWikiLink(selectedText);
  const currentHlColor =
    activeMarks.highlight && activeMarks.highlightColor ? activeMarks.highlightColor : highlightColor;

  const keepSelection = (e: React.SyntheticEvent) => {
    e.preventDefault();
  };

  const handleCopy = () => {
    const text = selectedText;
    if (!text) return;
    const markCopied = () => {
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1400);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(markCopied).catch(() => {
        try {
          document.execCommand('copy');
          markCopied();
        } catch {
          // Sessizce yoksay
        }
      });
    } else {
      try {
        document.execCommand('copy');
        markCopied();
      } catch {
        // Sessizce yoksay
      }
    }
  };

  const runMoreAction = (fn: () => void) => {
    setMoreOpen(false);
    fn();
  };

  return createPortal(
    <div
      ref={menuRef}
      role="toolbar"
      aria-label="Seçili metin hızlı işlemler"
      className={`studio-sel-menu is-${coords.placement}`}
      style={{ top: coords.top, left: coords.left }}
      onMouseDown={keepSelection}
      onPointerDown={keepSelection}
    >
      <div className="studio-sel-menu-swatches" role="group" aria-label="Fosforlu kalem renkleri">
        {HIGHLIGHT_COLORS.map((item) => {
          const isSelected = activeMarks.highlight && currentHlColor === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className="studio-sel-swatch"
              aria-pressed={isSelected}
              aria-label={isSelected ? `${item.label} vurguyu kaldır` : `${item.label} vurgu`}
              title={isSelected ? `${item.label} vurguyu kaldır` : `${item.label} vurgu`}
              onMouseDown={keepSelection}
              onClick={() => onHighlightColor(item.id)}
            >
              <span
                className="studio-sel-swatch-dot"
                style={{ backgroundColor: `var(${item.swatchVar})` }}
              />
            </button>
          );
        })}
      </div>

      <span className="studio-sel-divider" aria-hidden="true" />

      <div className="studio-sel-menu-group" role="group" aria-label="Hızlı işlemler">
        <button
          type="button"
          className={`studio-sel-icon-btn${wikiActive ? ' is-active' : ''}`}
          aria-pressed={wikiActive}
          aria-label={wikiActive ? 'Not bağlantısını kaldır' : 'Bağla'}
          title={wikiActive ? 'Not bağlantısını kaldır' : 'Not bağlantısı olarak bağla ([[ ]])'}
          onMouseDown={keepSelection}
          onClick={onToggleWikiLink}
        >
          <Brackets className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        {onCreateTask && (
          <button
            type="button"
            className="studio-sel-icon-btn"
            aria-label="Görevlere ekle"
            title="Görevler panosuna ekle"
            onMouseDown={keepSelection}
            onClick={onCreateTask}
          >
            <ListTodo className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className={`studio-sel-icon-btn${copied ? ' is-active' : ''}`}
          aria-label={copied ? 'Kopyalandı' : 'Kopyala'}
          title={copied ? 'Kopyalandı' : 'Kopyala'}
          onMouseDown={keepSelection}
          onClick={handleCopy}
        >
          {copied ? (
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
        <div className="studio-sel-more-anchor">
          <button
            type="button"
            className={`studio-sel-icon-btn${moreOpen ? ' is-active' : ''}`}
            aria-label="Diğer işlemler"
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            title="Diğer işlemler"
            onMouseDown={keepSelection}
            onClick={() => setMoreOpen((prev) => !prev)}
          >
            <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          {moreOpen && (
            <div
              role="menu"
              aria-label="Diğer hızlı işlemler"
              className={`studio-sel-more-menu is-${coords.placement}`}
              onMouseDown={keepSelection}
              onPointerDown={keepSelection}
            >
              {onExtractToNote && (
                <button
                  type="button"
                  role="menuitem"
                  className="studio-sel-more-item"
                  onMouseDown={keepSelection}
                  onClick={() => runMoreAction(onExtractToNote)}
                >
                  <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Yeni nota çıkar</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className={`studio-sel-more-item${activeMarks.bold ? ' is-active' : ''}`}
                onMouseDown={keepSelection}
                onClick={() => runMoreAction(() => onFormat('bold'))}
              >
                <Bold className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kalın</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={`studio-sel-more-item${activeMarks.italic ? ' is-active' : ''}`}
                onMouseDown={keepSelection}
                onClick={() => runMoreAction(() => onFormat('italic'))}
              >
                <Italic className="w-3.5 h-3.5" aria-hidden="true" />
                <span>İtalik</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={`studio-sel-more-item${activeMarks.code ? ' is-active' : ''}`}
                onMouseDown={keepSelection}
                onClick={() => runMoreAction(() => onFormat('code'))}
              >
                <Code className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Satır içi kod</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={`studio-sel-more-item${activeMarks.link ? ' is-active' : ''}`}
                onMouseDown={keepSelection}
                onClick={() => runMoreAction(() => onFormat('link'))}
              >
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bağlantı ekle</span>
              </button>
              <span className="studio-sel-more-sep" aria-hidden="true" />
              {activeMarks.highlight && (
                <button
                  type="button"
                  role="menuitem"
                  className="studio-sel-more-item is-danger"
                  onMouseDown={keepSelection}
                  onClick={() => runMoreAction(() => onHighlightColor('remove'))}
                >
                  <RemoveFormatting className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Vurguyu kaldır</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="studio-sel-more-item"
                onMouseDown={keepSelection}
                onClick={() => runMoreAction(onClearFormatting)}
              >
                <RemoveFormatting className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Biçimi temizle</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
