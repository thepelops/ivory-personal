import type { Note, NoteFont } from '../types/note';

export type FontCategory = 'Sade' | 'Kitap' | 'Karakter' | 'Kod' | 'El yazısı' | 'Yuvarlak';

export interface FontOption {
  id: NoteFont;
  label: string;
  family: string;
  category: string;
  description?: string;
  recommended?: boolean;
  character?: string;
}

// Saved notes and backups can still reference fonts retired from the picker.
const LEGACY_FONT_OPTIONS: FontOption[] = [
  { id: 'sourcesans', label: 'Source Sans 3', family: "'Source Sans 3', system-ui, sans-serif", category: 'Sade' },
  { id: 'literata', label: 'Literata', family: "'Literata', Georgia, serif", category: 'Kitap' },
  { id: 'sans', label: 'Plus Jakarta', family: "'Plus Jakarta Sans', system-ui, sans-serif", category: 'Sans' },
  { id: 'inter', label: 'Inter', family: "'Inter', system-ui, sans-serif", category: 'Sans' },
  { id: 'poppins', label: 'Poppins', family: "'Poppins', sans-serif", category: 'Sans' },
  { id: 'nunito', label: 'Nunito', family: "'Nunito', sans-serif", category: 'Sans' },
  { id: 'quicksand', label: 'Quicksand', family: "'Quicksand', sans-serif", category: 'Sans' },
  { id: 'serif', label: 'Newsreader', family: "'Newsreader', Georgia, serif", category: 'Serif' },
  { id: 'lora', label: 'Lora', family: "'Lora', Georgia, serif", category: 'Serif' },
  { id: 'merriweather', label: 'Merriweather', family: "'Merriweather', Georgia, serif", category: 'Serif' },
  { id: 'playfair', label: 'Playfair Display', family: "'Playfair Display', Georgia, serif", category: 'Serif' },
  { id: 'mono', label: 'JetBrains Mono', family: "'JetBrains Mono', monospace", category: 'Mono' },
  { id: 'firacode', label: 'Fira Code', family: "'Fira Code', monospace", category: 'Mono' },
  { id: 'terminal', label: 'Share Tech Mono', family: "'Share Tech Mono', monospace", category: 'Mono' },
  { id: 'caveat', label: 'Caveat (El yazısı)', family: "'Caveat', cursive", category: 'El Yazısı' },
  { id: 'patrick', label: 'Patrick Hand', family: "'Patrick Hand', cursive", category: 'El Yazısı' },
  { id: 'dancing', label: 'Dancing Script', family: "'Dancing Script', cursive", category: 'El Yazısı' },
  { id: 'pacifico', label: 'Pacifico', family: "'Pacifico', cursive", category: 'Gösteriş' },
  // Terminal teması
  { id: 'vt323', label: 'VT323 (Retro CRT)', family: "'VT323', monospace", category: 'Terminal' },
  { id: 'plexmono', label: 'IBM Plex Mono', family: "'IBM Plex Mono', monospace", category: 'Terminal' },
  { id: 'spacemono', label: 'Space Mono', family: "'Space Mono', monospace", category: 'Terminal' },
  { id: 'courierprime', label: 'Courier Prime', family: "'Courier Prime', 'Courier New', monospace", category: 'Terminal' },
  { id: 'pressstart', label: 'Press Start 2P (8-bit)', family: "'Press Start 2P', monospace", category: 'Terminal' },
  // Hello Kitty teması
  { id: 'fredoka', label: 'Fredoka (Kitty)', family: "'Fredoka', 'Baloo 2', sans-serif", category: 'Hello Kitty' },
  { id: 'baloo', label: 'Baloo 2', family: "'Baloo 2', sans-serif", category: 'Hello Kitty' },
  { id: 'chewy', label: 'Chewy', family: "'Chewy', cursive", category: 'Hello Kitty' },
  { id: 'bubblegum', label: 'Bubblegum Sans', family: "'Bubblegum Sans', cursive", category: 'Hello Kitty' },
  { id: 'sniglet', label: 'Sniglet', family: "'Sniglet', cursive", category: 'Hello Kitty' },
  // Diğer temalar
  { id: 'cormorant', label: 'Cormorant Garamond', family: "'Cormorant Garamond', Georgia, serif", category: 'Ivory' },
  { id: 'cinzel', label: 'Cinzel', family: "'Cinzel', Georgia, serif", category: 'Noir' },
  { id: 'outfit', label: 'Outfit', family: "'Outfit', sans-serif", category: 'Nordic' },
  { id: 'josefin', label: 'Josefin Sans', family: "'Josefin Sans', sans-serif", category: 'Sage' },
];

