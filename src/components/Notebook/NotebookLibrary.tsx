import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowRight, BookOpen, FolderOpen, Plus, X } from 'lucide-react';
import { ensureFont } from '../../utils/fonts';
import { useDialog } from '../../utils/useDialog';
import type { Folder, Note } from '../../types/note';
import { getFolderColor, IVORY_DRAG_ITEM_MIME } from '../../personal/folderColors';
import { FolderPicker } from '../../personal/FolderPicker';
import { ItemActionMenu } from '../../personal/ItemActionMenu';
import { BookCover } from './BookCover';
import { covers } from './notebookModel';

interface Props {
  notebooks: Note[];
  sourceNotes: Note[];
  folders?: Folder[];
  defaultFolderId?: string | null;
  defaultCoverColor?: string;
  onCreate: (title: string, cover: string, paper: NonNullable<Note['notebookPaper']>, folderId?: string | null) => void;
  onOpen: (id: string) => void;
  onUpdate: (id: string, changes: Partial<Note>) => void;
  onManageLinks?: (note: Note) => void;
  onDelete: (id: string) => void;
}

type Dialog = { kind: 'create' } | { kind: 'edit' | 'delete'; book: Note };

const papers = [
  { id: 'ruled', name: 'Çizgili' },
  { id: 'grid', name: 'Kareli' },
  { id: 'dots', name: 'Noktalı' },
  { id: 'blank', name: 'Boş' },
] as const;

