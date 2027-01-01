export type NoteFont = 'iosevka' | 'spacegrotesk' | 'bricolage' | 'fraunces' | 'syne' | 'kalam' | 'sora' | 'lexend' | 'crimson' | 'ubuntu' | 'plexserif' | 'inconsolata' | 'marck' | 'comfortaa' | 'amatic' | 'alegreya' | 'unbounded' | 'bitter' | 'oswald' | 'sourcesans' | 'literata' | 'sans' | 'serif' | 'mono' | 'inter' | 'poppins' | 'nunito' | 'quicksand' | 'lora' | 'merriweather' | 'playfair' | 'firacode' | 'terminal' | 'caveat' | 'patrick' | 'dancing' | 'pacifico' | 'vt323' | 'plexmono' | 'spacemono' | 'pressstart' | 'courierprime' | 'fredoka' | 'baloo' | 'chewy' | 'bubblegum' | 'sniglet' | 'cormorant' | 'outfit' | 'cinzel' | 'josefin';

export type NoteMode = 'document' | 'canvas';

export interface CanvasElement {
  id: string;
  /** Notebook ownership is stable across dragging, zooming and spread layouts. */
  notebookPageNumber?: number;
  /** Only new bounded items are clipped; legacy overflow remains intact. */
  notebookClip?: boolean;
  type: 'sticky' | 'text' | 'drawing' | 'shape' | 'sticker' | 'image' | 'pdfPage' | 'noteEmbed';
  embeddedNoteId?: string;
  embeddedNoteTitle?: string;
  /** Canvas items with a parentId are clipped to and move with that sticky paper. */
  parentId?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  content?: string;
  /** Resized image data URL kept locally; omitted from cloud note JSON. */
  imageData?: string;
  pdfAssetId?: string;
  pdfPageNumber?: number;
  penKind?: 'fineliner' | 'ballpoint' | 'fountain' | 'pencil' | 'brush';
  pdfPageRef?: { id: string; page: number };
  /** Random, per-user R2 object ID for encrypted cross-device sync. */
  assetId?: string;
  color?: string;
  points?: { x: number; y: number; pressure?: number; tiltX?: number; tiltY?: number; twist?: number }[];
  /** Settings belong to the stroke, so subsequent preference changes are non-destructive. */
  pressureEnabled?: boolean;
  smoothing?: number;
  shapeType?: 'rectangle' | 'circle' | 'arrow' | 'line';
  endX?: number;
  endY?: number;
  strokeWidth?: number;
  isHighlighter?: boolean;
  fontSize?: number;
  fontFamily?: string;
  rotation?: number;
}

export interface NoteHistoryItem {
  id: string;
  timestamp: number;
  title: string;
  content: string;
  label?: string; // Örneğin "Manuel Kayıt", "Büyük Değişiklik", "Otomatik"
  charCount?: number;
  /** Per-note password encryption marker. Missing means legacy/unknown format. */
  encrypted?: boolean;
}

export interface Note {
  id: string;
  /** Missing on legacy records; treated as a regular note. */
  kind?: 'note' | 'notebook' | 'notebook-page' | 'pdf';
  notebookId?: string;
  /** Notebook created from or attached to this note. */
  sourceNoteId?: string;
  /** Explicit manual links to any other top-level item (note, canvas, notebook, PDF). */
  linkedIds?: string[];
  notebookPageNumber?: number;
  notebookVisiblePageCount?: 1 | 2;
  /** User-selected layout; missing values adapt to the device and available space. */
  notebookPageLayout?: 'single' | 'double';
  notebookCoverColor?: string;
  notebookCoverMaterial?: 'linen' | 'leather' | 'paper' | 'canvas' | 'suede' | 'kraft' | 'velvet' | 'marble';
  notebookCoverDecoration?: 'classic' | 'minimal' | 'botanical' | 'celestial' | 'artdeco' | 'heritage' | 'academy' | 'flourish';
  notebookCoverEmblem?: 'book' | 'feather' | 'compass' | 'leaf' | 'sparkles' | 'heart' | 'none';
  notebookCoverFinish?: 'blind' | 'gold' | 'silver' | 'copper';
  notebookRibbonColor?: string | null;
  notebookPageCount?: number;
  /** Per-notebook override for page turns when the system prefers reduced motion. */
  notebookPageTurnAnimation?: boolean;
  title: string;
  content: string;
  folderId?: string | null;
  tags: string[];
  /** Alternative names/titles resolved by [[wikilink]] and graph search. */
  aliases?: string[];
  /** Original relative path when imported from an external Markdown folder. */
  sourcePath?: string;
  isFavorite: boolean;
  isPinned: boolean;
  isLocked: boolean;
  passwordHash?: string;
  createdAt: number;
  updatedAt: number;
  font: NoteFont;
  fontSize?: number;
  accentColor?: string;
  icon?: string;
  mode: NoteMode;
  canvasElements?: CanvasElement[];
  canvasViewport?: { zoom: number; panX: number; panY: number };
  canvasPaper?: 'dots' | 'blank' | 'ruled' | 'grid';
  canvasBackgroundColor?: string;
  canvasRuleColor?: string;
  /** Used on notebook metadata records. */
  notebookPaperColor?: string;
  notebookRuleColor?: string;
  notebookPaper?: 'dots' | 'blank' | 'ruled' | 'grid';
  notebookFontSize?: number;
  notebookTextColor?: string | null;
  notebookCustomFontId?: string | null;
  notebookCustomFontName?: string | null;
  notebookCustomFontFamily?: string | null;
  /** Used on notebook-page records for styled keyboard text. */
  notebookRichContent?: string;
  localPdfs?: { id: string; name: string; pageCount: number; addedAt: number; width: number; height: number; x: number; y: number; pageDimensions?: { width: number; height: number }[]; contentHash?: string; scale?: number; sourcePath?: string; exportedHash?: string }[];
  pdfBookmarks?: number[];
  pdfReadingFilter?: 'none' | 'sepia' | 'dark';
  pdfLastPage?: number;
  pdfMode?: 'reading' | 'study';
  history?: NoteHistoryItem[];
  isTrashed?: boolean;
}

export interface Folder {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  parentId?: string | null;
}

export interface Tag {
  name: string;
  color: string;
}

export type ThemeType = 'ivory' | 'noir' | 'nordic' | 'sage' | 'sienna' | 'kitty' | 'aurelle' | 'hello-kitty';
export type ThemeMode = 'light' | 'dark';
export type AmbientSoundType = 'none' | 'rain' | 'cafe' | 'waves' | 'fireplace' | 'mainframe' | 'forest' | 'exam';
export type MetronomeTone = 'woodblock' | 'claves' | 'low';

export interface AppSettings {
  showMascot?: boolean;
  uiSoundsEnabled?: boolean;
  uiSoundsConfigured?: boolean;
  theme: ThemeType;
  themeMode?: ThemeMode;
  ambientSound: AmbientSoundType;
  ambientVolume: number;
  metronomeBpm?: number;
  metronomeVolume?: number;
  metronomeTone?: MetronomeTone;
  defaultFont: NoteFont;
  fullWidthEditor: boolean;
}

export interface TaskItem {
  id: string;
  noteId: string;
  noteTitle: string;
  text: string;
  completed: boolean;
  lineNumber: number;
}

export type AppViewType = 'home' | 'canvas' | 'notes' | 'kanban' | 'trash' | 'graph' | 'notebooks' | 'pdfs' | 'payments' | 'profile' | 'folder';


