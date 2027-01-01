import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Link2,
  Lock,
  Plus,
  Unlink,
} from 'lucide-react';
import type { Note } from '../types/note';
import { PersonalDialog } from './PersonalDialogs';
import { EntityCombobox, type EntityComboboxOption } from '../components/PersonalSelect';
import { FormField } from './ui/Primitives';
import { IvoryGlyph } from './icons/IvoryGlyphs';
import {
  extractRelativeNoteLinks,
  extractWikiLinksClean,
  normalizeMatchKey,
} from '../utils/markdownBridge';
import {
  areItemsManuallyLinked,
  getEntityDisplayTitle,
  getEntityKind,
  getEntityLabel,
  getEntitySnippet,
  type EntityKind,
} from './entityMeta';

function KindBadge({ kind, showLabel = true }: { kind: EntityKind; showLabel?: boolean }) {
  const label = getEntityLabel(kind);
  return (
    <span
      className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[11px] font-medium text-[var(--text-secondary)] shrink-0 whitespace-nowrap"
      title={label}
    >
      <IvoryGlyph kind={kind} size={15} accent />
      {showLabel && <span>{label}</span>}
    </span>
  );
}

interface ExistingLinkEntry {
  item: Note;
  origin: 'manual' | 'wiki' | 'tag';
}

function normalizeTitle(value: string): string {
  return normalizeMatchKey(value);
}

function getMatchableKeys(item: Note): string[] {
  const keys = [normalizeTitle(item.title || '')];
  for (const alias of item.aliases || []) {
    const k = normalizeTitle(alias);
    if (k) keys.push(k);
  }
  if (item.sourcePath) {
    const base = item.sourcePath.replace(/\\/g, '/').split('/').pop() || '';
    const stripped = base.replace(/\.(md|markdown|txt)$/i, '');
    if (stripped) keys.push(normalizeTitle(stripped));
    keys.push(normalizeTitle(item.sourcePath.replace(/\\/g, '/')));
  }
  return keys.filter(Boolean);
}

