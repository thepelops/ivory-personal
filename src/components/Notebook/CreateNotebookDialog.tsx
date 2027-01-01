import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { BookOpen, ChevronDown } from 'lucide-react';
import type { Folder, Note } from '../../types/note';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { FolderPicker } from '../../personal/FolderPicker';
import { covers } from './notebookModel';
import './create-notebook-dialog.css';

export type NotebookPaperKind = NonNullable<Note['notebookPaper']>;
/** `single` = tek sayfa (notebookVisiblePageCount 1), `spread` = çift sayfa (notebookVisiblePageCount 2). */
export type NotebookSpreadKind = 'single' | 'spread';

export interface NotebookDialogValues {
  title: string;
  cover: string;
  paper: NotebookPaperKind;
  paperColor?: string;
  layout: NotebookSpreadKind;
  folderId: string | null;
}

export interface CreateNotebookDialogProps {
  /** `create` (varsayılan) sayfa düzeni seçimini gösterir; `edit` yalnızca kapak/kâğıt/klasör düzenler. */
  mode?: 'create' | 'edit';
  initial?: Partial<NotebookDialogValues>;
  folders?: Folder[];
  /** Verilirse klasör seçici gizlenir ve bu klasör kullanılır. */
  lockedFolderId?: string | null;
  defaultCoverColor?: string;
  onSubmit: (values: NotebookDialogValues) => void;
  onClose: () => void;
}

interface PaperPreset {
  color: string;
  name: string;
  rule: string;
  margin: string;
  thread: string;
  threadHi: string;
  isDark?: boolean;
}

const PAPERS: ReadonlyArray<{ id: NotebookPaperKind; name: string }> = [
  { id: 'ruled', name: 'Çizgili' },
  { id: 'grid', name: 'Kareli' },
  { id: 'dots', name: 'Noktalı' },
  { id: 'blank', name: 'Boş' },
];

const LAYOUTS: ReadonlyArray<{ id: NotebookSpreadKind; title: string; detail: string }> = [
  { id: 'single', title: 'Tek sayfa', detail: 'Odaklı düzen' },
  { id: 'spread', title: 'Çift sayfa', detail: 'Yan yana açık' },
];

const PAPER_COLOR_OPTIONS: ReadonlyArray<PaperPreset> = [
  {
    color: '#FFFEFA',
    name: 'Fildişi',
    rule: '#DDD6C7',
    margin: '#DFB6B0',
    thread: '#8A7B66',
    threadHi: '#C8B9A3',
  },
  {
    color: '#F4EFE4',
    name: 'Krem',
    rule: '#D5C7B0',
    margin: '#D5A79F',
    thread: '#7C6B55',
    threadHi: '#BCA990',
  },
  {
    color: '#FFFFFF',
    name: 'Beyaz',
    rule: '#DCE0E8',
    margin: '#DFB9BE',
    thread: '#7E8490',
    threadHi: '#C2C7D0',
  },
  {
    color: '#1E2022',
    name: 'Koyu',
    rule: '#353A42',
    margin: '#513D42',
    thread: '#8E94A0',
    threadHi: '#CDD2DC',
    isDark: true,
  },
  {
    color: '#141A16',
    name: 'Matrix',
    rule: '#24382B',
    margin: '#31523D',
    thread: '#588267',
    threadHi: '#8AB89B',
    isDark: true,
  },
];

const WIRE_O_POSITIONS = [15, 31, 47, 63, 79, 95, 111, 127, 143, 159];
const SEWN_STITCH_Y = [22, 54, 86, 118, 150];
const HEX = /^#[0-9a-f]{6}$/i;
const NARROW_NOTEBOOK_QUERY = '(max-width: 767px)';

function isNarrowViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(NARROW_NOTEBOOK_QUERY).matches
    : false;
}

