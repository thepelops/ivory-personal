import type { Note, NoteFont } from '../types/note';

export type FontCategory = 'Sade' | 'Kitap' | 'Kod';

export interface FontOption {
  id: NoteFont;
  label: string;
  family: string;
  category: FontCategory | string;
  description?: string;
  recommended?: boolean;
  character?: string;
  bundled?: boolean;
}

const OFFLINE_SANS_FAMILY = "'DM Sans', system-ui, -apple-system, sans-serif";
const OFFLINE_SERIF_FAMILY = "'Newsreader', Georgia, serif";
const OFFLINE_MONO_FAMILY = "'Ivory Iosevka', 'Ivory Iosevka Term', ui-monospace, monospace";
const SYSTEM_SANS_FAMILY = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const SYSTEM_SERIF_FAMILY = "Georgia, 'Times New Roman', serif";
const SYSTEM_MONO_FAMILY = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace";

// Only genuinely bundled offline fonts (public/fonts/) + safe system fallbacks.
export const FONT_OPTIONS: FontOption[] = [
  {
    id: 'sans',
    label: 'DM Sans',
    family: OFFLINE_SANS_FAMILY,
    category: 'Sade',
    character: 'Modern',
    description: 'Çevrimdışı yerleşik, dengeli ve ferah günlük yazı tipi.',
    recommended: true,
    bundled: true,
  },
  {
    id: 'serif',
    label: 'Newsreader',
    family: OFFLINE_SERIF_FAMILY,
    category: 'Kitap',
    character: 'Edebi',
    description: 'Çevrimdışı yerleşik, günlükler ve uzun metinler için akıcı.',
    recommended: true,
    bundled: true,
  },
  {
    id: 'iosevka',
    label: 'Ivory Iosevka',
    family: OFFLINE_MONO_FAMILY,
    category: 'Kod',
    character: 'Keskin',
    description: 'Çevrimdışı yerleşik, köşeli ve net teknik çalışma yazısı.',
    recommended: true,
    bundled: true,
  },
  {
    id: 'inter',
    label: 'Sistem Sans',
    family: SYSTEM_SANS_FAMILY,
    category: 'Sade',
    character: 'Cihaz',
    description: 'Cihazın varsayılan düz yazı tipi.',
  },
  {
    id: 'literata',
    label: 'Sistem Serif',
    family: SYSTEM_SERIF_FAMILY,
    category: 'Kitap',
    character: 'Klasik',
    description: 'Cihazın varsayılan tırnaklı kitap yazı tipi.',
  },
  {
    id: 'courierprime',
    label: 'Sistem Mono',
    family: SYSTEM_MONO_FAMILY,
    category: 'Kod',
    character: 'Eş aralıklı',
    description: 'Cihazın varsayılan eş aralıklı yazı tipi.',
  },
];