export function NotebookLibrary({
  notebooks,
  sourceNotes,
  folders = [],
  defaultFolderId = null,
  defaultCoverColor = covers[0].color,
  onCreate,
  onOpen,
  onUpdate,
  onManageLinks,
  onDelete,
}: Props) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [title, setTitle] = useState('Yeni defter');
  const [cover, setCover] = useState(covers[0].color);
  const [paper, setPaper] = useState<NonNullable<Note['notebookPaper']>>('ruled');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(defaultFolderId);
  const ref = useRef<HTMLFormElement>(null);
  useDialog(!!dialog, ref, () => setDialog(null));

  useEffect(() => {
    ensureFont('serif');
  }, []);

  const books = useMemo(
    () => notebooks.filter(b => !b.isTrashed && !b.isLocked).sort((a, b) => b.updatedAt - a.updatedAt),
    [notebooks],
  );
  const sources = useMemo(
    () => new Map(sourceNotes.filter(n => !n.isLocked && !n.isTrashed).map(n => [n.id, n.title])),
    [sourceNotes],
  );
  const folderMap = useMemo(() => new Map(folders.map(f => [f.id, f])), [folders]);

  const create = () => {
    setTitle('Yeni defter');
    setCover(defaultCoverColor);
    setPaper('ruled');
    setSelectedFolderId(defaultFolderId);
    setDialog({ kind: 'create' });
  };

  const edit = (book: Note) => {
    setTitle(book.title);
    setCover(book.notebookCoverColor || defaultCoverColor);
    setPaper(book.notebookPaper || 'ruled');
    setSelectedFolderId(book.folderId || null);
    setDialog({ kind: 'edit', book });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!dialog) return;
    if (dialog.kind === 'delete') {
      onDelete(dialog.book.id);
    } else {
      if (!title.trim()) return;
      if (dialog.kind === 'create') {
        onCreate(title.trim(), cover, paper, selectedFolderId);
      } else {
        onUpdate(dialog.book.id, { title: title.trim(), notebookCoverColor: cover, notebookPaper: paper, folderId: selectedFolderId });
      }
    }
    setDialog(null);
  };

  return (
    <section className="notebook-library flex-1 min-h-0 overflow-y-auto" aria-label="Defterler">
      <header className="notebook-library-header">
        <div>
          <span className="notebook-eyebrow">Kişisel kitaplığın</span>
          <h1>
            Defterler
            <span className="personal-heading-count">{books.length} defter</span>
          </h1>
          <p>Her kapakta bir fikir. Her sayfada yeni bir başlangıç.</p>
        </div>
        <button className="notebook-create-button" onClick={create}>
          <Plus />
          Yeni defter
        </button>
      </header>

      {books.length > 0 ? (
        <>
          <div className="notebook-library-caption">
            <span>Son çalışılan önce</span>
          </div>
          <div className="notebook-grid">
            {books.map(book => {
              const assignedFolder = book.folderId ? folderMap.get(book.folderId) : undefined;
              const folderColor = getFolderColor(assignedFolder);
              return (
              <article
                key={book.id}
                className="notebook-card"
                draggable
                onDragStart={event => {
                  event.dataTransfer.setData(IVORY_DRAG_ITEM_MIME, book.id);
                  event.dataTransfer.setData('text/plain', book.id);
                  event.dataTransfer.effectAllowed = 'move';
                }}
              >
                <button
                  className="notebook-cover"
                  onClick={() => onOpen(book.id)}
                  aria-label={`${book.title} defterini aç`}
                >
                  <BookCover
                    title={book.title}
                    color={book.notebookCoverColor || covers[0].color}
                    paper={book.notebookPaper}
                  />
                </button>
                <div className="notebook-card-meta">
                  <div>
                    <strong title={book.title}>{book.title}</strong>
                    <span>
                      {sources.get(book.sourceNoteId || '')
                        ? `Not: ${sources.get(book.sourceNoteId!)}`
                        : `${book.notebookPageCount || 2} sayfa`}
                    </span>
                    {assignedFolder && (
                      <span className="personal-item-folder-chip" style={folderColor ? { ['--folder-accent' as string]: folderColor } : undefined}>
                        <FolderOpen size={11} style={folderColor ? { color: folderColor } : undefined} />
                        <span>{assignedFolder.name}</span>
                      </span>
                    )}
                  </div>
                  <div className="notebook-card-actions">
                    <ItemActionMenu
                      itemTitle={book.title}
                      folders={folders}
                      currentFolderId={book.folderId || null}
                      onMoveToFolder={nextFolderId => onUpdate(book.id, { folderId: nextFolderId })}
                      onManageLinks={onManageLinks ? () => onManageLinks(book) : undefined}
                      onRename={() => edit(book)}
                      onOpenSettings={() => edit(book)}
                      settingsLabel="Kapak ve düzen"
                      onDelete={() => setDialog({ kind: 'delete', book })}
                    />
                  </div>
                </div>
                <button className="notebook-read-link" onClick={() => onOpen(book.id)}>
                  Defteri aç
                  <ArrowRight size={15} />
                </button>
              </article>
              );
            })}
          </div>
        </>
      ) : (
        <div className="notebook-empty">
          <div className="notebook-empty-book">
            <BookCover title="İlk fikir" color={defaultCoverColor} />
          </div>
          <h2>İlk defterini oluştur</h2>
          <p>Çizgili, kareli, noktalı ya da boş sayfalar. Fikirlerin için kendine ait bir yer.</p>
          <button className="notebook-create-button" onClick={create}>
            <Plus />
            Defter oluştur
          </button>
        </div>
      )}

      {dialog && (
        <div
          className="notebook-modal-backdrop"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setDialog(null);
          }}
        >
          <form
            ref={ref}
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            className="notebook-create-modal"
            onSubmit={submit}
            aria-label={
              dialog.kind === 'create'
                ? 'Yeni defter oluştur'
                : dialog.kind === 'edit'
                  ? 'Defteri düzenle'
                  : 'Defteri Çöp kutusuna taşı'
            }
          >
            <header>
              <div>
                <span className="notebook-eyebrow">Defter</span>
                <h2>
                  {dialog.kind === 'create'
                    ? 'Yeni defter'
                    : dialog.kind === 'edit'
                      ? 'Defteri düzenle'
                      : 'Defteri kaldır'}
                </h2>
              </div>
              <button type="button" onClick={() => setDialog(null)} aria-label="Pencereyi kapat">
                <X />
              </button>
            </header>

            {dialog.kind === 'delete' ? (
              <p>
                “{dialog.book.title}” ve bütün sayfaları çöp kutusuna taşınacak. Daha sonra geri yükleyebilirsin.
              </p>
            ) : (
              <>
                <div className="notebook-live-preview">
                  <BookCover title={title} color={cover} paper={paper} />
                  <span className={`notebook-paper-sample paper-${paper}`} aria-hidden="true" />
                </div>

                <label className="notebook-form-label">
                  <span>Defter adı</span>
                  <input
                    autoFocus
                    value={title}
                    onChange={event => setTitle(event.target.value)}
                    maxLength={80}
                    placeholder="Örn. Biyoloji ders notları"
                    required
                  />
                </label>

                <fieldset>
                  <legend>Kapak rengi</legend>
                  <div className="notebook-cover-swatches">
                    {[
                      { name: 'Tema rengi', color: defaultCoverColor },
                      ...covers.filter(item => item.color !== defaultCoverColor),
                    ].map(item => (
                      <button
                        key={item.color}
                        type="button"
                        aria-label={item.name}
                        aria-pressed={cover === item.color}
                        title={item.name}
                        style={{ backgroundColor: item.color }}
                        onClick={() => setCover(item.color)}
                      />
                    ))}
                    <label
                      className="notebook-custom-color-swatch"
                      data-active={!covers.some(item => item.color === cover) && cover !== defaultCoverColor}
                      title="Özel renk seç"
                      style={{ '--custom-color': cover } as CSSProperties}
                    >
                      <span aria-hidden="true">+</span>
                      <input
                        type="color"
                        aria-label="Özel kapak rengi"
                        value={/^#[0-9a-f]{6}$/i.test(cover) ? cover : defaultCoverColor}
                        onChange={event => setCover(event.target.value)}
                      />
                    </label>
                  </div>
                </fieldset>

                <fieldset>
                  <legend>Sayfa düzeni</legend>
                  <div className="notebook-paper-options">
                    {papers.map(item => (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={paper === item.id}
                        onClick={() => setPaper(item.id)}
                      >
                        <span className={`notebook-paper-option-preview paper-${item.id}`} aria-hidden="true" />
                        <strong>{item.name}</strong>
                      </button>
                    ))}
                  </div>
                </fieldset>

                {folders.length > 0 && (
                  <FolderPicker
                    folders={folders}
                    value={selectedFolderId}
                    onChange={setSelectedFolderId}
                    label="Klasör"
                  />
                )}
              </>
            )}

            <footer>
              <button type="button" onClick={() => setDialog(null)}>
                Vazgeç
              </button>
              <button
                className={dialog.kind === 'delete' ? 'notebook-danger-button' : 'notebook-create-button'}
                type="submit"
                disabled={dialog.kind !== 'delete' && !title.trim()}
              >
                {dialog.kind === 'create' ? (
                  <>
                    <BookOpen />
                    Defteri oluştur
                  </>
                ) : dialog.kind === 'edit' ? (
                  'Değişiklikleri kaydet'
                ) : (
                  'Çöp kutusuna taşı'
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
    </section>
  );
}
