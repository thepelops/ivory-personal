import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Star, Trash2, X } from 'lucide-react';
import { PersonalSelect } from '../PersonalSelect';
import type { Note } from '../../types/note';
import type { PressureCurve } from './canvasScene';

export type { PressureCurve };
export type CanvasTool = 'write' | 'select' | 'pen' | 'highlighter' | 'laser' | 'arrow' | 'text' | 'sticky' | 'rect' | 'circle' | 'line' | 'eraser';
export type PenKind = 'fineliner' | 'ballpoint' | 'fountain' | 'pencil' | 'brush';
export type StylusButtons = { side: CanvasTool; eraser: CanvasTool };

export const PRESSURE_CURVE_OPTIONS: readonly { value: PressureCurve; label: string }[] = [
  { value: 'soft', label: 'Yumuşak' },
  { value: 'balanced', label: 'Dengeli' },
  { value: 'firm', label: 'Sert' },
];

export const TOOL_LABELS: Partial<Record<CanvasTool, string>> = {
  write: 'Yaz',
  select: 'Seçim',
  pen: 'Kalem',
  highlighter: 'Vurgulayıcı',
  laser: 'Lazer işaretçi',
  eraser: 'Silgi',
  text: 'Metin',
  sticky: 'Yapışkan not',
  arrow: 'Ok',
  rect: 'Dikdörtgen',
  circle: 'Elips',
  line: 'Çizgi',
};

export const STICKY_COLORS = [
  { bg: '#FEF08A', border: '#FDE047', label: 'Sarı' },
  { bg: '#FED7AA', border: '#FDBA74', label: 'Şeftali' },
  { bg: '#BBF7D0', border: '#86EFAC', label: 'Nane' },
  { bg: '#BFDBFE', border: '#93C5FD', label: 'Mavi' },
  { bg: '#FBCFE8', border: '#F472B6', label: 'Pembe' },
  { bg: '#E9D5FF', border: '#C084FC', label: 'Lavanta' },
];

export type StudioPaletteId = 'ink' | 'dark' | 'paper' | 'highlighter';

export const STUDIO_COLOR_PALETTES: readonly { id: StudioPaletteId; label: string; colors: readonly string[] }[] = [
  {
    id: 'ink',
    label: 'Mürekkep',
    colors: ['#F4F2EE', '#D2D4D8', '#6B7280', '#1C1917', '#60A5FA', '#2563EB', '#34D399', '#16A34A', '#F87171', '#DC2626', '#FBBF24', '#A78BFA'],
  },
  {
    id: 'dark',
    label: 'Koyu',
    colors: ['#F4F2EE', '#E2E8F0', '#93C5FD', '#7DD3FC', '#6EE7B7', '#86EFAC', '#FDE68A', '#FDBA74', '#FCA5A5', '#F9A8D4', '#C4B5FD', '#CBD5E1'],
  },
  {
    id: 'paper',
    label: 'Kâğıt',
    colors: ['#1A1A1A', '#374151', '#1E3A5F', '#1D4ED8', '#0F766E', '#15803D', '#991B1B', '#B45309', '#6D28D9', '#9D174D', '#57534E', '#78350F'],
  },
  {
    id: 'highlighter',
    label: 'Fosfor',
    colors: ['#FEF08A', '#FDE047', '#FED7AA', '#FECACA', '#FBCFE8', '#E9D5FF', '#DDD6FE', '#BFDBFE', '#BAE6FD', '#A7F3D0', '#BBF7D0', '#D9F99D'],
  },
];

export const QUICK_COLORS = [...STUDIO_COLOR_PALETTES[0].colors];

export const PAPER_BACKGROUND_COLORS = [
  { color: '#FFFFFF', label: 'Beyaz' },
  { color: '#FFFEFA', label: 'Fildişi' },
  { color: '#FFF8E7', label: 'Krem' },
  { color: '#FFF3CD', label: 'Açık sarı' },
  { color: '#FCE7F3', label: 'Açık pembe' },
  { color: '#F3E8FF', label: 'Lavanta' },
  { color: '#E0F2FE', label: 'Açık mavi' },
  { color: '#DCFCE7', label: 'Açık yeşil' },
];

export const PAPER_RULE_COLORS = [
  { color: '#D1D5DB', label: 'Açık gri' },
  { color: '#9CA3AF', label: 'Gri' },
  { color: '#475569', label: 'Antrasit' },
  { color: '#2563EB', label: 'Mavi' },
  { color: '#DC2626', label: 'Kırmızı' },
  { color: '#16A34A', label: 'Yeşil' },
  { color: '#7C3AED', label: 'Mor' },
  { color: '#DB2777', label: 'Pembe' },
];

export type EraserMode = 'object' | 'partial';

export const ERASER_SIZE_PRESETS: readonly { value: number; label: string }[] = [
  { value: 8, label: 'Küçük' },
  { value: 16, label: 'Orta' },
  { value: 28, label: 'Büyük' },
  { value: 44, label: 'Çok Büyük' },
];

export const PEN_KIND_CALIBRATION: Record<
  PenKind,
  { label: string; shortLabel: string; defaultWidth: number; minWidth: number; maxWidth: number; previewHeight: number; previewStyle: 'solid' | 'dashed' }
