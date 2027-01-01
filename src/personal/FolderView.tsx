import { useMemo, useState } from 'react';
import { BookOpen, ChevronRight, FileText, FileUp, FolderOpen, Pencil, PenTool, Plus, Search, Trash2 } from 'lucide-react';
import type { Folder, Note } from '../types/note';
import { getFolderColor, IVORY_DRAG_ITEM_MIME } from './folderColors';
import { ItemActionMenu } from './ItemActionMenu';
import { EmptyState } from './ui/EmptyState';
import { IvoryEmptyIcon } from './icons/IvoryEmptyIcons';

type FolderFilter = 'all' | 'notes' | 'canvas' | 'notebooks' | 'pdfs';

const SHORT_DATE_FMT = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });

function getItemKind(note: Note): Exclude<FolderFilter, 'all'> {
  if (note.kind === 'notebook') return 'notebooks';
  if (note.kind === 'pdf') return 'pdfs';
  if (note.mode === 'canvas') return 'canvas';
  return 'notes';
}

function getKindMeta(kind: Exclude<FolderFilter, 'all'>) {
  switch (kind) {
    case 'notebooks':
      return { label: 'Defter', Icon: BookOpen };
    case 'pdfs':
      return { label: 'PDF', Icon: FileUp };
    case 'canvas':
      return { label: 'Tuval', Icon: PenTool };
    case 'notes':
    default:
      return { label: 'Not', Icon: FileText };
  }
}

export interface FolderViewProps {
  folder: Folder;
  folders: Folder[];
  items: Note[];
  onOpenItem: (id: string) => void;
  onCreateNote: () => void;
  onCreateCanvas: () => void;
  onCreateNotebook: () => void;
  onUploadPdf: () => void;
  onEditFolder: () => void;
  onDeleteFolder: () => void;
  onMoveItem: (id: string, folderId: string | null) => void;
  onManageLinks?: (note: Note) => void;
  onRenameItem: (note: Note) => void;
  onTogglePinItem: (note: Note) => void;
  onOpenItemSettings: (note: Note) => void;
  onTrashItem: (note: Note) => void;
}

