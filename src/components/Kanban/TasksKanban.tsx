import React, { useMemo, useCallback, useState, useRef, useEffect } from 'react';
import { Note, ThemeType } from '../../types/note';
import { CheckCircle2, Clock, ArrowUpRight, CheckSquare, Sparkles, PanelLeft, Pencil, Check, X, ArrowRight, ArrowLeft, GripVertical } from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';
import confetti from 'canvas-confetti';
import { IvoryLogo } from '../IvoryLogo';
import { extractTasks, type ParsedTask } from '../../utils/tasks';

type TaskStatus = ParsedTask['status'];

interface DragState {
  task: ParsedTask;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
  pointerId: number;
}

interface PendingDrag {
  task: ParsedTask;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  pointerId: number;
  pointerType: string;
  fromHandle: boolean;
  timerId: ReturnType<typeof setTimeout> | null;
}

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
          className="px-1 py-0.5 text-[11px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-[var(--radius-xs)] font-mono text-[var(--text-strong)]"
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

function findColumnAtPoint(clientX: number, clientY: number): TaskStatus | null {
  if (typeof document.elementsFromPoint !== 'function') return null;
  const elements = document.elementsFromPoint(clientX, clientY);
  for (const el of elements) {
    const col = (el as HTMLElement).dataset?.kanbanColumn;
    if (col === 'todo' || col === 'inprogress' || col === 'completed') {
      return col;
    }
  }
  return null;
}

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
  const [draggingTask, setDraggingTask] = useState<DragState | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskStatus | null>(null);

  const pendingRef = useRef<PendingDrag | null>(null);
  const draggingRef = useRef<DragState | null>(null);
  const dragOverRef = useRef<TaskStatus | null>(null);

  const triggerCompleteFeedback = useCallback(() => {
    soundEngine.playTaskComplete();
    window.dispatchEvent(new Event('ivory:task-complete'));
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      confetti({ particleCount: 50, spread: 70, origin: { y: 0.7 } });
    }
  }, []);

  const moveTaskStatus = useCallback((task: ParsedTask, targetStatus: TaskStatus) => {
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

  const moveTaskStatusRef = useRef(moveTaskStatus);
  useEffect(() => {
    moveTaskStatusRef.current = moveTaskStatus;
  }, [moveTaskStatus]);

  const clearPendingTimer = useCallback(() => {
    if (pendingRef.current?.timerId) {
      clearTimeout(pendingRef.current.timerId);
      pendingRef.current.timerId = null;
    }
  }, []);

  const resetDrag = useCallback(() => {
    clearPendingTimer();
    pendingRef.current = null;
    draggingRef.current = null;
    dragOverRef.current = null;
    setDraggingTask(null);
    setDragOverColumn(null);
  }, [clearPendingTimer]);

  const activateDrag = useCallback((pending: PendingDrag, clientX: number, clientY: number) => {
    clearPendingTimer();
    const nextDrag: DragState = {
      task: pending.task,
      x: clientX,
      y: clientY,
      offsetX: pending.offsetX,
      offsetY: pending.offsetY,
      width: pending.width,
      pointerId: pending.pointerId,
    };
    draggingRef.current = nextDrag;
    pendingRef.current = null;
    const col = findColumnAtPoint(clientX, clientY);
    dragOverRef.current = col;
    setDraggingTask(nextDrag);
    setDragOverColumn(col);
  }, [clearPendingTimer]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const active = draggingRef.current;
      if (active) {
        if (e.pointerId !== active.pointerId) return;
        e.preventDefault();
        const updated: DragState = { ...active, x: e.clientX, y: e.clientY };
        draggingRef.current = updated;
        setDraggingTask(updated);
        const col = findColumnAtPoint(e.clientX, e.clientY);
        if (col !== dragOverRef.current) {
          dragOverRef.current = col;
          setDragOverColumn(col);
        }
        return;
      }

      const pending = pendingRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;
      const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);

      // Dokunmatik kart gövdesinde long-press beklerken parmak > 8px kayarsa iptal et (normal scroll çalışsın)
      if (!pending.fromHandle && pending.pointerType !== 'mouse') {
        if (dist > 8) {
          clearPendingTimer();
          pendingRef.current = null;
        }
        return;
      }

      // Mouse veya tutamak üzerinde >= 6px hareket → sürüklemeyi başlat
      if (dist >= 6) {
        e.preventDefault();
        activateDrag(pending, e.clientX, e.clientY);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const active = draggingRef.current;
      if (active && e.pointerId === active.pointerId) {
        const dropCol = findColumnAtPoint(e.clientX, e.clientY) ?? dragOverRef.current;
        if (dropCol && dropCol !== active.task.status) {
          moveTaskStatusRef.current(active.task, dropCol);
        }
        resetDrag();
        return;
      }
      if (pendingRef.current && e.pointerId === pendingRef.current.pointerId) {
        clearPendingTimer();
        pendingRef.current = null;
      }
    };

    const handlePointerCancel = (e: PointerEvent) => {
      if (draggingRef.current && e.pointerId === draggingRef.current.pointerId) {
        resetDrag();
      } else if (pendingRef.current && e.pointerId === pendingRef.current.pointerId) {
        clearPendingTimer();
        pendingRef.current = null;
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      clearPendingTimer();
    };
  }, [activateDrag, clearPendingTimer, resetDrag]);

  // Sürükleme aktifken metin seçimini ve sayfa kaydırmasını sakin tut
  useEffect(() => {
    if (!draggingTask) return;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.userSelect = prevUserSelect;
    };
  }, [draggingTask]);

  const startPendingDrag = useCallback((
    e: React.PointerEvent<HTMLElement>,
    task: ParsedTask,
    cardEl: HTMLElement | null,
    fromHandle: boolean,
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!cardEl) return;

    const target = e.target as HTMLElement | null;
    if (!fromHandle && target?.closest('button, input, textarea, select, a, [data-no-drag="true"]')) {
      return;
    }

    if (fromHandle) {
      e.stopPropagation();
    }

    clearPendingTimer();
    const rect = cardEl.getBoundingClientRect();
    const pending: PendingDrag = {
      task,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: Math.min(Math.max(e.clientX - rect.left, 16), Math.max(rect.width - 16, 16)),
      offsetY: Math.min(Math.max(e.clientY - rect.top, 12), Math.max(rect.height - 12, 12)),
      width: Math.min(Math.max(rect.width, 220), 380),
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      fromHandle,
      timerId: null,
    };

    if (!fromHandle && e.pointerType !== 'mouse') {
      pending.timerId = setTimeout(() => {
        if (pendingRef.current && pendingRef.current.pointerId === pending.pointerId) {
          activateDrag(pendingRef.current, pending.startX, pending.startY);
        }
      }, 180);
    }

    pendingRef.current = pending;
  }, [activateDrag, clearPendingTimer]);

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

  const renderCheckbox = (status: TaskStatus) => {
    if (status === 'completed') {
      return (
        <span
          className="rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors"
          style={{
            width: '20px',
            height: '20px',
            backgroundColor: 'var(--good)',
            borderColor: 'var(--good)',
            color: 'var(--on-accent)',
          }}
        >
          <Check style={{ width: '13px', height: '13px' }} strokeWidth={3} />
        </span>
      );
    }
    if (status === 'inprogress') {
      return (
        <span
          className="rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors"
          style={{
            width: '20px',
            height: '20px',
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent-primary)',
          }}
        >
          <span
            className="rounded-[2px]"
            style={{ width: '8px', height: '8px', backgroundColor: 'var(--accent-primary)' }}
          />
        </span>
      );
    }
    return (
      <span
        className="rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors group-hover/check:border-[var(--accent-primary)]"
        style={{
          width: '20px',
          height: '20px',
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
        }}
      />
    );
  };

  const renderTaskCard = (task: ParsedTask) => {
    const isEditing = editing?.id === task.id;
    const isDone = task.status === 'completed';
    const isBeingDragged = draggingTask?.task.id === task.id;

    return (
      <div
        key={task.id}
        onPointerDown={!isEditing ? (e) => startPendingDrag(e, task, e.currentTarget, false) : undefined}
        className={`p-3.5 border rounded-[var(--radius-sm)] transition-[opacity,color,background-color,border-color] group ${
          isBeingDragged
            ? 'opacity-35 border-dashed border-[var(--accent-primary)]'
            : `hover:border-[var(--accent-border)] ${isDone ? 'opacity-80 hover:opacity-100' : ''} ${!isEditing ? 'cursor-grab active:cursor-grabbing' : ''}`
        }`}
        style={{
          backgroundColor: 'var(--bg-main)',
          borderColor: isBeingDragged ? 'var(--accent-primary)' : 'var(--border-subtle)',
        }}
      >
        {isEditing ? (
          <div className="space-y-2" data-no-drag="true">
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
              className="w-full px-2.5 py-1.5 text-sm border bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] rounded-[var(--radius-xs)]"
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
              className="w-full px-2.5 py-1.5 text-xs border bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] rounded-[var(--radius-xs)] resize-y"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-2.5 py-1 text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 rounded-[var(--radius-xs)]"
              >
                <X className="w-3 h-3" />
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => saveEdit(task)}
                disabled={!editing.text.trim()}
                className="px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 rounded-[var(--radius-xs)]"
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
                className="group/check mt-0.5 shrink-0 cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--accent-primary)] rounded-[4px]"
                title={isDone ? 'Görevi Geri Al' : 'Tamamla'}
                aria-label={isDone ? 'Görevi Geri Al' : 'Tamamla'}
              >
                {renderCheckbox(task.status)}
              </button>
              <div className="flex-1 min-w-0">
                <div
                  style={{ fontSize: '14.5px', lineHeight: 1.5 }}
                  className={`font-medium break-words ${
                    isDone ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {renderFormattedTaskText(task.text)}
                </div>
                {task.description && (
                  <p
                    style={{ fontSize: '12.5px', lineHeight: 1.45 }}
                    className="mt-1.5 text-[var(--text-secondary)] whitespace-pre-wrap break-words border-l-2 border-[var(--border-subtle)] pl-2"
                  >
                    {task.description}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-0.5 shrink-0 -mr-1">
                <button
                  type="button"
                  onClick={() => beginEdit(task)}
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0 cursor-pointer"
                  title="Görevi Düzenle"
                  aria-label="Görevi Düzenle"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-drag-handle="true"
                  onPointerDown={(e) => {
                    const cardEl = e.currentTarget.closest('[data-task-card="true"]') as HTMLElement | null;
                    startPendingDrag(e, task, cardEl, true);
                  }}
                  style={{ touchAction: 'none' }}
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-70 sm:opacity-45 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0 cursor-grab active:cursor-grabbing"
                  title="Sütunlar arasında taşımak için sürükle"
                  aria-label="Görevi sürükle"
                >
                  <GripVertical className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              className="mt-2.5 pt-2 border-t flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => onSelectNote(task.noteId)}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] flex items-center gap-1 transition-colors truncate max-w-[180px] cursor-pointer"
                title="Notu Aç"
              >
                <span className="truncate">{task.noteTitle}</span>
                <ArrowUpRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>

              <div className="flex items-center gap-1 shrink-0">
                {task.status === 'todo' && (
                  <button
                    type="button"
                    onClick={() => moveTaskStatus(task, 'inprogress')}
                    className="min-h-[34px] px-2.5 py-1 text-xs sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[10.5px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] inline-flex items-center gap-1 transition-colors rounded-[var(--radius-xs)] cursor-pointer"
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
                    className="min-h-[34px] px-2.5 py-1 text-xs sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[10.5px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 transition-colors rounded-[var(--radius-xs)] cursor-pointer"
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
                    className="min-h-[34px] px-2.5 py-1 text-xs sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[10.5px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] inline-flex items-center gap-1 transition-colors rounded-[var(--radius-xs)] cursor-pointer"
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

  const columns: {
    key: TaskStatus;
    title: string;
    dotClass: string;
    items: ParsedTask[];
    emptyIcon: React.ReactNode;
    emptyTitle: string;
    emptySub?: string;
  }[] = [
    {
      key: 'todo',
      title: 'Yapılacaklar',
      dotClass: 'bg-[var(--warn)]',
      items: todoTasks,
      emptyIcon: <CheckSquare className="w-5 h-5 text-[var(--text-muted)] opacity-40" />,
      emptyTitle: 'Bekleyen görev bulunmuyor.',
    },
    {
      key: 'inprogress',
      title: 'Üzerinde Çalışılan',
      dotClass: 'bg-[var(--accent-primary)]',
      items: inProgressTasks,
      emptyIcon: <Clock className="w-5 h-5 text-[var(--text-muted)] opacity-40" />,
      emptyTitle: 'Aktif üzerinde çalışılan görev yok.',
      emptySub: 'Notlardaki #inprogress etiketli veya buraya sürüklenen görevler listelenir.',
    },
    {
      key: 'completed',
      title: 'Tamamlananlar',
      dotClass: 'bg-[var(--good)]',
      items: completedTasks,
      emptyIcon: <CheckCircle2 className="w-5 h-5 text-[var(--text-muted)] opacity-40" />,
      emptyTitle: 'Henüz tamamlanan görev yok.',
    },
  ];

  return (
    <div className="studio-kanban h-full flex flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg-main)' }}>
      {onToggleSidebar && !isSidebarOpen && (
        <header
          className="sticky top-0 z-30 px-4 sm:px-6 py-2.5 border-b flex items-center justify-between shrink-0"
          style={{
            backgroundColor: 'var(--bg-sidebar)',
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
              <p className="text-xs sm:text-[13px] text-[var(--text-muted)] mt-1">
                Tüm notlarındaki kontrol listeleri burada toplanır. Kartları sürükleyerek sütunlar arasında taşıyabilir veya sol kutucuktan tamamlayabilirsin.
              </p>
            </div>
            <div
              className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded-[var(--radius-sm)] shrink-0"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent-border)',
                color: 'var(--accent-primary)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{completedTasks.length} / {tasks.length} Tamamlandı</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 lg:gap-6 items-start">
            {columns.map((col) => {
              const isDropTarget = Boolean(
                draggingTask && dragOverColumn === col.key && draggingTask.task.status !== col.key,
              );
              return (
                <div
                  key={col.key}
                  data-kanban-column={col.key}
                  className="p-4 sm:p-5 border rounded-[var(--radius-sm)] transition-[opacity,color,background-color,border-color]"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: isDropTarget ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    boxShadow: isDropTarget ? 'inset 0 0 0 1px var(--accent-primary)' : undefined,
                  }}
                >
                  <div
                    className="flex items-center justify-between pb-3 mb-3.5 border-b"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-[var(--radius-xs)] ${col.dotClass}`} />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                        {col.title}
                      </h3>
                    </div>
                    <span
                      className="text-xs font-mono px-2 py-0.5 font-semibold border rounded-[var(--radius-xs)]"
                      style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}
                    >
                      {col.items.length}
                    </span>
                  </div>

                  {isDropTarget && (
                    <div
                      className="mb-2.5 py-2 px-3 border border-dashed rounded-[var(--radius-sm)] text-center text-xs font-medium"
                      style={{
                        borderColor: 'var(--accent-primary)',
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      Buraya bırak
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {col.items.map((task) => (
                      <div key={task.id} data-task-card="true">
                        {renderTaskCard(task)}
                      </div>
                    ))}

                    {col.items.length === 0 && !isDropTarget && (
                      <div className="py-8 px-4 text-center border border-dashed border-[var(--border-subtle)] bg-[var(--bg-main)] flex flex-col items-center justify-center gap-1.5 rounded-[var(--radius-sm)]">
                        {col.emptyIcon}
                        <p className="text-xs text-[var(--text-muted)] font-medium">{col.emptyTitle}</p>
                        {col.emptySub && (
                          <p className="text-[11px] text-[var(--text-muted)] opacity-70">{col.emptySub}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sürüklenen kartın imleç/parmak takip eden önizlemesi */}
      {draggingTask && (
        <div
          aria-hidden="true"
          className="fixed z-50 pointer-events-none p-3.5 rounded-[var(--radius-sm)] flex items-start gap-2.5"
          style={{
            left: `${Math.min(Math.max(draggingTask.x - draggingTask.offsetX, 8), Math.max(window.innerWidth - draggingTask.width - 8, 8))}px`,
            top: `${Math.min(Math.max(draggingTask.y - draggingTask.offsetY, 8), Math.max(window.innerHeight - 90, 8))}px`,
            width: `${draggingTask.width}px`,
            backgroundColor: 'var(--bg-card)',
            border: '1.5px solid var(--accent-primary)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          {renderCheckbox(draggingTask.task.status)}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium leading-relaxed text-[var(--text-primary)] break-words line-clamp-2">
              {renderFormattedTaskText(draggingTask.task.text)}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
              {draggingTask.task.noteTitle}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