export const FONT_OPTIONS: FontOption[] = [
  // Mix styles in the overview so the first rows already show the range.
  { id: 'sans', label: 'Plus Jakarta Sans', family: "'Plus Jakarta Sans', system-ui, sans-serif", category: 'Sade', character: 'Modern', description: 'Günlük notlar için dengeli ve modern.', recommended: true },
  { id: 'serif', label: 'Newsreader', family: "'Newsreader', Georgia, serif", category: 'Kitap', character: 'Edebi', description: 'Günlükler ve uzun metinler için akıcı.', recommended: true },
  { id: 'mono', label: 'JetBrains Mono', family: "'JetBrains Mono', monospace", category: 'Kod', character: 'Teknik', description: 'Kod ve hizalı teknik notlar için net.', recommended: true },
  { id: 'caveat', label: 'Caveat', family: "'Caveat', cursive", category: 'El yazısı', character: 'Serbest', description: 'Hızlı fikirler için doğal el yazısı.' },
  { id: 'unbounded', label: 'Unbounded', family: "'Unbounded', system-ui, sans-serif", category: 'Karakter', character: 'Fütüristik', description: 'Geniş, güçlü ve modern çizgileriyle dikkat çekici notlar ve başlıklar.', recommended: true },
  { id: 'iosevka', label: 'Iosevka Extended', family: "'Ivory Iosevka', 'JetBrains Mono', monospace", category: 'Kod', character: 'Keskin', description: 'Çevrimdışı yerleşik, köşeli ve net teknik çalışma yazısı.', recommended: true },
  { id: 'spacegrotesk', label: 'Space Grotesk', family: "'Space Grotesk', system-ui, sans-serif", category: 'Sade', character: 'Geometrik', description: 'Modern, teknik ve ferah geometrik oranlarla net okuma.', recommended: true },
  { id: 'bricolage', label: 'Bricolage Grotesque', family: "'Bricolage Grotesque', system-ui, sans-serif", category: 'Karakter', character: 'Editoryal', description: 'Sıcak ve kendine özgü kıvrımlarıyla karakterli modern yazı.', recommended: true },
  { id: 'fraunces', label: 'Fraunces', family: "'Fraunces', Georgia, serif", category: 'Kitap', character: 'Sıcak Serif', description: 'Yumuşak tırnaklı, dergi ve deneme yazıları için etkileyici.', recommended: true },
  { id: 'syne', label: 'Syne', family: "'Syne', system-ui, sans-serif", category: 'Karakter', character: 'Sanatsal', description: 'Tasarım notları ve yaratıcı fikirler için modern ve geniş.' },
  { id: 'sora', label: 'Sora', family: "'Sora', system-ui, sans-serif", category: 'Sade', character: 'Berrak', description: 'Keskin ekran okunabilirliği ve dengeli çağdaş çizgiler.' },
  { id: 'lexend', label: 'Lexend', family: "'Lexend', system-ui, sans-serif", category: 'Sade', character: 'Akıcı', description: 'Göz yorgunluğunu azaltmak ve odaklanmayı artırmak için tasarlandı.' },
  { id: 'lora', label: 'Lora', family: "'Lora', Georgia, serif", category: 'Kitap', character: 'Zarif', description: 'Fırça darbelerinden ilham alan, uzun yazılar için dengeli kitap yazısı.' },
  { id: 'crimson', label: 'Crimson Pro', family: "'Crimson Pro', Georgia, serif", category: 'Kitap', character: 'Klasik', description: 'Akademik notlar ve edebiyat çalışmaları için geleneksel kitap hissi.' },
  { id: 'outfit', label: 'Outfit', family: "'Outfit', system-ui, sans-serif", category: 'Sade', character: 'Yalın', description: 'Temiz, geometrik ve her boyutta ferah görünen modern sans.' },
  { id: 'firacode', label: 'Fira Code', family: "'Fira Code', monospace", category: 'Kod', character: 'Geliştirici', description: 'Kod blokları ve yapılandırılmış teknik notlar için okunaklı.' },
  { id: 'kalam', label: 'Kalam', family: "'Kalam', cursive", category: 'El yazısı', character: 'Kalem', description: 'Dolmakalemle deftere yazılmış gibi sıcak ve okunaklı el yazısı.' },
  { id: 'quicksand', label: 'Quicksand', family: "'Quicksand', system-ui, sans-serif", category: 'Yuvarlak', character: 'Ferah', description: 'Yuvarlak uçlu, hafif ve dinlendirici günlük yazı tipi.' },
  { id: 'merriweather', label: 'Merriweather', family: "'Merriweather', Georgia, serif", category: 'Kitap', character: 'Tok', description: 'Ekranda uzun süre okumak için yüksek harf gövdeli klasik serif.' },
  { id: 'fredoka', label: 'Fredoka', family: "'Fredoka', system-ui, sans-serif", category: 'Yuvarlak', character: 'Neşeli', description: 'Dolgun, yuvarlak ve oyuncu çizgiler.' },
  { id: 'oswald', label: 'Oswald', family: "'Oswald', system-ui, sans-serif", category: 'Karakter', character: 'Dar', description: 'Dar ve yüksek harflerle güçlü bir görünüm.' },
  { id: 'sourcesans', label: 'Source Sans 3', family: "'Source Sans 3', system-ui, sans-serif", category: 'Sade', character: 'Rahat', description: 'Uzun çalışma notları için açık ve rahat.' },
  { id: 'bitter', label: 'Bitter', family: "'Bitter', Georgia, serif", category: 'Kitap', character: 'Köşeli', description: 'Güçlü, köşeli tırnaklarıyla tok bir kitap yazısı.' },
  { id: 'courierprime', label: 'Courier Prime', family: "'Courier Prime', 'Courier New', monospace", category: 'Kod', character: 'Daktilo', description: 'Senaryolar ve günlükler için klasik daktilo.' },
  { id: 'dancing', label: 'Dancing Script', family: "'Dancing Script', cursive", category: 'El yazısı', character: 'Kaligrafik', description: 'Kısa, kişisel notlar için akıcı ve bağlı harfler.' },
  { id: 'nunito', label: 'Nunito', family: "'Nunito', system-ui, sans-serif", category: 'Yuvarlak', character: 'Yumuşak', description: 'Yumuşak uçlar, rahat bir okuma ritmi.' },
  { id: 'josefin', label: 'Josefin Sans', family: "'Josefin Sans', system-ui, sans-serif", category: 'Sade', character: 'İnce', description: 'İnce, geometrik harflerle hafif bir görünüm.' },
  { id: 'literata', label: 'Literata', family: "'Literata', Georgia, serif", category: 'Kitap', character: 'Okuma', description: 'Okuma ve araştırma notları için kitap hissi.' },
  { id: 'spacemono', label: 'Space Mono', family: "'Space Mono', monospace", category: 'Kod', character: 'Retro', description: 'Geometrik ve sıra dışı bir terminal hissi.' },
  { id: 'patrick', label: 'Patrick Hand', family: "'Patrick Hand', cursive", category: 'El yazısı', character: 'Defter', description: 'Dik ve ayrık harflerle okul defteri hissi.' },
  { id: 'playfair', label: 'Playfair Display', family: "'Playfair Display', Georgia, serif", category: 'Karakter', character: 'Kontrastlı', description: 'İnce ve kalın çizgilerle dergi başlığı havası.' },
  { id: 'cormorant', label: 'Cormorant Garamond', family: "'Cormorant Garamond', Georgia, serif", category: 'Kitap', character: 'Zarif', description: 'Edebi notlar için zarif ve ince.' },
  { id: 'cinzel', label: 'Cinzel', family: "'Cinzel', Georgia, serif", category: 'Karakter', character: 'Anıtsal', description: 'Kısa notlar ve başlıklar için anıtsal harfler.' },
  { id: 'ubuntu', label: 'Ubuntu', family: "'Ubuntu', system-ui, sans-serif", category: 'Sade', character: 'İnsancıl', description: 'Açık harfleri ve kendine özgü kıvrımlarıyla günlük notlar.' },
  { id: 'plexserif', label: 'IBM Plex Serif', family: "'IBM Plex Serif', Georgia, serif", category: 'Kitap', character: 'Dengeli', description: 'Klasik tırnaklarla modern, düzenli bir okuma hissi.' },
  { id: 'inconsolata', label: 'Inconsolata', family: "'Inconsolata', monospace", category: 'Kod', character: 'İnce', description: 'İnce çizgiler ve dar harflerle hafif teknik notlar.' },
  { id: 'marck', label: 'Marck Script', family: "'Marck Script', cursive", category: 'El yazısı', character: 'İmzalı', description: 'Kişisel notlar için kıvrımlı, kalemden çıkmış harfler.' },
  { id: 'comfortaa', label: 'Comfortaa', family: "'Comfortaa', system-ui, sans-serif", category: 'Yuvarlak', character: 'Dairesel', description: 'Dairesel, geniş harflerle hafif ve sıcak bir görünüm.' },
  { id: 'amatic', label: 'Amatic SC', family: "'Amatic SC', cursive", category: 'Karakter', character: 'Eskiz', description: 'Kısa fikirler ve başlıklar için ince, elle çizilmiş büyük harfler.' },
  { id: 'alegreya', label: 'Alegreya', family: "'Alegreya', Georgia, serif", category: 'Kitap', character: 'Hareketli', description: 'Hikâyeler ve günlükler için hareketli, eski kitap çizgileri.' },
];

