import { useMemo, useState } from 'react';
import { BookOpen, Check, FileText, FileUp, Link2, PenTool, Plus, Search, Unlink } from 'lucide-react';
import type { Note } from '../types/note';
import { PersonalDialog } from './PersonalDialogs';
import { PersonalSelect } from '../components/PersonalSelect';
import {
  areItemsManuallyLinked,
  getEntityDisplayTitle,
  getEntityKind,
  getEntityLabel,
  getEntitySnippet,
  type EntityKind,
} from './entityMeta';

type KindFilter = 'all' | EntityKind;

function KindIcon({ kind, size = 14 }: { kind: EntityKind; size?: number }) {
  if (kind === 'notebook') return <BookOpen size={size} aria-hidden="true" />;
  if (kind === 'pdf') return <FileUp size={size} aria-hidden="true" />;
  if (kind === 'canvas') return <PenTool size={size} aria-hidden="true" />;
  return <FileText size={size} aria-hidden="true" />;
}

export interface LinksDialogProps {
  source: Note;
  items: Note[];
  onToggleLink: (sourceId: string, targetId: string) => void;
  onOpenItem?: (id: string) => void;
  onClose: () => void;
}

export function LinksDialog({ source, items, onToggleLink, onOpenItem, onClose }: LinksDialogProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<KindFilter>('all');

  const sourceTitle = getEntityDisplayTitle(source);
  const sourceKindLabel = getEntityLabel(getEntityKind(source));

  const candidates = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    return items
      .filter(item => item.id !== source.id && !item.isTrashed && item.kind !== 'notebook-page')
      .filter(item => {
        if (filter !== 'all' && getEntityKind(item) !== filter) return false;
        if (!q) return true;
        return `${getEntityDisplayTitle(item)} ${getEntityLabel(getEntityKind(item))}`.toLocaleLowerCase('tr').includes(q);
      })
      .sort((a, b) => {
        const aLinked = areItemsManuallyLinked(source, a) ? 1 : 0;
        const bLinked = areItemsManuallyLinked(source, b) ? 1 : 0;
        if (aLinked !== bLinked) return bLinked - aLinked;
        return b.updatedAt - a.updatedAt;
      });
  }, [items, source, query, filter]);

  const linkedCount = useMemo(
    () => items.filter(item => item.id !== source.id && !item.isTrashed && item.kind !== 'notebook-page' && areItemsManuallyLinked(source, item)).length,
    [items, source],
  );

  const filters: { id: KindFilter; label: string }[] = [
    { id: 'all', label: 'Tümü' },
    { id: 'note', label: 'Not' },
    { id: 'canvas', label: 'Tuval' },
    { id: 'notebook', label: 'Defter' },
    { id: 'pdf', label: 'PDF' },
  ];

  return (
    <PersonalDialog
      title="Bağlantılar"
      subtitle={`${sourceKindLabel}: ${sourceTitle} · ${linkedCount} manuel bağlantı`}
      icon={<Link2 size={17} />}
      size="md"
      onClose={onClose}
    >
      <div className="personal-links-dialog">
        <label className="personal-links-search">
          <Search size={14} aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Not, tuval, defter veya PDF ara…"
            aria-label="Bağlanacak çalışma ara"
          />
        </label>

        <div className="personal-links-filters" role="tablist" aria-label="Çalışma türü filtresi">
          {filters.map(f => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={filter === f.id ? 'is-active' : ''}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="personal-links-list" role="list">
          {candidates.map(item => {
            const kind = getEntityKind(item);
            const linked = areItemsManuallyLinked(source, item);
            const title = getEntityDisplayTitle(item);
            return (
              <div key={item.id} className={`personal-links-row${linked ? ' is-linked' : ''}`} role="listitem">
                <button
                  type="button"
                  className="personal-links-row-info"
                  onClick={() => {
                    if (onOpenItem) {
                      onClose();
                      onOpenItem(item.id);
                    } else {
                      onToggleLink(source.id, item.id);
                    }
                  }}
                >
                  <span className="personal-links-kind-badge">
                    <KindIcon kind={kind} size={12} />
                    <span>{getEntityLabel(kind)}</span>
                  </span>
                  <strong>{title}</strong>
                  <small>{getEntitySnippet(item)}</small>
                </button>
                <button
                  type="button"
                  className={`personal-links-toggle${linked ? ' is-linked' : ''}`}
                  aria-pressed={linked}
                  aria-label={linked ? `${title} bağlantısını kaldır` : `${title} ile bağla`}
                  onClick={() => onToggleLink(source.id, item.id)}
                >
                  {linked ? (
                    <>
                      <Unlink size={13} aria-hidden="true" />
                      <span>Bağlı</span>
                    </>
                  ) : (
                    <>
                      <Plus size={13} aria-hidden="true" />
                      <span>Bağla</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
          {candidates.length === 0 && (
            <div className="personal-links-empty">
              Eşleşen başka bir çalışma bulunamadı.
            </div>
          )}
        </div>
      </div>
    </PersonalDialog>
  );
}

export interface CreateLinkPairDialogProps {
  items: Note[];
  initialSourceId?: string | null;
  onLinkPair: (sourceId: string, targetId: string) => void;
  onClose: () => void;
}

export function CreateLinkPairDialog({ items, initialSourceId = null, onLinkPair, onClose }: CreateLinkPairDialogProps) {
  const validItems = useMemo(
    () => items.filter(i => !i.isTrashed && i.kind !== 'notebook-page').sort((a, b) => b.updatedAt - a.updatedAt),
    [items],
  );
  const [sourceId, setSourceId] = useState<string>(initialSourceId || validItems[0]?.id || '');
  const [targetId, setTargetId] = useState<string>(() => validItems.find(i => i.id !== (initialSourceId || validItems[0]?.id))?.id || '');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    if (!q) return validItems;
    return validItems.filter(i => `${getEntityDisplayTitle(i)} ${getEntityLabel(getEntityKind(i))}`.toLocaleLowerCase('tr').includes(q));
  }, [validItems, search]);

  const sourceNote = validItems.find(i => i.id === sourceId);
  const targetNote = validItems.find(i => i.id === targetId);
  const alreadyLinked = Boolean(sourceNote && targetNote && areItemsManuallyLinked(sourceNote, targetNote));

  return (
    <PersonalDialog
      title="Bağlantı kur"
      subtitle="Herhangi bir not, tuval, defter veya PDF'i birbirine bağla."
      icon={<Link2 size={17} />}
      size="md"
      onClose={onClose}
    >
      <div className="personal-links-dialog">
        {validItems.length < 2 ? (
          <div className="personal-links-empty">
            Bağlantı kurmak için en az 2 çalışma (not, tuval, defter veya PDF) gerekir.
          </div>
        ) : (
          <>
            <label className="personal-links-search">
              <Search size={14} aria-hidden="true" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Listelerde ara…"
                aria-label="Çalışma ara"
              />
            </label>
            <div className="personal-pair-grid">
              <div>
                <label htmlFor="links-pair-source" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Kaynak çalışma
                </label>
                <PersonalSelect
                  id="links-pair-source"
                  ariaLabel="Kaynak çalışma"
                  value={sourceId}
                  onChange={setSourceId}
                  placeholder="Çalışma seç…"
                  options={filtered.map(item => ({
                    value: item.id,
                    label: `[${getEntityLabel(getEntityKind(item))}] ${getEntityDisplayTitle(item)}`,
                  }))}
                />
              </div>
              <div>
                <label htmlFor="links-pair-target" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Hedef çalışma
                </label>
                <PersonalSelect
                  id="links-pair-target"
                  ariaLabel="Hedef çalışma"
                  value={targetId}
                  onChange={setTargetId}
                  placeholder="Çalışma seç…"
                  options={filtered
                    .filter(item => item.id !== sourceId)
                    .map(item => ({
                      value: item.id,
                      label: `[${getEntityLabel(getEntityKind(item))}] ${getEntityDisplayTitle(item)}`,
                    }))}
                />
              </div>
            </div>
            <div className="personal-dialog-form-actions">
              <button type="button" onClick={onClose}>Vazgeç</button>
              <button
                type="button"
                className="personal-btn-primary"
                disabled={!sourceId || !targetId || sourceId === targetId}
                onClick={() => {
                  if (!sourceId || !targetId || sourceId === targetId) return;
                  onLinkPair(sourceId, targetId);
                  onClose();
                }}
              >
                {alreadyLinked ? <Check size={14} /> : <Link2 size={14} />}
                <span>{alreadyLinked ? 'Bağlantıyı kaldır' : 'Bağlantıyı oluştur'}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </PersonalDialog>
  );
}
