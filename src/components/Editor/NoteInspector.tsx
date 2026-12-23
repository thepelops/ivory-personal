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
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
        <h3 className="text-[15px] font-semibold tracking-tight flex items-center gap-2.5" style={{ color: 'var(--text-primary)' }}>
          <FileText className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
          <span>Not Özeti</span>
        </h3>
        <button
          onClick={onClose}
          aria-label="Not özetini kapat"
          className="w-10 h-10 sm:w-9 sm:h-9 inline-grid place-items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-6" style={{ paddingBottom: 'max(28px, var(--safe-bottom, 0px))', overscrollBehavior: 'contain' }}>
        {/* Calm Summary Card */}
        <section aria-label="Özet bilgiler">
          <div className="p-4 border space-y-2.5" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}>
            {isCanvas ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <span>{scene.length.toLocaleString('tr-TR')} nesne</span>
                <span className="opacity-35">·</span>
                <span>{drawingCount.toLocaleString('tr-TR')} çizim</span>
                {pdfPageCount > 0 && (
                  <>
                    <span className="opacity-35">·</span>
                    <span>{pdfPageCount} PDF sayfası</span>
                  </>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[14px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <span>{stats.words.toLocaleString('tr-TR')} kelime</span>
                <span className="opacity-35">·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 opacity-65" />
                  ~{stats.readTimeMinutes} dk okuma
                </span>
                <span className="opacity-35">·</span>
                <span>{stats.paragraphs} paragraf</span>
              </div>
            )}
            <div className="text-[12.5px] flex items-center justify-between gap-2" style={{ color: 'var(--text-muted)' }}>
              <span>Son düzenleme: {formatFriendlyTime(note.updatedAt)}</span>
              {!isCanvas && <span>{stats.chars.toLocaleString('tr-TR')} karakter</span>}
            </div>
          </div>
        </section>

        {/* Links Section */}
        <section className="space-y-3" aria-label="Bağlantılar">
          <div className="flex items-center justify-between">
            <h4 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <Link2 className="w-4 h-4 text-[var(--accent-primary)]" />
              <span>Bu nota bağlananlar</span>
            </h4>
            <span className="text-[12px] px-2 py-0.5 border tabular-nums" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
              {backlinks.length}
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {onManageLinks && (
              <button
                type="button"
                onClick={onManageLinks}
                className="w-full min-h-[42px] flex items-center justify-center gap-2 py-2 px-3.5 border text-[13px] font-semibold hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <Link2 className="w-4 h-4 text-[var(--accent-primary)]" />
                <span>Bağlantı ekle / yönet</span>
              </button>
            )}
            {onOpenGraph && (
              <button
                onClick={() => {
                  onOpenGraph();
                  onClose();
                }}
                className="w-full min-h-[42px] flex items-center justify-center gap-2 py-2 px-3.5 border text-[13px] font-medium hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--accent-primary)' }}
              >
                <Network className="w-4 h-4" />
                <span>Zihin Ağında Gör</span>
              </button>
            )}
          </div>

          {manualLinks.length > 0 && (
            <div className="pt-1 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-[12.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Bağlı çalışmalar
                </h4>
                <span className="text-[11px] px-2 py-0.5 border tabular-nums" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  {manualLinks.length}
                </span>
              </div>
              <div className="space-y-1.5">
                {manualLinks.map((link) => {
                  const kindLabel = getEntityLabel(getEntityKind(link));
                  return (
                    <button
                      key={link.id}
                      onClick={() => onSelectNote(link.id)}
                      className="w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 text-left border hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors group"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
                    >
                      <span className="min-w-0 flex items-center gap-2">
                        <span className="text-[9.5px] uppercase tracking-wider px-1.5 py-0.5 border shrink-0" style={{ borderColor: 'var(--border-subtle)', color: 'var(--accent-primary)' }}>{kindLabel}</span>
                        <span className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                          {getEntityDisplayTitle(link)}
                        </span>
                      </span>
                      <ArrowUpRight className="w-4 h-4 opacity-60 group-hover:text-[var(--accent-primary)] shrink-0 transition-colors" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            {backlinks.map((link) => (
              <button
                key={link.id}
                onClick={() => onSelectNote(link.id)}
                className="w-full min-h-[42px] flex items-center justify-between px-3.5 py-2.5 text-left border hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors group"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
              >
                <span className="text-[13.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                  {link.title || 'Başlıksız not'}
                </span>
                <ArrowUpRight className="w-4 h-4 opacity-60 group-hover:text-[var(--accent-primary)] shrink-0 transition-colors" />
              </button>
            ))}

            {backlinks.length === 0 && (
              <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Başka bir notta <code className="px-1 py-0.5 text-[12px] border" style={{ borderColor: 'var(--border-subtle)' }}>[[{note.title || 'Not Adı'}]]</code> yazdığında burada görünür.
              </p>
            )}
          </div>

          {outboundLinks.length > 0 && (
            <div className="pt-2 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Bağlı notlar
                </h4>
                <span className="text-[12px] px-2 py-0.5 border tabular-nums" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                  {outboundLinks.length}
                </span>
              </div>
              <div className="space-y-2">
                {outboundLinks.map((link) => (
                  <button
                    key={link.id}
                    onClick={() => onSelectNote(link.id)}
                    className="w-full min-h-[42px] flex items-center justify-between px-3.5 py-2.5 text-left border hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors group"
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
                  >
                    <span className="text-[13.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                      {link.title || 'Başlıksız not'}
                    </span>
                    <ArrowUpRight className="w-4 h-4 opacity-60 group-hover:text-[var(--accent-primary)] shrink-0 transition-colors" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Version Snapshots & Timeline */}
        <section className="space-y-3" aria-label="Anlık kopyalar ve geçmiş">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <History className="w-4 h-4 text-[var(--accent-primary)]" />
              <span>Anlık Kopyalar ({note.history?.length || 0}/{MAX_NOTE_SNAPSHOTS})</span>
            </h4>
            <button
              onClick={handleCreateManualSnapshot}
              disabled={note.isLocked}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                snapshotSuccess 
                  ? 'bg-[#16231a] text-[#8cd9a1] border-[#2d5237]'
                  : 'bg-[var(--accent-button)] text-[var(--on-accent)] hover:brightness-105 border-transparent'
              }`}
              title="Notun şu anki halini anlık kopya olarak kaydet"
            >
              {snapshotSuccess ? <Check className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
              <span>{snapshotSuccess ? 'Kaydedildi' : 'Anlık Kopya Al'}</span>
            </button>
          </div>
          <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Otomatik kopyalar 15 dakikada bir alınır (en fazla {MAX_NOTE_SNAPSHOTS}).
          </p>

          {Boolean(note.history?.length) && (
            <button
              onClick={() => setTimeMachineOpen(true)}
              className="w-full min-h-[40px] py-2 px-3.5 text-[13px] font-medium border flex items-center justify-center gap-2 hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              style={{ backgroundColor: 'var(--bg-card)', color: 'var(--accent-primary)', borderColor: 'var(--border-subtle)' }}
            >
              <Columns className="w-4 h-4" />
              <span>Sürümleri Karşılaştır</span>
            </button>
          )}

          <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {note.history && note.history.length > 0 ? (
              note.history.map((hist, idx) => {
                const isPreview = previewHistoryId === hist.id;
                const isExpanded = expandedFullTextId === hist.id;
                const isLockedEncrypted = hist.encrypted === true;
                const displayContent = isLockedEncrypted ? '[Şifrelenmiş Not Sürümü]' : (hist.content || '');
                const isLong = displayContent.length > 250;
                const isManual = hist.label?.includes('Manuel');
                const isBackup = hist.label?.includes('Geri');

                return (
                  <div
                    key={hist.id}
                    className={`border transition-colors ${
                      isPreview 
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-light)]/20' 
                        : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:border-[var(--accent-primary)]/50'
                    }`}
                  >
                    <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex flex-col gap-0.5 flex-1">
                        <div className="flex items-center gap-2">
                          <span 
                            className="inline-flex items-center gap-1 text-[12px] font-semibold shrink-0"
                            style={{ 
                              color: isManual
                                ? 'var(--accent-primary)'
                                : isBackup
                                  ? '#e2c9a0'
                                  : 'var(--text-secondary)' 
                            }}
                          >
                            {isManual ? <Camera className="w-3.5 h-3.5" /> : isBackup ? <Lock className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                            <span>{isManual ? 'Anlık Kopya' : isBackup ? 'Yedek' : (idx === 0 ? 'Son Kayıt' : 'Otomatik')}</span>
                          </span>
                        </div>
                        <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatFriendlyTime(hist.timestamp)} · {(hist.charCount ?? hist.content?.length ?? 0).toLocaleString('tr-TR')} karakter
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => {
                            setPreviewHistoryId(isPreview ? null : hist.id);
                            if (isPreview) setExpandedFullTextId(null);
                          }}
                          className={`min-h-[34px] px-2.5 py-1 border text-[12px] font-medium transition-colors inline-flex items-center gap-1 ${
                            isPreview
                              ? 'bg-[var(--accent-button)] text-[var(--on-accent)] border-transparent'
                              : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                          }`}
                          title={isPreview ? 'Önizlemeyi kapat' : 'İçeriği önizle'}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{isPreview ? 'Kapat' : 'Gör'}</span>
                        </button>
                        <button
                          onClick={() => handleRestoreHistory(hist)}
                          className="min-h-[34px] px-2.5 py-1 text-[12px] font-medium bg-[var(--bg-hover)] hover:bg-[var(--accent-button)] hover:text-[var(--on-accent)] border border-[var(--border-subtle)] hover:border-transparent text-[var(--text-primary)] transition-colors inline-flex items-center gap-1"
                          title="Bu sürüme geri dön"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Geri Al</span>
                        </button>
                      </div>
                    </div>

                    {isPreview && (
                      <div className="px-3 pb-3 pt-0.5 animate-fadeIn">
                        <div 
                          className="p-2.5 border text-[12.5px] leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap select-text"
                          style={{
                            backgroundColor: 'var(--bg-main)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)'
                          }}
                        >
                          {displayContent ? (
                            isExpanded || !isLong ? (
                              displayContent
                            ) : (
                              `${displayContent.slice(0, 250)}…`
                            )
                          ) : (
                            <em className="opacity-60">(Boş içerik)</em>
                          )}
                        </div>

                        {isLong && !isLockedEncrypted && (
                          <button
                            type="button"
                            onClick={() => setExpandedFullTextId(isExpanded ? null : hist.id)}
                            className="mt-1.5 text-[12.5px] font-semibold text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1"
                          >
                            {isExpanded ? (
                              <>Kısalt <ChevronUp className="w-3.5 h-3.5" /></>
                            ) : (
                              <>Tamamını Göster ({displayContent.length.toLocaleString('tr-TR')} karakter) <ChevronDown className="w-3.5 h-3.5" /></>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="p-4 text-center border border-dashed" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                <p className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}>Henüz kayıtlı sürüm yok</p>
                <p className="text-[12.5px] mt-1 leading-relaxed">
                  Önemli değişikliklerden önce “Anlık Kopya Al” ile bu notun kopyasını saklayabilirsin.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Accent Color & Folder Organization */}
        <section className="space-y-4 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }} aria-label="Düzenleme ve görünüm">
          {!isCanvas && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <h4 className="text-[13px] font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <Palette className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>Vurgu Rengi</span>
                </h4>
                {note.accentColor && (
                  <button
                    type="button"
                    onClick={handleClearColor}
                    className="text-[12px] font-medium px-2 py-0.5 border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                    style={{ color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
                  >
                    Rengi kaldır
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                {accentColors.map((c) => (
                  <button
                    key={c.color}
                    type="button"
                    onClick={() => handleColorChange(c.color)}
                    className={`w-7 h-7 border transition-transform hover:scale-105 ${
                      note.accentColor === c.color ? 'scale-105 ring-2 ring-[var(--accent-primary)] ring-offset-2 ring-offset-[#1c1c1c]' : ''
                    }`}
                    style={{ backgroundColor: c.color, borderColor: 'var(--border-subtle)' }}
                    title={note.accentColor === c.color ? `${c.label} (kaldırmak için tekrar tıkla)` : c.label}
                    aria-label={`Vurgu rengi: ${c.label}`}
                    aria-pressed={note.accentColor === c.color}
                  />
                ))}
              </div>
            </div>
          )}

          {(onMoveNote || onCreateFolder) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="inspector-folder-select"
                  className="text-[13px] font-semibold flex items-center gap-2"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <FolderOpen className="w-4 h-4" style={(() => { const f = folders.find(x => x.id === note.folderId); return f?.color ? { color: f.color } : { color: 'var(--accent-primary)' }; })()} />
                  <span>Klasör / Koleksiyon</span>
                </label>
                {onCreateFolder && !creatingFolder && (
                  <button
                    type="button"
                    onClick={() => setCreatingFolder(true)}
                    className="inline-flex items-center gap-1 text-[12px] font-medium px-2 py-0.5 border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                    style={{ color: 'var(--accent-primary)', backgroundColor: 'var(--bg-card)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Yeni klasör</span>
                  </button>
                )}
              </div>
              {onMoveNote && (
                <select
                  id="inspector-folder-select"
                  aria-label="Çalışma koleksiyonu"
                  value={note.folderId || ''}
                  onChange={event => onMoveNote(note.id, event.target.value || null)}
                  className="w-full min-h-[42px] px-3 py-2 border text-[13.5px] outline-none focus:border-[var(--accent-primary)]"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  <option value="">Klasörsüz</option>
                  {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                </select>
              )}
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
                    className="w-full min-h-[38px] px-3 py-1.5 border text-[13px] outline-none focus:border-[var(--accent-primary)] select-text"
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
                      className="min-h-[32px] px-2.5 py-1 text-[12px] font-medium border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] transition-colors"
                      style={{ color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
                    >
                      İptal
                    </button>
                    <button
                      type="button"
                      disabled={folderBusy || !newFolderName.trim()}
                      onClick={() => void handleCreateFolderSubmit()}
                      className="min-h-[32px] px-3 py-1 text-[12px] font-semibold border border-transparent bg-[var(--accent-button)] text-[var(--on-accent)] hover:brightness-105 disabled:opacity-50 transition-colors"
                    >
                      Oluştur
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Export, Screenshot & Security Actions */}
        <section className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }} aria-label="Dışa aktarma ve güvenlik">
          <button
            onClick={onOpenLockModal}
            disabled={note.mode === 'canvas'}
            className={`w-full min-h-[42px] flex items-center justify-between px-3.5 py-2.5 border text-[13.5px] font-medium transition-colors ${
              note.mode === 'canvas'
                ? 'opacity-50 cursor-not-allowed'
                : 'hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)]'
            }`}
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            title={note.mode === 'canvas' ? 'Tuval modundaki notlar kilitlenemez' : undefined}
          >
            <span className="flex items-center gap-2.5">
              {note.isLocked ? <Lock className="w-4 h-4 text-[var(--accent-primary)]" /> : <Unlock className="w-4 h-4 opacity-70" />}
              <span>{note.isLocked ? 'Şifre Koruması Açık' : 'Şifre ile Koru'}</span>
            </span>
            {note.mode === 'canvas' && (
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Tuvalde kapalı</span>
            )}
          </button>

          <button
            onClick={() => { if (isCanvas) document.querySelector<HTMLElement>('[aria-label="Tuvali PNG olarak indir"]')?.click(); else exportNoteAsMarkdown(note); }}
            className="w-full min-h-[42px] flex items-center justify-between px-3.5 py-2.5 border text-[13.5px] font-medium hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <span className="flex items-center gap-2.5">
              <Download className="w-4 h-4 opacity-75" />
              <span>{isCanvas ? 'Ekran Görüntüsü İndir (PNG)' : 'Markdown İndir (.md)'}</span>
            </span>
          </button>

          <button
            onClick={handlePrint}
            className="w-full min-h-[42px] flex items-center justify-between px-3.5 py-2.5 border text-[13.5px] font-medium hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <span className="flex items-center gap-2.5">
              <Printer className="w-4 h-4 opacity-75" />
              <span>Yazdır veya PDF Kaydet</span>
            </span>
          </button>

          {onDeleteNote && (
            <button
              onClick={() => { onDeleteNote(note.id); onClose(); }}
              className="w-full min-h-[42px] flex items-center gap-2.5 px-3.5 py-2.5 border text-[13.5px] font-medium transition-colors"
              style={{ backgroundColor: '#261616', borderColor: '#6b3535', color: '#e4a19a' }}
            >
              <Trash2 className="w-4 h-4" />
              <span>Çöpe Taşı</span>
            </button>
          )}
        </section>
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


