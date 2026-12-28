import React, { useMemo, useCallback, useState, useRef, useEffect } from 'react';
import { Note, ThemeType } from '../../types/note';
import {
  CheckCircle2,
  Clock,
  ArrowUpRight,
  CheckSquare,
  PanelLeft,
  Pencil,
  Check,
  X,
  ArrowRight,
  ArrowLeft,
  GripVertical,
  Plus,
  Trash2,
  Calendar,
  SlidersHorizontal,
  Link2,
} from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';
import confetti from 'canvas-confetti';
import { IvoryLogo } from '../IvoryLogo';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import {
  mergeUnifiedTasks,
  MAX_TASK_TITLE_LENGTH,
  MAX_TASK_DESCRIPTION_LENGTH,
  type CreateTaskInput,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
  type UnifiedTaskItem,
} from '../../utils/tasks';

interface DragState {
  task: UnifiedTaskItem;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
  pointerId: number;
}

interface PendingDrag {
  task: UnifiedTaskItem;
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

interface TaskDialogState {
  mode: 'create' | 'edit';
  taskId?: string;
  title: string;
  description: string;
  status: TaskStatus;
  dueDate: string;
  priority: '' | TaskPriority;
  linkedNoteId: string;
}

export interface TasksKanbanProps {
  notes: Note[];
  onUpdateNote: (note: Note) => void;
  onSelectNote: (noteId: string) => void;
  tasks?: TaskRecord[];
  onCreateTask?: (input: CreateTaskInput) => void | Promise<unknown>;
  onUpdateTask?: (id: string, patch: Partial<Omit<TaskRecord, 'id' | 'createdAt'>>) => void | Promise<unknown>;
  onDeleteTask?: (id: string) => void | Promise<unknown>;
  isSidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  theme?: ThemeType;
}

const PRIORITY_META: Record<TaskPriority, { label: string; bg: string; border: string; color: string }> = {
  high: {
    label: 'Yüksek',
    bg: 'var(--bad-soft)',
    border: 'var(--bad-border)',
    color: 'var(--bad-strong)',
  },
  medium: {
    label: 'Orta',
    bg: 'var(--warn-soft)',
    border: 'var(--warn-border)',
    color: 'var(--warn)',
  },
  low: {
    label: 'Düşük',
    bg: 'var(--bg-elevated)',
    border: 'var(--border-subtle)',
    color: 'var(--text-secondary)',
  },
};

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const [, month, day] = parts;
  const months = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const idx = Number(month) - 1;
  const label = months[idx] || month;
  return `${Number(day)} ${label}`;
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
  tasks: taskRecords = [],
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  isSidebarOpen,
  onToggleSidebar,
  theme,
}) => {
  const items = useMemo(() => mergeUnifiedTasks(taskRecords, notes), [taskRecords, notes]);
  const linkableNotes = useMemo(
    () => notes.filter(n => !n.isTrashed && n.kind !== 'notebook-page').sort((a, b) => b.updatedAt - a.updatedAt),
    [notes],
  );
  const todayIso = useMemo(() => getTodayIso(), []);

  const [quickTitle, setQuickTitle] = useState('');
  const [dialog, setDialog] = useState<TaskDialogState | null>(null);
  const [mobileTab, setMobileTab] = useState<TaskStatus>('todo');
  const [editingNoteTask, setEditingNoteTask] = useState<{ id: string; text: string; description: string } | null>(null);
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

  const handleQuickAdd = useCallback((e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!onCreateTask) return;
    const title = quickTitle.trim();
    if (!title) return;
    void onCreateTask({ title, status: 'todo' });
    setQuickTitle('');
    setMobileTab('todo');
    soundEngine.playActionChime('high');
  }, [onCreateTask, quickTitle]);

  const openCreateDialog = useCallback((defaultStatus: TaskStatus = 'todo') => {
    setDialog({
      mode: 'create',
      title: quickTitle.trim(),
      description: '',
      status: defaultStatus,
      dueDate: '',
      priority: '',
      linkedNoteId: '',
    });
  }, [quickTitle]);

  const openEditDialog = useCallback((task: UnifiedTaskItem) => {
    if (task.source === 'task' && task.taskRecord) {
      const rec = task.taskRecord;
      setDialog({
        mode: 'edit',
        taskId: rec.id,
        title: rec.title,
        description: rec.description || '',
        status: rec.status,
        dueDate: rec.dueDate || '',
        priority: rec.priority || '',
        linkedNoteId: rec.linkedNoteId || '',
      });
      return;
    }
    setEditingNoteTask({ id: task.id, text: task.title, description: task.description || '' });
  }, []);

  const handleDialogSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    if (!dialog) return;
    const title = dialog.title.trim();
    if (!title) return;

    if (dialog.mode === 'create' && onCreateTask) {
      void onCreateTask({
        title,
        ...(dialog.description.trim() ? { description: dialog.description.trim() } : {}),
        status: dialog.status,
        ...(dialog.dueDate ? { dueDate: dialog.dueDate } : {}),
        ...(dialog.priority ? { priority: dialog.priority } : {}),
        ...(dialog.linkedNoteId ? { linkedNoteId: dialog.linkedNoteId } : {}),
      });
      setQuickTitle('');
      setMobileTab(dialog.status);
      if (dialog.status === 'completed') triggerCompleteFeedback();
      else soundEngine.playActionChime('high');
    } else if (dialog.mode === 'edit' && dialog.taskId && onUpdateTask) {
      const prevTask = taskRecords.find(t => t.id === dialog.taskId);
      void onUpdateTask(dialog.taskId, {
        title,
        description: dialog.description.trim(),
        status: dialog.status,
        dueDate: dialog.dueDate || undefined,
        priority: dialog.priority || undefined,
        linkedNoteId: dialog.linkedNoteId || undefined,
      });
      if (prevTask && prevTask.status !== 'completed' && dialog.status === 'completed') {
        triggerCompleteFeedback();
      } else {
        soundEngine.playActionChime('high');
      }
    }

    setDialog(null);
  }, [dialog, onCreateTask, onUpdateTask, taskRecords, triggerCompleteFeedback]);

  const moveTaskStatus = useCallback((task: UnifiedTaskItem, targetStatus: TaskStatus) => {
    if (task.status === targetStatus) return;

    if (task.source === 'task') {
      if (!onUpdateTask) return;
      void onUpdateTask(task.id, { status: targetStatus });
      if (targetStatus === 'completed') triggerCompleteFeedback();
      else if (targetStatus === 'inprogress') soundEngine.playActionChime('high');
      else soundEngine.playActionChime('low');
      return;
    }

    if (!task.noteId || task.lineIndex === undefined) return;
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
  }, [notes, onUpdateNote, onUpdateTask, triggerCompleteFeedback]);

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

      if (!pending.fromHandle && pending.pointerType !== 'mouse') {
        if (dist > 8) {
          clearPendingTimer();
          pendingRef.current = null;
        }
        return;
      }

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
    task: UnifiedTaskItem,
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

  const toggleTask = useCallback((task: UnifiedTaskItem) => {
    moveTaskStatus(task, task.completed ? 'todo' : 'completed');
  }, [moveTaskStatus]);

  const saveNoteTaskEdit = useCallback((task: UnifiedTaskItem) => {
    if (!editingNoteTask || editingNoteTask.id !== task.id || task.source !== 'note') return;
    if (!task.noteId || task.lineIndex === undefined) return;
    const nextText = editingNoteTask.text.trim();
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

    const nextDesc = editingNoteTask.description.trim();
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
    setEditingNoteTask(null);
  }, [editingNoteTask, notes, onUpdateNote]);

  const todoTasks = items.filter((t) => t.status === 'todo');
  const inProgressTasks = items.filter((t) => t.status === 'inprogress');
  const completedTasks = items.filter((t) => t.status === 'completed');

  const renderCheckbox = (status: TaskStatus) => {
    if (status === 'completed') {
      return (
        <span
          className="rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0"
          style={{
            width: '20px',
            height: '20px',
            backgroundColor: 'var(--good)',
            borderColor: 'var(--good)',
            color: 'var(--on-good)',
          }}
        >
          <Check style={{ width: '13px', height: '13px' }} strokeWidth={3} />
        </span>
      );
    }
    if (status === 'inprogress') {
      return (
        <span
          className="rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0"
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
        className="rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 group-hover/check:border-[var(--accent-primary)]"
        style={{
          width: '20px',
          height: '20px',
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
        }}
      />
    );
  };

  const renderTaskCard = (task: UnifiedTaskItem) => {
    const isEditingInline = task.source === 'note' && editingNoteTask?.id === task.id;
    const isDone = task.status === 'completed';
    const isBeingDragged = draggingTask?.task.id === task.id;
    const isOverdue = !isDone && Boolean(task.dueDate && task.dueDate < todayIso);
    const priorityMeta = task.priority ? PRIORITY_META[task.priority] : null;
    const linkedNoteId = task.source === 'task' ? task.linkedNoteId : task.noteId;
    const linkedNoteLabel = task.source === 'task' ? task.linkedNoteTitle : task.noteTitle;

    return (
      <div
        key={task.id}
        onPointerDown={!isEditingInline ? (e) => startPendingDrag(e, task, e.currentTarget, false) : undefined}
        className={`p-3.5 border rounded-[var(--radius-sm)] group ${
          isBeingDragged
            ? 'opacity-35 border-dashed border-[var(--accent-primary)]'
            : `hover:border-[var(--accent-border)] ${isDone ? 'opacity-85 hover:opacity-100' : ''} ${!isEditingInline ? 'cursor-grab active:cursor-grabbing' : ''}`
        }`}
        style={{
          backgroundColor: 'var(--bg-main)',
          borderColor: isBeingDragged ? 'var(--accent-primary)' : 'var(--border-subtle)',
        }}
      >
        {isEditingInline && editingNoteTask ? (
          <div className="space-y-2" data-no-drag="true">
            <input
              type="text"
              value={editingNoteTask.text}
              onChange={(e) => setEditingNoteTask((prev) => prev ? { ...prev, text: e.target.value } : null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); saveNoteTaskEdit(task); }
                else if (e.key === 'Escape') { e.preventDefault(); setEditingNoteTask(null); }
              }}
              aria-label="Görev başlığı"
              placeholder="Görev metni…"
              autoFocus
              className="w-full px-2.5 py-1.5 text-sm border bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] rounded-[var(--radius-xs)]"
            />
            <textarea
              value={editingNoteTask.description}
              onChange={(e) => setEditingNoteTask((prev) => prev ? { ...prev, description: e.target.value } : null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.preventDefault(); setEditingNoteTask(null); }
              }}
              aria-label="Görev açıklaması"
              placeholder="Açıklama (isteğe bağlı)…"
              rows={2}
              className="w-full px-2.5 py-1.5 text-xs border bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] rounded-[var(--radius-xs)] resize-y"
            />
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setEditingNoteTask(null)}
                className="min-h-[44px] md:min-h-0 px-2.5 py-1 text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 rounded-[var(--radius-xs)]"
              >
                <X className="w-3 h-3" />
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => saveNoteTaskEdit(task)}
                disabled={!editingNoteTask.text.trim()}
                className="min-h-[44px] md:min-h-0 px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 rounded-[var(--radius-xs)]"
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
                className="group/check mt-0.5 shrink-0 cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--accent-primary)] rounded-[4px] p-1 -m-1 md:p-0 md:m-0"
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
                  {renderFormattedTaskText(task.title)}
                </div>
                {task.description && (
                  <p
                    style={{ fontSize: '12.5px', lineHeight: 1.45 }}
                    className="mt-1.5 text-[var(--text-secondary)] whitespace-pre-wrap break-words border-l-2 border-[var(--border-subtle)] pl-2"
                  >
                    {task.description}
                  </p>
                )}
                {(priorityMeta || task.dueDate) && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {priorityMeta && (
                      <span
                        className="px-1.5 py-0.5 text-[10.5px] font-semibold border rounded-[var(--radius-xs)]"
                        style={{
                          backgroundColor: priorityMeta.bg,
                          borderColor: priorityMeta.border,
                          color: priorityMeta.color,
                        }}
                      >
                        {priorityMeta.label}
                      </span>
                    )}
                    {task.dueDate && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] font-medium border rounded-[var(--radius-xs)] tabular-nums"
                        style={{
                          backgroundColor: isOverdue ? 'var(--bad-soft)' : 'var(--bg-elevated)',
                          borderColor: isOverdue ? 'var(--bad-border)' : 'var(--border-subtle)',
                          color: isOverdue ? 'var(--bad-strong)' : 'var(--text-secondary)',
                        }}
                      >
                        <Calendar className="w-2.5 h-2.5" />
                        {formatShortDate(task.dueDate)}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-0.5 shrink-0 -mr-1">
                <button
                  type="button"
                  onClick={() => openEditDialog(task)}
                  className="min-w-[36px] min-h-[36px] md:min-w-0 md:min-h-0 p-1.5 md:p-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent-primary)] opacity-80 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 shrink-0 cursor-pointer"
                  title="Görevi Düzenle"
                  aria-label="Görevi Düzenle"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                {task.source === 'task' && onDeleteTask && (
                  <button
                    type="button"
                    onClick={() => {
                      void onDeleteTask(task.id);
                      soundEngine.playActionChime('low');
                    }}
                    className="min-w-[36px] min-h-[36px] md:min-w-0 md:min-h-0 p-1.5 md:p-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--bad-strong)] opacity-80 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 shrink-0 cursor-pointer"
                    title="Görevi Sil"
                    aria-label="Görevi Sil"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  data-drag-handle="true"
                  onPointerDown={(e) => {
                    const cardEl = e.currentTarget.closest('[data-task-card="true"]') as HTMLElement | null;
                    startPendingDrag(e, task, cardEl, true);
                  }}
                  style={{ touchAction: 'none' }}
                  className="hidden md:flex p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-45 group-hover:opacity-100 focus:opacity-100 shrink-0 cursor-grab active:cursor-grabbing"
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
              <div className="min-w-0 flex items-center gap-1.5">
                {linkedNoteId && linkedNoteLabel ? (
                  <button
                    type="button"
                    onClick={() => onSelectNote(linkedNoteId)}
                    className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] flex items-center gap-1 truncate max-w-[170px] cursor-pointer"
                    title="Notu Aç"
                  >
                    <Link2 className="w-3 h-3 shrink-0" />
                    <span className="truncate">{linkedNoteLabel}</span>
                    <ArrowUpRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100" />
                  </button>
                ) : (
                  <span className="text-[10.5px] text-[var(--text-muted)] opacity-75">
                    Doğrudan görev
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {task.status === 'todo' && (
                  <button
                    type="button"
                    onClick={() => moveTaskStatus(task, 'inprogress')}
                    className="min-h-[44px] px-3 py-1.5 text-xs md:min-h-0 md:px-2 md:py-0.5 md:text-[10.5px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] inline-flex items-center gap-1 rounded-[var(--radius-xs)] cursor-pointer"
                    title="Üzerinde Çalışılana Taşı"
                  >
                    <span>Sürüyor</span>
                    <ArrowRight className="w-2.5 h-2.5" />
                  </button>
                )}
                {task.status === 'inprogress' && (
                  <>
                    <button
                      type="button"
                      onClick={() => moveTaskStatus(task, 'todo')}
                      className="min-h-[44px] px-2.5 py-1.5 text-xs md:min-h-0 md:px-2 md:py-0.5 md:text-[10.5px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 rounded-[var(--radius-xs)] cursor-pointer"
                      title="Yapılacaklara Geri Taşı"
                    >
                      <ArrowLeft className="w-2.5 h-2.5" />
                      <span>Bekleyen</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => moveTaskStatus(task, 'completed')}
                      className="min-h-[44px] px-2.5 py-1.5 text-xs md:min-h-0 md:px-2 md:py-0.5 md:text-[10.5px] border md:hidden inline-flex items-center gap-1 rounded-[var(--radius-xs)] cursor-pointer"
                      style={{
                        borderColor: 'var(--good-border)',
                        backgroundColor: 'var(--good-soft)',
                        color: 'var(--good)',
                      }}
                      title="Tamamlandı olarak işaretle"
                    >
                      <Check className="w-3 h-3" />
                      <span>Bitti</span>
                    </button>
                  </>
                )}
                {task.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => moveTaskStatus(task, 'inprogress')}
                    className="min-h-[44px] px-3 py-1.5 text-xs md:min-h-0 md:px-2 md:py-0.5 md:text-[10.5px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] inline-flex items-center gap-1 rounded-[var(--radius-xs)] cursor-pointer"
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
    dotColor: string;
    items: UnifiedTaskItem[];
    emptyIcon: React.ReactNode;
    emptyTitle: string;
    emptySub?: string;
  }[] = [
    {
      key: 'todo',
      title: 'Yapılacaklar',
      dotColor: 'var(--warn)',
      items: todoTasks,
      emptyIcon: <CheckSquare className="w-5 h-5 text-[var(--text-muted)] opacity-45" />,
      emptyTitle: 'Bekleyen görev bulunmuyor.',
    },
    {
      key: 'inprogress',
      title: 'Üzerinde Çalışılan',
      dotColor: 'var(--accent-primary)',
      items: inProgressTasks,
      emptyIcon: <Clock className="w-5 h-5 text-[var(--text-muted)] opacity-45" />,
      emptyTitle: 'Aktif görev bulunmuyor.',
      emptySub: 'Sürükleyerek veya #inprogress etiketiyle buraya taşı.',
    },
    {
      key: 'completed',
      title: 'Tamamlandı',
      dotColor: 'var(--good)',
      items: completedTasks,
      emptyIcon: <CheckCircle2 className="w-5 h-5 text-[var(--text-muted)] opacity-45" />,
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
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-1.5 sm:p-2 border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-hover)] flex items-center justify-center shrink-0 rounded-[var(--radius-sm)]"
              title="Menüyü Aç (Ctrl+B)"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <IvoryLogo size={24} theme={theme} />
              <span className="text-[var(--text-muted)] text-xs hidden sm:inline">/</span>
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Görevler
              </span>
            </div>
          </div>
        </header>
      )}

      <div
        className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8"
        style={{ paddingBottom: 'max(24px, var(--safe-bottom, 0px))' }}
      >
        <div className="max-w-7xl mx-auto w-full">
          {/* Başlık + Tamamlandı Rozeti */}
          <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div className="min-w-0">
              <h2
                className="text-xl sm:text-2xl font-semibold text-[var(--text-primary)] tracking-tight"
                style={{ fontFamily: 'var(--heading)' }}
              >
                Görevler
              </h2>
              <p className="text-xs sm:text-[13px] text-[var(--text-muted)] mt-1">
                Doğrudan görev ekle veya notlarındaki kontrol listelerini tek panodan yönet.
              </p>
            </div>
            <div
              className="self-start sm:self-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded-[var(--radius-sm)] shrink-0 tabular-nums"
              style={{
                backgroundColor: 'var(--good-soft)',
                borderColor: 'var(--good-border)',
                color: 'var(--good)',
              }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{completedTasks.length} / {items.length} Tamamlandı</span>
            </div>
          </div>

          {/* Tek satır hızlı görev ekleme + Detaylı ekle */}
          {onCreateTask && (
            <form
              onSubmit={handleQuickAdd}
              className="mb-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            >
              <div className="flex-1 min-w-0 flex items-center gap-2">
                <input
                  type="text"
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  maxLength={MAX_TASK_TITLE_LENGTH}
                  placeholder="Yeni görev yaz ve Enter’a bas…"
                  aria-label="Hızlı görev ekle"
                  className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 text-sm border rounded-[var(--radius-sm)] bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] placeholder:text-[var(--text-muted)]"
                />
                <button
                  type="submit"
                  disabled={!quickTitle.trim()}
                  className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] shrink-0 disabled:opacity-45 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent-button)',
                    color: 'var(--on-accent)',
                  }}
                >
                  <Plus className="w-4 h-4" />
                  <span>Ekle</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => openCreateDialog('todo')}
                className="min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-medium border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-border)] inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Detaylı ekle</span>
              </button>
            </form>
          )}

          {/* Mobil sekme çubuğu (<=767px) */}
          <div
            role="tablist"
            aria-label="Görev durumları"
            className="flex md:hidden items-center gap-1.5 mb-4 p-1 border rounded-[var(--radius-sm)] overflow-x-auto"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {columns.map((col) => {
              const active = mobileTab === col.key;
              return (
                <button
                  key={col.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMobileTab(col.key)}
                  className="flex-1 min-h-[44px] px-2.5 py-2 text-xs font-semibold rounded-[var(--radius-xs)] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    border: active ? '1px solid var(--accent-border)' : '1px solid transparent',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-[var(--radius-pill)] shrink-0"
                    style={{ backgroundColor: col.dotColor }}
                  />
                  <span>{col.key === 'inprogress' ? 'Sürüyor' : col.title}</span>
                  <span className="tabular-nums text-[11px] opacity-80">{col.items.length}</span>
                </button>
              );
            })}
          </div>

          {/* 3 Eşit Sütun (Masaüstünde yan yana, mobilde seçili sekme) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5 items-stretch">
            {columns.map((col) => {
              const isDropTarget = Boolean(
                draggingTask && dragOverColumn === col.key && draggingTask.task.status !== col.key,
              );
              const isVisibleOnMobile = mobileTab === col.key;
              return (
                <div
                  key={col.key}
                  data-kanban-column={col.key}
                  className={`${isVisibleOnMobile ? 'flex' : 'hidden'} md:flex flex-col h-full min-w-0 p-4 sm:p-5 border rounded-[var(--radius-sm)]`}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: isDropTarget ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    borderTop: '2px solid var(--accent-primary)',
                    boxShadow: isDropTarget ? 'inset 0 0 0 1px var(--accent-primary)' : undefined,
                  }}
                >
                  <div
                    className="flex items-center justify-between pb-3 mb-3.5 border-b shrink-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-[var(--radius-xs)] shrink-0"
                        style={{ backgroundColor: col.dotColor }}
                      />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] truncate">
                        {col.title}
                      </h3>
                    </div>
                    <span
                      className="text-xs font-mono px-2 py-0.5 font-semibold border rounded-[var(--radius-xs)] tabular-nums shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-main)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {col.items.length}
                    </span>
                  </div>

                  {isDropTarget && (
                    <div
                      className="mb-2.5 py-2 px-3 border border-dashed rounded-[var(--radius-sm)] text-center text-xs font-medium shrink-0"
                      style={{
                        borderColor: 'var(--accent-primary)',
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      Buraya bırak
                    </div>
                  )}

                  <div className="flex-1 flex flex-col gap-2.5 min-w-0">
                    {col.items.map((task) => (
                      <div key={task.id} data-task-card="true">
                        {renderTaskCard(task)}
                      </div>
                    ))}

                    {col.items.length === 0 && !isDropTarget && (
                      <div className="flex-1 min-h-[180px] py-8 px-4 text-center border border-dashed border-[var(--border-subtle)] bg-[var(--bg-main)] flex flex-col items-center justify-center gap-1.5 rounded-[var(--radius-sm)]">
                        {col.emptyIcon}
                        <p className="text-xs text-[var(--text-muted)] font-medium">{col.emptyTitle}</p>
                        {col.emptySub && (
                          <p className="text-[11px] text-[var(--text-muted)] opacity-75 max-w-[240px]">{col.emptySub}</p>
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

      {/* Detaylı görev ekleme / düzenleme dialogu */}
      {dialog && (
        <PersonalDialog
          title={dialog.mode === 'create' ? 'Yeni görev' : 'Görevi düzenle'}
          subtitle={dialog.mode === 'create' ? 'Doğrudan görev panosuna yeni kayıt ekle.' : 'Görev ayrıntılarını güncelle.'}
          size="md"
          onClose={() => setDialog(null)}
        >
          <form onSubmit={handleDialogSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="task-dialog-title" className="block text-xs font-semibold text-[var(--text-secondary)]">
                Başlık
              </label>
              <input
                id="task-dialog-title"
                type="text"
                value={dialog.title}
                onChange={(e) => setDialog((prev) => prev ? { ...prev, title: e.target.value } : null)}
                maxLength={MAX_TASK_TITLE_LENGTH}
                required
                autoFocus
                placeholder="Ne yapılacak?"
                className="w-full min-h-[44px] px-3 py-2 text-sm border rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="task-dialog-desc" className="block text-xs font-semibold text-[var(--text-secondary)]">
                Açıklama <span className="font-normal text-[var(--text-muted)]">(isteğe bağlı)</span>
              </label>
              <textarea
                id="task-dialog-desc"
                value={dialog.description}
                onChange={(e) => setDialog((prev) => prev ? { ...prev, description: e.target.value } : null)}
                maxLength={MAX_TASK_DESCRIPTION_LENGTH}
                rows={3}
                placeholder="Kısa not veya adımlar…"
                className="w-full px-3 py-2 text-sm border rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] resize-y"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="task-dialog-status" className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Durum
                </label>
                <select
                  id="task-dialog-status"
                  value={dialog.status}
                  onChange={(e) => setDialog((prev) => prev ? { ...prev, status: e.target.value as TaskStatus } : null)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm border rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  <option value="todo">Yapılacaklar</option>
                  <option value="inprogress">Üzerinde Çalışılan</option>
                  <option value="completed">Tamamlandı</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="task-dialog-priority" className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Öncelik
                </label>
                <select
                  id="task-dialog-priority"
                  value={dialog.priority}
                  onChange={(e) => setDialog((prev) => prev ? { ...prev, priority: e.target.value as '' | TaskPriority } : null)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm border rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  <option value="">Belirtilmedi</option>
                  <option value="low">Düşük</option>
                  <option value="medium">Orta</option>
                  <option value="high">Yüksek</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="task-dialog-due" className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Son tarih
                </label>
                <input
                  id="task-dialog-due"
                  type="date"
                  value={dialog.dueDate}
                  onChange={(e) => setDialog((prev) => prev ? { ...prev, dueDate: e.target.value } : null)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm border rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="task-dialog-note" className="block text-xs font-semibold text-[var(--text-secondary)]">
                İlişkili not <span className="font-normal text-[var(--text-muted)]">(isteğe bağlı)</span>
              </label>
              <select
                id="task-dialog-note"
                value={dialog.linkedNoteId}
                onChange={(e) => setDialog((prev) => prev ? { ...prev, linkedNoteId: e.target.value } : null)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border rounded-[var(--radius-sm)] bg-[var(--bg-input)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)]"
              >
                <option value="">Bağlantı yok</option>
                {linkableNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title || 'Başlıksız not'}
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="min-h-[44px] px-4 py-2 text-sm border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-sm)] cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                disabled={!dialog.title.trim()}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold rounded-[var(--radius-sm)] disabled:opacity-45 cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-button)',
                  color: 'var(--on-accent)',
                }}
              >
                {dialog.mode === 'create' ? 'Görevi ekle' : 'Kaydet'}
              </button>
            </div>
          </form>
        </PersonalDialog>
      )}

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
              {renderFormattedTaskText(draggingTask.task.title)}
            </div>
            {(draggingTask.task.linkedNoteTitle || draggingTask.task.noteTitle) && (
              <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                {draggingTask.task.linkedNoteTitle || draggingTask.task.noteTitle}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
