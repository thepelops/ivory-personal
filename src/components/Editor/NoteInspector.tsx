import { TimeMachineModal } from './TimeMachineModal';
import React, { useMemo, useRef, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useDialog } from '../../utils/useDialog';
import { Note } from '../../types/note';
import { areItemsManuallyLinked, getEntityDisplayTitle, getEntityKind, getEntityLabel } from '../../personal/entityMeta';
import { 
  X, 
  FileText,
  Columns, 
  Link2, 
  History, 
  Download, 
  Printer, 
  Lock, 
  Unlock, 
  Palette, 
  ArrowUpRight,
  Clock,
  RotateCcw,
  Network,
  Camera,
  Eye,
  Check,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import { exportNoteAsMarkdown } from '../../utils/storage';
import { soundEngine } from '../../utils/soundEngine';
import { MAX_NOTE_SNAPSHOTS } from '../../personal/workspace/compact';
import { PersonalSelect } from '../PersonalSelect';

function formatFriendlyTime(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const timeStr = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) return `Bugün ${timeStr}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Dün ${timeStr}`;
  return `${date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} ${timeStr}`;
}

interface NoteInspectorProps {
  isOpen: boolean;
  isUnlocked?: boolean;
  onClose: () => void;
  note: Note;
  allNotes: Note[];
  onSelectNote: (noteId: string) => void;
  onUpdateNote: (note: Note) => void;
  onOpenLockModal: () => void;
  onRequestExportNote?: (note: Note) => void;
  onOpenGraph?: () => void;
  onManageLinks?: () => void;
  onDeleteNote?: (id: string) => void;
  folders?: {id:string;name:string;color?:string}[];
  onMoveNote?: (id: string, folderId: string | null) => void;
  onCreateFolder?: (name: string) => Promise<string | null> | string | null;
}

