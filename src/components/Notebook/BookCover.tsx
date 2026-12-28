import { useEffect, type CSSProperties } from 'react';
import { ensureFont } from '../../utils/fonts';

const paperLabels: Record<string, string> = {
  ruled: 'ÇİZGİLİ',
  grid: 'KARELİ',
  dots: 'NOKTALI',
  blank: 'BOŞ',
};

// Satin bookmarks sit quietly against the cloth: oxblood on light boards,
// warm champagne on dark mora/navy/warm-mid boards.
const RIBBON_ON_LIGHT = '#6f2230';
const RIBBON_ON_DARK = '#c8a46a';

function resolveCoverTone(color: string) {
  const rgb = /^#[0-9a-f]{6}$/i.test(color)
    ? [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255)
    : [0.19, 0.36, 0.31];
  const luminance = rgb
    .map(value => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const isLight = luminance > 0.179;
  const isWarmMid = !isLight && rgb[0] > rgb[1] * 1.35 && rgb[0] > rgb[2] * 1.35 && luminance > 0.06;
  return {
    isLight,
    text: isLight ? '#171512' : '#fbf8f1',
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
  useEffect(() => {
    ensureFont('serif');
  }, []);

  const tone = resolveCoverTone(color);

  return (
    <span
      className="notebook-volume"
      data-cover-tone={tone.isLight ? 'light' : 'dark'}
      style={
        {
          '--cover': color,
          '--cover-text': tone.text,
          '--ribbon': tone.ribbon,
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
        <span className="notebook-cover-deboss" aria-hidden="true" />
        <span className="notebook-cover-bellyband">
          <span className="notebook-cover-title">{title || 'Yeni defter'}</span>
          <span className="notebook-cover-meta">IVORY · {paperLabels[paper] || 'ÇİZGİLİ'}</span>
        </span>
      </span>
    </span>
  );
}
