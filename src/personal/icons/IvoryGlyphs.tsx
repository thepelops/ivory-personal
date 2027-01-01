import type { CSSProperties } from 'react';

export type IvoryGlyphKind =
  | 'note'
  | 'notebook'
  | 'canvas'
  | 'pdf'
  | 'task'
  | 'payment'
  | 'folder'
  | 'tag';

export interface IvoryGlyphProps {
  kind: IvoryGlyphKind;
  size?: number;
  className?: string;
  /**
   * True olduğunda imza vurgu parçası `var(--accent-primary)` ile çizilir.
   * Varsayılan: false (tümü `currentColor`, liste/rozetlerde sakin tek-renk).
   */
  accent?: boolean;
}

/**
 * 24×24 normalize edilmiş "Kesik Sütun" glif gövde yolları.
 * Hem React inline SVG hem de HTML5 Canvas `Path2D` çizimi aynı kaynağı kullanır.
 */
export const IVORY_GLYPH_PATHS: Record<IvoryGlyphKind, string> = {
  note: 'M6.5 8.5 H13.5 L17.5 12.5 V19.5 A1 1 0 0 1 16.5 20.5 H6.5 A1 1 0 0 1 5.5 19.5 V9.5 A1 1 0 0 1 6.5 8.5 Z M8.5 15 H14.5',
  notebook:
    'M6.5 4.5 H15.5 L18.5 7.5 V19.5 A1 1 0 0 1 17.5 20.5 H6.5 A1 1 0 0 1 5.5 19.5 V5.5 A1 1 0 0 1 6.5 4.5 Z M9.5 4.5 V20.5',
  canvas:
    'M4.5 7 H16.5 L19.5 10 V18.5 A1 1 0 0 1 18.5 19.5 H4.5 A1 1 0 0 1 3.5 18.5 V8 A1 1 0 0 1 4.5 7 Z M7 15.2 C8.8 12, 11 12, 12.4 14.1 C13.6 15.9, 15.1 15.4, 16.7 13.2',
  pdf: 'M6 4.5 H13.5 L18 9 V19.5 A1 1 0 0 1 17 20.5 H6 A1 1 0 0 1 5 19.5 V5.5 A1 1 0 0 1 6 4.5 Z M13.5 4.5 V9 H18',
  task: 'M5.5 5.5 H15.5 L18.5 8.5 V18.5 A1 1 0 0 1 17.5 19.5 H5.5 A1 1 0 0 1 4.5 18.5 V6.5 A1 1 0 0 1 5.5 5.5 Z',
  payment:
    'M4.5 6.5 H17.5 L19.5 8.5 V17.5 A1 1 0 0 1 18.5 18.5 H4.5 A1 1 0 0 1 3.5 17.5 V7.5 A1 1 0 0 1 4.5 6.5 Z',
  folder:
    'M4.5 8 H17 L19.5 10.5 V18.5 A1 1 0 0 1 18.5 19.5 H4.5 A1 1 0 0 1 3.5 18.5 V9 A1 1 0 0 1 4.5 8 Z',
  tag: 'M5 7 H14.2 L19.5 12 L14.2 17 H5 A1 1 0 0 1 4 16 V8 A1 1 0 0 1 5 7 Z',
};

/**
 * Her glifin tek imza vurgu parçası (üst şerit / ayraç / onay / sekme).
 */
export const IVORY_GLYPH_ACCENT_PATHS: Record<IvoryGlyphKind, string> = {
  note: 'M6.5 4.5 H14.5',
  notebook: 'M13.5 4.5 V9.5',
  canvas: 'M5.5 4 H12',
  pdf: 'M8.5 14 H14.5',
  task: 'M8.2 12.6 L10.8 15.2 L15.4 10.2',
  payment: 'M3.5 10.75 H19.5',
  folder: 'M4.5 5 H10.5',
  tag: 'M7.5 12 H9.75',
};

interface CachedPathPair {
  body: Path2D;
  accent: Path2D;
}

const pathCache = new Map<IvoryGlyphKind, CachedPathPair>();

/**
 * Canvas `Path2D` önbelleğinden ilgili glifin `body` ve `accent` yollarını döndürür.
 * `Path2D` desteklenmeyen ortamlarda (ör. Node unit test) `null` döner.
 */
export function getIvoryGlyphPath2D(kind: IvoryGlyphKind): CachedPathPair | null {
  if (typeof Path2D === 'undefined') return null;
  const cached = pathCache.get(kind);
  if (cached) return cached;

  const pair: CachedPathPair = {
    body: new Path2D(IVORY_GLYPH_PATHS[kind]),
    accent: new Path2D(IVORY_GLYPH_ACCENT_PATHS[kind]),
  };
  pathCache.set(kind, pair);
  return pair;
}

/**
 * Canvas üzerinde `(x, y)` merkezli, `size` piksel kare içinde "Kesik Sütun"
 * glifi çizer. `ctx` durumunu (`save`/`restore`) korur.
 */
export function drawIvoryGlyph(
  ctx: CanvasRenderingContext2D,
  kind: IvoryGlyphKind,
  x: number,
  y: number,
  size: number,
  color: string,
  accentColor?: string,
): void {
  const paths = getIvoryGlyphPath2D(kind);
  if (!paths || size <= 0) return;

  const scale = size / 24;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Glif küçülse bile optik olarak ~1.5-1.75px bandında dengeli stroke koru.
  ctx.lineWidth = Math.max(1.4, Math.min(2.2, 1.65 / Math.max(scale, 0.55)));
  ctx.strokeStyle = color;
  ctx.stroke(paths.body);

  ctx.strokeStyle = accentColor ?? color;
  ctx.lineWidth = Math.max(1.6, Math.min(2.5, 1.9 / Math.max(scale, 0.55)));
  ctx.stroke(paths.accent);
  ctx.restore();
}

/**
 * Liste satırları, diyalog başlıkları ve rozetler için aynı geometriyi paylaşan
 * inline SVG glif bileşeni.
 */
export function IvoryGlyph({
  kind,
  size = 16,
  className = '',
  accent = false,
}: IvoryGlyphProps) {
  const style: CSSProperties = {
    width: size,
    height: size,
    display: 'block',
    flexShrink: 0,
  };

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`ivory-glyph ivory-glyph--${kind} ${className}`.trim()}
      style={style}
    >
      <path
        d={IVORY_GLYPH_PATHS[kind]}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={IVORY_GLYPH_ACCENT_PATHS[kind]}
        stroke={accent ? 'var(--accent-primary)' : 'currentColor'}
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
