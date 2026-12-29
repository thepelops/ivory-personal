import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  FileText,
  FileUp,
  Link2,
  PenTool,
  Plus,
  Unlink,
} from 'lucide-react';
import type { Note } from '../types/note';
import { PersonalDialog } from './PersonalDialogs';
import { EntityCombobox, type EntityComboboxOption } from '../components/PersonalSelect';
import { FormField } from './ui/Primitives';
import { extractWikiLinks } from '../utils/graphEngine';
import {
  areItemsManuallyLinked,
  getEntityDisplayTitle,
  getEntityKind,
  getEntityLabel,
  getEntitySnippet,
  type EntityKind,
} from './entityMeta';

function KindIcon({ kind, size = 14 }: { kind: EntityKind; size?: number }) {
  if (kind === 'notebook') return <BookOpen size={size} aria-hidden="true" />;
  if (kind === 'pdf') return <FileUp size={size} aria-hidden="true" />;
  if (kind === 'canvas') return <PenTool size={size} aria-hidden="true" />;
  return <FileText size={size} aria-hidden="true" />;
}

interface ExistingLinkEntry {
  item: Note;
  origin: 'manual' | 'wiki' | 'tag';
  direction: 'outgoing' | 'incoming' | 'both';
  detail: string;
}

function normalizeTitle(value: string): string {
  return value.trim().toLocaleLowerCase('tr');
}

function toComboboxOption(item: Note): EntityComboboxOption {
  const kind = getEntityKind(item);
  const label = getEntityLabel(kind);
  return {
    value: item.id,
    label: getEntityDisplayTitle(item),
    icon: <KindIcon kind={kind} size={14} />,
    badge: label,
    meta: getEntitySnippet(item),
    keywords: `${label} ${item.tags?.join(' ') ?? ''}`,
  };
}

export interface LinksDialogProps {
  source: Note;
  items: Note[];
  onToggleLink: (sourceId: string, targetId: string) => void;
  onOpenItem?: (id: string) => void;
  onClose: () => void;
}

