import React, { useEffect } from 'react';
import { getFontOption, getFontFamily, ensureAllFonts, ensureFont } from '../utils/fonts';

interface FontPreviewProps {
  font?: string;
}

export const FontPreview: React.FC<FontPreviewProps> = ({ font }) => {
  // Seçici açıldığında tüm fontları önizleme için yükle
  useEffect(() => {
    ensureAllFonts();
  }, []);
  useEffect(() => { ensureFont(font); }, [font]);
  const option = getFontOption(font);
  return (
    <div
      className="mb-2 px-3 py-2 rounded-xl border text-center overflow-hidden"
      style={{
        fontFamily: getFontFamily(font),
        borderColor: 'var(--border-subtle)',
        backgroundColor: 'var(--bg-card)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="text-sm font-semibold leading-tight truncate">{option.label}</div>
      <div className="text-xs opacity-70 truncate">{option.character || option.category}</div>
    </div>
  );
};