export const getFontOption = (font?: string): FontOption =>
  FONT_OPTIONS.find((option) => option.id === font)
  ?? LEGACY_FONT_OPTIONS.find((option) => option.id === font)
  ?? FONT_OPTIONS[0];

// Her temanın kendine uyan varsayılan fontu
export const THEME_FONTS: Record<string, NoteFont> = {
  ivory: 'cormorant',
  sienna: 'cormorant',
  noir: 'cinzel',
  nordic: 'outfit',
  sage: 'josefin',
  kitty: 'fredoka',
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


// --- Google Fonts'u ihtiyaç olunca yükle (ilk açılışı hızlı tutmak için) ---
const FONT_SPECS: Record<string, string> = {
  spacegrotesk: 'Space+Grotesk:wght@400;500;600;700',
  bricolage: 'Bricolage+Grotesque:opsz,wght@12..96,400;12..96,500;12..96,600;12..96,700',
  fraunces: 'Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,400',
  syne: 'Syne:wght@400;500;600;700;800',
  sora: 'Sora:wght@400;500;600;700',
  lexend: 'Lexend:wght@300;400;500;600;700',
  crimson: 'Crimson+Pro:ital,wght@0,400;0,500;0,600;0,700;1,400',
  kalam: 'Kalam:wght@300;400;700',
  ubuntu: 'Ubuntu:ital,wght@0,400;0,500;0,700;1,400;1,700',
  plexserif: 'IBM+Plex+Serif:ital,wght@0,400;0,500;0,600;0,700;1,400;1,700',
  inconsolata: 'Inconsolata:wght@400;500;600;700',
  marck: 'Marck+Script',
  comfortaa: 'Comfortaa:wght@400;500;600;700',
  amatic: 'Amatic+SC:wght@400;700',
  alegreya: 'Alegreya:ital,wght@0,400;0,500;0,600;0,700;1,400;1,700',
  unbounded: 'Unbounded:wght@400;500;600;700',
  bitter: 'Bitter:ital,wght@0,400;0,500;0,600;0,700;1,400;1,700',
  oswald: 'Oswald:wght@400;500;600;700',
  sans: 'Plus+Jakarta+Sans:wght@300;400;500;600;700;800',
  serif: 'Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;0,6..72,600;1,6..72,400',
  mono: 'JetBrains+Mono:wght@400;500;600;700',
  terminal: 'Share+Tech+Mono',
  vt323: 'VT323',
  sourcesans: 'Source+Sans+3:ital,wght@0,400;0,500;0,600;0,700;1,400;1,600;1,700',
  literata: 'Literata:ital,opsz,wght@0,7..72,400;0,7..72,500;0,7..72,600;0,7..72,700;1,7..72,400;1,7..72,600;1,7..72,700',
  inter: 'Inter:wght@400;500;600;700',
  poppins: 'Poppins:wght@400;500;600;700',
  nunito: 'Nunito:wght@400;600;700',
  quicksand: 'Quicksand:wght@400;500;600;700',
  lora: 'Lora:ital,wght@0,400;0,500;0,600;0,700;1,400',
  merriweather: 'Merriweather:wght@400;700',
  playfair: 'Playfair+Display:wght@400;600;700',
  firacode: 'Fira+Code:wght@400;500;600',
  caveat: 'Caveat:wght@400;500;600;700',
  patrick: 'Patrick+Hand',
  dancing: 'Dancing+Script:wght@400;600;700',
  pacifico: 'Pacifico',
  plexmono: 'IBM+Plex+Mono:wght@400;500;600',
  spacemono: 'Space+Mono:wght@400;700',
  courierprime: 'Courier+Prime:wght@400;700',
  pressstart: 'Press+Start+2P',
  fredoka: 'Fredoka:wght@400;500;600;700',
  baloo: 'Baloo+2:wght@400;500;600;700',
  chewy: 'Chewy',
  bubblegum: 'Bubblegum+Sans',
  sniglet: 'Sniglet:wght@400;800',
  cormorant: 'Cormorant+Garamond:wght@400;500;600;700',
  cinzel: 'Cinzel:wght@400;500;600;700',
  outfit: 'Outfit:wght@300;400;500;600;700',
  josefin: 'Josefin+Sans:wght@400;500;600;700',
};

const loadedFonts = new Set<string>();
const FONT_BATCH_SIZE = 20;

const getLinkedGoogleFamilies = (): Set<string> => {
  const linked = new Set<string>();
  if (typeof document === 'undefined') return linked;
  document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach(link => {
    try {
      const url = new URL(link.href, document.baseURI);
      if (url.hostname !== 'fonts.googleapis.com') return;
      url.searchParams.getAll('family').forEach(value => {
        const name = value.split(':')[0]?.trim();
        if (name) linked.add(name);
      });
    } catch {
      // ignore invalid href
    }
  });
  return linked;
};

/** Birden fazla fontu tekil Google Fonts isteklerinde (gruplayarak) yükler. */
export const ensureFonts = (ids: readonly (string | undefined)[]): void => {
  if (typeof document === 'undefined' || ids.length === 0) return;
  const linkedFamilies = getLinkedGoogleFamilies();
  const pending: Array<{ id: string; spec: string }> = [];
  const seenInCall = new Set<string>();

  for (const rawId of ids) {
    if (!rawId || loadedFonts.has(rawId) || seenInCall.has(rawId)) continue;
    const spec = FONT_SPECS[rawId];
    if (!spec) continue;
    seenInCall.add(rawId);
    const family = spec.split(':')[0].replace(/\+/g, ' ');
    if (linkedFamilies.has(family)) {
      loadedFonts.add(rawId);
      continue;
    }
    loadedFonts.add(rawId);
    linkedFamilies.add(family);
    pending.push({ id: rawId, spec });
  }

  for (let i = 0; i < pending.length; i += FONT_BATCH_SIZE) {
    const batch = pending.slice(i, i + FONT_BATCH_SIZE);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${batch.map(item => item.spec).join('&family=')}&display=swap`;
    link.onerror = () => {
      batch.forEach(item => loadedFonts.delete(item.id));
      link.remove();
    };
    document.head.appendChild(link);
  }
};

/** Tek bir fontu (henüz yüklenmediyse) Google Fonts'tan yükler. */
export const ensureFont = (id?: string): void => {
  if (!id) return;
  ensureFonts([id]);
};

/** Font seçici açıldığında hepsini gruplayarak önizleme için yükler. */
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