export function LinksDialog({ source, items, onToggleLink, onOpenItem, onClose }: LinksDialogProps) {
  const [selectedTargetId, setSelectedTargetId] = useState('');

  const sourceTitle = getEntityDisplayTitle(source);
  const sourceKind = getEntityKind(source);
  const sourceKindLabel = getEntityLabel(sourceKind);

  const validOthers = useMemo(
    () =>
      items
        .filter(item => item.id !== source.id && !item.isTrashed && item.kind !== 'notebook-page')
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [items, source.id],
  );

  const { existingLinks, availableItems, manualCount } = useMemo(() => {
    const sourceNorm = normalizeTitle(source.title || '');
    const sourceWikiTargets = source.isLocked
      ? new Set<string>()
      : new Set(extractWikiLinks(source.content).map(normalizeTitle));
    const sourceTags = new Set((source.tags || []).map(t => t.trim()).filter(Boolean));

    const existing: ExistingLinkEntry[] = [];
    const available: Note[] = [];
    let manual = 0;

    for (const item of validOthers) {
      const isManual = areItemsManuallyLinked(source, item);
      if (isManual) {
        manual += 1;
        existing.push({
          item,
          origin: 'manual',
          direction: source.linkedIds?.includes(item.id) || source.sourceNoteId === item.id ? 'outgoing' : 'incoming',
          detail: 'Manuel',
        });
        continue;
      }

      const itemNorm = normalizeTitle(item.title || '');
      const outWiki = Boolean(itemNorm && sourceWikiTargets.has(itemNorm));
      const inWiki = Boolean(
        !item.isLocked &&
        sourceNorm &&
        extractWikiLinks(item.content).some(t => normalizeTitle(t) === sourceNorm),
      );
      if (outWiki || inWiki) {
        existing.push({
          item,
          origin: 'wiki',
          direction: outWiki && inWiki ? 'both' : outWiki ? 'outgoing' : 'incoming',
          detail: '[[wikilink]]',
        });
        available.push(item);
        continue;
      }

      const sharedTag = (item.tags || []).find(t => sourceTags.has(t.trim()));
      if (sharedTag) {
        existing.push({
          item,
          origin: 'tag',
          direction: 'both',
          detail: `Etiket #${sharedTag}`,
        });
        available.push(item);
        continue;
      }

      available.push(item);
    }

    return { existingLinks: existing, availableItems: available, manualCount: manual };
  }, [source, validOthers]);

  const comboboxOptions = useMemo(
    () => availableItems.map(toComboboxOption),
    [availableItems],
  );

  const canAttach = Boolean(selectedTargetId && availableItems.some(item => item.id === selectedTargetId));

  const handleAttach = () => {
    if (!canAttach) return;
    onToggleLink(source.id, selectedTargetId);
    setSelectedTargetId('');
  };

  return (
    <PersonalDialog
      title="Bağlantılar"
      subtitle={`${sourceKindLabel}: ${sourceTitle} · ${manualCount} manuel bağlantı`}
      size="md"
      onClose={onClose}
      footer={(
        <div className="flex items-center justify-end gap-2 w-full">
          <button type="button" className="personal-btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className="personal-btn-primary" onClick={onClose}>
            Tamam
          </button>
        </div>
      )}
    >
      <div className="flex flex-col gap-5">
        {/* Bölüm 1: Mevcut Bağlantılar */}
        <section className="flex flex-col gap-2.5" aria-labelledby="links-existing-heading">
          <div className="flex items-center justify-between gap-2">
            <h3
              id="links-existing-heading"
              className="m-0 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            >
              Mevcut Bağlantılar
            </h3>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] tabular-nums">
              {existingLinks.length}
            </span>
          </div>

          {existingLinks.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-5 text-center text-xs text-[var(--text-muted)]">
              Bu çalışmaya bağlı başka bir öğe yok.
            </div>
          ) : (
            <div
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] divide-y divide-[var(--border-subtle)] overflow-hidden"
              role="list"
            >
              {existingLinks.map(entry => {
                const { item, origin, direction, detail } = entry;
                const kind = getEntityKind(item);
                const title = getEntityDisplayTitle(item);
                return (
                  <div
                    key={`${origin}-${item.id}`}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-[var(--bg-hover)] transition-colors"
                    role="listitem"
                  >
                    <button
                      type="button"
                      className="flex flex-col items-start gap-1 min-w-0 flex-1 text-left bg-transparent border-0 p-0 cursor-pointer"
                      onClick={() => {
                        if (onOpenItem) {
                          onClose();
                          onOpenItem(item.id);
                        }
                      }}
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[10px] font-semibold text-[var(--text-secondary)]">
                          <KindIcon kind={kind} size={11} />
                          <span>{getEntityLabel(kind)}</span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold ${
                            origin === 'manual'
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-muted)]'
                          }`}
                        >
                          {direction === 'outgoing' ? (
                            <ArrowRight size={10} aria-hidden="true" />
                          ) : direction === 'incoming' ? (
                            <ArrowLeft size={10} aria-hidden="true" />
                          ) : null}
                          <span>{detail}</span>
                        </span>
                      </div>
                      <strong className="w-full truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {title}
                      </strong>
                    </button>

                    {origin === 'manual' ? (
                      <button
                        type="button"
                        className="shrink-0 inline-flex items-center gap-1 h-8 px-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--bad)] hover:text-[var(--bad-strong)] hover:bg-[var(--bad-soft)] transition-colors cursor-pointer"
                        aria-label={`${title} bağlantısını kaldır`}
                        onClick={() => onToggleLink(source.id, item.id)}
                      >
                        <Unlink size={12} aria-hidden="true" />
                        <span>Kopar</span>
                      </button>
                    ) : (
                      <span
                        className="shrink-0 text-[10px] font-medium text-[var(--text-muted)] px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
                        title={
                          origin === 'wiki'
                            ? 'Bu bağlantı içerikteki [[wikilink]] referansından oluştu.'
                            : 'Bu bağlantı ortak etiketten oluştu.'
                        }
                      >
                        Otomatik
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Bölüm 2: Diğer Çalışmalar */}
        <section
          className="flex flex-col gap-2.5 pt-4 border-t border-[var(--border-subtle)]"
          aria-labelledby="links-add-heading"
        >
          <h3
            id="links-add-heading"
            className="m-0 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
          >
            Diğer Çalışmalar
          </h3>

          {availableItems.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-4 text-center text-xs text-[var(--text-muted)]">
              Bağlanabilecek başka bir çalışma bulunamadı.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-end gap-2">
              <div className="flex-1 min-w-0">
                <FormField label="Bağlanacak çalışma" htmlFor="links-dialog-target-combo">
                  <EntityCombobox
                    id="links-dialog-target-combo"
                    ariaLabel="Bağlanacak çalışma"
                    value={selectedTargetId}
                    onChange={setSelectedTargetId}
                    options={comboboxOptions}
                    placeholder="Not, defter, tuval veya PDF seç…"
                    searchPlaceholder="Ada veya türe göre ara…"
                    emptyMessage="Eşleşen başka bir çalışma bulunamadı"
                  />
                </FormField>
              </div>
              <button
                type="button"
                className="personal-btn-primary shrink-0 h-9 px-4 inline-flex items-center justify-center gap-1.5"
                disabled={!canAttach}
                onClick={handleAttach}
              >
                <Plus size={14} aria-hidden="true" />
                <span>Bağla</span>
              </button>
            </div>
          )}
        </section>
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

export function CreateLinkPairDialog({
  items,
  initialSourceId = null,
  onLinkPair,
  onClose,
}: CreateLinkPairDialogProps) {
  const validItems = useMemo(
    () =>
      items
        .filter(i => !i.isTrashed && i.kind !== 'notebook-page')
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [items],
  );

  const defaultSourceId = initialSourceId && validItems.some(i => i.id === initialSourceId)
    ? initialSourceId
    : validItems[0]?.id || '';

  const [sourceId, setSourceId] = useState<string>(defaultSourceId);
  const [targetId, setTargetId] = useState<string>(
    () => validItems.find(i => i.id !== defaultSourceId)?.id || '',
  );

  const allOptions = useMemo(
    () => validItems.map(toComboboxOption),
    [validItems],
  );

  const targetOptions = useMemo(
    () => allOptions.filter(opt => opt.value !== sourceId),
    [allOptions, sourceId],
  );

  const sourceNote = validItems.find(i => i.id === sourceId);
  const targetNote = validItems.find(i => i.id === targetId);
  const alreadyLinked = Boolean(sourceNote && targetNote && areItemsManuallyLinked(sourceNote, targetNote));

  const handleSourceChange = (nextId: string) => {
    setSourceId(nextId);
    if (nextId === targetId) {
      setTargetId(validItems.find(i => i.id !== nextId)?.id || '');
    }
  };

  const canSubmit = Boolean(sourceId && targetId && sourceId !== targetId);

  return (
    <PersonalDialog
      title="Bağlantı kur"
      subtitle="Herhangi bir not, tuval, defter veya PDF'i birbirine bağla."
      size="md"
      onClose={onClose}
      footer={
        validItems.length >= 2 ? (
          <div className="flex items-center justify-end gap-2 w-full">
            <button type="button" className="personal-btn-secondary" onClick={onClose}>
              Vazgeç
            </button>
            <button
              type="button"
              className="personal-btn-primary inline-flex items-center gap-1.5"
              disabled={!canSubmit}
              onClick={() => {
                if (!canSubmit) return;
                onLinkPair(sourceId, targetId);
                onClose();
              }}
            >
              {alreadyLinked ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
              <span>{alreadyLinked ? 'Bağlantıyı kaldır' : 'Bağlantıyı oluştur'}</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end w-full">
            <button type="button" className="personal-btn-secondary" onClick={onClose}>
              Tamam
            </button>
          </div>
        )
      }
    >
      {validItems.length < 2 ? (
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-6 text-center text-xs text-[var(--text-muted)]">
          Bağlantı kurmak için en az 2 çalışma (not, tuval, defter veya PDF) gerekir.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <FormField label="Kaynak çalışma" htmlFor="links-pair-source">
            <EntityCombobox
              id="links-pair-source"
              ariaLabel="Kaynak çalışma"
              value={sourceId}
              onChange={handleSourceChange}
              placeholder="Çalışma seç…"
              searchPlaceholder="Ada veya türe göre ara…"
              emptyMessage="Eşleşen çalışma bulunamadı"
              options={allOptions}
            />
          </FormField>
          <FormField label="Hedef çalışma" htmlFor="links-pair-target">
            <EntityCombobox
              id="links-pair-target"
              ariaLabel="Hedef çalışma"
              value={targetId}
              onChange={setTargetId}
              placeholder="Çalışma seç…"
              searchPlaceholder="Ada veya türe göre ara…"
              emptyMessage="Eşleşen çalışma bulunamadı"
              options={targetOptions}
            />
          </FormField>
        </div>
      )}
    </PersonalDialog>
  );
}
