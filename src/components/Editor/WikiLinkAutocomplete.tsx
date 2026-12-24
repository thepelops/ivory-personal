import React, { useState, useEffect } from 'react';
import { Note } from '../../types/note';
import { Link2, FileText } from 'lucide-react';

interface WikiLinkAutocompleteProps {
  position: { top: number; left: number };
  notes: Note[];
  searchQuery: string;
  onSelectNote: (noteTitle: string) => void;
  onClose: () => void;
}

export const WikiLinkAutocomplete: React.FC<WikiLinkAutocompleteProps> = ({
  position,
  notes,
  searchQuery,
  onSelectNote,
  onClose,
}) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [prevSearchQuery, setPrevSearchQuery] = useState(searchQuery);

  if (prevSearchQuery !== searchQuery) {
    setPrevSearchQuery(searchQuery);
    setSelectedIndex(0);
  }

  const filteredNotes = notes.filter(
    (n) =>
      !n.isTrashed &&
      (searchQuery === '' || n.title.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        if (filteredNotes.length === 0) return;
        setSelectedIndex((prev) => (prev + 1) % filteredNotes.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (filteredNotes.length === 0) return;
        setSelectedIndex((prev) => (prev - 1 + filteredNotes.length) % filteredNotes.length);
      } else if (e.key === 'Enter') {
        if (filteredNotes[selectedIndex]) {
          e.preventDefault();
          e.stopPropagation();
          onSelectNote(filteredNotes[selectedIndex].title);
        } else {
          onClose();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [selectedIndex, filteredNotes, onSelectNote, onClose]);

  return (
    <>
      {/* Invisible backdrop to dismiss autocomplete on outside click */}
      <div className="fixed inset-0 z-45 bg-transparent" onClick={onClose} />

      <div
        data-viewport-aware-menu className="fixed z-50 w-72 border rounded-[var(--radius-sm)] p-1.5 overflow-hidden max-h-64 overflow-y-auto"
        style={{
          top: `${Math.min(window.innerHeight - 260, Math.max(10, position.top))}px`,
          left: `${Math.min(window.innerWidth - 300, Math.max(10, position.left))}px`,
          backgroundColor: 'var(--chrome)',
          borderColor: 'var(--border-strong)',
          borderTopWidth: '2px',
          borderTopColor: 'var(--accent-primary)',
          boxShadow: 'var(--shadow-elevated)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div 
          className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border-b flex items-center gap-1.5 mb-1"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
        >
          <Link2 className="w-3 h-3 text-[var(--accent-primary)]" />
          <span>Not Bağlantısı Ekle</span>
        </div>

        {filteredNotes.map((note, idx) => (
          <button
            key={note.id}
            onClick={() => onSelectNote(note.title)}
            onMouseEnter={() => setSelectedIndex(idx)}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-left transition-colors ${
              idx === selectedIndex
                ? 'font-semibold'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
            style={{
              backgroundColor: idx === selectedIndex ? 'var(--accent-soft)' : undefined,
              color: idx === selectedIndex ? 'var(--text-strong)' : undefined,
            }}
          >
            <FileText className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0 opacity-80" />
            <div className="min-w-0 flex-1">
              <div className="text-xs truncate font-medium">{note.title}</div>
              <div className="text-[10px] opacity-60 truncate">
                {note.tags.map((t) => `#${t}`).join(' ') || 'Etiket yok'}
              </div>
            </div>
          </button>
        ))}

        {filteredNotes.length === 0 && (
          <div className="py-4 text-center text-xs opacity-50 text-[var(--text-muted)]">
            Eşleşen not bulunamadı.
          </div>
        )}
      </div>
    </>
  );
};