function toComboboxOption(item: Note): EntityComboboxOption {
  const kind = getEntityKind(item);
  const label = getEntityLabel(kind);
  return {
    value: item.id,
    label: getEntityDisplayTitle(item),
    icon: <IvoryGlyph kind={kind} size={15} accent />,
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

  const { existingLinks, availableItems } = useMemo(() => {
    const sourceKeys = new Set(getMatchableKeys(source));
    const sourceWikiTargets = source.isLocked
      ? new Set<string>()
      : new Set(extractWikiLinksClean(source.content).map(l => normalizeTitle(l.target)));
    const sourceRelTargets = source.isLocked
      ? new Set<string>()
      : new Set(
          extractRelativeNoteLinks(source.content).flatMap(l => {
            const base = l.path.split('/').pop() || l.path;
            return [normalizeTitle(l.path), normalizeTitle(base.replace(/\.(md|markdown|txt)$/i, ''))];
          }),
        );
    const sourceTags = new Set((source.tags || []).map(t => t.trim()).filter(Boolean));

    const existing: ExistingLinkEntry[] = [];
    const available: Note[] = [];

    for (const item of validOthers) {
      const isManual = areItemsManuallyLinked(source, item);
      if (isManual) {
        existing.push({
          item,
          origin: 'manual',
        });
        continue;
      }

      const itemKeys = getMatchableKeys(item);
      const outWiki = itemKeys.some(k => sourceWikiTargets.has(k) || sourceRelTargets.has(k));
      const inWiki = Boolean(
        !item.isLocked &&
        sourceKeys.size > 0 &&
        (extractWikiLinksClean(item.content).some(t => sourceKeys.has(normalizeTitle(t.target))) ||
          extractRelativeNoteLinks(item.content).some(l => {
            const base = (l.path.split('/').pop() || l.path).replace(/\.(md|markdown|txt)$/i, '');
            return sourceKeys.has(normalizeTitle(l.path)) || sourceKeys.has(normalizeTitle(base));
          })),
      );
      if (outWiki || inWiki) {
        existing.push({
          item,
          origin: 'wiki',
        });
        available.push(item);
        continue;
      }

      const sharedTag = (item.tags || []).find(t => sourceTags.has(t.trim()));
      if (sharedTag) {
        existing.push({
          item,
          origin: 'tag',
        });
        available.push(item);
        continue;
      }

      available.push(item);
    }

    return { existingLinks: existing, availableItems: available };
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
      subtitle={`${sourceKindLabel}: ${sourceTitle} · ${existingLinks.length} bağlantı`}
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
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] tabular-nums">
              {existingLinks.length}
            </span>
          </div>

          {existingLinks.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-5 text-center text-[13px] text-[var(--text-muted)]">
              Bu çalışmaya bağlı başka bir öğe yok.
            </div>
          ) : (
            <div
              className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-card)] divide-y divide-[var(--border-subtle)] overflow-hidden"
              role="list"
            >
              {existingLinks.map(entry => {
                const { item, origin } = entry;
                const kind = getEntityKind(item);
                const title = getEntityDisplayTitle(item);
                return (
                  <div
                    key={`${origin}-${item.id}`}
                    className="flex items-center justify-between gap-2.5 px-3 py-2 min-h-[44px] hover:bg-[var(--bg-hover)] transition-colors"
                    role="listitem"
                  >
                    <button
                      type="button"
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left bg-transparent border-0 p-0 cursor-pointer"
                      onClick={() => {
                        if (onOpenItem) {
                          onClose();
                          onOpenItem(item.id);
                        }
                      }}
                      title={title}
                    >
                      <KindBadge kind={kind} showLabel={false} />
                      <div className="flex flex-col min-w-0 flex-1">
                        <strong className="w-full truncate text-[13px] font-medium text-[var(--text-primary)] leading-tight">
                          {title}
                        </strong>
                        <span className="text-xs text-[var(--text-muted)] leading-tight">
                          {getEntityLabel(kind)}
                        </span>
                      </div>
                    </button>

                    {origin === 'manual' ? (
                      <button
                        type="button"
                        className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 min-h-[32px] px-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--bad)] hover:text-[var(--bad-strong)] hover:bg-[var(--bad-soft)] transition-colors cursor-pointer"
                        aria-label={`${title} bağlantısını kaldır`}
                        onClick={() => onToggleLink(source.id, item.id)}
                      >
                        <Unlink size={13} aria-hidden="true" />
                        <span>Kopar</span>
                      </button>
                    ) : (
                      <span
                        className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-md)] text-[var(--text-muted)]"
                        title="Otomatik bağlantı"
                        aria-label="Otomatik bağlantı"
                      >
                        <Lock size={13} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Bölüm 2: Yeni Bağlantı Ekle */}
        <section
          className="flex flex-col gap-2.5 pt-4 border-t border-[var(--border-subtle)]"
          aria-labelledby="links-add-heading"
        >
          <h3
            id="links-add-heading"
            className="m-0 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
          >
            Yeni Bağlantı Ekle
          </h3>

          {availableItems.length === 0 ? (
            <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-4 text-center text-[13px] text-[var(--text-muted)]">
              Bağlanabilecek başka bir çalışma bulunamadı.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-end gap-2">
              <div className="flex-1 min-w-0">
                <FormField label="Hedef çalışma" htmlFor="links-dialog-target-combo">
                  <EntityCombobox
                    id="links-dialog-target-combo"
                    ariaLabel="Hedef çalışma"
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
                className="personal-btn-primary shrink-0 min-h-[38px] px-4 inline-flex items-center justify-center gap-1.5"
                disabled={!canAttach}
                onClick={handleAttach}
              >
                <Plus size={15} aria-hidden="true" />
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
      subtitle="İki çalışmayı seç ve aralarında doğrudan köprü oluştur."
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
              {alreadyLinked ? <Unlink size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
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
        <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-6 text-center text-[13px] text-[var(--text-muted)]">
          Bağlantı kurmak için en az 2 çalışma (not, tuval, defter veya PDF) gerekir.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Görsel Kaynak → Hedef önizleme şeridi */}
          {sourceNote && targetNote && (
            <div
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 p-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
              aria-label="Bağlantı önizlemesi"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1 px-2.5 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)]">
                <IvoryGlyph kind={getEntityKind(sourceNote)} size={15} accent />
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="truncate text-[13px] font-medium text-[var(--text-primary)] leading-tight">
                    {getEntityDisplayTitle(sourceNote)}
                  </span>
                  <span className="text-xs text-[var(--text-muted)] leading-tight">
                    {getEntityLabel(getEntityKind(sourceNote))}
                  </span>
                </div>
              </div>

              <div
                className="flex items-center justify-center self-center shrink-0 w-7 h-7 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--accent-primary)]"
                aria-hidden="true"
              >
                <ArrowRight size={14} className="hidden sm:block" />
                <ArrowDown size={14} className="block sm:hidden" />
              </div>

              <div className="flex items-center gap-2.5 min-w-0 flex-1 px-2.5 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-card)]">
                <IvoryGlyph kind={getEntityKind(targetNote)} size={15} accent />
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="truncate text-[13px] font-medium text-[var(--text-primary)] leading-tight">
                    {getEntityDisplayTitle(targetNote)}
                  </span>
                  <span className="text-xs text-[var(--text-muted)] leading-tight">
                    {getEntityLabel(getEntityKind(targetNote))}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Sade Kaynak → Hedef seçici */}
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-3">
            <FormField label="Kaynak" htmlFor="links-pair-source">
              <EntityCombobox
                id="links-pair-source"
                ariaLabel="Kaynak çalışma"
                value={sourceId}
                onChange={handleSourceChange}
                placeholder="Kaynak seç…"
                searchPlaceholder="Ada veya türe göre ara…"
                emptyMessage="Eşleşen çalışma bulunamadı"
                options={allOptions}
              />
            </FormField>

            <div
              className="hidden md:flex items-center justify-center h-[38px] text-[var(--text-muted)]"
              aria-hidden="true"
            >
              <ArrowRight size={16} />
            </div>

            <FormField label="Hedef" htmlFor="links-pair-target">
              <EntityCombobox
                id="links-pair-target"
                ariaLabel="Hedef çalışma"
                value={targetId}
                onChange={setTargetId}
                placeholder="Hedef seç…"
                searchPlaceholder="Ada veya türe göre ara…"
                emptyMessage="Eşleşen çalışma bulunamadı"
                options={targetOptions}
              />
            </FormField>
          </div>

          {alreadyLinked && (
            <p className="m-0 px-3 py-2 rounded-[var(--radius-md)] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--warn)]">
              Bu iki çalışma zaten bağlı. Devam edersen bağlantı kaldırılacak.
            </p>
          )}
        </div>
      )}
    </PersonalDialog>
  );
}
