import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { BookOpen, Grid3x3, Minus, MoreHorizontal, Square } from 'lucide-react';
import type { Folder, Note } from '../../types/note';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { FolderPicker } from '../../personal/FolderPicker';
import { FormField, SegmentedControl } from '../../personal/ui/Primitives';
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

const PAPERS: ReadonlyArray<{ id: NotebookPaperKind; name: string }> = [
  { id: 'ruled', name: 'Çizgili' },
  { id: 'grid', name: 'Kareli' },
  { id: 'dots', name: 'Noktalı' },
  { id: 'blank', name: 'Boş' },
];

const PAPER_COLOR_OPTIONS: ReadonlyArray<{ color: string; name: string; rule: string; isDark?: boolean }> = [
  { color: '#FFFEFA', name: 'Fildişi', rule: '#D4CFC3' },
  { color: '#F4EFE4', name: 'Krem', rule: '#D2C5AE' },
  { color: '#FFFFFF', name: 'Beyaz', rule: '#D6D9E0' },
  { color: '#1E2022', name: 'Koyu', rule: '#3A3F47', isDark: true },
  { color: '#141A16', name: 'Matrix', rule: '#283A2F', isDark: true },
];

const HEX = /^#[0-9a-f]{6}$/i;

function isDarkHex(hex: string): boolean {
  if (!HEX.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 120;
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
          <pattern id={patternId} width="24" height="11" patternUnits="userSpaceOnUse">
            <line x1="0" y1="10.5" x2="24" y2="10.5" stroke={ruleColor} strokeWidth="0.7" />
          </pattern>
        )}
        {paper === 'grid' && (
          <pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke={ruleColor} strokeWidth="0.55" />
          </pattern>
        )}
        {paper === 'dots' && (
          <pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse">
            <circle cx="5" cy="5" r="0.8" fill={ruleColor} />
          </pattern>
        )}
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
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
  const patternBaseId = useId().replace(/:/g, '');
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const isEdit = mode === 'edit';

  const [title, setTitle] = useState(initial?.title ?? (isEdit ? '' : 'Yeni defter'));
  const [cover, setCover] = useState(initial?.cover ?? defaultCoverColor);
  const [paper, setPaper] = useState<NotebookPaperKind>(initial?.paper ?? 'ruled');
  const [paperColor, setPaperColor] = useState(initial?.paperColor ?? PAPER_COLOR_OPTIONS[0].color);
  const [layout, setLayout] = useState<NotebookSpreadKind>(initial?.layout ?? 'spread');
  const [folderId, setFolderId] = useState<string | null>(lockedFolderId ?? initial?.folderId ?? null);

  useEffect(() => {
    const input = titleInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const swatches = useMemo(() => [
    { name: 'Tema rengi', color: defaultCoverColor },
    ...covers.filter(item => item.color.toLowerCase() !== defaultCoverColor.toLowerCase()),
  ], [defaultCoverColor]);

  const customActive = !swatches.some(item => item.color.toLowerCase() === cover.toLowerCase());
  const activePaperPreset = PAPER_COLOR_OPTIONS.find(
    item => item.color.toLowerCase() === paperColor.toLowerCase(),
  ) ?? PAPER_COLOR_OPTIONS[0];
  const darkPaper = activePaperPreset.isDark ?? isDarkHex(paperColor);
  const displayTitle = title.trim() || 'Yeni defter';
  const paperName = PAPERS.find(p => p.id === paper)?.name ?? 'Çizgili';
  const canSubmit = title.trim().length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    onSubmit({ title: title.trim(), cover, paper, paperColor, layout, folderId });
  };

  return (
    <PersonalDialog
      title={isEdit ? 'Defteri düzenle' : 'Yeni defter'}
      subtitle={isEdit ? 'Kapak, kâğıt ve klasör ayarları.' : 'Sayfa yapısını, kâğıdını ve kapağını belirle.'}
      size="lg"
      className="create-notebook-dialog"
      onClose={onClose}
      footer={
        <>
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
        <div
          className="cnb-preview"
          aria-hidden="true"
          style={{
            '--cnb-cover': cover,
            '--cnb-paper': paperColor,
            '--cnb-rule': activePaperPreset.rule,
          } as CSSProperties}
        >
          <div className="cnb-preview-stage">
            {layout === 'single' ? (
              <div className={`cnb-spiral-preview${darkPaper ? ' is-dark-paper' : ''}`}>
                <div className="cnb-spiral-back" />
                <div className="cnb-spiral-sheet">
                  <div className="cnb-spiral-holes">
                    {Array.from({ length: 11 }, (_, idx) => (
                      <span key={idx} className="cnb-spiral-hole" />
                    ))}
                  </div>
                  <div className="cnb-spiral-rings">
                    {Array.from({ length: 11 }, (_, idx) => (
                      <span key={idx} className="cnb-spiral-ring" />
                    ))}
                  </div>
                  <div className="cnb-spiral-header">
                    <span className="cnb-preview-title">{displayTitle}</span>
                    <span className="cnb-preview-date">29 Ara</span>
                  </div>
                  <div className="cnb-spiral-content">
                    <NotebookPaperPattern
                      paper={paper}
                      ruleColor={activePaperPreset.rule}
                      patternId={`${patternBaseId}-single`}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className={`cnb-book-preview${darkPaper ? ' is-dark-paper' : ''}`}>
                <div className="cnb-book-board">
                  <div className="cnb-book-pages">
                    <div className="cnb-book-page is-left">
                      <div className="cnb-book-page-head">
                        <span className="cnb-preview-title">{displayTitle}</span>
                      </div>
                      <div className="cnb-book-page-body">
                        <NotebookPaperPattern
                          paper={paper}
                          ruleColor={activePaperPreset.rule}
                          patternId={`${patternBaseId}-left`}
                        />
                      </div>
                      <span className="cnb-book-page-num">1</span>
                    </div>
                    <div className="cnb-book-gutter" />
                    <div className="cnb-book-page is-right">
                      <div className="cnb-book-page-head is-right">
                        <span className="cnb-preview-date">29 Ara</span>
                      </div>
                      <div className="cnb-book-page-body">
                        <NotebookPaperPattern
                          paper={paper}
                          ruleColor={activePaperPreset.rule}
                          patternId={`${patternBaseId}-right`}
                        />
                      </div>
                      <span className="cnb-book-page-num">2</span>
                    </div>
                  </div>
                  <span className="cnb-book-ribbon" />
                </div>
              </div>
            )}
          </div>

          <div className="cnb-preview-meta">
            <span className="cnb-preview-caption">
              {layout === 'single' ? 'Tek sayfa · Spiral' : 'Çift sayfa · Ciltli'}
            </span>
            <span className="cnb-preview-subcaption">
              {paperName} · {activePaperPreset.name}
            </span>
          </div>
        </div>

        <div className="cnb-fields">
          <FormField label="Defter adı" htmlFor={titleId} required>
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
          </FormField>

          {!isEdit && (
            <FormField label="Sayfa yapısı">
              <div className="cnb-choice-row" role="radiogroup" aria-label="Sayfa yapısı">
                <button
                  type="button"
                  role="radio"
                  aria-checked={layout === 'single'}
                  onClick={() => setLayout('single')}
                >
                  <span className="cnb-layout-icon is-single" aria-hidden="true">
                    <span className="cnb-mini-coil" />
                    <i />
                  </span>
                  <span className="cnb-choice-copy">
                    <strong>Tek Sayfa</strong>
                    <small>Üstten spiral, dikey akış</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={layout === 'spread'}
                  onClick={() => setLayout('spread')}
                >
                  <span className="cnb-layout-icon is-spread" aria-hidden="true">
                    <i />
                    <i />
                  </span>
                  <span className="cnb-choice-copy">
                    <strong>Çift Sayfa</strong>
                    <small>Açık ciltli kitap görünümü</small>
                  </span>
                </button>
              </div>
            </FormField>
          )}

          <FormField label="Kâğıt türü">
            <SegmentedControl<NotebookPaperKind>
              value={paper}
              onChange={setPaper}
              ariaLabel="Kâğıt türü"
              size="md"
              options={[
                { value: 'ruled', label: 'Çizgili', icon: <Minus size={14} /> },
                { value: 'grid', label: 'Kareli', icon: <Grid3x3 size={14} /> },
                { value: 'dots', label: 'Noktalı', icon: <MoreHorizontal size={14} /> },
                { value: 'blank', label: 'Boş', icon: <Square size={13} /> },
              ]}
            />
          </FormField>

          <FormField label="Kâğıt rengi">
            <div className="cnb-paper-colors" role="radiogroup" aria-label="Kâğıt rengi">
              {PAPER_COLOR_OPTIONS.map(item => {
                const selected = paperColor.toLowerCase() === item.color.toLowerCase();
                return (
                  <button
                    key={item.color}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`cnb-paper-color-chip${selected ? ' is-selected' : ''}`}
                    onClick={() => setPaperColor(item.color)}
                  >
                    <span
                      className="cnb-paper-color-dot"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span>{item.name}</span>
                  </button>
                );
              })}
            </div>
          </FormField>

          <FormField label="Kapak rengi">
            <div className="cnb-swatches" role="group" aria-label="Kapak rengi">
              {swatches.map(item => (
                <button
                  key={item.color}
                  type="button"
                  aria-label={item.name}
                  aria-pressed={cover.toLowerCase() === item.color.toLowerCase()}
                  title={item.name}
                  style={{ backgroundColor: item.color }}
                  onClick={() => setCover(item.color)}
                />
              ))}
              <label
                className="cnb-swatch-custom"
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
          </FormField>

          {folders.length > 0 && lockedFolderId === undefined && (
            <FolderPicker folders={folders} value={folderId} onChange={setFolderId} label="Klasör" />
          )}
        </div>
      </form>
    </PersonalDialog>
  );
}