export function FolderView({
  folder,
  folders,
  items,
  onOpenItem,
  onCreateNote,
  onCreateCanvas,
  onCreateNotebook,
  onUploadPdf,
  onEditFolder,
  onDeleteFolder,
  onMoveItem,
  onManageLinks,
  onRenameItem,
  onTogglePinItem,
  onOpenItemSettings,
  onTrashItem,
}: FolderViewProps) {
  const [filter, setFilter] = useState<FolderFilter>('all');
  const [query, setQuery] = useState('');

  const color = getFolderColor(folder);

  const counts = useMemo(() => {
    const result = { all: 0, notes: 0, canvas: 0, notebooks: 0, pdfs: 0 };
    for (const item of items) {
      result.all++;
      result[getItemKind(item)]++;
    }
    return result;
  }, [items]);

  const visibleItems = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    return items
      .filter(item => {
        if (filter !== 'all' && getItemKind(item) !== filter) return false;
        if (!q) return true;
        const text = `${item.title || ''} ${item.isLocked ? '' : item.content || ''} ${(item.tags || []).join(' ')}`.toLocaleLowerCase('tr');
        return text.includes(q);
      })
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt);
  }, [items, filter, query]);

  const filterTabs: { id: FolderFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Tümü', count: counts.all },
    { id: 'notes', label: 'Notlar', count: counts.notes },
    { id: 'canvas', label: 'Tuvaller', count: counts.canvas },
    { id: 'notebooks', label: 'Defterler', count: counts.notebooks },
    { id: 'pdfs', label: "PDF'ler", count: counts.pdfs },
  ];

  return (
    <section className="personal-folder-view" aria-label={`${folder.name} klasörü`}>
      <div className="personal-folder-view-inner">
        <header
          className="personal-folder-view-header"
          style={{
            ...(color ? { ['--folder-accent' as string]: color } : {}),
            padding: '18px 20px',
            border: '1px solid var(--border-subtle)',
            borderLeft: '3px solid var(--folder-accent, var(--accent-primary))',
            borderRadius: 'var(--radius-lg)',
            background: 'color-mix(in srgb, var(--folder-accent, var(--accent-primary)) 7%, var(--bg-card))',
          }}
        >
          <nav
            aria-label="Klasör konumu"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              color: 'var(--text-muted)',
              minWidth: 0,
              flexWrap: 'wrap',
            }}
          >
            <span>Başlangıç</span>
            <ChevronRight size={12} aria-hidden="true" />
            <span>Klasörler</span>
            <ChevronRight size={12} aria-hidden="true" />
            <span style={{ color: 'var(--text-secondary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {folder.name}
            </span>
          </nav>

          <div className="personal-folder-view-title-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
              <span
                aria-hidden="true"
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 'var(--radius-md)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  background: 'color-mix(in srgb, var(--folder-accent, var(--accent-primary)) 16%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--folder-accent, var(--accent-primary)) 32%, transparent)',
                  color: 'var(--folder-accent, var(--accent-primary))',
                }}
              >
                <FolderOpen size={20} strokeWidth={1.8} />
              </span>
              <div className="personal-folder-view-title">
                <div className="personal-folder-view-meta">
                  <span className="tabular-nums">KLASÖR · {items.length} ÇALIŞMA</span>
                </div>
                <h1>
                  <span>{folder.name}</span>
                </h1>
              </div>
            </div>
            <div className="personal-folder-view-header-actions">
              <button
                type="button"
                className="personal-folder-action-btn"
                style={{ borderRadius: 'var(--radius-md)' }}
                onClick={onEditFolder}
                aria-label="Klasörü düzenle"
                title="Klasörü düzenle"
              >
                <Pencil size={14} />
                <span>Düzenle</span>
              </button>
              <button
                type="button"
                className="personal-folder-action-btn is-danger"
                style={{ borderRadius: 'var(--radius-md)' }}
                onClick={onDeleteFolder}
                aria-label="Klasörü sil"
                title="Klasörü sil"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>

          <div
            className="personal-folder-create-strip"
            role="group"
            aria-label="Bu klasörde yeni çalışma oluştur"
            style={{
              gap: '8px',
              border: 'none',
              background: 'transparent',
              overflow: 'visible',
            }}
          >
            <button
              type="button"
              onClick={onCreateNote}
              style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', background: 'var(--bg-card)' }}
            >
              <FileText size={15} />
              <span>Yeni not</span>
              <Plus size={13} />
            </button>
            <button
              type="button"
              onClick={onCreateCanvas}
              style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', background: 'var(--bg-card)' }}
            >
              <PenTool size={15} />
              <span>Yeni tuval</span>
              <Plus size={13} />
            </button>
            <button
              type="button"
              onClick={onCreateNotebook}
              style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', background: 'var(--bg-card)' }}
            >
              <BookOpen size={15} />
              <span>Yeni defter</span>
              <Plus size={13} />
            </button>
            <button
              type="button"
              onClick={onUploadPdf}
              style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)', background: 'var(--bg-card)' }}
            >
              <FileUp size={15} />
              <span>PDF yükle</span>
              <Plus size={13} />
            </button>
          </div>
        </header>

        <div className="personal-folder-toolbar">
          <div className="personal-folder-tabs" role="tablist" aria-label="Çalışma türü filtresi">
            {filterTabs.map(tab => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                className={filter === tab.id ? 'is-active' : ''}
                onClick={() => setFilter(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && <small>{tab.count}</small>}
              </button>
            ))}
          </div>
          <label className="personal-folder-search">
            <Search size={14} />
            <input
              aria-label="Klasörde ara"
              placeholder="Bu klasörde ara"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
        </div>

        {visibleItems.length > 0 ? (
          <div className="personal-folder-grid">
            {visibleItems.map(item => {
              const kind = getItemKind(item);
              const { label, Icon } = getKindMeta(kind);
              const title = item.title || (kind === 'canvas' ? 'Başlıksız tuval' : 'Başlıksız not');
              const preview = item.isLocked
                ? 'Kilitli içerik'
                : kind === 'pdfs'
                  ? `Sayfa ${item.pdfLastPage || 1} / ${item.localPdfs?.[0]?.pageCount || 1}`
                  : kind === 'notebooks'
                    ? `${item.notebookPageCount || 2} sayfa`
                    : kind === 'canvas'
                      ? `${item.canvasElements?.length || 0} öğe`
                      : item.content.replace(/[#*`[\]]/g, '').trim().slice(0, 110) || 'Boş not';
              const canPin = kind === 'notes' || kind === 'canvas';
              return (
                <article
                  key={item.id}
                  className="personal-folder-card"
                  draggable
                  onDragStart={e => {
                    e.dataTransfer.setData(IVORY_DRAG_ITEM_MIME, item.id);
                    e.dataTransfer.setData('text/plain', item.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                >
                  <button
                    type="button"
                    className="personal-folder-card-main"
                    onClick={() => onOpenItem(item.id)}
                    aria-label={`${title} aç`}
                  >
                    <div className="personal-folder-card-top">
                      <span className="personal-folder-card-type">
                        <Icon size={13} />
                        <span>{label}</span>
                      </span>
                      <time>{SHORT_DATE_FMT.format(item.updatedAt)}</time>
                    </div>
                    <strong>
                      {item.isPinned && <span className="personal-folder-pin" title="Sabitlendi">⌑ </span>}
                      {title}
                    </strong>
                    <p>{preview}</p>
                  </button>
                  <div className="personal-folder-card-actions">
                    <ItemActionMenu
                      itemTitle={title}
                      folders={folders}
                      currentFolderId={item.folderId || null}
                      isPinned={canPin ? item.isPinned : undefined}
                      onMoveToFolder={nextFolderId => onMoveItem(item.id, nextFolderId)}
                      onManageLinks={onManageLinks ? () => onManageLinks(item) : undefined}
                      onRename={() => onRenameItem(item)}
                      onTogglePin={canPin ? () => onTogglePinItem(item) : undefined}
                      onOpenSettings={kind === 'pdfs' ? undefined : () => onOpenItemSettings(item)}
                      settingsLabel={kind === 'notebooks' ? 'Kapak ve düzen' : 'Özellikler'}
                      onDelete={() => onTrashItem(item)}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<IvoryEmptyIcon kind="folder" size={56} />}
            title={items.length === 0 ? 'Bu klasör henüz boş' : 'Eşleşen çalışma yok'}
            description={
              items.length === 0
                ? 'Yukarıdan yeni bir not, tuval, defter veya PDF ekle ya da mevcut çalışmalarını sürükleyip bu klasöre bırak.'
                : 'Aramayı temizle veya farklı bir tür filtresi seç.'
            }
            action={
              items.length === 0 ? (
                <button type="button" className="personal-btn-primary" onClick={onCreateNote}>
                  <Plus size={16} />
                  <span>Yeni not oluştur</span>
                </button>
              ) : undefined
            }
          />
        )}
      </div>
    </section>
  );
}