> = {
  fineliner: { label: 'İnce uç', shortLabel: 'İnce', defaultWidth: 1.2, minWidth: 0.5, maxWidth: 8, previewHeight: 1.5, previewStyle: 'solid' },
  ballpoint: { label: 'Tükenmez', shortLabel: 'Tükenmez', defaultWidth: 1.5, minWidth: 0.5, maxWidth: 10, previewHeight: 2, previewStyle: 'solid' },
  fountain: { label: 'Dolma kalem', shortLabel: 'Dolma', defaultWidth: 2.0, minWidth: 0.5, maxWidth: 12, previewHeight: 3, previewStyle: 'solid' },
  pencil: { label: 'Kurşun kalem', shortLabel: 'Kurşun', defaultWidth: 1.8, minWidth: 0.5, maxWidth: 12, previewHeight: 2, previewStyle: 'dashed' },
  brush: { label: 'Fırça', shortLabel: 'Fırça', defaultWidth: 3.2, minWidth: 0.5, maxWidth: 12, previewHeight: 4, previewStyle: 'solid' },
};

export const PEN_KIND_LIST: readonly PenKind[] = ['fineliner', 'ballpoint', 'fountain', 'pencil', 'brush'];

const PaperColorPicker: React.FC<{
  title: string;
  label: string;
  value: string;
  colors: { color: string; label: string }[];
  onPick: (color: string) => void;
}> = ({ title, label, value, colors, onPick }) => (
  <div className="canvas-paper-color-picker">
    <span>{title}</span>
    <div className="canvas-paper-swatches" role="group" aria-label={title}>
      {colors.map(({ color, label: colorLabel }) => (
        <button
          key={color}
          type="button"
          className={value.toUpperCase() === color ? 'is-current' : ''}
          style={{ backgroundColor: color }}
          onClick={() => onPick(color)}
          aria-label={`${colorLabel} ${title.toLocaleLowerCase('tr-TR')}`}
          aria-pressed={value.toUpperCase() === color}
          title={colorLabel}
        />
      ))}
      <label className="canvas-paper-custom" title={`Özel ${title.toLocaleLowerCase('tr-TR')} seç`}>
        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        <input type="color" value={value} aria-label={label} onChange={event => onPick(event.target.value)} />
      </label>
    </div>
  </div>
);

export interface CanvasPopoversProps {
  showColorPicker: boolean;
  colorPickerPosition: { left: number; top: number };
  pickerColor: string;
  pickerHsv: { hue: number; saturation: number; value: number };
  activeStickyPicker: boolean;
  tool: CanvasTool;
  recentColors: string[];
  savedColors: string[];
  onCloseColorPicker: () => void;
  onPickColorAt: (event: React.PointerEvent<HTMLDivElement>, remember?: boolean) => void;
  onKeyboardPickColor: (saturation: number, value: number) => void;
  onHueChange: (hue: number, remember: boolean) => void;
  onChoosePickerColor: (color: string, remember?: boolean) => void;
  onRemoveRecentColor: (color: string) => void;
  onSaveFavoriteColor: () => void;
  onRemoveSavedColor: (color: string) => void;
  editingSlotIndex?: number | null;
  onEditSlotColor?: (color: string) => void;
  onRemoveSlot?: () => void;

  showCanvasAppearance: boolean;
  canvasPaper: NonNullable<Note['canvasPaper']>;
  canvasBackgroundColor: string | null;
  canvasRuleColor: string | null;
  canvasGridOpacity?: number;
  onChangeCanvasGridOpacity?: (opacity: number) => void;
  onCloseAppearance: () => void;
  onUpdatePaper: (paper: NonNullable<Note['canvasPaper']>) => void;
  onUpdateCanvasColors: (backgroundColor: string | null, ruleColor: string | null) => void;

  showPenSettings: boolean;
  penKind: PenKind;
  penWidth: number;
  penPressure: boolean;
  pressureCurve: PressureCurve;
  strokeSmoothing: number;
  fingerPanEnabled: boolean;
  stylusOnlyDraw: boolean;
  shapeAssistEnabled: boolean;
  toolShortcuts: Partial<Record<CanvasTool, string>>;
  stylusButtons: StylusButtons;
  onClosePenSettings: () => void;
  onSelectPenKind: (kind: PenKind) => void;
  onChangePenWidth: (width: number) => void;
  onTogglePenPressure: (enabled: boolean) => void;
  onChangePressureCurve: (curve: PressureCurve) => void;
  onChangeStrokeSmoothing: (value: number) => void;
  onToggleFingerPan: (enabled: boolean) => void;
  onToggleStylusOnlyDraw: (enabled: boolean) => void;
  onToggleShapeAssist: (enabled: boolean) => void;
  onUpdateToolShortcut: (toolKey: CanvasTool, value: string) => void;
  onUpdateStylusButton: (button: keyof StylusButtons, value: CanvasTool) => void;
}

