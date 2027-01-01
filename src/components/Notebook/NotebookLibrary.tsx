import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, FolderOpen, Plus } from 'lucide-react';
import { ensureFont } from '../../utils/fonts';
import type { Folder, Note } from '../../types/note';
import { getFolderColor, IVORY_DRAG_ITEM_MIME } from '../../personal/folderColors';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { ItemActionMenu } from '../../personal/ItemActionMenu';
import { BookCover } from './BookCover';
import { CreateNotebookDialog, type NotebookSpreadKind } from './CreateNotebookDialog';
import { covers } from './notebookModel';
import { EmptyState } from '../../personal/ui/EmptyState';
import { IvoryEmptyIcon } from '../../personal/icons/IvoryEmptyIcons';

interface Props {
  notebooks: Note[];
  sourceNotes: Note[];
  folders?: Folder[];
  defaultFolderId?: string | null;
  defaultCoverColor?: string;
  onCreate: (
    title: string,
    cover: string,
    paper: NonNullable<Note['notebookPaper']>,
    folderId?: string | null,
    layout?: NotebookSpreadKind,
    paperColor?: string,
  ) => void;
  onOpen: (id: string) => void;
  onUpdate: (id: string, changes: Partial<Note>) => void;
  onManageLinks?: (note: Note) => void;
  onDelete: (id: string) => void;
}

type Dialog = { kind: 'create' } | { kind: 'edit' | 'delete'; book: Note };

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

  const openCreate = () => setDialog({ kind: 'create' });
  const openEdit = (book: Note) => setDialog({ kind: 'edit', book });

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
        <button className="notebook-create-button" onClick={openCreate}>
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
                        <span
                          className="personal-item-folder-chip"
                          style={folderColor ? { ['--folder-accent' as string]: folderColor } : undefined}
                        >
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
                        onRename={() => openEdit(book)}
                        onOpenSettings={() => openEdit(book)}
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
        <EmptyState
          className="notebook-empty-state"
          icon={<IvoryEmptyIcon kind="notebooks" size={56} />}
          title="İlk defterini oluştur"
          description="Çizgili, kareli, noktalı ya da boş sayfalar. Fikirlerin için kendine ait bir yer."
          action={
            <button type="button" className="personal-btn-primary notebook-create-button" onClick={openCreate}>
              <Plus size={16} aria-hidden="true" />
              Defter oluştur
            </button>
          }
        />
      )}

      {dialog?.kind === 'create' && (
        <CreateNotebookDialog
          mode="create"
          folders={folders}
          defaultCoverColor={defaultCoverColor}
          initial={{ folderId: defaultFolderId }}
          onClose={() => setDialog(null)}
          onSubmit={({ title, cover, paper, paperColor, layout, folderId }) => {
            onCreate(title, cover, paper, folderId, layout, paperColor);
            setDialog(null);
          }}
        />
      )}

      {dialog?.kind === 'edit' && (
        <CreateNotebookDialog
          mode="edit"
          folders={folders}
          defaultCoverColor={defaultCoverColor}
          initial={{
            title: dialog.book.title,
            cover: dialog.book.notebookCoverColor || defaultCoverColor,
            paper: dialog.book.notebookPaper || 'ruled',
            paperColor: dialog.book.notebookPaperColor,
            layout: dialog.book.notebookVisiblePageCount === 1 || dialog.book.notebookPageLayout === 'single' ? 'single' : 'spread',
            folderId: dialog.book.folderId || null,
          }}
          onClose={() => setDialog(null)}
          onSubmit={({ title, cover, paper, paperColor, folderId }) => {
            onUpdate(dialog.book.id, {
              title,
              notebookCoverColor: cover,
              notebookPaper: paper,
              ...(paperColor ? { notebookPaperColor: paperColor } : {}),
              folderId,
            });
            setDialog(null);
          }}
        />
      )}

      {dialog?.kind === 'delete' && (
        <PersonalDialog
          title="Defteri kaldır"
          subtitle={dialog.book.title}
          size="sm"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="personal-btn-secondary" onClick={() => setDialog(null)}>
                İptal
              </button>
              <button
                type="button"
                className="personal-btn-danger"
                onClick={() => {
                  onDelete(dialog.book.id);
                  setDialog(null);
                }}
              >
                Çöp kutusuna taşı
              </button>
            </>
          }
        >
          <p className="personal-dialog-copy">
            “{dialog.book.title}” ve bütün sayfaları çöp kutusuna taşınacak. Daha sonra geri yükleyebilirsin.
          </p>
        </PersonalDialog>
      )}
    </section>
  );
}
