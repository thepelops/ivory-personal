import type { CSSProperties } from 'react';
import {
  IVORY_GLYPH_ACCENT_PATHS,
  IVORY_GLYPH_PATHS,
  type IvoryGlyphKind,
} from './ivoryGlyphPaths';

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