// Backward-compatible aliases/fallbacks so saved notes and backups from older
// versions never lose readability or reference removed Google Fonts CDN faces.
const LEGACY_FONT_OPTIONS: FontOption[] = [
  // Mono / Kod aliases -> bundled Ivory Iosevka
  { id: 'mono', label: 'Ivory Iosevka', family: OFFLINE_MONO_FAMILY, category: 'Kod', bundled: true },
  { id: 'firacode', label: 'Ivory Iosevka', family: OFFLINE_MONO_FAMILY, category: 'Kod', bundled: true },
  { id: 'terminal', label: 'Ivory Iosevka', family: OFFLINE_MONO_FAMILY, category: 'Kod', bundled: true },
  { id: 'vt323', label: 'Ivory Iosevka', family: OFFLINE_MONO_FAMILY, category: 'Kod', bundled: true },
  { id: 'plexmono', label: 'Ivory Iosevka', family: OFFLINE_MONO_FAMILY, category: 'Kod', bundled: true },
  { id: 'spacemono', label: 'Ivory Iosevka', family: OFFLINE_MONO_FAMILY, category: 'Kod', bundled: true },
  { id: 'pressstart', label: 'Ivory Iosevka', family: OFFLINE_MONO_FAMILY, category: 'Kod', bundled: true },
  { id: 'inconsolata', label: 'Ivory Iosevka', family: OFFLINE_MONO_FAMILY, category: 'Kod', bundled: true },
  // Serif / Kitap aliases -> bundled Newsreader
  { id: 'lora', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'merriweather', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'playfair', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'cormorant', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'cinzel', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'fraunces', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'crimson', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'bitter', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'plexserif', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'alegreya', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'dancing', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'pacifico', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  { id: 'marck', label: 'Newsreader', family: OFFLINE_SERIF_FAMILY, category: 'Kitap', bundled: true },
  // Sans / Sade / Display / Handwriting aliases -> bundled DM Sans
  { id: 'sourcesans', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'poppins', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'nunito', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'quicksand', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'unbounded', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'spacegrotesk', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'bricolage', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'syne', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'sora', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'lexend', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'outfit', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'josefin', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'oswald', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'ubuntu', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'fredoka', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'baloo', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'chewy', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'bubblegum', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'sniglet', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'comfortaa', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'amatic', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'caveat', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'patrick', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
  { id: 'kalam', label: 'DM Sans', family: OFFLINE_SANS_FAMILY, category: 'Sade', bundled: true },
];

export const getFontOption = (font?: string): FontOption =>
  FONT_OPTIONS.find((option) => option.id === font)
  ?? LEGACY_FONT_OPTIONS.find((option) => option.id === font)
  ?? FONT_OPTIONS[0];

// Her temanın kendine uyan varsayılan çevrimdışı fontu
export const THEME_FONTS: Record<string, NoteFont> = {
  ivory: 'serif',
  sienna: 'serif',
  noir: 'serif',
  nordic: 'sans',
  sage: 'sans',
  kitty: 'sans',
};

export const getFontFamily = (font?: string): string =>
  getFontOption(font).family;

export interface ResolvedNotebookFont {
  label: string;
  family: string;
  scale: number;
  isCustom: boolean;
}

export const resolveNotebookFont = (
  book: Pick<Note, 'font' | 'notebookCustomFontId' | 'notebookCustomFontName' | 'notebookCustomFontFamily'>,
): ResolvedNotebookFont => {
  const fallback = getFontOption(book.font);
  if (book.notebookCustomFontId && book.notebookCustomFontFamily) {
    return {
      label: book.notebookCustomFontName || 'Özel yazı tipi',
      family: `${book.notebookCustomFontFamily}, ${fallback.family}`,
      scale: 1,
      isCustom: true,
    };
  }
  return {
    label: fallback.label,
    family: fallback.family,
    scale: getFontScale(book.font),
    isCustom: false,
  };
};


// --- Çevrimdışı öncelikli font yönetimi (harici CDN/Google Fonts isteği yok) ---
// Yerleşik yerel fontlar (public/fonts/) theme-tokens.css içinde @font-face ile yüklenir;
// diğer yazı tipi adları sistemde kuruluysa kullanılır, yoksa güvenli fallback'e düşer.

/** Dış ağ isteği yapmadan mevcut API sözleşmesini koruyan çevrimdışı no-op. */
export const ensureFonts = (_ids: readonly (string | undefined)[]): void => {
  // Strictly offline-first: never inject remote stylesheet links at runtime.
};

/** Tekil font isteği için çevrimdışı no-op. */
export const ensureFont = (id?: string): void => {
  if (!id) return;
  ensureFonts([id]);
};

/** Font seçici açıldığında dış ağ isteği yapmadan döner. */
export const ensureAllFonts = (): void => {
  ensureFonts(FONT_OPTIONS.map(font => font.id));
};

// Çok geniş / büyük görünen fontları taşmaması için küçült (1 = normal)
const FONT_SCALES: Record<string, number> = {
  pressstart: 0.6,
  vt323: 1.15,
  chewy: 0.95,
  pacifico: 0.9,
  dancing: 1.05,
  caveat: 1.1,
  spacemono: 0.92,
  courierprime: 0.95,
  playfair: 0.95,
  cinzel: 0.92,
};

export const getFontScale = (font?: string): number => (font && FONT_SCALES[font]) || 1;

const FAVORITE_FONTS_KEY = 'ivory_favorite_fonts_v1';

export const readFavoriteFonts = (): NoteFont[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FAVORITE_FONTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is NoteFont => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

export const toggleFavoriteFont = (id: NoteFont): NoteFont[] => {
  const current = readFavoriteFonts();
  const next = current.includes(id) ? current.filter(item => item !== id) : [...current, id];
  try {
    window.localStorage.setItem(FAVORITE_FONTS_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('ivory:favorite-fonts-changed', { detail: next }));
  } catch {
    // ignore storage errors
  }
  return next;
};