export const NoteInspector: React.FC<NoteInspectorProps> = ({
  isOpen,
  isUnlocked = false,
  onClose,
  note,
  allNotes,
  onSelectNote,
  onUpdateNote,
  onOpenLockModal,
  onRequestExportNote,
  onOpenGraph,
  onManageLinks,
  onDeleteNote,
  folders = [],
  onMoveNote,
  onCreateFolder,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(() => window.innerWidth < 1100);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1099px)');
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useDialog(isOpen && compact, panelRef, onClose);
  // Calculate statistics
  const stats = useMemo(() => {
    if (!note || (note.isLocked && !isUnlocked)) return { words: 0, chars: 0, paragraphs: 0, readTimeMinutes: 0 };
    const text = note.content;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const chars = text.length;
    const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 0).length;
    const readTimeMinutes = Math.max(1, Math.ceil(words / 200));

    return { words, chars, paragraphs, readTimeMinutes };
  }, [note, isUnlocked]);

  // Calculate Backlinks: which other notes link to this note?
  const backlinks = useMemo(() => {
    if (!note || note.isLocked) return [];
    const targetTitle = note.title.toLowerCase().trim();
    if (!targetTitle) return [];
    return allNotes.filter(
      (n) =>
        n.id !== note.id &&
        !n.isTrashed &&
        !n.isLocked &&
        n.content.toLowerCase().includes(`[[${targetTitle}]]`)
    );
  }, [note, allNotes]);

  // Outbound Links: which notes does this note link to?
  const outboundLinks = useMemo(() => {
    if (!note || note.isLocked) return [];
    const wikiRegex = /\[\[([^\]]+)\]\]/g;
    const foundTitles: string[] = [];
    let match;
    while ((match = wikiRegex.exec(note.content)) !== null) {
      const normalizedTitle = match[1].toLowerCase().trim();
      if (normalizedTitle) foundTitles.push(normalizedTitle);
    }
    if (foundTitles.length === 0) return [];
    return allNotes.filter(
      (n) =>
        n.id !== note.id &&
        !n.isTrashed &&
        foundTitles.includes(n.title.toLowerCase().trim())
    );
  }, [note, allNotes]);

  // Manual cross-entity links (Not, Tuval, Defter, PDF) — bidirectional
  const manualLinks = useMemo(() => {
    if (!note) return [];
    return allNotes.filter(
      (n) =>
        n.id !== note.id &&
        !n.isTrashed &&
        n.kind !== 'notebook-page' &&
        areItemsManuallyLinked(note, n)
    );
  }, [note, allNotes]);

  const [previewHistoryId, setPreviewHistoryId] = React.useState<string | null>(null);
  const [expandedFullTextId, setExpandedFullTextId] = React.useState<string | null>(null);
  const [snapshotSuccess, setSnapshotSuccess] = React.useState(false);
  const snapshotTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [timeMachineOpen, setTimeMachineOpen] = React.useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setCreatingFolder(false);
    setNewFolderName('');
  }, [note.id]);

  useEffect(() => {
    if (creatingFolder) {
      folderInputRef.current?.focus();
    }
  }, [creatingFolder]);

  useEffect(() => {
    return () => {
      if (snapshotTimeoutRef.current) {
        clearTimeout(snapshotTimeoutRef.current);
        snapshotTimeoutRef.current = null;
      }
    };
  }, []);

  const isCanvas = note.mode === 'canvas';
  const scene = note.isLocked && !isUnlocked ? [] : note.canvasElements || [];
  const drawingCount = scene.filter(el => el.type === 'drawing').length;
  const pdfPageCount = (note.localPdfs || []).reduce((sum,pdf) => sum + pdf.pageCount,0);

  const updateNoteWithFlush = useCallback((buildPatch: (current: Note) => Partial<Note>) => {
    const detail: { noteId: string; flushed?: { title: string; content: string } } = {
      noteId: note.id,
    };
    window.dispatchEvent(new CustomEvent('ivory:flush-editor', { detail }));
    const mergedBase: Note = detail.flushed
      ? { ...note, title: detail.flushed.title, content: detail.flushed.content }
      : note;
    onUpdateNote({
      ...mergedBase,
      ...buildPatch(mergedBase),
      updatedAt: Date.now(),
    });
  }, [note, onUpdateNote]);

  const handleColorChange = useCallback((color: string) => {
    updateNoteWithFlush((current) => ({
      accentColor: current.accentColor === color ? undefined : color,
    }));
    soundEngine.playActionChime('high');
  }, [updateNoteWithFlush]);

  const handleClearColor = useCallback(() => {
    updateNoteWithFlush(() => ({ accentColor: undefined }));
    soundEngine.playActionChime('high');
  }, [updateNoteWithFlush]);

  const handleCreateFolderSubmit = useCallback(async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed || !onCreateFolder || folderBusy) return;
    setFolderBusy(true);
    try {
      const newId = await onCreateFolder(trimmed);
      if (newId && onMoveNote) {
        onMoveNote(note.id, newId);
      }
      setNewFolderName('');
      setCreatingFolder(false);
    } finally {
      setFolderBusy(false);
    }
  }, [newFolderName, onCreateFolder, folderBusy, onMoveNote, note.id]);

  const handlePrint = () => {
    window.print();
  };

  const handleCreateManualSnapshot = useCallback(() => {
    updateNoteWithFlush((current) => {
      const history = current.history || [];
      const now = Date.now();
      const newSnapshot = {
        id: `hist-${now}`,
        timestamp: now,
        title: current.title,
        content: current.content,
        label: 'Manuel Kopya 📸',
        charCount: current.content?.length || 0,
      };
      return {
        history: [newSnapshot, ...history.slice(0, MAX_NOTE_SNAPSHOTS - 1)],
      };
    });
    soundEngine.playTaskComplete();
    setSnapshotSuccess(true);
    if (snapshotTimeoutRef.current) clearTimeout(snapshotTimeoutRef.current);
    snapshotTimeoutRef.current = setTimeout(() => {
      snapshotTimeoutRef.current = null;
      setSnapshotSuccess(false);
    }, 2000);
  }, [updateNoteWithFlush]);

  const handleRestoreHistory = useCallback((historyItem: { title: string; content: string }) => {
    // Geri dönmeden önce mevcut halini otomatik güvenceye al
    updateNoteWithFlush((current) => {
      const history = current.history || [];
      const now = Date.now();
      const safetySnapshot = {
        id: `hist-${now}`,
        timestamp: now,
        title: current.title,
        content: current.content,
        label: 'Geri Dönüş Öncesi 🔒',
        charCount: current.content?.length || 0,
      };
      return {
        title: historyItem.title,
        content: historyItem.content,
        history: [safetySnapshot, ...history.slice(0, MAX_NOTE_SNAPSHOTS - 1)],
      };
    });
    setPreviewHistoryId(null);
    soundEngine.playTaskComplete();
  }, [updateNoteWithFlush]);

  const accentColors = [
    { color: '#B38656', label: 'Klasik Fildişi' },
    { color: '#D97757', label: 'Pişmiş Toprak' },
    { color: '#4E9A92', label: 'Derin Turkuaz' },
    { color: '#5C6BC0', label: 'Gece İndigosu' },
    { color: '#D47385', label: 'Gül Kurusu' },
  ];

  if (!isOpen) return null;

  const panelNode = (
    <div 
      ref={panelRef} role={compact ? 'dialog' : 'complementary'} aria-modal={compact ? true : undefined} aria-label="Not özeti" tabIndex={-1}
      className="studio-inspector w-[340px] h-full border-l flex flex-col z-20 shrink-0 select-none animate-slideInRight"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Header */}
      <div className="studio-inspector-header flex items-center justify-between px-4 sm:px-5 border-b shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
        <h3 className="text-[14px] font-semibold tracking-tight flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
          <FileText className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
          <span>Not Özeti</span>
        </h3>
        <button
          onClick={onClose}
          aria-label="Not özetini kapat"
          className="w-9 h-9 inline-grid place-items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4" style={{ paddingBottom: 'max(28px, var(--safe-bottom, 0px))', overscrollBehavior: 'contain' }}>
        <div
          className="px-4 py-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-[13px]"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <span className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
            {isCanvas
              ? `${scene.length.toLocaleString('tr-TR')} nesne · ${drawingCount.toLocaleString('tr-TR')} çizim`
              : `${stats.words.toLocaleString('tr-TR')} kelime · ~${stats.readTimeMinutes} dk`}
          </span>
          <span className="text-[12px] inline-flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
            <Clock className="w-3.5 h-3.5" />
            {formatFriendlyTime(note.updatedAt)}
          </span>
        </div>

        <div className="p-4 rounded-xl border space-y-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}>
          {onMoveNote && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="inspector-folder-select" className="text-[13px] font-medium flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <FolderOpen className="w-4 h-4 opacity-70" />
                  <span>Klasör</span>
                </label>
                {onCreateFolder && (
                  <button
                    type="button"
                    onClick={() => setCreatingFolder(open => !open)}
                    className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-medium hover:bg-[var(--bg-hover)] transition-colors"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Yeni</span>
                  </button>
                )}
              </div>
              <PersonalSelect
                id="inspector-folder-select"
                ariaLabel="Çalışma koleksiyonu"
                value={note.folderId || ''}
                onChange={value => onMoveNote(note.id, value || null)}
                options={[
                  { value: '', label: 'Klasörsüz' },
                  ...folders.map(folder => ({ value: folder.id, label: folder.name })),
                ]}
              />
              {creatingFolder && onCreateFolder && (
                <div className="space-y-2 pt-1">
                  <input
                    ref={folderInputRef}
                    type="text"
                    value={newFolderName}
                    onChange={event => setNewFolderName(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void handleCreateFolderSubmit();
                      } else if (event.key === 'Escape') {
                        event.preventDefault();
                        setCreatingFolder(false);
                        setNewFolderName('');
                      }
                    }}
                    placeholder="Klasör adı…"
                    disabled={folderBusy}
                    aria-label="Yeni klasör adı"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border text-[13px] outline-none focus:border-[var(--accent-primary)] select-text"
                    style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={folderBusy}
                      onClick={() => {
                        setCreatingFolder(false);
                        setNewFolderName('');
                      }}
                      className="min-h-[32px] px-3 py-1 rounded-lg text-[12px] font-medium border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] transition-colors"
                      style={{ color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
                    >
                      İptal
                    </button>
                    <button
                      type="button"
                      disabled={folderBusy || !newFolderName.trim()}
                      onClick={() => void handleCreateFolderSubmit()}
                      className="min-h-[32px] px-3 py-1 rounded-lg text-[12px] font-semibold border border-transparent bg-[var(--accent-button)] text-[var(--on-accent)] hover:brightness-105 disabled:opacity-50 transition-colors"
                    >
                      Oluştur
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2.5 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <span className="text-[13px] font-medium flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <Palette className="w-4 h-4 opacity-70" />
              <span>Renk</span>
            </span>
            <div className="flex items-center gap-3">
              {accentColors.map((ac) => {
                const isSelected = note.accentColor === ac.color;
                return (
                  <button
                    key={ac.color}
                    type="button"
                    onClick={() => onUpdateNote({ ...note, accentColor: isSelected ? undefined : ac.color })}
                    title={ac.label}
                    aria-label={ac.label}
                    aria-pressed={isSelected}
                    className={`w-8 h-8 rounded-full transition-transform ${isSelected ? 'scale-110 ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-[var(--bg-card)]' : 'hover:scale-105 opacity-90 hover:opacity-100'}`}
                    style={{ backgroundColor: ac.color }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        <div className="rounded-xl border overflow-hidden divide-y divide-[var(--border-subtle)]" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}>
          {onManageLinks && (
            <button
              type="button"
              onClick={onManageLinks}
              className="w-full min-h-[46px] flex items-center justify-between px-4 py-2.5 text-[13.5px] font-medium hover:bg-[var(--bg-hover)] transition-colors"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5">
                <Link2 className="w-4 h-4 opacity-70" />
                <span>Bağlantılar</span>
              </span>
              <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {manualLinks.length + backlinks.length + outboundLinks.length}
              </span>
            </button>
          )}
          {onOpenGraph && (
            <button
              type="button"
              onClick={() => { onOpenGraph(); onClose(); }}
              className="w-full min-h-[46px] flex items-center justify-between px-4 py-2.5 text-[13.5px] font-medium hover:bg-[var(--bg-hover)] transition-colors"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5">
                <Network className="w-4 h-4 opacity-70" />
                <span>Zihin Ağında Gör</span>
              </span>
              <ArrowUpRight className="w-4 h-4 opacity-45" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenLockModal}
            disabled={note.mode === 'canvas'}
            className={`w-full min-h-[46px] flex items-center justify-between px-4 py-2.5 text-[13.5px] font-medium transition-colors ${
              note.mode === 'canvas' ? 'opacity-50 cursor-not-allowed' : 'hover:bg-[var(--bg-hover)]'
            }`}
            style={{ color: 'var(--text-primary)' }}
          >
            <span className="flex items-center gap-2.5">
              {note.isLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4 opacity-70" />}
              <span>{note.isLocked ? 'Şifre Koruması Açık' : 'Şifre ile Koru'}</span>
            </span>
          </button>
        </div>

        {(manualLinks.length > 0 || backlinks.length > 0 || outboundLinks.length > 0) && (
          <div className="space-y-1.5">
            {[...manualLinks, ...backlinks, ...outboundLinks]
              .filter((item, idx, arr) => arr.findIndex(x => x.id === item.id) === idx)
              .map((link) => (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => onSelectNote(link.id)}
                  className="w-full min-h-[42px] flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border hover:bg-[var(--bg-hover)] transition-colors text-left"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  <span className="text-[13px] font-medium truncate">{getEntityDisplayTitle(link)}</span>
                  <ArrowUpRight className="w-4 h-4 opacity-45 shrink-0" />
                </button>
              ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!isCanvas && note.isLocked && !onRequestExportNote}
            title={!isCanvas && note.isLocked && !onRequestExportNote ? 'Kilitli not doğrudan Markdown olarak dışa aktarılamaz.' : undefined}
            onClick={() => {
              if (isCanvas) {
                document.querySelector<HTMLElement>('[aria-label="Tuvali PNG olarak indir"]')?.click();
              } else if (onRequestExportNote) {
                onRequestExportNote(note);
              } else if (!note.isLocked) {
                exportNoteAsMarkdown(note);
              }
            }}
            className={`min-h-[44px] flex items-center justify-center gap-2 px-3 rounded-xl border text-[13px] font-medium transition-colors ${
              !isCanvas && note.isLocked && !onRequestExportNote
                ? 'opacity-50 cursor-not-allowed'
                : 'hover:bg-[var(--bg-hover)]'
            }`}
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <Download className="w-4 h-4 opacity-70" />
            <span>{isCanvas ? 'PNG İndir' : 'Markdown'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[44px] flex items-center justify-center gap-2 px-3 rounded-xl border text-[13px] font-medium hover:bg-[var(--bg-hover)] transition-colors"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <Printer className="w-4 h-4 opacity-70" />
            <span>Yazdır / PDF</span>
          </button>
        </div>

        <details className="personal-advanced-details">
          <summary>
            <span className="inline-flex items-center gap-2">
              <History className="w-4 h-4 opacity-70" />
              <span>Sürüm Geçmişi ({note.history?.length || 0}/{MAX_NOTE_SNAPSHOTS})</span>
            </span>
          </summary>
          <div className="personal-advanced-details-body">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCreateManualSnapshot}
                disabled={note.isLocked}
                className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  snapshotSuccess
                    ? 'bg-[var(--good-soft)] text-[var(--good)] border-[var(--good-border)]'
                    : 'bg-[var(--accent-button)] text-[var(--on-accent)] hover:brightness-105 border-transparent'
                }`}
              >
                {snapshotSuccess ? <Check className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                <span>{snapshotSuccess ? 'Kaydedildi' : 'Anlık Kopya Al'}</span>
              </button>
              {Boolean(note.history?.length) && (
                <button
                  type="button"
                  onClick={() => setTimeMachineOpen(true)}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg text-[12.5px] font-medium border inline-flex items-center gap-1.5 hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap shrink-0"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }}
                >
                  <Columns className="w-3.5 h-3.5" />
                  <span>Karşılaştır</span>
                </button>
              )}
            </div>

            {note.history && note.history.length > 0 ? (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {note.history.map((hist, idx) => {
                  const isPreview = previewHistoryId === hist.id;
                  const isLockedEncrypted = hist.encrypted === true;
                  const displayContent = isLockedEncrypted ? '[Şifrelenmiş Not Sürümü]' : (hist.content || '');
                  return (
                    <div
                      key={hist.id}
                      className="p-2.5 rounded-lg border space-y-1.5"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <strong className="truncate" style={{ color: 'var(--text-primary)' }}>
                          {hist.label || `Sürüm ${note.history!.length - idx}`}
                        </strong>
                        <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatFriendlyTime(hist.timestamp)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewHistoryId(isPreview ? null : hist.id)}
                          className="min-h-[30px] px-2.5 py-1 rounded-md text-[11.5px] border inline-flex items-center gap-1"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                        >
                          <Eye className="w-3 h-3" />
                          <span>{isPreview ? 'Gizle' : 'Önizle'}</span>
                        </button>
                        {!isLockedEncrypted && (
                          <button
                            type="button"
                            onClick={() => handleRestoreHistory(hist)}
                            className="min-h-[30px] px-2.5 py-1 rounded-md text-[11.5px] border inline-flex items-center gap-1"
                            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Geri Al</span>
                          </button>
                        )}
                      </div>
                      {isPreview && (
                        <p className="text-[11.5px] whitespace-pre-wrap break-words pt-1 border-t" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                          {displayContent.slice(0, 320) || 'Boş içerik'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[12px] m-0" style={{ color: 'var(--text-muted)' }}>
                Henüz kayıtlı kopya yok.
              </p>
            )}
          </div>
        </details>

        {onDeleteNote && (
          <button
            type="button"
            onClick={() => { onDeleteNote(note.id); onClose(); }}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border text-[13px] font-medium transition-colors"
            style={{ backgroundColor: 'var(--bad-soft)', borderColor: 'var(--bad-border)', color: 'var(--bad-strong)' }}
          >
            <Trash2 className="w-4 h-4" />
            <span>Çöpe Taşı</span>
          </button>
        )}
      </div>
      <TimeMachineModal
        isOpen={timeMachineOpen}
        onClose={() => setTimeMachineOpen(false)}
        note={note}
        onRestoreSnapshot={handleRestoreHistory}
      />
    </div>
  );

  if (compact && typeof document !== 'undefined') {
    return createPortal(
      <>
        <div className="studio-inspector-shade" onMouseDown={onClose} aria-hidden="true" />
        {panelNode}
      </>,
      document.body
    );
  }
  return panelNode;
};