function isDarkHex(hex: string): boolean {
  if (!HEX.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 120;
}

function handleRadioGroupKeyDown<T>(
  event: KeyboardEvent<HTMLButtonElement>,
  values: ReadonlyArray<T>,
  current: T,
  onSelect: (next: T) => void,
) {
  const index = values.indexOf(current);
  if (index === -1) return;

  let nextIndex = -1;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    nextIndex = (index + 1) % values.length;
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    nextIndex = (index - 1 + values.length) % values.length;
  } else if (event.key === 'Home') {
    nextIndex = 0;
  } else if (event.key === 'End') {
    nextIndex = values.length - 1;
  }

  if (nextIndex === -1) return;
  event.preventDefault();
  onSelect(values[nextIndex]);

  const group = event.currentTarget.closest('[role="radiogroup"]');
  const radios = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
  radios?.[nextIndex]?.focus();
}

function NotebookPaperPattern({
  paper,
  ruleColor,
  patternId,
}: {
  paper: NotebookPaperKind;
  ruleColor: string;
  patternId: string;
}) {
  if (paper === 'blank') return null;

  return (
    <svg className="cnb-paper-svg" aria-hidden="true" width="100%" height="100%">
      <defs>
        {paper === 'ruled' && (
          <pattern id={patternId} width="24" height="10" patternUnits="userSpaceOnUse">
            <line x1="0" y1="9.5" x2="24" y2="9.5" stroke={ruleColor} strokeWidth="0.65" />
          </pattern>
        )}
        {paper === 'grid' && (
          <pattern id={patternId} width="9.5" height="9.5" patternUnits="userSpaceOnUse">
            <path d="M 9.5 0 L 0 0 0 9.5" fill="none" stroke={ruleColor} strokeWidth="0.55" />
          </pattern>
        )}
        {paper === 'dots' && (
          <pattern id={patternId} width="9.5" height="9.5" patternUnits="userSpaceOnUse">
            <circle cx="4.75" cy="4.75" r="0.78" fill={ruleColor} />
          </pattern>
        )}
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}

function SmythSewnGutter({
  idPrefix,
  threadColor,
  highlightColor,
  darkPaper,
}: {
  idPrefix: string;
  threadColor: string;
  highlightColor: string;
  darkPaper: boolean;
}) {
  const shadowId = `${idPrefix}-gutter-shadow`;
  return (
    <svg
      className="cnb-sewn-gutter-svg"
      viewBox="0 0 14 180"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={shadowId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0" />
          <stop offset="34%" stopColor="#000000" stopOpacity={darkPaper ? '0.26' : '0.07'} />
          <stop offset="50%" stopColor="#000000" stopOpacity={darkPaper ? '0.46' : '0.16'} />
          <stop offset="66%" stopColor="#000000" stopOpacity={darkPaper ? '0.26' : '0.07'} />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width="14" height="180" fill={`url(#${shadowId})`} />
      <line
        x1="7"
        y1="0"
        x2="7"
        y2="180"
        stroke={darkPaper ? 'rgba(0,0,0,0.62)' : 'rgba(54,42,30,0.24)'}
        strokeWidth="0.9"
      />

      {SEWN_STITCH_Y.map(y => (
        <g key={y}>
          {/* Üst ve alt iğne delikleri */}
          <circle cx="7" cy={y} r="1.05" fill={darkPaper ? '#070809' : '#3a2e22'} opacity="0.68" />
          <circle cx="7" cy={y + 13} r="1.05" fill={darkPaper ? '#070809' : '#3a2e22'} opacity="0.68" />
          {/* Yumuşak temas gölgesi */}
          <rect x="5.9" y={y + 0.8} width="2.4" height="12.2" rx="1.2" fill="#000000" opacity="0.18" />
          {/* İplik gövdesi */}
          <rect x="6.15" y={y + 0.4} width="1.7" height="12.2" rx="0.85" fill={threadColor} />
          {/* Sol-üst lif parıltısı */}
          <line
            x1="6.6"
            y1={y + 1.4}
            x2="6.6"
            y2={y + 11.4}
            stroke={highlightColor}
            strokeWidth="0.55"
            strokeLinecap="round"
            opacity="0.85"
          />
        </g>
      ))}
    </svg>
  );
}

function WireOSpiralSvg({ idPrefix, darkPaper }: { idPrefix: string; darkPaper: boolean }) {
  const metalId = `${idPrefix}-wire-metal`;
  const sheenId = `${idPrefix}-wire-sheen`;
  return (
    <svg
      className="cnb-wire-svg"
      viewBox="0 0 172 28"
      width="172"
      height="28"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={metalId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#686E78" />
          <stop offset="28%" stopColor="#D7DCE4" />
          <stop offset="52%" stopColor="#F5F7FA" />
          <stop offset="78%" stopColor="#838A96" />
          <stop offset="100%" stopColor="#4F545D" />
        </linearGradient>
        <linearGradient id={sheenId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="45%" stopColor="#AEB5C0" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#2A2E35" stopOpacity="0.7" />
        </linearGradient>
      </defs>

      {WIRE_O_POSITIONS.map(x => (
        <g key={x}>
          {/* Delik gölgesi ve delik boşluğu */}
          <rect
            x={x - 3.6}
            y="16"
            width="7.2"
            height="5.2"
            rx="1.6"
            fill={darkPaper ? '#0B0C0E' : '#2C2A27'}
            opacity={darkPaper ? '0.88' : '0.46'}
          />
          <rect
            x={x - 3.1}
            y="16.5"
            width="6.2"
            height="4.2"
            rx="1.2"
            fill={darkPaper ? '#121317' : 'var(--bg-sidebar)'}
          />
          {/* Kâğıt üzerindeki tel temas gölgesi */}
          <path
            d={`M ${x - 1.6} 10.5 L ${x - 1.6} 19.2 M ${x + 2.4} 10.5 L ${x + 2.4} 19.2`}
            stroke="#000000"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity={darkPaper ? '0.45' : '0.18'}
          />
          {/* Çift-halkalı (twin-loop) metalik Wire-O telleri */}
          <path
            d={`M ${x - 2.1} 19.3 L ${x - 2.1} 5.2 C ${x - 2.1} 2.2, ${x + 0.1} 2.2, ${x + 0.1} 5.2 L ${x + 0.1} 9.8`}
            fill="none"
            stroke="#3C414A"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d={`M ${x - 2.1} 19.3 L ${x - 2.1} 5.2 C ${x - 2.1} 2.2, ${x + 0.1} 2.2, ${x + 0.1} 5.2 L ${x + 0.1} 9.8`}
            fill="none"
            stroke={`url(#${metalId})`}
            strokeWidth="1.45"
            strokeLinecap="round"
          />
          <path
            d={`M ${x + 1.8} 19.3 L ${x + 1.8} 5.2 C ${x + 1.8} 2.2, ${x + 3.9} 2.2, ${x + 3.9} 5.2 L ${x + 3.9} 9.8`}
            fill="none"
            stroke="#3C414A"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d={`M ${x + 1.8} 19.3 L ${x + 1.8} 5.2 C ${x + 1.8} 2.2, ${x + 3.9} 2.2, ${x + 3.9} 5.2 L ${x + 3.9} 9.8`}
            fill="none"
            stroke={`url(#${metalId})`}
            strokeWidth="1.45"
            strokeLinecap="round"
          />
          {/* Taç parıltısı */}
          <line
            x1={x - 1.9}
            y1="3.4"
            x2={x - 0.6}
            y2="3.4"
            stroke={`url(#${sheenId})`}
            strokeWidth="0.7"
            strokeLinecap="round"
          />
          <line
            x1={x + 2}
            y1="3.4"
            x2={x + 3.2}
            y2="3.4"
            stroke={`url(#${sheenId})`}
            strokeWidth="0.7"
            strokeLinecap="round"
          />
        </g>
      ))}
    </svg>
  );
}

function LayoutOptionIcon({ kind }: { kind: NotebookSpreadKind }) {
  if (kind === 'single') {
    return (
      <svg className="cnb-opt-svg is-layout" viewBox="0 0 20 20" aria-hidden="true">
        <rect x="4" y="4.5" width="12" height="13.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.35" />
        <path d="M6.8 2.5V5.5M10 2.5V5.5M13.2 2.5V5.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        <path d="M6.8 9.2H13.2M6.8 12.2H11.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" opacity="0.55" />
      </svg>
    );
  }
  return (
    <svg className="cnb-opt-svg is-layout" viewBox="0 0 22 20" aria-hidden="true">
      <rect x="2" y="4" width="9" height="12.5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.35" />
      <rect x="11" y="4" width="9" height="12.5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.35" />
      <path d="M11 6.8V8.2M11 10.2V11.6M11 13.6V14.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M4.5 8.5H8.5M13.5 8.5H17.5M4.5 11.5H8.5" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" opacity="0.5" />
    </svg>
  );
}

function PaperPatternIcon({ kind }: { kind: NotebookPaperKind }) {
  return (
    <svg className="cnb-opt-svg is-paper" viewBox="0 0 14 14" aria-hidden="true">
      {kind === 'ruled' && (
        <g stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
          <line x1="2" y1="3.5" x2="12" y2="3.5" />
          <line x1="2" y1="7" x2="12" y2="7" />
          <line x1="2" y1="10.5" x2="10" y2="10.5" />
        </g>
      )}
      {kind === 'grid' && (
        <g stroke="currentColor" strokeWidth="1.05" fill="none">
          <rect x="2" y="2" width="10" height="10" rx="1" />
          <line x1="7" y1="2" x2="7" y2="12" />
          <line x1="2" y1="7" x2="12" y2="7" />
        </g>
      )}
      {kind === 'dots' && (
        <g fill="currentColor">
          <circle cx="3.2" cy="3.2" r="0.95" />
          <circle cx="7" cy="3.2" r="0.95" />
          <circle cx="10.8" cy="3.2" r="0.95" />
          <circle cx="3.2" cy="7" r="0.95" />
          <circle cx="7" cy="7" r="0.95" />
          <circle cx="10.8" cy="7" r="0.95" />
          <circle cx="3.2" cy="10.8" r="0.95" />
          <circle cx="7" cy="10.8" r="0.95" />
          <circle cx="10.8" cy="10.8" r="0.95" />
        </g>
      )}
      {kind === 'blank' && (
        <rect x="2.2" y="2.2" width="9.6" height="9.6" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.2" />
      )}
    </svg>
  );
}

export function CreateNotebookDialog({
  mode = 'create',
  initial,
  folders = [],
  lockedFolderId,
  defaultCoverColor = covers[0].color,
  onSubmit,
  onClose,
}: CreateNotebookDialogProps) {
  const formId = useId();
  const titleId = useId();
  const appearancePanelId = useId();
  const patternBaseId = useId().replace(/:/g, '');
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const isEdit = mode === 'edit';

  const [isNarrowScreen, setIsNarrowScreen] = useState<boolean>(() => isNarrowViewport());
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [title, setTitle] = useState(initial?.title ?? (isEdit ? '' : 'Yeni defter'));
  const [cover, setCover] = useState(initial?.cover ?? defaultCoverColor);
  const [paper, setPaper] = useState<NotebookPaperKind>(initial?.paper ?? 'ruled');
  const [paperColor, setPaperColor] = useState(initial?.paperColor ?? PAPER_COLOR_OPTIONS[0].color);
  const [layout, setLayout] = useState<NotebookSpreadKind>(() => initial?.layout ?? (isNarrowViewport() ? 'single' : 'spread'));
  const [folderId, setFolderId] = useState<string | null>(lockedFolderId ?? initial?.folderId ?? null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(NARROW_NOTEBOOK_QUERY);
    const sync = () => setIsNarrowScreen(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const isCoarsePointer =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false;
    if (isNarrowViewport() || isCoarsePointer) return;
    const input = titleInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const todayLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(new Date());
    } catch {
      return 'Bugün';
    }
  }, []);

  const swatches = useMemo(
    () => [
      { name: 'Tema rengi', color: defaultCoverColor },
      ...covers.filter(item => item.color.toLowerCase() !== defaultCoverColor.toLowerCase()),
    ],
    [defaultCoverColor],
  );

  const matchedSwatch = swatches.find(item => item.color.toLowerCase() === cover.toLowerCase());
  const customActive = !matchedSwatch;
  const activeCoverLabel = matchedSwatch ? matchedSwatch.name : 'Özel';

  const activePaperPreset =
    PAPER_COLOR_OPTIONS.find(item => item.color.toLowerCase() === paperColor.toLowerCase()) ??
    PAPER_COLOR_OPTIONS[0];
  const darkPaper = activePaperPreset.isDark ?? isDarkHex(paperColor);
  const displayTitle = title.trim() || 'Yeni defter';
  const paperName = PAPERS.find(p => p.id === paper)?.name ?? 'Çizgili';
  const activeFolderLabel =
    folders.find(item => item.id === folderId)?.name ?? 'Klasörsüz (Genel)';
  const canSubmit = title.trim().length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    onSubmit({ title: title.trim(), cover, paper, paperColor, layout, folderId });
  };

  return (
    <PersonalDialog
      title={isEdit ? 'Defteri düzenle' : 'Yeni defter'}
      size="lg"
      className="create-notebook-dialog"
      bodyClassName="cnb-body-flush"
      onClose={onClose}
      footer={
        <>
          <span className="cnb-footer-hint">
            {isEdit ? 'Enter ile kaydet · Esc ile kapat' : 'Enter ile oluştur · Esc ile kapat'}
          </span>
          <button type="button" className="personal-btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button type="submit" form={formId} className="personal-btn-primary" disabled={!canSubmit}>
            <BookOpen size={15} aria-hidden="true" />
            {isEdit ? 'Kaydet' : 'Defter Oluştur'}
          </button>
        </>
      }
    >
      <form id={formId} className="cnb-layout" onSubmit={submit}>
        <aside
          className="cnb-stage"
          aria-hidden="true"
          style={
            {
              '--cnb-cover': cover,
              '--cnb-paper': paperColor,
              '--cnb-rule': activePaperPreset.rule,
              '--cnb-margin': activePaperPreset.margin,
            } as CSSProperties
          }
        >
          <div className="cnb-stage-canvas">
            {layout === 'single' ? (
              <div className={`cnb-spiral-book${darkPaper ? ' is-dark-paper' : ''}`}>
                <div className="cnb-spiral-board" />
                <div className="cnb-spiral-sheet">
                  <WireOSpiralSvg idPrefix={patternBaseId} darkPaper={darkPaper} />
                  <div className="cnb-spiral-perf" />
                  <div className="cnb-sheet-head">
                    <span className="cnb-sheet-title">{displayTitle}</span>
                    <span className="cnb-sheet-date">{todayLabel}</span>
                  </div>
                  <div className="cnb-sheet-field">
                    {paper === 'ruled' && <span className="cnb-margin-rule" />}
                    <NotebookPaperPattern
                      paper={paper}
                      ruleColor={activePaperPreset.rule}
                      patternId={`${patternBaseId}-single`}
                    />
                  </div>
                  <span className="cnb-sheet-folio">— 1 —</span>
                </div>
              </div>
            ) : (
              <div className={`cnb-spread-book${darkPaper ? ' is-dark-paper' : ''}`}>
                <div className="cnb-spread-cover">
                  <div className="cnb-spread-stack">
                    <div className="cnb-spread-pages">
                      <div className="cnb-spread-page is-left">
                        <div className="cnb-spread-head">
                          <span className="cnb-sheet-title">{displayTitle}</span>
                        </div>
                        <div className="cnb-spread-field">
                          {paper === 'ruled' && <span className="cnb-margin-rule" />}
                          <NotebookPaperPattern
                            paper={paper}
                            ruleColor={activePaperPreset.rule}
                            patternId={`${patternBaseId}-left`}
                          />
                        </div>
                        <span className="cnb-sheet-folio">— 1 —</span>
                      </div>

                      <div className="cnb-spread-page is-right">
                        <div className="cnb-spread-head is-right">
                          <span className="cnb-sheet-date">{todayLabel}</span>
                        </div>
                        <div className="cnb-spread-field">
                          <NotebookPaperPattern
                            paper={paper}
                            ruleColor={activePaperPreset.rule}
                            patternId={`${patternBaseId}-right`}
                          />
                        </div>
                        <span className="cnb-sheet-folio">— 2 —</span>
                      </div>

                      <SmythSewnGutter
                        idPrefix={patternBaseId}
                        threadColor={activePaperPreset.thread}
                        highlightColor={activePaperPreset.threadHi}
                        darkPaper={darkPaper}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="cnb-colophon">
            <span>{layout === 'single' ? 'Tek sayfa' : 'Çift sayfa'}</span>
            <span>{isNarrowScreen && layout === 'spread' ? 'Dar ekranda otomatik tek sayfa gösterilir' : `${paperName} · ${activePaperPreset.name}`}</span>
          </div>
        </aside>

        {/* Mobil (<= 767px) kompakt 64px yatay mini kapak + canlı başlık şeridi */}
        <div
          className="cnb-mobile-strip"
          aria-hidden="true"
          style={
            {
              '--cnb-cover': cover,
              '--cnb-paper': paperColor,
              '--cnb-rule': activePaperPreset.rule,
            } as CSSProperties
          }
        >
          <span className="cnb-mobile-mini-cover">
            <span className="cnb-mobile-mini-spine" />
            <span className="cnb-mobile-mini-page" />
          </span>
          <span className="cnb-mobile-strip-copy">
            <strong>{displayTitle}</strong>
            <small>
              {`${layout === 'single' ? 'Tek sayfa' : 'Çift sayfa'} · ${paperName} · ${activePaperPreset.name}`}
            </small>
          </span>
        </div>

        <div className="cnb-editor-pane">
          <div className="cnb-doc-header">
            <div className="cnb-doc-eyebrow">
              <span>{isEdit ? 'DEFTERİ DÜZENLE' : 'YENİ DEFTER'}</span>
              <time className="cnb-doc-date">{todayLabel}</time>
            </div>
            <label htmlFor={titleId} className="cnb-sr-only">
              Defter adı
            </label>
            <input
              ref={titleInputRef}
              id={titleId}
              className="cnb-title-input"
              value={title}
              onChange={event => setTitle(event.target.value)}
              maxLength={80}
              placeholder="Örn. Biyoloji ders notları"
              required
            />
          </div>

          <div className="cnb-prop-list">
            <div className="cnb-prop-row">
              <span className="cnb-prop-label">Kâğıt</span>
              <div className="cnb-paper-group" role="radiogroup" aria-label="Kâğıt türü">
                {PAPERS.map(item => {
                  const selected = paper === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      className={`cnb-paper-opt${selected ? ' is-selected' : ''}`}
                      onClick={() => setPaper(item.id)}
                      onKeyDown={e =>
                        handleRadioGroupKeyDown(
                          e,
                          PAPERS.map(x => x.id),
                          paper,
                          setPaper,
                        )
                      }
                    >
                      <PaperPatternIcon kind={item.id} />
                      <span>{item.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="cnb-prop-row">
              <div className="cnb-prop-head">
                <span className="cnb-prop-label">Kapak rengi</span>
                <span className="cnb-cover-name is-mobile" aria-live="polite">
                  {activeCoverLabel}
                </span>
              </div>
              <div className="cnb-cover-wrap">
                <div className="cnb-cover-group" role="group" aria-label="Kapak rengi">
                  {swatches.map(item => {
                    const pressed = cover.toLowerCase() === item.color.toLowerCase();
                    return (
                      <button
                        key={item.color}
                        type="button"
                        aria-label={item.name}
                        aria-pressed={pressed}
                        title={item.name}
                        className={`cnb-cover-dot${pressed ? ' is-selected' : ''}`}
                        style={{ backgroundColor: item.color }}
                        onClick={() => setCover(item.color)}
                      />
                    );
                  })}
                  <label
                    className={`cnb-cover-custom${customActive ? ' is-selected' : ''}`}
                    data-active={customActive}
                    title="Özel renk"
                    style={{ '--cnb-custom': customActive ? cover : 'transparent' } as CSSProperties}
                  >
                    <span aria-hidden="true">+</span>
                    <input
                      type="color"
                      aria-label="Özel kapak rengi"
                      value={HEX.test(cover) ? cover : defaultCoverColor}
                      onChange={event => setCover(event.target.value)}
                    />
                  </label>
                </div>
                <span className="cnb-cover-name">{activeCoverLabel}</span>
              </div>
            </div>

            <div className={`cnb-accordion${appearanceOpen ? ' is-open' : ''}`}>
              <button
                type="button"
                className="cnb-accordion-toggle"
                aria-expanded={appearanceOpen}
                aria-controls={appearancePanelId}
                onClick={() => setAppearanceOpen(open => !open)}
              >
                <span className="cnb-accordion-copy">
                  <span className="cnb-accordion-title">Görünüm ayarları</span>
                  <span className="cnb-accordion-summary">
                    {!isEdit ? `${layout === 'single' ? 'Tek sayfa' : 'Çift sayfa'} · ` : ''}
                    {activePaperPreset.name}
                    {folders.length > 0 && lockedFolderId === undefined ? ` · ${activeFolderLabel}` : ''}
                  </span>
                </span>
                <ChevronDown
                  size={16}
                  className={`cnb-accordion-chevron${appearanceOpen ? ' is-open' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {appearanceOpen && (
                <div id={appearancePanelId} className="cnb-accordion-panel">
                  {!isEdit && (
                    <div className="cnb-prop-row">
                      <span className="cnb-prop-label">Sayfa düzeni</span>
                      <div className="cnb-layout-group" role="radiogroup" aria-label="Sayfa düzeni">
                        {LAYOUTS.map(item => {
                          const selected = layout === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              tabIndex={selected ? 0 : -1}
                              className={`cnb-layout-opt${selected ? ' is-selected' : ''}`}
                              onClick={() => setLayout(item.id)}
                              onKeyDown={e =>
                                handleRadioGroupKeyDown(
                                  e,
                                  LAYOUTS.map(x => x.id),
                                  layout,
                                  setLayout,
                                )
                              }
                            >
                              <LayoutOptionIcon kind={item.id} />
                              <span className="cnb-layout-copy">
                                <strong>{item.title}</strong>
                                <small>{item.detail}</small>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      {isNarrowScreen && layout === 'spread' && (
                        <p className="cnb-layout-note" role="note">
                          Dar ekranda otomatik tek sayfa gösterilir. Geniş ekranda çift sayfa olarak açılır.
                        </p>
                      )}
                    </div>
                  )}

                  <div className="cnb-prop-row">
                    <span className="cnb-prop-label">Kâğıt tonu</span>
                    <div className="cnb-tone-group" role="radiogroup" aria-label="Kâğıt tonu">
                      {PAPER_COLOR_OPTIONS.map(item => {
                        const selected = paperColor.toLowerCase() === item.color.toLowerCase();
                        return (
                          <button
                            key={item.color}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            tabIndex={selected ? 0 : -1}
                            className={`cnb-tone-opt${selected ? ' is-selected' : ''}`}
                            onClick={() => setPaperColor(item.color)}
                            onKeyDown={e =>
                              handleRadioGroupKeyDown(
                                e,
                                PAPER_COLOR_OPTIONS.map(x => x.color),
                                activePaperPreset.color,
                                setPaperColor,
                              )
                            }
                          >
                            <span
                              className={`cnb-tone-sheet${item.isDark ? ' is-dark' : ''}`}
                              style={
                                {
                                  '--cnb-swatch-bg': item.color,
                                  '--cnb-swatch-rule': item.rule,
                                } as CSSProperties
                              }
                              aria-hidden="true"
                            />
                            <span className="cnb-tone-name">{item.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {folders.length > 0 && lockedFolderId === undefined && (
                    <div className="cnb-prop-row is-folder">
                      <span className="cnb-prop-label">Klasör</span>
                      <div className="cnb-folder-wrap">
                        <FolderPicker
                          folders={folders}
                          value={folderId}
                          onChange={setFolderId}
                          label="Klasör"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </form>
    </PersonalDialog>
  );
}
