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
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [rustHits, setRustHits] = useState<{ query: string; hits: RustSearchHit[] } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialog(isOpen, dialogRef, onClose);

  useEffect(() => {
    const q = query.trim();
    if (!isOpen || !q || !isTauriCoreAvailable()) return;
    let cancelled = false;
    void searchNotesViaRust(q, 24).then(hits => {
      if (!cancelled && hits) {
        setRustHits({ query: q, hits });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, query]);

  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, []);

  const items = useMemo(() => {
    const q = query.toLowerCase().trim();

    // System commands
    const commands = [
      ...(onOpenHome ? [{id:'cmd-home',title:'Çalışma merkezi',subtitle:'Stüdyona dön',icon:<Home className="w-4 h-4"/>,action:onOpenHome}] : []),
      ...(onCreateCanvas ? [{id:'cmd-canvas',title:'Yeni tuval oluştur',subtitle:'Fikirlerini çizerek keşfet',icon:<PenTool className="w-4 h-4"/>,action:onCreateCanvas}] : []),
      ...(onOpenNotebooks ? [{id:'cmd-notebooks',title:'Defterler',subtitle:isAdmin ? 'Kitaplığı aç' : 'Bakım durumunu görüntüle',icon:<BookOpen className="w-4 h-4"/>,action:onOpenNotebooks}] : []),
      { id: 'cmd-new', title: 'Yeni Not Oluştur', subtitle: 'Boş bir sayfa başlat (Ctrl+N)', icon: <Plus className="w-4 h-4 text-[var(--accent-primary)]" />, action: onCreateNote },
      ...(isAdmin && onOpenDevAdmin ? [{ id: 'cmd-dev-admin', title: 'Geliştirici & Yönetici Paneli', subtitle: 'Üyeleri, IP adreslerini ve davet kodlarını yönet', icon: <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)]" />, action: onOpenDevAdmin }] : []),
      ...(onOpenGraph ? [{ id: 'cmd-graph', title: 'Zihin Ağı (Bilgi Grafiği)', subtitle: 'İkinci beyin düşünce evreni ve bağlantılar', icon: <Network className="w-4 h-4 text-[var(--text-secondary)]" />, action: onOpenGraph }] : []),
      ...(onOpenPayments ? [{ id: 'cmd-payments', title: 'Ödemeler & Abonelikler', subtitle: 'Yaklaşan ödemeler, abonelikler ve geçmiş', icon: <CreditCard className="w-4 h-4 text-[var(--text-secondary)]" />, action: onOpenPayments }] : []),
      ...(onCreatePayment ? [{ id: 'cmd-new-payment', title: 'Yeni Ödeme Ekle', subtitle: 'Yeni abonelik veya ödeme planı oluştur', icon: <Plus className="w-4 h-4 text-[var(--accent-primary)]" />, action: onCreatePayment }] : []),
      { id: 'cmd-sidebar', title: 'Menüyü Gizle / Aç', subtitle: 'Sol menüyü katla (Ctrl+B)', icon: <Maximize2 className="w-4 h-4 text-[var(--text-secondary)]" />, action: onToggleSidebar },
      { id: 'cmd-kanban', title: 'Görevler & Kanban Panosu', subtitle: 'Tüm yapılacaklar listesini incele', icon: <CheckSquare className="w-4 h-4 text-[var(--text-secondary)]" />, action: onOpenKanban },
      { id: 'cmd-settings', title: 'Ayarlar ve Temalar', subtitle: 'Renk paleti ve tercihler', icon: <Settings className="w-4 h-4 text-[var(--text-secondary)]" />, action: onOpenSettings },
    ];

    if (!q) {
      return commands;
    }

    // Filter commands
    const matchingCmds = commands.filter(c => c.title.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q));

    // Prefer off-main-thread Rust SQLite FTS5 results when available for the current query
    if (rustHits && rustHits.query === query.trim()) {
      const notesById = new Map(notes.map(n => [n.id, n]));
      const rustNotes = rustHits.hits
        .map(hit => {
          const note = notesById.get(hit.id);
          if (!note || note.isTrashed) return null;
          return {
            id: `note-${note.id}`,
            title: note.title || 'Başlıksız not',
            subtitle: hit.exact
              ? hit.snippet
              : `✨ Anlamsal eşleşme: ${hit.snippet || 'İçerik benzerliği'}`,
            icon: hit.exact
              ? <FileText className="w-4 h-4 text-[var(--text-secondary)]" />
              : <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />,
            action: () => onSelectNote(note.id),
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);
      return [...matchingCmds, ...rustNotes];
    }

    // Filter notes: Exact matches
    const exactNotes = notes
      .filter(n => !n.isTrashed && (n.title.toLowerCase().includes(q) || (!n.isLocked && n.content.toLowerCase().includes(q))))
      .map(n => ({
        id: `note-${n.id}`,
        title: n.title || 'Başlıksız not',
        subtitle: n.isLocked ? '🔒 Bu not kilitli' : n.content.slice(0, 80).replace(/[#*`\n]/g, ' ').trim() || 'İçerik yok',
        icon: <FileText className="w-4 h-4 text-[var(--text-secondary)]" />,
        action: () => onSelectNote(n.id)
      }));

    const exactIds = new Set(exactNotes.map(n => n.id.replace('note-', '')));

    // Semantic / Smart conceptual matches
    const semanticResults = rankNotesSemantically(q, notes)
      .filter(res => !exactIds.has(res.note.id))
      .slice(0, 4)
      .map(res => ({
        id: `note-${res.note.id}`,
        title: res.note.title || 'Başlıksız not',
        subtitle: `✨ Anlamsal eşleşme: ${res.highlightSnippets[0] || 'İçerik benzerliği'}`,
        icon: <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />,
        action: () => onSelectNote(res.note.id)
      }));

    return [...matchingCmds, ...exactNotes, ...semanticResults];
  }, [query, rustHits, notes, onCreateNote, onOpenKanban, onOpenSettings, onToggleSidebar, onSelectNote, onOpenHome, onCreateCanvas, onOpenNotebooks, onOpenPayments, onCreatePayment, isAdmin, onOpenDevAdmin, onOpenGraph]);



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
            <span>ESC</span>
            <X />
          </button>
        </div>

        {/* List of items */}
        <div id="command-palette-listbox" role="listbox" aria-label="Arama sonuçları" className="studio-palette-list">
          {items.map((item, idx) => {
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

          {items.length === 0 && (
            <div className="studio-palette-empty">
              Aramanızla eşleşen sonuç bulunamadı.
            </div>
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
