import { useId, useState, type CSSProperties, type FormEvent } from 'react';
import { BookOpen } from 'lucide-react';
import type { Folder, Note } from '../../types/note';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { FolderPicker } from '../../personal/FolderPicker';
import { BookCover } from './BookCover';
import { covers } from './notebookModel';
import './create-notebook-dialog.css';

export type NotebookPaperKind = NonNullable<Note['notebookPaper']>;
/** `single` = tek sayfa (notebookVisiblePageCount 1), `spread` = çift sayfa (notebookVisiblePageCount 2). */
export type NotebookSpreadKind = 'single' | 'spread';

export interface NotebookDialogValues {
  title: string;
  cover: string;
  paper: NotebookPaperKind;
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

const HEX = /^#[0-9a-f]{6}$/i;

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
  const isEdit = mode === 'edit';
  const [title, setTitle] = useState(initial?.title ?? (isEdit ? '' : 'Yeni defter'));
  const [cover, setCover] = useState(initial?.cover ?? defaultCoverColor);
  const [paper, setPaper] = useState<NotebookPaperKind>(initial?.paper ?? 'ruled');
  const [layout, setLayout] = useState<NotebookSpreadKind>(initial?.layout ?? 'spread');
  const [folderId, setFolderId] = useState<string | null>(lockedFolderId ?? initial?.folderId ?? null);

  const swatches = [
    { name: 'Tema rengi', color: defaultCoverColor },
    ...covers.filter(item => item.color.toLowerCase() !== defaultCoverColor.toLowerCase()),
  ];
  const customActive = !swatches.some(item => item.color.toLowerCase() === cover.toLowerCase());
  const canSubmit = title.trim().length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    onSubmit({ title: title.trim(), cover, paper, layout, folderId });
  };

  return (
    <PersonalDialog
      title={isEdit ? 'Defteri düzenle' : 'Yeni defter'}
      subtitle={isEdit ? 'Kapak, kâğıt ve klasör ayarları.' : 'Kapağını seç, kâğıdını belirle.'}
      size="lg"
      className="create-notebook-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="personal-btn-secondary" onClick={onClose}>İptal</button>
          <button type="submit" form={formId} className="personal-btn-primary" disabled={!canSubmit}>
            <BookOpen size={15} aria-hidden="true" />
            {isEdit ? 'Kaydet' : 'Defter Oluştur'}
          </button>
        </>
      }
    >
      <form id={formId} className="cnb-layout" onSubmit={submit}>
        <div className="cnb-preview" aria-hidden="true">
          <div className="cnb-preview-book">
            <BookCover title={title || 'Adsız defter'} color={cover} paper={paper} />
          </div>
          <span className="cnb-preview-caption">
            {PAPERS.find(p => p.id === paper)?.name} · {layout === 'single' ? 'Tek sayfa' : 'Çift sayfa'}
          </span>
        </div>

        <div className="cnb-fields">
          <label className="cnb-field">
            <span className="cnb-label">Defter adı</span>
            <input
              autoFocus
              value={title}
              onChange={event => setTitle(event.target.value)}
              maxLength={80}
              placeholder="Örn. Biyoloji ders notları"
              required
            />
          </label>

          {!isEdit && (
            <fieldset className="cnb-field">
              <legend className="cnb-label">Sayfa yapısı</legend>
              <div className="cnb-choice-row" role="group" aria-label="Sayfa yapısı">
                <button type="button" aria-pressed={layout === 'single'} onClick={() => setLayout('single')}>
                  <span className="cnb-layout-icon is-single" aria-hidden="true"><i /></span>
                  <strong>Tek Sayfa</strong>
                  <small>Dikey, telefon dostu</small>
                </button>
                <button type="button" aria-pressed={layout === 'spread'} onClick={() => setLayout('spread')}>
                  <span className="cnb-layout-icon is-spread" aria-hidden="true"><i /><i /></span>
                  <strong>Çift Sayfa</strong>
                  <small>Açık defter görünümü</small>
                </button>
              </div>
            </fieldset>
          )}

          <fieldset className="cnb-field">
            <legend className="cnb-label">Kapak rengi</legend>
            <div className="cnb-swatches">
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
          </fieldset>

          <fieldset className="cnb-field">
            <legend className="cnb-label">Kâğıt türü</legend>
            <div className="cnb-paper-row" role="group" aria-label="Kâğıt türü">
              {PAPERS.map(item => (
                <button key={item.id} type="button" aria-pressed={paper === item.id} onClick={() => setPaper(item.id)}>
                  <span className={`notebook-paper-option-preview paper-${item.id}`} aria-hidden="true" />
                  <strong>{item.name}</strong>
                </button>
              ))}
            </div>
          </fieldset>

          {folders.length > 0 && lockedFolderId === undefined && (
            <FolderPicker folders={folders} value={folderId} onChange={setFolderId} label="Klasör" />
          )}
        </div>
      </form>
    </PersonalDialog>
  );
}
