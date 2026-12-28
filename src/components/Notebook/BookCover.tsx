import type { CSSProperties } from 'react';

const paperLabels: Record<string, string> = {
  ruled: 'ÇİZGİLİ',
  grid: 'KARELİ',
  dots: 'NOKTALI',
  blank: 'BOŞ',
};

// Quiet satin bookmark hues paired against light and dark linen cloth.
const RIBBON_ON_LIGHT = '#6e2835';
const RIBBON_ON_DARK = '#c8aa74';

/** Computes perceived luminance and chooses legible ink & ribbon accents for linen cloth. */
function resolveCoverPalette(color: string) {
  const rgb = /^#[0-9a-f]{6}$/i.test(color)
    ? [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255)
    : [0.19, 0.36, 0.31];
  const luminance = rgb
    .map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const isLight = luminance > 0.24;
  // Warm terracotta/burgundy cloths pair better with champagne than oxblood.
  const isWarmMid = !isLight && rgb[0] > rgb[1] * 1.32 && rgb[0] > rgb[2] * 1.32 && luminance > 0.06;
  return {
    isLight,
    text: isLight ? '#1c1916' : '#f6f1e7',
    ribbon: isLight && !isWarmMid ? RIBBON_ON_LIGHT : RIBBON_ON_DARK,
  };
}

export function BookCover({
  title,
  color,
  paper = 'ruled',
}: {
  title: string;
  color: string;
  paper?: string;
}) {
  const palette = resolveCoverPalette(color);
  const paperLabel = paperLabels[paper] || 'ÇİZGİLİ';

  return (
    <span
      className="notebook-volume"
      data-cover-tone={palette.isLight ? 'light' : 'dark'}
      style={
        {
          '--cover': color,
          '--cover-text': palette.text,
          '--ribbon': palette.ribbon,
        } as CSSProperties
      }
    >
      <span className="notebook-volume-pages" aria-hidden="true" />
      <span className="notebook-cover-ribbon" aria-hidden="true" />
      <span className="notebook-cover-face">
        <span className="notebook-cover-grain" aria-hidden="true" />
        <span className="notebook-cover-spine" aria-hidden="true">
          <span className="notebook-cover-spine-mark">IVORY</span>
        </span>
        <span className="notebook-cover-hinge" aria-hidden="true" />
        <span className="notebook-cover-stitch" aria-hidden="true" />
        <span className="notebook-cover-deboss" aria-hidden="true" />
        <span className="notebook-cover-plate">
          <span className="notebook-cover-plate-rule" aria-hidden="true" />
          <span className="notebook-cover-title">{title || 'Yeni defter'}</span>
          <span className="notebook-cover-meta">IVORY · {paperLabel}</span>
        </span>
        <span className="notebook-cover-foot" aria-hidden="true">
          <span className="notebook-cover-foot-mark">DEFTER</span>
          <span className="notebook-cover-foot-line" />
        </span>
      </span>
    </span>
  );
}
