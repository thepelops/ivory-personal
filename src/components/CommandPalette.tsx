import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Note } from '../types/note';
import { 
  Search, 
  FileText, 
  Plus, 
  CheckSquare, 
  Maximize2, 
  Settings, 
  ArrowRight,
  X,
  Network,
  CreditCard,
  ShieldCheck, Home, PenTool, BookOpen, Sparkles
} from 'lucide-react';
import { rankNotesSemantically } from '../utils/semanticSearch';
import { isTauriCoreAvailable, searchNotesViaRust, type RustSearchHit } from '../utils/rustCore';
import { useDialog } from '../utils/useDialog';
import { soundEngine } from '../utils/soundEngine';
import { EmptyState } from '../personal/ui/EmptyState';
import { IvoryEmptyIcon } from '../personal/icons/IvoryEmptyIcons';

const SEARCH_DEBOUNCE_MS = 140;
const MAX_NOTE_RESULTS = 24;
const MAX_RECENT_ITEMS = 6;

interface PaletteItem {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  action: () => void;
}

interface PaletteGroup {
  id: 'commands' | 'notes';
  label: string;
  items: PaletteItem[];
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  onSelectNote: (noteId: string) => void;
  onCreateNote: () => void;
  onOpenKanban: () => void;
  onOpenSettings: () => void;
  onToggleSidebar: () => void;
  onOpenGraph?: () => void;
  onLoadDemoNotes?: () => void;
  isAdmin?: boolean;
  onOpenDevAdmin?: () => void;
  onOpenHome?: () => void;
  onCreateCanvas?: () => void;
  onOpenNotebooks?: () => void;
  onOpenPayments?: () => void;
  onCreatePayment?: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = (props) => {
  if (!props.isOpen) return null;
  return <CommandPaletteInner {...props} />;
};

const CommandPaletteInner: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  notes,
  onSelectNote,
  onCreateNote,
  onOpenKanban,
  onOpenSettings,
  onToggleSidebar,
  onOpenGraph,
  isAdmin,
  onOpenDevAdmin,
  onOpenHome, onCreateCanvas, onOpenNotebooks, onOpenPayments, onCreatePayment,
}) => {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [rustHits, setRustHits] = useState<{ query: string; hits: RustSearchHit[] | null } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialog(isOpen, dialogRef, onClose);

  useEffect(() => {
    const trimmed = query.trim();
    const delay = trimmed ? SEARCH_DEBOUNCE_MS : 0;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!isOpen || !debouncedQuery || !isTauriCoreAvailable()) return;
    let cancelled = false;
    void searchNotesViaRust(debouncedQuery, MAX_NOTE_RESULTS).then(hits => {
      if (!cancelled) {
        setRustHits({ query: debouncedQuery, hits });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, debouncedQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => window.clearTimeout(timer);
  }, []);

  const groups = useMemo<PaletteGroup[]>(() => {
    const q = debouncedQuery.toLowerCase();
    const tauriCore = isTauriCoreAvailable();

    // System commands
    const commands: PaletteItem[] = [
      ...(onOpenHome ? [{ id: 'cmd-home', title: 'Çalışma merkezi', subtitle: 'Stüdyona dön', icon: <Home className="w-4 h-4" />, action: onOpenHome }] : []),
      ...(onCreateCanvas ? [{ id: 'cmd-canvas', title: 'Yeni tuval oluştur', subtitle: 'Fikirlerini çizerek keşfet', icon: <PenTool className="w-4 h-4" />, action: onCreateCanvas }] : []),
      ...(onOpenNotebooks ? [{ id: 'cmd-notebooks', title: 'Defterler', subtitle: isAdmin ? 'Kitaplığı aç' : 'Bakım durumunu görüntüle', icon: <BookOpen className="w-4 h-4" />, action: onOpenNotebooks }] : []),
      { id: 'cmd-new', title: 'Yeni Not Oluştur', subtitle: 'Boş bir sayfa başlat (Ctrl+N)', icon: <Plus className="w-4 h-4 text-[var(--accent-primary)]" />, action: onCreateNote },
      ...(isAdmin && onOpenDevAdmin ? [{ id: 'cmd-dev-admin', title: 'Geliştirici & Yönetici Paneli', subtitle: 'Üyeleri, IP adreslerini ve davet kodlarını yönet', icon: <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)]" />, action: onOpenDevAdmin }] : []),
      ...(onOpenGraph ? [{ id: 'cmd-graph', title: 'Zihin Ağı (Bilgi Grafiği)', subtitle: 'İkinci beyin düşünce evreni ve bağlantılar', icon: <Network className="w-4 h-4 text-[var(--text-secondary)]" />, action: onOpenGraph }] : []),
      ...(onOpenPayments ? [{ id: 'cmd-payments', title: 'Ödemeler & Abonelikler', subtitle: 'Yaklaşan ödemeler, abonelikler ve geçmiş', icon: <CreditCard className="w-4 h-4 text-[var(--text-secondary)]" />, action: onOpenPayments }] : []),
      ...(onCreatePayment ? [{ id: 'cmd-new-payment', title: 'Yeni Ödeme Ekle', subtitle: 'Yeni abonelik veya ödeme planı oluştur', icon: <Plus className="w-4 h-4 text-[var(--accent-primary)]" />, action: onCreatePayment }] : []),
      { id: 'cmd-sidebar', title: 'Menüyü Gizle / Aç', subtitle: 'Sol menüyü katla (Ctrl+B)', icon: <Maximize2 className="w-4 h-4 text-[var(--text-secondary)]" />, action: onToggleSidebar },
      { id: 'cmd-kanban', title: 'Görevler', subtitle: 'Tüm görevlerini ve yapılacaklar listesini incele', icon: <CheckSquare className="w-4 h-4 text-[var(--text-secondary)]" />, action: onOpenKanban },
      { id: 'cmd-settings', title: 'Ayarlar ve Temalar', subtitle: 'Renk paleti ve tercihler', icon: <Settings className="w-4 h-4 text-[var(--text-secondary)]" />, action: onOpenSettings },
    ];

    if (!q) {
      const recentNotes: PaletteItem[] = notes
        .filter(n => !n.isTrashed)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, MAX_RECENT_ITEMS)
        .map(n => ({
          id: `note-${n.id}`,
          title: n.title || 'Başlıksız not',
          subtitle: n.isLocked ? 'Bu not kilitli' : n.content.slice(0, 80).replace(/[#*`\n]/g, ' ').trim() || 'İçerik yok',
          icon: <FileText className="w-4 h-4 text-[var(--text-secondary)]" />,
          action: () => onSelectNote(n.id),
        }));

      const nextGroups: PaletteGroup[] = [{ id: 'commands', label: 'Hızlı işlemler', items: commands }];
      if (recentNotes.length > 0) {
        nextGroups.push({ id: 'notes', label: 'Son çalışmalar', items: recentNotes });
      }
      return nextGroups;
    }

    // Filter commands immediately using the latest trimmed query for responsive feel
    const liveQ = query.trim().toLowerCase();
    const matchingCmds = commands.filter(
      c => c.title.toLowerCase().includes(liveQ) || c.subtitle.toLowerCase().includes(liveQ),
    );

    const nextGroups: PaletteGroup[] = [];
    if (matchingCmds.length > 0) {
      nextGroups.push({ id: 'commands', label: 'Hızlı işlemler', items: matchingCmds });
    }

    // Prefer off-main-thread Rust SQLite FTS5 results when available
    if (tauriCore) {
      if (rustHits && rustHits.query === debouncedQuery && rustHits.hits !== null) {
        const notesById = new Map(notes.map(n => [n.id, n]));
        const rustNotes = rustHits.hits
          .slice(0, MAX_NOTE_RESULTS)
          .map((hit): PaletteItem | null => {
            const note = notesById.get(hit.id);
            if (!note || note.isTrashed) return null;
            return {
              id: `note-${note.id}`,
              title: note.title || 'Başlıksız not',
              subtitle: hit.exact
                ? hit.snippet
                : `Anlamsal eşleşme: ${hit.snippet || 'İçerik benzerliği'}`,
              icon: hit.exact
                ? <FileText className="w-4 h-4 text-[var(--text-secondary)]" />
                : <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />,
              action: () => onSelectNote(note.id),
            };
          })
          .filter((item): item is PaletteItem => item !== null);
        if (rustNotes.length > 0) {
          nextGroups.push({ id: 'notes', label: 'Eşleşen notlar', items: rustNotes });
        }
        return nextGroups;
      }

      // While Rust FTS5 is available, never run synchronous semantic ranking on the main thread
      if (!rustHits || rustHits.query !== debouncedQuery) {
        const exactNotes = notes
          .filter(n => !n.isTrashed && (n.title.toLowerCase().includes(q) || (!n.isLocked && n.content.toLowerCase().includes(q))))
          .slice(0, MAX_NOTE_RESULTS)
          .map(n => ({
            id: `note-${n.id}`,
            title: n.title || 'Başlıksız not',
            subtitle: n.isLocked ? 'Bu not kilitli' : n.content.slice(0, 80).replace(/[#*`\n]/g, ' ').trim() || 'İçerik yok',
            icon: <FileText className="w-4 h-4 text-[var(--text-secondary)]" />,
            action: () => onSelectNote(n.id),
          }));
        if (exactNotes.length > 0) {
          nextGroups.push({ id: 'notes', label: 'Eşleşen notlar', items: exactNotes });
        }
        return nextGroups;
      }
    }

    // Web / test / Rust-error fallback: bounded exact matches + semantic matches
    const exactNotes = notes
      .filter(n => !n.isTrashed && (n.title.toLowerCase().includes(q) || (!n.isLocked && n.content.toLowerCase().includes(q))))
      .slice(0, MAX_NOTE_RESULTS)
      .map(n => ({
        id: `note-${n.id}`,
        title: n.title || 'Başlıksız not',
        subtitle: n.isLocked ? 'Bu not kilitli' : n.content.slice(0, 80).replace(/[#*`\n]/g, ' ').trim() || 'İçerik yok',
        icon: <FileText className="w-4 h-4 text-[var(--text-secondary)]" />,
        action: () => onSelectNote(n.id),
      }));

    const exactIds = new Set(exactNotes.map(n => n.id.replace('note-', '')));

    const semanticResults: PaletteItem[] = tauriCore
      ? []
      : rankNotesSemantically(q, notes)
          .filter(res => !exactIds.has(res.note.id))
          .slice(0, 4)
          .map(res => ({
            id: `note-${res.note.id}`,
            title: res.note.title || 'Başlıksız not',
            subtitle: `Anlamsal eşleşme: ${res.highlightSnippets[0] || 'İçerik benzerliği'}`,
            icon: <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />,
            action: () => onSelectNote(res.note.id),
          }));

    const fallbackNotes = [...exactNotes, ...semanticResults].slice(0, MAX_NOTE_RESULTS);
    if (fallbackNotes.length > 0) {
      nextGroups.push({ id: 'notes', label: 'Eşleşen notlar', items: fallbackNotes });
    }
    return nextGroups;
  }, [query, debouncedQuery, rustHits, notes, onCreateNote, onOpenKanban, onOpenSettings, onToggleSidebar, onSelectNote, onOpenHome, onCreateCanvas, onOpenNotebooks, onOpenPayments, onCreatePayment, isAdmin, onOpenDevAdmin, onOpenGraph]);

  const items = useMemo(() => groups.flatMap(group => group.items), [groups]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!items.length) return;
      setSelectedIndex(prev => (prev + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      setSelectedIndex(prev => (prev - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[selectedIndex]) {
        soundEngine.playActionChime('high');
        items[selectedIndex].action();
        onClose();
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  if (!isOpen) return null;

  let flatCounter = 0;

  const paletteNode = (
    <div 
      className="studio-palette-backdrop fixed inset-0 flex items-start justify-center p-3 sm:p-4 animate-fadeIn"
      style={{
        zIndex: 160,
        backgroundColor: 'var(--scrim)',
      }}
      onClick={onClose}
    >
      <div 
        ref={dialogRef} role="dialog" aria-modal="true" aria-label="Çalışmalarda ara" tabIndex={-1} className="studio-palette w-full max-w-xl border overflow-hidden flex flex-col animate-scaleIn"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
          borderTop: '2px solid var(--accent-primary)',
          boxShadow: 'var(--shadow-elevated)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="studio-palette-header">
          <div className="studio-palette-query">
            <Search className="studio-palette-search-icon" />
            <input
              ref={inputRef}
              id="command-palette-input"
              name="commandPaletteQuery"
              role="combobox"
              aria-expanded={true}
              aria-controls="command-palette-listbox"
              aria-activedescendant={items[selectedIndex] ? `palette-option-${items[selectedIndex].id}` : undefined}
              aria-label="Not veya tuval ara, komut çalıştır"
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Not, tuval veya komut ara…"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedIndex(0);
                  inputRef.current?.focus();
                }}
                className="studio-palette-clear"
                title="Aramayı temizle"
                aria-label="Aramayı temizle"
              >
                <X />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="studio-palette-close"
            title="Kapat (ESC)"
            aria-label="Arama menüsünü kapat"
          >
            <span className="studio-palette-close-esc">ESC</span>
            <span className="studio-palette-close-cancel">İptal</span>
            <X aria-hidden="true" />
          </button>
        </div>

        {/* Grouped list of items */}
        <div id="command-palette-listbox" role="listbox" aria-label="Arama sonuçları" className="studio-palette-list">
          {groups.map((group) => (
            <div key={group.id} role="group" aria-label={group.label} className="studio-palette-group">
              <div className="studio-palette-group-label" role="presentation">
                <span>{group.label}</span>
                <span className="studio-palette-group-count">{group.items.length}</span>
              </div>
              {group.items.map((item) => {
                const idx = flatCounter++;
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={item.id}
                    id={`palette-option-${item.id}`}
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      soundEngine.playActionChime('high');
                      item.action();
                      onClose();
                    }}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`studio-palette-item ${isSelected ? 'is-selected' : ''}`}
                  >
                    <div className="studio-palette-item-main">
                      <div className="studio-palette-item-icon">{item.icon}</div>
                      <div className="studio-palette-item-copy">
                        <strong>{item.title}</strong>
                        <small>{item.subtitle}</small>
                      </div>
                    </div>
                    {isSelected && (
                      <ArrowRight className="studio-palette-item-arrow" />
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          {items.length === 0 && (
            <EmptyState
              icon={<IvoryEmptyIcon kind="search" size={48} />}
              title="Eşleşen sonuç bulunamadı"
              description="Farklı bir anahtar kelime dene veya yeni bir not oluştur."
              compact
            />
          )}
        </div>

        {/* Footer hints */}
        <div className="studio-palette-footer">
          <span>Seç <kbd>↑</kbd> <kbd>↓</kbd></span>
          <span>Çalıştır <kbd>↵</kbd></span>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(paletteNode, document.body) : paletteNode;
};
