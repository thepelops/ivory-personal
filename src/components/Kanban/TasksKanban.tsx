import React, { useMemo, useCallback, useState } from 'react';
import { Note, ThemeType } from '../../types/note';
import { CheckCircle2, Circle, Clock, ArrowUpRight, CheckSquare, Sparkles, PanelLeft, Pencil, Check, X, ArrowRight, ArrowLeft } from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';
import confetti from 'canvas-confetti';
import { IvoryLogo } from '../IvoryLogo';
import { extractTasks, type ParsedTask } from '../../utils/tasks';

interface TasksKanbanProps {
  notes: Note[];
  onUpdateNote: (note: Note) => void;
  onSelectNote: (noteId: string) => void;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  theme?: ThemeType;
}

// Ham markdown işaretlerini (**, `, [[]]) temiz ve formatlanmış bileşenlere dönüştürür
const renderFormattedTaskText = (text: string) => {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*([^*]+)\*\*|`([^`]+)`|\[\[([^\]]+)\]\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.substring(lastIndex, match.index));
    }
    if (match[2]) {
      parts.push(
        <strong key={match.index} className="font-bold text-[var(--text-primary)]">
          {match[2]}
        </strong>
      );
    } else if (match[3]) {
      parts.push(
        <code
          key={match.index}
          className="px-1 py-0.5 text-[11px] bg-[var(--bg-main)] border border-[var(--border-subtle)] font-mono text-[var(--accent-primary)]"
        >
          {match[3]}
        </code>
      );
    } else if (match[4]) {
      parts.push(
        <span key={match.index} className="text-[var(--accent-primary)] font-semibold">
          {match[4]}
        </span>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex));
  }

  return parts.length > 0 ? parts : text;
};

export const TasksKanban: React.FC<TasksKanbanProps> = ({
  notes,
  onUpdateNote,
  onSelectNote,
  isSidebarOpen,
  onToggleSidebar,
  theme,
}) => {
  const tasks = useMemo(() => extractTasks(notes), [notes]);
  const [editing, setEditing] = useState<{ id: string; text: string; description: string } | null>(null);

  const triggerCompleteFeedback = useCallback(() => {
    soundEngine.playTaskComplete();
    window.dispatchEvent(new Event('ivory:task-complete'));
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      confetti({ particleCount: 50, spread: 70, origin: { y: 0.7 } });
    }
  }, []);

  const moveTaskStatus = useCallback((task: ParsedTask, targetStatus: ParsedTask['status']) => {
    if (task.status === targetStatus) return;
    const note = notes.find((n) => n.id === task.noteId);
    if (!note || note.isLocked) return;

    const lines = note.content.split('\n');
    const currentLine = lines[task.lineIndex];
    if (currentLine === undefined) return;

    const match = currentLine.match(/^(\s*[-*]\s+)\[[ xX]\]\s*(.*)$/);
    if (!match) return;
    const prefix = match[1];
    const body = match[2].replace(/\s*#inprogress\b/gi, '').trim();

    if (targetStatus === 'completed') {
      lines[task.lineIndex] = `${prefix}[x] ${body}`;
      triggerCompleteFeedback();
    } else if (targetStatus === 'inprogress') {
      const hasMarker = body.toLowerCase().includes('sürüyor');
      lines[task.lineIndex] = `${prefix}[ ] ${body}${hasMarker ? '' : ' #inprogress'}`.trimEnd();
      soundEngine.playActionChime('high');
    } else {
      lines[task.lineIndex] = `${prefix}[ ] ${body}`;
      soundEngine.playActionChime('low');
    }

    onUpdateNote({ ...note, content: lines.join('\n'), updatedAt: Date.now() });
  }, [notes, onUpdateNote, triggerCompleteFeedback]);

  const toggleTask = useCallback((task: ParsedTask) => {
    moveTaskStatus(task, task.completed ? 'todo' : 'completed');
  }, [moveTaskStatus]);

  const beginEdit = useCallback((task: ParsedTask) => {
    setEditing({ id: task.id, text: task.text, description: task.description || '' });
  }, []);

  const saveEdit = useCallback((task: ParsedTask) => {
    if (!editing || editing.id !== task.id) return;
    const nextText = editing.text.trim();
    if (!nextText) return;
    const note = notes.find((n) => n.id === task.noteId);
    if (!note || note.isLocked) return;

    const lines = note.content.split('\n');
    const currentLine = lines[task.lineIndex];
    if (currentLine === undefined) return;

    const prefixMatch = currentLine.match(/^(\s*[-*]\s+)\[[ xX]\]/);
    const prefix = prefixMatch ? prefixMatch[1] : '- ';
    const checked = task.completed ? 'x' : ' ';
    const inProgressTag = task.status === 'inprogress' && !nextText.toLowerCase().includes('#inprogress') && !nextText.toLowerCase().includes('sürüyor')
      ? ' #inprogress'
      : '';
    lines[task.lineIndex] = `${prefix}[${checked}] ${nextText}${inProgressTag}`;

    const nextDesc = editing.description.trim();
    const isQuickTask = note.tags.includes('quick-task') && task.lineIndex === 0;
    let content: string;
    if (isQuickTask) {
      content = `${lines[0]}${nextDesc ? `\n\n${nextDesc}` : ''}`;
    } else {
      if (task.lineIndex + 1 < lines.length && /^> Açıklama: /.test(lines[task.lineIndex + 1])) {
        lines.splice(task.lineIndex + 1, 1);
      }
      if (nextDesc) {
        lines.splice(task.lineIndex + 1, 0, `> Açıklama: ${nextDesc.replace(/\r?\n+/g, ' ')}`);
      }
      content = lines.join('\n');
    }

    onUpdateNote({
      ...note,
      ...(isQuickTask ? { title: nextText } : {}),
      content,
      updatedAt: Date.now(),
    });
    soundEngine.playActionChime('high');
    setEditing(null);
  }, [editing, notes, onUpdateNote]);

  const todoTasks = tasks.filter((t) => t.status === 'todo');
  const inProgressTasks = tasks.filter((t) => t.status === 'inprogress');
  const completedTasks = tasks.filter((t) => t.status === 'completed');

  const renderTaskCard = (task: ParsedTask) => {
    const isEditing = editing?.id === task.id;
    const isDone = task.status === 'completed';

    return (
      <div
        key={task.id}
        className={`p-3.5 border transition-colors group hover:border-[var(--accent-primary)] ${isDone ? 'opacity-80 hover:opacity-100' : ''}`}
        style={{
          backgroundColor: 'var(--bg-main)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {isEditing ? (
          <div className="space-y-2">
            <input
              type="text"
              value={editing.text}
              onChange={(e) => setEditing((prev) => prev ? { ...prev, text: e.target.value } : null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); saveEdit(task); }
                else if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
              }}
              aria-label="Görev başlığı"
              placeholder="Görev metni…"
              autoFocus
              className="w-full px-2 py-1 text-xs border bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            <textarea
              value={editing.description}
              onChange={(e) => setEditing((prev) => prev ? { ...prev, description: e.target.value } : null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
              }}
              aria-label="Görev açıklaması"
              placeholder="Açıklama (isteğe bağlı)…"
              rows={2}
              className="w-full px-2 py-1 text-[11px] border bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] resize-y"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-2 py-1 text-[11px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1"
              >
                <X className="w-3 h-3" />
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => saveEdit(task)}
                disabled={!editing.text.trim()}
                className="px-2 py-1 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent-button)', color: 'var(--on-accent)' }}
              >
                <Check className="w-3 h-3" />
                Kaydet
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start gap-2.5">
              <button
                type="button"
                onClick={() => toggleTask(task)}
                className={`mt-0.5 transition-colors shrink-0 ${
                  task.status === 'completed'
                    ? 'text-[#8cd9a1]'
                    : task.status === 'inprogress'
                      ? 'text-[var(--accent-primary)] hover:opacity-80'
                      : 'text-[var(--text-muted)] hover:text-[var(--accent-primary)]'
                }`}
                title={isDone ? 'Görevi Geri Al' : 'Tamamla'}
                aria-label={isDone ? 'Görevi Geri Al' : 'Tamamla'}
              >
                {task.status === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : task.status === 'inprogress' ? (
                  <Clock className="w-4 h-4" />
                ) : (
                  <Circle className="w-4 h-4" />
                )}
              </button>
              <div className="flex-1 min-w-0">
                <div
                  className={`text-xs leading-relaxed font-normal break-words ${
                    isDone ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {renderFormattedTaskText(task.text)}
                </div>
                {task.description && (
                  <p className="mt-1.5 text-[11px] text-[var(--text-secondary)] leading-snug whitespace-pre-wrap break-words border-l-2 border-[var(--border-subtle)] pl-2">
                    {task.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => beginEdit(task)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0"
                title="Görevi Düzenle"
                aria-label="Görevi Düzenle"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              className="mt-2.5 pt-2 border-t flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => onSelectNote(task.noteId)}
                className="text-[10px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] flex items-center gap-1 transition-colors truncate max-w-[180px]"
                title="Notu Aç"
              >
                <span className="truncate">{task.noteTitle}</span>
                <ArrowUpRight className="w-2.5 h-2.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>

              <div className="flex items-center gap-1 shrink-0">
                {task.status === 'todo' && (
                  <button
                    type="button"
                    onClick={() => moveTaskStatus(task, 'inprogress')}
                    className="min-h-[36px] px-2.5 py-1 text-xs sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[10px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] inline-flex items-center gap-1 transition-colors"
                    title="Üzerinde Çalışılana Taşı"
                  >
                    <span>Sürüyor</span>
                    <ArrowRight className="w-2.5 h-2.5" />
                  </button>
                )}
                {task.status === 'inprogress' && (
                  <button
                    type="button"
                    onClick={() => moveTaskStatus(task, 'todo')}
                    className="min-h-[36px] px-2.5 py-1 text-xs sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[10px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors"
                    title="Yapılacaklara Geri Taşı"
                  >
                    <ArrowLeft className="w-2.5 h-2.5" />
                    <span>Bekleyen</span>
                  </button>
                )}
                {task.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => moveTaskStatus(task, 'inprogress')}
                    className="min-h-[36px] px-2.5 py-1 text-xs sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[10px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] inline-flex items-center gap-1 transition-colors"
                    title="Üzerinde Çalışılana Al"
                  >
                    <ArrowLeft className="w-2.5 h-2.5" />
                    <span>Sürüyor</span>
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="studio-kanban h-full flex flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg-main)' }}>
      {onToggleSidebar && !isSidebarOpen && (
        <header
          className="sticky top-0 z-30 px-4 sm:px-6 py-2.5 border-b flex items-center justify-between shrink-0"
          style={{
            backgroundColor: '#141414',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-2">
            <button
              onClick={onToggleSidebar}
              className="p-1.5 sm:p-2 border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-center shrink-0"
              title="Menüyü Aç (Ctrl+B)"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <IvoryLogo size={24} theme={theme} />
              <span className="text-[var(--text-muted)] text-xs hidden sm:inline">/</span>
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Görevler &amp; Kanban
              </span>
            </div>
          </div>
        </header>
      )}

      <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8" style={{ paddingBottom: 'max(24px, var(--safe-bottom, 0px))' }}>
        <div className="max-w-7xl mx-auto w-full">
          <div className="mb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-semibold text-[var(--text-primary)] flex items-center gap-2 tracking-tight">
                <CheckSquare className="w-5 h-5 text-[var(--accent-primary)]" />
                Görevler &amp; Kanban Panosu
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Tüm notlarınızdaki kontrol listeleri otomatik olarak burada toplanır ve senkronize edilir.
              </p>
            </div>
            <div
              className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border shrink-0"
              style={{
                backgroundColor: 'var(--bg-active)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--accent-primary)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{completedTasks.length} / {tasks.length} Tamamlandı</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 lg:gap-6 items-start">
            {/* Column 1: To Do */}
            <div
              className="p-4 sm:p-5 border transition-colors"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="flex items-center justify-between pb-3 mb-3.5 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[#e2c9a0]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Yapılacaklar
                  </h3>
                </div>
                <span
                  className="text-xs font-mono px-2 py-0.5 font-semibold border"
                  style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  {todoTasks.length}
                </span>
              </div>

              <div className="space-y-2.5">
                {todoTasks.map(renderTaskCard)}

                {todoTasks.length === 0 && (
                  <div className="py-8 px-4 text-center border border-dashed border-[var(--border-subtle)] bg-[var(--bg-main)] flex flex-col items-center justify-center gap-1.5">
                    <CheckSquare className="w-5 h-5 text-[var(--text-muted)] opacity-40" />
                    <p className="text-xs text-[var(--text-muted)] font-medium">Bekleyen görev bulunmuyor.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Column 2: In Progress */}
            <div
              className="p-4 sm:p-5 border transition-colors"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="flex items-center justify-between pb-3 mb-3.5 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[var(--accent-primary)]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Üzerinde Çalışılan
                  </h3>
                </div>
                <span
                  className="text-xs font-mono px-2 py-0.5 font-semibold border"
                  style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  {inProgressTasks.length}
                </span>
              </div>

              <div className="space-y-2.5">
                {inProgressTasks.map(renderTaskCard)}

                {inProgressTasks.length === 0 && (
                  <div className="py-8 px-4 text-center border border-dashed border-[var(--border-subtle)] bg-[var(--bg-main)] flex flex-col items-center justify-center gap-1.5">
                    <Clock className="w-5 h-5 text-[var(--text-muted)] opacity-40" />
                    <p className="text-xs text-[var(--text-muted)] font-medium">Aktif üzerinde çalışılan görev yok.</p>
                    <p className="text-[10px] text-[var(--text-muted)] opacity-70">Notlardaki #inprogress etiketli görevler burada listelenir</p>
                  </div>
                )}
              </div>
            </div>

            {/* Column 3: Completed */}
            <div
              className="p-4 sm:p-5 border transition-colors"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="flex items-center justify-between pb-3 mb-3.5 border-b"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[#8cd9a1]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Tamamlananlar
                  </h3>
                </div>
                <span
                  className="text-xs font-mono px-2 py-0.5 font-semibold border"
                  style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  {completedTasks.length}
                </span>
              </div>

              <div className="space-y-2.5">
                {completedTasks.map(renderTaskCard)}

                {completedTasks.length === 0 && (
                  <div className="py-8 px-4 text-center border border-dashed border-[var(--border-subtle)] bg-[var(--bg-main)] flex flex-col items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-5 h-5 text-[var(--text-muted)] opacity-40" />
                    <p className="text-xs text-[var(--text-muted)] font-medium">Henüz tamamlanan görev yok.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