function hsvToHexLocal(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(5)}${f(3)}${f(1)}`.toUpperCase();
}

export const CanvasPopovers: React.FC<CanvasPopoversProps> = ({
  showColorPicker,
  colorPickerPosition,
  pickerColor,
  pickerHsv,
  activeStickyPicker,
  tool,
  recentColors,
  savedColors,
  onCloseColorPicker,
  onChoosePickerColor,
  onRemoveRecentColor,
  onSaveFavoriteColor,
  onRemoveSavedColor,
  editingSlotIndex = null,
  onEditSlotColor,
  onRemoveSlot,

  showCanvasAppearance,
  canvasPaper,
  canvasBackgroundColor,
  canvasRuleColor,
  canvasGridOpacity = 0.34,
  onChangeCanvasGridOpacity,
  onCloseAppearance,
  onUpdatePaper,
  onUpdateCanvasColors,

  showPenSettings,
  penKind,
  penWidth,
  penPressure,
  pressureCurve,
  strokeSmoothing,
  fingerPanEnabled,
  stylusOnlyDraw,
  shapeAssistEnabled,
  toolShortcuts,
  stylusButtons,
  onClosePenSettings,
  onSelectPenKind,
  onChangePenWidth,
  onTogglePenPressure,
  onChangePressureCurve,
  onChangeStrokeSmoothing,
  onToggleFingerPan,
  onToggleStylusOnlyDraw,
  onToggleShapeAssist,
  onUpdateToolShortcut,
  onUpdateStylusButton,
}) => {
  const [hexDraft, setHexDraft] = useState(pickerColor);
  const [liveHsv, setLiveHsv] = useState<{ h: number; s: number; v: number }>(() => ({
    h: pickerHsv.hue || 0,
    s: pickerHsv.saturation ?? 0.85,
    v: pickerHsv.value ?? 0.85,
  }));
  const [lastSyncedHex, setLastSyncedHex] = useState(() => pickerColor.toUpperCase());
  const defaultPaletteForTool: StudioPaletteId = tool === 'highlighter' ? 'highlighter' : 'dark';
  const [pickerMode, setPickerMode] = useState<'palettes' | 'custom'>('palettes');
  const [activePaletteId, setActivePaletteId] = useState<StudioPaletteId>(defaultPaletteForTool);
  const [lastPaletteTool, setLastPaletteTool] = useState<CanvasTool>(tool);
  const [lastPickerOpen, setLastPickerOpen] = useState(showColorPicker);

  if (tool !== lastPaletteTool || (showColorPicker && !lastPickerOpen)) {
    setLastPaletteTool(tool);
    setLastPickerOpen(showColorPicker);
    setActivePaletteId(tool === 'highlighter' ? 'highlighter' : 'dark');
    if (showColorPicker && !lastPickerOpen) setPickerMode('palettes');
  } else if (showColorPicker !== lastPickerOpen) {
    setLastPickerOpen(showColorPicker);
  }
  const activePalette = STUDIO_COLOR_PALETTES.find(p => p.id === activePaletteId) ?? STUDIO_COLOR_PALETTES[1];
  const visibleRecentColors = recentColors.slice(0, 8);

  const handleModeTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const order: readonly ('palettes' | 'custom')[] = ['palettes', 'custom'];
    const currentIdx = order.indexOf(pickerMode);
    const nextIdx =
      event.key === 'Home' ? 0 : event.key === 'End' ? order.length - 1 : (currentIdx + (event.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length;
    const nextMode = order[nextIdx];
    setPickerMode(nextMode);
    const targetId = nextMode === 'palettes' ? 'studio-color-tab-palettes' : 'studio-color-tab-custom';
    document.getElementById(targetId)?.focus();
  };

  const handlePaletteTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const currentIdx = STUDIO_COLOR_PALETTES.findIndex(p => p.id === activePalette.id);
    const count = STUDIO_COLOR_PALETTES.length;
    const nextIdx =
      event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : (currentIdx + (event.key === 'ArrowRight' ? 1 : -1) + count) % count;
    const nextPalette = STUDIO_COLOR_PALETTES[nextIdx];
    setActivePaletteId(nextPalette.id);
    document.getElementById(`studio-palette-tab-${nextPalette.id}`)?.focus();
  };

  const showStickySection = tool === 'sticky' || activeStickyPicker;
  const normalizedHex = pickerColor.toUpperCase();
  if (normalizedHex !== lastSyncedHex) {
    setLastSyncedHex(normalizedHex);
    setHexDraft(normalizedHex);
    const nextH = pickerHsv.saturation > 0.02 && pickerHsv.value > 0.02 ? pickerHsv.hue : liveHsv.h;
    setLiveHsv({ h: nextH, s: pickerHsv.saturation, v: pickerHsv.value });
  }
  const displayHex = hexDraft.toUpperCase() === normalizedHex ? normalizedHex : hexDraft;
  const isCurrentSaved = savedColors.some(c => c.toUpperCase() === normalizedHex);

  const isEditingSlot = editingSlotIndex !== null && editingSlotIndex !== undefined;

  const applyPickedColor = (color: string, remember = true) => {
    onChoosePickerColor(color, remember);
    if (isEditingSlot && onEditSlotColor) {
      onEditSlotColor(color);
    }
  };

  const handleHexChange = (raw: string) => {
    const cleaned = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
    setHexDraft(cleaned);
    if (/^#[0-9a-f]{6}$/i.test(cleaned)) {
      applyPickedColor(cleaned.toUpperCase(), true);
    }
  };

  const applySpectrumPointer = (el: HTMLDivElement, clientX: number, clientY: number, remember: boolean) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const nextHex = hsvToHexLocal(liveHsv.h, s, v);
    setLiveHsv(prev => ({ ...prev, s, v }));
    setLastSyncedHex(nextHex);
    setHexDraft(nextHex);
    applyPickedColor(nextHex, remember);
  };

  const applyHuePointer = (el: HTMLDivElement, clientX: number, remember: boolean) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const h = Math.min(359.9, ratio * 360);
    const s = liveHsv.s < 0.04 ? 0.85 : liveHsv.s;
    const v = liveHsv.v < 0.06 ? 0.9 : liveHsv.v;
    const nextHex = hsvToHexLocal(h, s, v);
    setLiveHsv({ h, s, v });
    setLastSyncedHex(nextHex);
    setHexDraft(nextHex);
    applyPickedColor(nextHex, remember);
  };

  return (
    <>
      {showColorPicker && createPortal(
        <div
          data-canvas-ui
          id="canvas-color-picker-panel"
          role="dialog"
          aria-label="Renk paleti"
          className="canvas-popover studio-color-popover fixed z-[10000]"
          style={{
            left: colorPickerPosition.left,
            top: colorPickerPosition.top,
            background: 'var(--chrome)',
            border: '1px solid var(--border-strong)',
            borderTop: '2px solid var(--accent-primary)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          {isEditingSlot && (
            <div className="studio-color-preset-banner" role="status" aria-live="polite">
              <span className="studio-color-preset-label">
                Preset #{editingSlotIndex + 1} düzenleniyor
              </span>
              {onRemoveSlot && (
                <button
                  type="button"
                  className="studio-color-preset-remove"
                  onClick={onRemoveSlot}
                  aria-label={`Preset #${editingSlotIndex + 1} kaldır`}
                  title="Bu ön ayarı kaldır"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* Top Studio Header: Live Swatch + Editable HEX + Save Favorite + Close */}
          <div className="studio-color-header">
            <div className="studio-color-preview-group">
              <span
                className="studio-color-active-chip"
                style={{ backgroundColor: pickerColor }}
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="HEX renk kodu"
                value={displayHex}
                maxLength={7}
                onFocus={() => setHexDraft(normalizedHex)}
                onChange={event => handleHexChange(event.target.value)}
                onBlur={() => setHexDraft(normalizedHex)}
                className="studio-color-hex-input"
              />
            </div>

            <div className="studio-color-header-actions">
              <button
                type="button"
                onClick={onSaveFavoriteColor}
                className={`studio-color-save-btn${isCurrentSaved ? ' is-saved' : ''}`}
                aria-label="Geçerli rengi favorilere kaydet"
                title={isCurrentSaved ? 'Favorilerde kayıtlı' : 'Bu rengi kaydet'}
              >
                <Star className={`w-3.5 h-3.5${isCurrentSaved ? ' fill-current' : ''}`} aria-hidden="true" />
                <span>{isCurrentSaved ? 'Kayıtlı' : 'Kaydet'}</span>
              </button>
              <button
                type="button"
                onClick={onCloseColorPicker}
                className="canvas-popover-close shrink-0"
                aria-label="Renk paletini kapat"
                title="Kapat"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Top Studio Mode Switcher: Paletler | Özel */}
          <div className="studio-mode-tabs" role="tablist" aria-label="Renk seçici görünümü" onKeyDown={handleModeTabKeyDown}>
            <button
              id="studio-color-tab-palettes"
              type="button"
              role="tab"
              aria-selected={pickerMode === 'palettes'}
              aria-controls="studio-color-panel-palettes"
              tabIndex={pickerMode === 'palettes' ? 0 : -1}
              className={pickerMode === 'palettes' ? 'is-active' : undefined}
              onClick={() => setPickerMode('palettes')}
            >
              Paletler
            </button>
            <button
              id="studio-color-tab-custom"
              type="button"
              role="tab"
              aria-selected={pickerMode === 'custom'}
              aria-controls="studio-color-panel-custom"
              tabIndex={pickerMode === 'custom' ? 0 : -1}
              className={pickerMode === 'custom' ? 'is-active' : undefined}
              onClick={() => setPickerMode('custom')}
            >
              Özel
            </button>
          </div>

          {pickerMode === 'custom' ? (
            <div id="studio-color-panel-custom" role="tabpanel" aria-labelledby="studio-color-tab-custom">
              {/* 2D Saturation / Brightness Spectrum Field */}
              <div className="studio-color-spectrum-wrap">
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Renk doygunluk ve parlaklık alanı"
                  aria-valuetext={normalizedHex}
                  className="studio-color-spectrum"
                  style={{
                    backgroundColor: `hsl(${Math.round(liveHsv.h)}, 100%, 50%)`,
                  }}
                  onPointerDown={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
                    applySpectrumPointer(event.currentTarget, event.clientX, event.clientY, false);
                  }}
                  onPointerMove={event => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId) && event.buttons === 0) return;
                    applySpectrumPointer(event.currentTarget, event.clientX, event.clientY, false);
                  }}
                  onPointerUp={event => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                      applySpectrumPointer(event.currentTarget, event.clientX, event.clientY, true);
                      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
                    }
                  }}
                >
                  <span
                    className="studio-color-spectrum-cursor"
                    style={{
                      left: `${Math.round(liveHsv.s * 100)}%`,
                      top: `${Math.round((1 - liveHsv.v) * 100)}%`,
                      backgroundColor: pickerColor,
                    }}
                    aria-hidden="true"
                  />
                </div>

                {/* 360° Rainbow Hue Slider Track */}
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Renk tonu kaydırıcısı"
                  aria-valuemin={0}
                  aria-valuemax={360}
                  aria-valuenow={Math.round(liveHsv.h)}
                  className="studio-color-hue-track"
                  onPointerDown={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
                    applyHuePointer(event.currentTarget, event.clientX, false);
                  }}
                  onPointerMove={event => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId) && event.buttons === 0) return;
                    applyHuePointer(event.currentTarget, event.clientX, false);
                  }}
                  onPointerUp={event => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                      applyHuePointer(event.currentTarget, event.clientX, true);
                      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
                    }
                  }}
                >
                  <span
                    className="studio-color-hue-thumb"
                    style={{
                      left: `${Math.min(100, Math.max(0, (liveHsv.h / 360) * 100))}%`,
                      backgroundColor: `hsl(${Math.round(liveHsv.h)}, 100%, 50%)`,
                    }}
                    aria-hidden="true"
                  />
                </div>
              </div>

              {visibleRecentColors.length > 0 ? (
                <section className="studio-color-section">
                  <div className="studio-color-section-head">
                    <span>Son Kullanılanlar</span>
                    <small>{visibleRecentColors.length}</small>
                  </div>
                  <div className="studio-color-grid studio-color-grid-compact">
                    {visibleRecentColors.map(color => {
                      const isSelected = normalizedHex === color.toUpperCase();
                      return (
                        <div key={color} className="studio-color-swatch-cell">
                          <button
                            type="button"
                            data-active={isSelected ? 'true' : undefined}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setHexDraft(color);
                              applyPickedColor(color, true);
                            }}
                            className="studio-color-swatch studio-color-swatch-sm"
                            style={{ backgroundColor: color }}
                            title={color}
                            aria-label={`Son kullanılan renk ${color}`}
                          />
                          <button
                            type="button"
                            onClick={() => onRemoveRecentColor(color)}
                            className="swatch-remove-btn"
                            aria-label={`Son kullanılan rengi sil ${color}`}
                            title="Geçmişten kaldır"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : (
                <div className="studio-color-empty">
                  Henüz son kullanılan renk yok. Alandan ton seçip <strong>Kaydet</strong> ile favorilere ekleyebilirsiniz.
                </div>
              )}
            </div>
          ) : (
            <div id="studio-color-panel-palettes" role="tabpanel" aria-labelledby="studio-color-tab-palettes">
              {/* Curated Studio Swatches (4 short tabs, 6x2 compact grid) */}
              <section className="studio-color-section is-first">
                <div className="studio-palette-tabs" role="tablist" aria-label="Renk paleti koleksiyonları" onKeyDown={handlePaletteTabKeyDown}>
                  {STUDIO_COLOR_PALETTES.map(palette => {
                    const isSelected = palette.id === activePalette.id;
                    return (
                      <button
                        key={palette.id}
                        id={`studio-palette-tab-${palette.id}`}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        aria-controls={`studio-palette-panel-${palette.id}`}
                        tabIndex={isSelected ? 0 : -1}
                        className={isSelected ? 'is-active' : undefined}
                        onClick={() => setActivePaletteId(palette.id)}
                      >
                        {palette.label}
                      </button>
                    );
                  })}
                </div>
                <div
                  id={`studio-palette-panel-${activePalette.id}`}
                  role="tabpanel"
                  aria-labelledby={`studio-palette-tab-${activePalette.id}`}
                  className="studio-color-grid"
                >
                  {activePalette.colors.map(color => {
                    const isSelected = normalizedHex === color.toUpperCase();
                    return (
                      <button
                        key={`${activePalette.id}-${color}`}
                        type="button"
                        data-active={isSelected ? 'true' : undefined}
                        aria-pressed={isSelected}
                        onClick={() => {
                          setHexDraft(color);
                          applyPickedColor(color, true);
                        }}
                        className="studio-color-swatch"
                        style={{ backgroundColor: color }}
                        title={color}
                        aria-label={`Renk ${color}`}
                      />
                    );
                  })}
                </div>
              </section>

              {/* Saved Favorites */}
              <section className="studio-color-section">
                <div className="studio-color-section-head">
                  <span>Kayıtlı Renkler</span>
                  <small>{savedColors.length}/16</small>
                </div>
                {savedColors.length > 0 ? (
                  <div className="studio-color-grid studio-color-grid-compact">
                    {savedColors.map(color => {
                      const isSelected = normalizedHex === color.toUpperCase();
                      return (
                        <div key={color} className="studio-color-swatch-cell">
                          <button
                            type="button"
                            data-active={isSelected ? 'true' : undefined}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setHexDraft(color);
                              applyPickedColor(color, true);
                            }}
                            className="studio-color-swatch studio-color-swatch-sm"
                            style={{ backgroundColor: color }}
                            aria-label={`Favori renk ${color}`}
                            title={color}
                          />
                          <button
                            type="button"
                            onClick={() => onRemoveSavedColor(color)}
                            className="swatch-remove-btn"
                            aria-label={`Favori rengi sil ${color}`}
                            title="Favoriyi sil"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="studio-color-empty">
                    Üstteki <strong>Kaydet</strong> tuşuyla özel renklerinizi sabitleyin.
                  </div>
                )}
              </section>

              {/* Recent Colors History (single compact row) */}
              {visibleRecentColors.length > 0 && (
                <section className="studio-color-section">
                  <div className="studio-color-section-head">
                    <span>Son Kullanılanlar</span>
                    <small>{visibleRecentColors.length}</small>
                  </div>
                  <div className="studio-color-grid studio-color-grid-compact">
                    {visibleRecentColors.map(color => {
                      const isSelected = normalizedHex === color.toUpperCase();
                      return (
                        <div key={color} className="studio-color-swatch-cell">
                          <button
                            type="button"
                            data-active={isSelected ? 'true' : undefined}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setHexDraft(color);
                              applyPickedColor(color, true);
                            }}
                            className="studio-color-swatch studio-color-swatch-sm"
                            style={{ backgroundColor: color }}
                            title={color}
                            aria-label={`Son kullanılan renk ${color}`}
                          />
                          <button
                            type="button"
                            onClick={() => onRemoveRecentColor(color)}
                            className="swatch-remove-btn"
                            aria-label={`Son kullanılan rengi sil ${color}`}
                            title="Geçmişten kaldır"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {showStickySection && (
                <section className="studio-color-section">
                  <div className="studio-color-section-head">
                    <span>Not Kağıdı Tonları</span>
                  </div>
                  <div className="studio-color-grid">
                    {STICKY_COLORS.map(color => {
                      const isSelected = normalizedHex === color.bg.toUpperCase();
                      return (
                        <button
                          key={color.bg}
                          type="button"
                          data-active={isSelected ? 'true' : undefined}
                          aria-pressed={isSelected}
                          onClick={() => {
                            setHexDraft(color.bg);
                            applyPickedColor(color.bg, true);
                          }}
                          className="studio-color-swatch studio-color-swatch-sm"
                          style={{ backgroundColor: color.bg }}
                          title={color.label}
                          aria-label={`${color.label} not kartı rengi`}
                        />
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>,
        document.body
      )}

      {showCanvasAppearance && createPortal(
        <div
          data-canvas-ui
          data-viewport-aware-menu
          role="dialog"
          aria-label="Kâğıt görünümü"
          className="canvas-appearance-popover canvas-popover fixed z-[9999] top-[max(4.5rem,env(safe-area-inset-top))] right-3 w-[min(20rem,calc(100vw-1.5rem))] p-4"
          style={{
            background: 'var(--chrome)',
            border: '1px solid var(--border-strong)',
            borderTop: '2px solid var(--accent-primary)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          <div className="canvas-popover-header">
            <div>
              <div className="font-semibold text-sm">Kâğıt görünümü</div>
              <div className="text-xs text-[var(--text-muted)]">Bu nota özel kaydedilir</div>
            </div>
            <button
              type="button"
              onClick={onCloseAppearance}
              className="canvas-popover-close"
              aria-label="Kâğıt görünümünü kapat"
              title="Kapat"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="block text-xs font-medium mb-3">
            <label htmlFor="canvas-paper-pattern-select" className="block mb-1">
              Desen
            </label>
            <div className="canvas-paper-pattern-grid mb-2" role="group" aria-label="Hızlı desen seçimi">
              {([
                { value: 'blank', label: 'Boş' },
                { value: 'dots', label: 'Noktalı' },
                { value: 'grid', label: 'Kareli' },
                { value: 'ruled', label: 'Çizgili' },
              ] as const).map(opt => {
                const active = canvasPaper === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className="canvas-paper-pattern-card"
                    aria-pressed={active}
                    data-active={active ? 'true' : undefined}
                    onClick={() => onUpdatePaper(opt.value)}
                  >
                    <svg viewBox="0 0 36 26" className="canvas-paper-pattern-svg" aria-hidden="true">
                      {opt.value === 'dots' && (
                        <>
                          <circle cx="9" cy="7" r="1.2" fill="currentColor" opacity="0.55" />
                          <circle cx="18" cy="7" r="1.2" fill="currentColor" opacity="0.55" />
                          <circle cx="27" cy="7" r="1.2" fill="currentColor" opacity="0.55" />
                          <circle cx="9" cy="14" r="1.2" fill="currentColor" opacity="0.55" />
                          <circle cx="18" cy="14" r="1.2" fill="currentColor" opacity="0.55" />
                          <circle cx="27" cy="14" r="1.2" fill="currentColor" opacity="0.55" />
                          <circle cx="9" cy="21" r="1.2" fill="currentColor" opacity="0.55" />
                          <circle cx="18" cy="21" r="1.2" fill="currentColor" opacity="0.55" />
                          <circle cx="27" cy="21" r="1.2" fill="currentColor" opacity="0.55" />
                        </>
                      )}
                      {opt.value === 'grid' && (
                        <path
                          d="M12 2V24M24 2V24M2 9H34M2 17H34"
                          stroke="currentColor"
                          strokeWidth="1"
                          opacity="0.45"
                        />
                      )}
                      {opt.value === 'ruled' && (
                        <path
                          d="M3 7H33M3 13H33M3 19H33"
                          stroke="currentColor"
                          strokeWidth="1"
                          opacity="0.45"
                        />
                      )}
                    </svg>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <PersonalSelect
              id="canvas-paper-pattern-select"
              ariaLabel="Tuval kâğıt deseni"
              value={canvasPaper}
              onChange={value => onUpdatePaper(value as NonNullable<Note['canvasPaper']>)}
              options={[
                { value: 'dots', label: 'Noktalı' },
                { value: 'ruled', label: 'Çizgili' },
                { value: 'grid', label: 'Kareli' },
                { value: 'blank', label: 'Boş' },
              ]}
            />
          </div>
          {onChangeCanvasGridOpacity && (
            <div className="mb-3 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center justify-between gap-2 text-xs font-medium mb-1.5">
                <label htmlFor="canvas-grid-opacity-slider">Kılavuz saydamlığı</label>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--text-muted)] tabular-nums">
                    {Math.round(canvasGridOpacity * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeCanvasGridOpacity(0.34)}
                    disabled={Math.abs(canvasGridOpacity - 0.34) < 0.005}
                    className="min-h-6 px-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-main)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-default transition-colors"
                  >
                    Sıfırla
                  </button>
                </div>
              </div>
              <input
                id="canvas-grid-opacity-slider"
                type="range"
                min={0.08}
                max={1}
                step={0.02}
                value={canvasGridOpacity}
                aria-label="Kılavuz saydamlığı"
                onChange={event => onChangeCanvasGridOpacity(Math.min(1, Math.max(0.08, Number(event.target.value))))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>
          )}
          <section className="canvas-paper-colors">
            <strong>Kâğıt renkleri</strong>
            <PaperColorPicker
              title="Arka plan"
              label="Tuval kâğıt rengi"
              value={canvasBackgroundColor || '#FFFEFA'}
              colors={PAPER_BACKGROUND_COLORS}
              onPick={color => onUpdateCanvasColors(color, canvasRuleColor)}
            />
            <PaperColorPicker
              title="Çizgi veya nokta rengi"
              label="Tuval çizgi rengi"
              value={canvasRuleColor || '#D6D9E0'}
              colors={PAPER_RULE_COLORS}
              onPick={color => onUpdateCanvasColors(canvasBackgroundColor, color)}
            />
            <button type="button" onClick={() => onUpdateCanvasColors(null, null)}>
              Tema varsayılanlarına dön
            </button>
          </section>
        </div>,
        document.body
      )}

      {showPenSettings && createPortal(
        <div
          data-canvas-ui
          data-viewport-aware-menu
          role="dialog"
          aria-label="Kalem ayarları"
          className="canvas-pen-settings canvas-popover fixed z-[9999] top-[max(4.5rem,env(safe-area-inset-top))] right-3 w-[min(20rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-6rem)] overflow-y-auto p-4"
          style={{
            background: 'var(--chrome)',
            border: '1px solid var(--border-strong)',
            borderTop: '2px solid var(--accent-primary)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          <div className="canvas-popover-header">
            <div>
              <div className="font-semibold text-sm">Kalem ayarları</div>
              <div className="text-xs text-[var(--text-muted)]">Bu cihazda hatırlanır</div>
            </div>
            <button
              type="button"
              onClick={onClosePenSettings}
              className="canvas-popover-close"
              aria-label="Kalem ayarlarını kapat"
              title="Kapat"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <section className="mb-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">Kalem ucu</div>
            <div className="canvas-pen-kind-grid grid grid-cols-2 gap-1.5">
              {PEN_KIND_LIST.map(kind => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={penKind === kind}
                  aria-label={PEN_KIND_CALIBRATION[kind].label}
                  onClick={() => onSelectPenKind(kind)}
                  className={`min-h-9 rounded-md border text-xs transition-colors ${
                    penKind === kind
                      ? 'bg-[var(--accent-light)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                      : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                  }`}
                >
                  {PEN_KIND_CALIBRATION[kind].shortLabel}
                </button>
              ))}
            </div>
          </section>

          <section className="border-t border-[var(--border-subtle)] pt-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">Çizim davranışı</div>
            <label className="block text-xs font-medium mb-1.5">
              Çizgi kalınlığı <span className="text-[var(--text-muted)] tabular-nums">{Number(penWidth.toFixed(2))}px</span>
              <input
                type="range"
                min={PEN_KIND_CALIBRATION[penKind]?.minWidth ?? 0.5}
                max={PEN_KIND_CALIBRATION[penKind]?.maxWidth ?? 12}
                step="0.25"
                value={penWidth}
                onChange={event => onChangePenWidth(Number(event.target.value))}
                className="w-full accent-[var(--accent-primary)] mt-1"
              />
            </label>
            <label className="flex items-center justify-between py-2 text-xs">
              Kalem basıncını kullan
              <input
                type="checkbox"
                checked={penPressure}
                onChange={event => onTogglePenPressure(event.target.checked)}
                className="accent-[var(--accent-primary)] w-4 h-4"
              />
            </label>
            {penPressure && (
              <div className="py-1.5">
                <div className="text-xs text-[var(--text-secondary)] mb-1.5">Basınç eğrisi</div>
                <div className="grid grid-cols-3 gap-1" role="group" aria-label="Basınç eğrisi">
                  {PRESSURE_CURVE_OPTIONS.map(option => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={pressureCurve === option.value}
                      onClick={() => onChangePressureCurve(option.value)}
                      className={`min-h-8 rounded-md border text-xs transition-colors ${
                        pressureCurve === option.value
                          ? 'bg-[var(--accent-light)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                          : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label className="block text-xs font-medium py-2">
              Çizgi yumuşatma <span className="text-[var(--text-muted)]">{['Kapalı', 'Orta', 'Güçlü'][strokeSmoothing]}</span>
              <input
                type="range"
                min="0"
                max="2"
                step="1"
                value={strokeSmoothing}
                onChange={event => onChangeStrokeSmoothing(Number(event.target.value))}
                className="w-full accent-[var(--accent-primary)] mt-1"
              />
            </label>
            <label className="flex items-center justify-between gap-2 py-2 text-xs">
              <span>
                Yalnızca kalemle çiz (Avuç reddi)
                <span className="block text-xs text-[var(--text-muted)]">Parmakla kaydır / yakınlaştır</span>
              </span>
              <input
                type="checkbox"
                checked={stylusOnlyDraw}
                onChange={event => onToggleStylusOnlyDraw(event.target.checked)}
                className="accent-[var(--accent-primary)] w-4 h-4 shrink-0"
              />
            </label>
            <label className="flex items-center justify-between py-2 text-xs">
              Parmakla tuvali kaydır
              <input
                type="checkbox"
                checked={fingerPanEnabled}
                onChange={event => onToggleFingerPan(event.target.checked)}
                className="accent-[var(--accent-primary)] w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between py-2 text-xs">
              Kalemle çizgiyi düzelt
              <input
                type="checkbox"
                checked={shapeAssistEnabled}
                onChange={event => onToggleShapeAssist(event.target.checked)}
                className="accent-[var(--accent-primary)] w-4 h-4"
              />
            </label>
          </section>

          <section className="border-t border-[var(--border-subtle)] pt-3 mt-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">Kısayollar</div>
            <div className="grid grid-cols-[1fr_3rem] gap-x-2 gap-y-1 items-center">
              {(['select', 'pen', 'highlighter', 'laser', 'eraser', 'text', 'sticky', 'rect', 'circle', 'line', 'arrow'] as CanvasTool[]).map(action => (
                <React.Fragment key={action}>
                  <label htmlFor={`shortcut-${action}`} className="py-1 text-xs">{TOOL_LABELS[action]}</label>
                  <input
                    id={`shortcut-${action}`}
                    aria-label={`${TOOL_LABELS[action]} kısayolu`}
                    maxLength={1}
                    value={toolShortcuts[action] || ''}
                    onChange={event => onUpdateToolShortcut(action, event.target.value)}
                    className="h-8 border border-[var(--border-subtle)] bg-[var(--bg-main)] text-center text-xs uppercase font-mono"
                  />
                </React.Fragment>
              ))}
            </div>
          </section>

          <section className="border-t border-[var(--border-subtle)] pt-3 mt-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">Kalem düğmeleri</div>
            {(['side', 'eraser'] as const).map(button => (
              <div key={button} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                <label htmlFor={`stylus-button-${button}`}>
                  {button === 'side' ? 'Yan düğme' : 'Arka silgi'}
                </label>
                <PersonalSelect
                  id={`stylus-button-${button}`}
                  ariaLabel={button === 'side' ? 'Kalem yan düğmesi' : 'Kalem arka silgisi'}
                  value={stylusButtons[button]}
                  onChange={value => onUpdateStylusButton(button, value as CanvasTool)}
                  className="personal-select-compact"
                  options={(['select', 'pen', 'highlighter', 'laser', 'eraser'] as CanvasTool[]).map(action => ({
                    value: action,
                    label: TOOL_LABELS[action] || action,
                  }))}
                />
              </div>
            ))}
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Yalnızca tarayıcının bildirdiği kalem düğmeleri eşlenebilir.
            </p>
          </section>

          <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
            Kalem çizerken avuç teması yok sayılır. Basınç, vurgulayıcı eğimi, temassız önizleme ve kalem silgisi cihazın tarayıcıya ilettiği ölçüde kullanılır. Parmakla çizim için parmakla kaydırmayı kapat. Shift ile şekil açılarını sabitleyebilirsin.
          </p>
        </div>,
        document.body
      )}
    </>
  );
};
