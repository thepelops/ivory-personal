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
  Search,
  Eye,
  EyeOff,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';
import { IvoryLogo } from '../IvoryLogo';
import { PersonalDialog } from '../../personal/PersonalDialogs';
import { PersonalSelect } from '../PersonalSelect';
import { pushBackLayer } from '../../personal/backLayerStack';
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

interface DropTarget {
  column: TaskStatus;
  overTaskId: string | null;
  position: 'before' | 'after' | null;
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

interface InlineToastState {
  id: number;
  message: string;
  onUndo?: () => void;
}

type TaskFilter = 'all' | 'open' | 'overdue' | 'high';

export interface TasksKanbanProps {
  notes: Note[];
  onUpdateNote: (note: Note) => void;
  onSelectNote: (noteId: string) => void;
  tasks?: TaskRecord[];
  onCreateTask?: (input: CreateTaskInput) => void | Promise<unknown>;
  onUpdateTask?: (id: string, patch: Partial<Omit<TaskRecord, 'id' | 'createdAt'>>) => void | Promise<unknown>;
  onDeleteTask?: (id: string) => void | Promise<unknown>;
  onNotify?: (message: string, onUndo?: () => void) => void;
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

const FILTER_OPTIONS: { key: TaskFilter; label: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'open', label: 'Açık' },
  { key: 'overdue', label: 'Geciken' },
  { key: 'high', label: 'Yüksek Öncelik' },
];

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function msUntilNextMidnight(): number {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getNextWeekendIso(baseIso: string): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const day = dt.getDay(); // 0 = Sun, 6 = Sat
  const offset = day === 6 ? 7 : day === 0 ? 6 : 6 - day;
  return addDaysIso(baseIso, offset);
}

const COLUMN_ORDER: TaskStatus[] = ['todo', 'inprogress', 'completed'];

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
          className="px-1.5 py-0.5 text-[12px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-[var(--radius-xs)] font-mono text-[var(--text-strong)]"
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

function findDropTargetAtPoint(clientX: number, clientY: number, draggedId: string): DropTarget | null {
  if (typeof document.elementsFromPoint !== 'function') return null;
  const elements = document.elementsFromPoint(clientX, clientY);
  let column: TaskStatus | null = null;
  let overTaskId: string | null = null;
  let position: 'before' | 'after' | null = null;

  for (const el of elements) {
    const htmlEl = el as HTMLElement;
    if (!overTaskId && htmlEl.dataset?.taskId && htmlEl.dataset.taskId !== draggedId) {
      const rect = htmlEl.getBoundingClientRect();
      overTaskId = htmlEl.dataset.taskId;
      position = clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    }
    if (!column) {
      const col = htmlEl.dataset?.kanbanColumn;
      if (col === 'todo' || col === 'inprogress' || col === 'completed') {
        column = col;
      }
    }
    if (column && overTaskId) break;
  }

  if (!column) return null;
  return { column, overTaskId, position };
}

export const TasksKanban: React.FC<TasksKanbanProps> = ({
  notes,
  onUpdateNote,
  onSelectNote,
  tasks: taskRecords = [],
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onNotify,
  isSidebarOpen,
  onToggleSidebar,
  theme,
}) => {
  const items = useMemo(() => mergeUnifiedTasks(taskRecords, notes), [taskRecords, notes]);
  const linkableNotes = useMemo(
    () => notes.filter(n => !n.isTrashed && n.kind !== 'notebook-page').sort((a, b) => b.updatedAt - a.updatedAt),
    [notes],
  );

  // Midnight-safe todayIso refresh
  const [todayIso, setTodayIso] = useState<string>(() => getTodayIso());
  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(() => {
        setTodayIso(getTodayIso());
        schedule();
      }, msUntilNextMidnight());
    };
    schedule();
    const syncDate = () => {
      const next = getTodayIso();
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('focus', syncDate);
    document.addEventListener('visibilitychange', syncDate);
    return () => {
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('focus', syncDate);
      document.removeEventListener('visibilitychange', syncDate);
    };
  }, []);

  const [quickTitle, setQuickTitle] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<TaskFilter>('all');
  const [hideCompleted, setHideCompleted] = useState(false);

  const [dialog, setDialog] = useState<TaskDialogState | null>(null);
  const [dialogDetailsOpen, setDialogDetailsOpen] = useState(false);
  const [dialogDatePickerOpen, setDialogDatePickerOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<TaskStatus>('todo');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [editingNoteTask, setEditingNoteTask] = useState<{ id: string; text: string; description: string } | null>(null);
  const kanbanScrollRef = useRef<HTMLDivElement | null>(null);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRafRef = useRef<number | null>(null);

  const selectMobileTab = useCallback((status: TaskStatus, smooth = true) => {
    setMobileTab(status);
    const el = kanbanScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 4) return;
    const idx = COLUMN_ORDER.indexOf(status);
    if (idx < 0) return;
    const pageWidth = el.clientWidth;
    programmaticScrollRef.current = true;
    if (programmaticScrollTimerRef.current) clearTimeout(programmaticScrollTimerRef.current);
    el.scrollTo({ left: idx * pageWidth, behavior: smooth ? 'smooth' : 'auto' });
    programmaticScrollTimerRef.current = setTimeout(() => {
      programmaticScrollRef.current = false;
    }, smooth ? 380 : 60);
  }, []);

  const handleKanbanScroll = useCallback(() => {
    if (programmaticScrollRef.current) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = kanbanScrollRef.current;
      if (!el || el.clientWidth <= 0 || el.scrollWidth <= el.clientWidth + 4) return;
      const idx = Math.max(0, Math.min(COLUMN_ORDER.length - 1, Math.round(el.scrollLeft / el.clientWidth)));
      const next = COLUMN_ORDER[idx];
      setMobileTab((prev) => (prev === next ? prev : next));
    });
  }, []);

  useEffect(() => {
    return () => {
      if (programmaticScrollTimerRef.current) clearTimeout(programmaticScrollTimerRef.current);
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    return pushBackLayer(() => setMobileFiltersOpen(false), 'tasks-mobile-filters');
  }, [mobileFiltersOpen]);
  const [draggingTask, setDraggingTask] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [pulsedTaskId, setPulsedTaskId] = useState<string | null>(null);
  const [inlineToast, setInlineToast] = useState<InlineToastState | null>(null);

  const pendingRef = useRef<PendingDrag | null>(null);
  const draggingRef = useRef<DragState | null>(null);
  const dropTargetRef = useRef<DropTarget | null>(null);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastIdRef = useRef(0);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const notify = useCallback((message: string, onUndo?: () => void) => {
    if (onNotify) {
      onNotify(message, onUndo);
      return;
    }
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const id = ++toastIdRef.current;
    setInlineToast({ id, message, onUndo });
    toastTimerRef.current = setTimeout(() => {
      setInlineToast((prev) => (prev && prev.id === id ? null : prev));
    }, 5000);
  }, [onNotify]);

  const dismissInlineToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setInlineToast(null);
  }, []);

  const triggerCompleteFeedback = useCallback((taskId?: string, onUndo?: () => void) => {
    soundEngine.playTaskComplete();
    window.dispatchEvent(new Event('ivory:task-complete'));
    if (taskId) {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      setPulsedTaskId(taskId);
      pulseTimerRef.current = setTimeout(() => {
        setPulsedTaskId((prev) => (prev === taskId ? null : prev));
      }, 240);
    }
    notify('Görev tamamlandı.', onUndo);
  }, [notify]);

  const handleQuickAdd = useCallback((e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!onCreateTask) return;
    const title = quickTitle.trim();
    if (!title) return;
    void onCreateTask({ title, status: 'todo' });
    setQuickTitle('');
    selectMobileTab('todo');
    soundEngine.playActionChime('high');
  }, [onCreateTask, quickTitle, selectMobileTab]);

  const openCreateDialog = useCallback((defaultStatus: TaskStatus = 'todo') => {
    setDialogDetailsOpen(false);
    setDialogDatePickerOpen(false);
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
      setDialogDetailsOpen(Boolean(rec.description || rec.linkedNoteId || rec.status !== 'todo'));
      setDialogDatePickerOpen(false);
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
      selectMobileTab(dialog.status);
      if (dialog.status === 'completed') triggerCompleteFeedback();
      else soundEngine.playActionChime('high');
    } else if (dialog.mode === 'edit' && dialog.taskId && onUpdateTask) {
      const prevTask = taskRecords.find(t => t.id === dialog.taskId);
      const taskId = dialog.taskId;
      void onUpdateTask(taskId, {
        title,
        description: dialog.description.trim(),
        status: dialog.status,
        dueDate: dialog.dueDate || undefined,
        priority: dialog.priority || undefined,
        linkedNoteId: dialog.linkedNoteId || undefined,
      });
      if (prevTask && prevTask.status !== 'completed' && dialog.status === 'completed') {
        const previousStatus = prevTask.status;
        triggerCompleteFeedback(taskId, () => {
          void onUpdateTask(taskId, { status: previousStatus });
        });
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
      const previousStatus = task.status;
      void onUpdateTask(task.id, { status: targetStatus });
      if (targetStatus === 'completed') {
        triggerCompleteFeedback(task.id, () => {
          void onUpdateTask(task.id, { status: previousStatus });
        });
      } else if (targetStatus === 'inprogress') {
        soundEngine.playActionChime('high');
      } else {
        soundEngine.playActionChime('low');
      }
      return;
    }

    if (!task.noteId || task.lineIndex === undefined) return;
    const note = notes.find((n) => n.id === task.noteId);
    if (!note || note.isLocked) return;

    const previousContent = note.content;
    const lines = note.content.split('\n');
    const currentLine = lines[task.lineIndex];
    if (currentLine === undefined) return;

    const match = currentLine.match(/^(\s*[-*]\s+)\[[ xX]\]\s*(.*)$/);
    if (!match) return;
    const prefix = match[1];
    const body = match[2].replace(/\s*#inprogress\b/gi, '').trim();

    if (targetStatus === 'completed') {
      lines[task.lineIndex] = `${prefix}[x] ${body}`;
    } else if (targetStatus === 'inprogress') {
      const hasMarker = body.toLowerCase().includes('sürüyor');
      lines[task.lineIndex] = `${prefix}[ ] ${body}${hasMarker ? '' : ' #inprogress'}`.trimEnd();
    } else {
      lines[task.lineIndex] = `${prefix}[ ] ${body}`;
    }

    const updatedNote: Note = { ...note, content: lines.join('\n'), updatedAt: Date.now() };
    onUpdateNote(updatedNote);

    if (targetStatus === 'completed') {
      triggerCompleteFeedback(task.id, () => {
        onUpdateNote({ ...note, content: previousContent, updatedAt: Date.now() });
      });
    } else if (targetStatus === 'inprogress') {
      soundEngine.playActionChime('high');
    } else {
      soundEngine.playActionChime('low');
    }
  }, [notes, onUpdateNote, onUpdateTask, triggerCompleteFeedback]);

  const reorderAndMoveTask = useCallback((
    task: UnifiedTaskItem,
    target: DropTarget,
  ) => {
    const targetCol = target.column;
    const statusChanged = task.status !== targetCol;

    // Note tasks don't carry a persistent `order` field; support cross-column status moves cleanly.
    if (task.source !== 'task' || !onUpdateTask) {
      if (statusChanged) {
        moveTaskStatus(task, targetCol);
      }
      return;
    }

    const targetColTaskItems = items
      .filter((t) => t.source === 'task' && t.status === targetCol && t.id !== task.id);

    let insertIndex = targetColTaskItems.length;
    if (target.overTaskId) {
      const overIdx = targetColTaskItems.findIndex((t) => t.id === target.overTaskId);
      if (overIdx !== -1) {
        insertIndex = target.position === 'before' ? overIdx : overIdx + 1;
      }
    } else if (!statusChanged) {
      return;
    }

    const nextOrdered = [
      ...targetColTaskItems.slice(0, insertIndex),
      task,
      ...targetColTaskItems.slice(insertIndex),
    ];

    const previousStatus = task.status;
    let changedCount = 0;
    nextOrdered.forEach((entry, idx) => {
      const isMoved = entry.id === task.id;
      const orderChanged = entry.order !== idx;
      if (isMoved && statusChanged) {
        changedCount++;
        void onUpdateTask(entry.id, { status: targetCol, order: idx });
      } else if (orderChanged) {
        changedCount++;
        void onUpdateTask(entry.id, { order: idx });
      }
    });

    if (changedCount === 0) return;

    if (statusChanged) {
      if (targetCol === 'completed') {
        triggerCompleteFeedback(task.id, () => {
          void onUpdateTask(task.id, { status: previousStatus });
        });
      } else if (targetCol === 'inprogress') {
        soundEngine.playActionChime('high');
      } else {
        soundEngine.playActionChime('low');
      }
    } else {
      soundEngine.playActionChime('low');
    }
  }, [items, moveTaskStatus, onUpdateTask, triggerCompleteFeedback]);

  const reorderAndMoveTaskRef = useRef(reorderAndMoveTask);
  useEffect(() => {
    reorderAndMoveTaskRef.current = reorderAndMoveTask;
  }, [reorderAndMoveTask]);

  const handleDeleteTask = useCallback((task: UnifiedTaskItem) => {
    if (task.source !== 'task' || !onDeleteTask) return;
    const snapshot = task.taskRecord;
    void onDeleteTask(task.id);
    soundEngine.playActionChime('low');
    const undoFn = snapshot && onCreateTask
      ? () => {
          void onCreateTask({
            title: snapshot.title,
            ...(snapshot.description ? { description: snapshot.description } : {}),
            status: snapshot.status,
            ...(snapshot.dueDate ? { dueDate: snapshot.dueDate } : {}),
            ...(snapshot.priority ? { priority: snapshot.priority } : {}),
            ...(snapshot.linkedNoteId ? { linkedNoteId: snapshot.linkedNoteId } : {}),
            ...(snapshot.order !== undefined ? { order: snapshot.order } : {}),
          });
          soundEngine.playActionChime('high');
        }
      : undefined;
    notify('Görev silindi.', undoFn);
  }, [notify, onCreateTask, onDeleteTask]);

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
    dropTargetRef.current = null;
    setDraggingTask(null);
    setDropTarget(null);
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
    const target = findDropTargetAtPoint(clientX, clientY, pending.task.id);
    dropTargetRef.current = target;
    setDraggingTask(nextDrag);
    setDropTarget(target);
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
        const target = findDropTargetAtPoint(e.clientX, e.clientY, active.task.id);
        const prev = dropTargetRef.current;
        if (
          target?.column !== prev?.column ||
          target?.overTaskId !== prev?.overTaskId ||
          target?.position !== prev?.position
        ) {
          dropTargetRef.current = target;
          setDropTarget(target);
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
        const target = findDropTargetAtPoint(e.clientX, e.clientY, active.task.id) ?? dropTargetRef.current;
        if (target) {
          reorderAndMoveTaskRef.current(active.task, target);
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
      width: Math.min(Math.max(rect.width, 220), 400),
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

  const completedTotal = useMemo(
    () => items.filter((t) => t.status === 'completed').length,
    [items],
  );
  const overdueTotal = useMemo(
    () => items.filter((t) => t.status !== 'completed' && Boolean(t.dueDate && t.dueDate < todayIso)).length,
    [items, todayIso],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return items.filter((task) => {
      if (hideCompleted && task.status === 'completed') return false;
      if (activeFilter === 'open' && task.status === 'completed') return false;
      if (activeFilter === 'overdue') {
        const isOverdue = task.status !== 'completed' && Boolean(task.dueDate && task.dueDate < todayIso);
        if (!isOverdue) return false;
      }
      if (activeFilter === 'high' && task.priority !== 'high') return false;
      if (q) {
        const haystack = [
          task.title,
          task.description,
          task.linkedNoteTitle,
          task.noteTitle,
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('tr-TR');
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [items, searchQuery, activeFilter, hideCompleted, todayIso]);

  const todoTasks = useMemo(() => filteredItems.filter((t) => t.status === 'todo'), [filteredItems]);
  const inProgressTasks = useMemo(() => filteredItems.filter((t) => t.status === 'inprogress'), [filteredItems]);
  const completedTasks = useMemo(() => filteredItems.filter((t) => t.status === 'completed'), [filteredItems]);

  const hasActiveFilters = Boolean(searchQuery.trim()) || activeFilter !== 'all' || hideCompleted;

  const renderCheckbox = (status: TaskStatus, isPulsing = false) => {
    if (status === 'completed') {
      return (
        <span
          className={`rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 transition-transform duration-200 ${
            isPulsing ? 'ivory-task-pulse' : ''
          }`}
          style={{
            width: '20px',
            height: '20px',
            backgroundColor: 'var(--accent-primary)',
            borderColor: 'var(--accent-primary)',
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
          className="rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors duration-150"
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
        className="rounded-[4px] border-[1.5px] flex items-center justify-center shrink-0 group-hover/check:border-[var(--accent-primary)] transition-colors duration-150"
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
    const isPulsing = pulsedTaskId === task.id;
    const isBeingDragged = draggingTask?.task.id === task.id;
    const isDropBefore = Boolean(
      draggingTask &&
      dropTarget?.overTaskId === task.id &&
      dropTarget.position === 'before',
    );
    const isDropAfter = Boolean(
      draggingTask &&
      dropTarget?.overTaskId === task.id &&
      dropTarget.position === 'after',
    );
    const isOverdue = !isDone && Boolean(task.dueDate && task.dueDate < todayIso);
    const priorityMeta = task.priority ? PRIORITY_META[task.priority] : null;
    const linkedNoteId = task.source === 'task' ? task.linkedNoteId : task.noteId;
    const linkedNoteLabel = task.source === 'task' ? task.linkedNoteTitle : task.noteTitle;

    return (
      <div
        className="relative"
        data-task-card="true"
        data-task-id={task.id}
      >
        {isDropBefore && (
          <div
            aria-hidden="true"
            className="absolute -top-1.5 left-1 right-1 h-[2px] rounded-full pointer-events-none z-10"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          />
        )}
        <div
          onPointerDown={!isEditingInline ? (e) => startPendingDrag(e, task, e.currentTarget, false) : undefined}
          className={`p-3.5 sm:p-4 border rounded-[var(--radius-lg)] group transition-all duration-200 ${
            isBeingDragged
              ? 'opacity-35 border-dashed border-[var(--accent-primary)]'
              : `hover:border-[var(--accent-border)] hover:shadow-[var(--shadow-subtle)] ${isDone ? 'opacity-[0.72] hover:opacity-100' : ''} ${!isEditingInline ? 'cursor-grab active:cursor-grabbing' : ''}`
          }`}
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: isBeingDragged ? 'var(--accent-primary)' : isPulsing ? 'var(--accent-border)' : 'var(--border-subtle)',
          }}
        >
          {isEditingInline && editingNoteTask ? (
            <div className="space-y-2.5" data-no-drag="true">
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
                className="w-full px-3 py-2 text-[14px] border bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] rounded-[var(--radius-xs)]"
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
                className="w-full px-3 py-2 text-[13px] border bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] rounded-[var(--radius-xs)] resize-y"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingNoteTask(null)}
                  className="min-h-[44px] md:min-h-[32px] px-3 py-1 text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 rounded-[var(--radius-xs)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => saveNoteTaskEdit(task)}
                  disabled={!editingNoteTask.text.trim()}
                  className="min-h-[44px] md:min-h-[32px] px-3 py-1 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 rounded-[var(--radius-xs)] cursor-pointer"
                  style={{ backgroundColor: 'var(--accent-button)', color: 'var(--on-accent)' }}
                >
                  <Check className="w-3.5 h-3.5" />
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
                  {renderCheckbox(task.status, isPulsing)}
                </button>
                <div className="flex-1 min-w-0">
                  <div
                    className={`text-[15px] leading-[1.45] font-medium break-words transition-colors duration-200 ${
                      isDone ? 'text-[var(--text-muted)] line-through decoration-[var(--accent-primary)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {renderFormattedTaskText(task.title)}
                  </div>
                  {task.description && (
                    <p
                      className="mt-1.5 text-[13.5px] leading-[1.48] text-[var(--text-secondary)] whitespace-pre-wrap break-words border-l-2 border-[var(--border-subtle)] pl-2.5"
                    >
                      {task.description}
                    </p>
                  )}
                  {(priorityMeta || task.dueDate) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {priorityMeta && (
                        <span
                          className="px-2.5 py-0.5 text-[11.5px] font-semibold border rounded-[var(--radius-pill)]"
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
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11.5px] font-medium border rounded-[var(--radius-pill)] tabular-nums"
                          style={{
                            backgroundColor: isOverdue ? 'var(--bad-soft)' : 'var(--bg-elevated)',
                            borderColor: isOverdue ? 'var(--bad-border)' : 'var(--border-subtle)',
                            color: isOverdue ? 'var(--bad-strong)' : 'var(--text-secondary)',
                          }}
                        >
                          <Calendar className="w-3 h-3" />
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
                      onClick={() => handleDeleteTask(task)}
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
                    title="Sürükleyerek taşı veya yeniden sırala"
                    aria-label="Görevi sürükle"
                  >
                    <GripVertical className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                className="mt-3 pt-2.5 border-t flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0 flex items-center gap-1.5">
                  {linkedNoteId && linkedNoteLabel ? (
                    <button
                      type="button"
                      onClick={() => onSelectNote(linkedNoteId)}
                      className="text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] flex items-center gap-1 truncate max-w-[180px] cursor-pointer"
                      title="Notu Aç"
                    >
                      <Link2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{linkedNoteLabel}</span>
                      <ArrowUpRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100" />
                    </button>
                  ) : (
                    <span className="text-[12px] text-[var(--text-muted)] opacity-75">
                      Doğrudan görev
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {task.status === 'todo' && (
                    <button
                      type="button"
                      onClick={() => moveTaskStatus(task, 'inprogress')}
                      className="min-h-[40px] px-3 py-1.5 text-xs md:min-h-[28px] md:px-2.5 md:py-1 md:text-[12px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-border)] inline-flex items-center gap-1 rounded-[var(--radius-md)] cursor-pointer transition-colors"
                      title="Üzerinde Çalışılana Taşı"
                    >
                      <span>Sürüyor</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                  {task.status === 'inprogress' && (
                    <>
                      <button
                        type="button"
                        onClick={() => moveTaskStatus(task, 'todo')}
                        className="min-h-[40px] px-2.5 py-1.5 text-xs md:min-h-[28px] md:px-2.5 md:py-1 md:text-[12px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 rounded-[var(--radius-md)] cursor-pointer transition-colors"
                        title="Yapılacaklara Geri Taşı"
                      >
                        <ArrowLeft className="w-3 h-3" />
                        <span>Bekleyen</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => moveTaskStatus(task, 'completed')}
                        className="min-h-[40px] px-2.5 py-1.5 text-xs md:min-h-[28px] md:px-2.5 md:py-1 md:text-[12px] border md:hidden inline-flex items-center gap-1 rounded-[var(--radius-md)] cursor-pointer transition-colors"
                        style={{
                          borderColor: 'var(--accent-border)',
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent-primary)',
                        }}
                        title="Tamamlandı olarak işaretle"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Bitti</span>
                      </button>
                    </>
                  )}
                  {task.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => moveTaskStatus(task, 'inprogress')}
                      className="min-h-[40px] px-3 py-1.5 text-xs md:min-h-[28px] md:px-2.5 md:py-1 md:text-[12px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-border)] inline-flex items-center gap-1 rounded-[var(--radius-md)] cursor-pointer transition-colors"
                      title="Üzerinde Çalışılana Al"
                    >
                      <ArrowLeft className="w-3 h-3" />
                      <span>Sürüyor</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
        {isDropAfter && (
          <div
            aria-hidden="true"
            className="absolute -bottom-1.5 left-1 right-1 h-[2px] rounded-full pointer-events-none z-10"
            style={{ backgroundColor: 'var(--accent-primary)' }}
          />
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
      emptyIcon: <CheckSquare className="w-5 h-5 text-[var(--text-muted)] opacity-50" />,
      emptyTitle: hasActiveFilters ? 'Filtreye uyan görev yok.' : 'Bekleyen görev bulunmuyor.',
      emptySub: hasActiveFilters ? 'Aramayı veya filtreyi temizleyebilirsin.' : 'Yukarıdan yeni bir görev ekleyerek başla.',
    },
    {
      key: 'inprogress',
      title: 'Üzerinde Çalışılan',
      dotColor: 'var(--accent-primary)',
      items: inProgressTasks,
      emptyIcon: <Clock className="w-5 h-5 text-[var(--text-muted)] opacity-50" />,
      emptyTitle: hasActiveFilters ? 'Filtreye uyan aktif görev yok.' : 'Aktif görev bulunmuyor.',
      emptySub: hasActiveFilters ? undefined : 'Sürükleyerek veya “Sürüyor” düğmesiyle buraya taşı.',
    },
    {
      key: 'completed',
      title: 'Tamamlandı',
      dotColor: 'var(--accent-primary)',
      items: completedTasks,
      emptyIcon: <CheckCircle2 className="w-5 h-5 text-[var(--text-muted)] opacity-50" />,
      emptyTitle: hideCompleted
        ? 'Tamamlananlar gizli.'
        : hasActiveFilters
          ? 'Filtreye uyan tamamlanan görev yok.'
          : 'Henüz tamamlanan görev yok.',
      emptySub: hideCompleted && completedTotal > 0
        ? `${completedTotal} tamamlanan görev gizleniyor.`
        : undefined,
    },
  ];

  return (
    <div className="studio-kanban h-full flex flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg-main)' }}>
      <style>{`
        @keyframes ivory-task-check-pulse {
          0% { transform: scale(1); }
          50% { transform: scale(1.08); }
          100% { transform: scale(1); }
        }
        .ivory-task-pulse {
          animation: ivory-task-check-pulse 180ms var(--ease-editorial, cubic-bezier(0.22, 1, 0.36, 1));
        }
        @media (prefers-reduced-motion: reduce) {
          .ivory-task-pulse {
            animation: none !important;
          }
        }
      `}</style>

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
        <div className="max-w-[min(1440px,94%)] mx-auto w-full">
          {/* Başlık + Tamamlandı Rozeti */}
          <div className="mb-3.5 sm:mb-4 flex flex-row items-center justify-between gap-2.5 sm:gap-3 border-b border-[var(--border-subtle)] pb-3 sm:pb-4">
            <div className="min-w-0">
              <h2
                className="text-[22px] sm:text-[28px] font-semibold text-[var(--text-primary)] tracking-tight leading-tight"
                style={{ fontFamily: 'var(--serif)' }}
              >
                Görevler
              </h2>
              <p className="hidden sm:block text-[13.5px] text-[var(--text-muted)] mt-1">
                Doğrudan görev ekle veya notlarındaki kontrol listelerini tek panodan yönet.
              </p>
            </div>
            {items.length > 0 && (
              <div
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 text-[12px] font-semibold border rounded-[var(--radius-pill)] shrink-0 tabular-nums"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent-primary)',
                }}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {completedTotal} / {items.length}
                  <span className="hidden sm:inline"> Tamamlandı</span>
                </span>
              </div>
            )}
          </div>

          {/* Tek satır hızlı görev ekleme: Mobilde tek yumuşak kapsül, masaüstünde tam şerit */}
          {onCreateTask && (
            <form onSubmit={handleQuickAdd} className="mb-3 sm:mb-3.5">
              {/* Mobil birleşik kapsül (< md) */}
              <div
                className="flex md:hidden items-center gap-1 pl-3.5 pr-1.5 py-1 border rounded-[var(--radius-lg)] transition-colors focus-within:border-[var(--accent-primary)]"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <input
                  type="text"
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  maxLength={MAX_TASK_TITLE_LENGTH}
                  placeholder="Görev ekle…"
                  aria-label="Hızlı görev ekle"
                  className="flex-1 min-w-0 min-h-[40px] bg-transparent text-[14px] text-[var(--text-primary)] focus:outline-none placeholder:text-[var(--text-muted)]"
                />
                <button
                  type="button"
                  onClick={() => openCreateDialog('todo')}
                  aria-label="Detaylı görev ekle"
                  title="Detaylı ekle"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] shrink-0 cursor-pointer transition-colors"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </button>
                <button
                  type="submit"
                  disabled={!quickTitle.trim()}
                  aria-label="Görev ekle"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[var(--radius-md)] shrink-0 cursor-pointer transition-colors disabled:cursor-not-allowed"
                  style={
                    quickTitle.trim()
                      ? {
                          backgroundColor: 'var(--accent-button)',
                          color: 'var(--on-accent)',
                        }
                      : {
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-muted)',
                        }
                  }
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Masaüstü şeridi (>= md) */}
              <div className="hidden md:flex flex-row items-center gap-2">
                <div className="flex-1 min-w-0 flex items-center gap-2">
                  <input
                    type="text"
                    value={quickTitle}
                    onChange={(e) => setQuickTitle(e.target.value)}
                    maxLength={MAX_TASK_TITLE_LENGTH}
                    placeholder="Yeni görev yaz ve Enter’a bas…"
                    aria-label="Hızlı görev ekle"
                    className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 text-[14px] border rounded-[var(--radius-md)] bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  <button
                    type="submit"
                    disabled={!quickTitle.trim()}
                    className="min-h-[42px] px-4 py-2 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-md)] shrink-0 cursor-pointer transition-colors disabled:cursor-not-allowed"
                    style={
                      quickTitle.trim()
                        ? {
                            backgroundColor: 'var(--accent-button)',
                            color: 'var(--on-accent)',
                            border: '1px solid transparent',
                          }
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-muted)',
                            border: '1px solid var(--border-subtle)',
                          }
                    }
                  >
                    <Plus className="w-4 h-4" />
                    <span>Ekle</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => openCreateDialog('todo')}
                  className="min-h-[42px] px-3.5 py-2 text-[13px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-border)] inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-md)] shrink-0 cursor-pointer transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Detaylı ekle</span>
                </button>
              </div>
            </form>
          )}

          {/* Arama & Filtre şeridi (Masaüstü >= md doğrudan görünür) */}
          <div className="hidden md:flex mb-5 flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1 sm:mx-0 sm:px-0 sm:flex-wrap" role="group" aria-label="Görev filtreleri">
              {FILTER_OPTIONS.map((opt) => {
                const isActive = activeFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveFilter(opt.key)}
                    className="min-h-[36px] sm:min-h-[34px] px-3 py-1 text-[12px] font-medium border rounded-[var(--radius-pill)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    style={{
                      backgroundColor: isActive ? 'var(--accent-button)' : 'var(--bg-card)',
                      borderColor: isActive ? 'var(--accent-primary)' : 'var(--border-subtle)',
                      color: isActive ? 'var(--on-accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <span>{opt.label}</span>
                    {opt.key === 'overdue' && overdueTotal > 0 && (
                      <span
                        className="px-1.5 py-0 rounded-[var(--radius-pill)] text-[11px] font-semibold tabular-nums"
                        style={{
                          backgroundColor: isActive ? 'color-mix(in srgb, var(--on-accent) 20%, transparent)' : 'var(--bad-soft)',
                          color: isActive ? 'var(--on-accent)' : 'var(--bad-strong)',
                        }}
                      >
                        {overdueTotal}
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                aria-pressed={hideCompleted}
                onClick={() => setHideCompleted((prev) => !prev)}
                className="min-h-[36px] sm:min-h-[34px] px-3 py-1 text-[12px] font-medium border rounded-[var(--radius-pill)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor: hideCompleted ? 'var(--accent-soft)' : 'var(--bg-card)',
                  borderColor: hideCompleted ? 'var(--accent-border)' : 'var(--border-subtle)',
                  color: hideCompleted ? 'var(--accent-primary)' : 'var(--text-secondary)',
                }}
              >
                {hideCompleted ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>Tamamlananları gizle</span>
              </button>
            </div>

            <div className="flex items-center gap-2 w-full lg:w-auto lg:min-w-[260px]">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Görevlerde ara…"
                  aria-label="Görevlerde ara"
                  className="w-full min-h-[34px] pl-8 pr-8 py-1 text-[13px] border rounded-[var(--radius-md)] bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] placeholder:text-[var(--text-muted)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Aramayı temizle"
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveFilter('all');
                    setHideCompleted(false);
                  }}
                  className="min-h-[34px] px-2.5 text-[12px] border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-[var(--radius-md)] shrink-0 cursor-pointer"
                >
                  Temizle
                </button>
              )}
            </div>
          </div>

          {/* Mobil sekme çubuğu + kompakt arama/filtre açma butonu (< md) */}
          {(() => {
            const activeFilterCount =
              (activeFilter !== 'all' ? 1 : 0) +
              (hideCompleted ? 1 : 0) +
              (searchQuery.trim() ? 1 : 0);
            return (
              <div className="md:hidden mb-3.5">
                <div className="flex items-center gap-2">
                  <div
                    role="tablist"
                    aria-label="Görev durumları"
                    className="flex-1 min-w-0 flex items-center gap-0.5 p-1 border rounded-[var(--radius-lg)] box-border"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {columns.map((col) => {
                      const active = mobileTab === col.key;
                      const mobileLabel = col.key === 'todo' ? 'Bekleyen' : col.key === 'inprogress' ? 'Sürüyor' : 'Tamamlandı';
                      return (
                        <button
                          key={col.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => selectMobileTab(col.key)}
                          className="relative flex-auto min-w-0 min-h-[40px] px-1.5 py-1.5 text-[11.5px] font-semibold rounded-[var(--radius-md)] flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                            color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                          }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-[var(--radius-pill)] shrink-0"
                            style={{ backgroundColor: col.dotColor }}
                          />
                          <span>{mobileLabel}</span>
                          <span className="tabular-nums text-[11px] opacity-80 shrink-0">{col.items.length}</span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setMobileFiltersOpen((prev) => !prev)}
                    aria-label="Arama ve filtreler"
                    aria-expanded={mobileFiltersOpen}
                    title="Arama ve filtreler"
                    className="relative min-w-[44px] min-h-[44px] inline-flex items-center justify-center border rounded-[var(--radius-lg)] shrink-0 cursor-pointer transition-colors"
                    style={{
                      backgroundColor: mobileFiltersOpen || hasActiveFilters ? 'var(--accent-soft)' : 'var(--bg-card)',
                      borderColor: mobileFiltersOpen || hasActiveFilters ? 'var(--accent-border)' : 'var(--border-subtle)',
                      color: mobileFiltersOpen || hasActiveFilters ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <Search className="w-4 h-4" />
                    {activeFilterCount > 0 && (
                      <span
                        className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 text-[10px] font-bold rounded-[var(--radius-pill)] flex items-center justify-center tabular-nums"
                        style={{
                          backgroundColor: 'var(--accent-button)',
                          color: 'var(--on-accent)',
                        }}
                      >
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                </div>

                {mobileFiltersOpen && (
                  <div
                    className="mt-2.5 p-3 rounded-[var(--radius-md)] flex flex-col gap-2.5"
                    style={{ backgroundColor: 'var(--bg-elevated)' }}
                  >
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Görevlerde ara…"
                        aria-label="Görevlerde ara"
                        className="w-full min-h-[40px] pl-9 pr-9 py-1.5 text-[13.5px] rounded-[var(--radius-md)] bg-[var(--bg-card)] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)] placeholder:text-[var(--text-muted)]"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Aramayı temizle"
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Görev filtreleri">
                      {FILTER_OPTIONS.map((opt) => {
                        const isActive = activeFilter === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => setActiveFilter(opt.key)}
                            className="min-h-[36px] px-3 py-1 text-[12px] font-medium rounded-[var(--radius-pill)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                            style={{
                              backgroundColor: isActive ? 'var(--accent-button)' : 'var(--bg-card)',
                              color: isActive ? 'var(--on-accent)' : 'var(--text-secondary)',
                            }}
                          >
                            <span>{opt.label}</span>
                            {opt.key === 'overdue' && overdueTotal > 0 && (
                              <span
                                className="px-1.5 py-0 rounded-[var(--radius-pill)] text-[11px] font-semibold tabular-nums"
                                style={{
                                  backgroundColor: isActive ? 'color-mix(in srgb, var(--on-accent) 20%, transparent)' : 'var(--bad-soft)',
                                  color: isActive ? 'var(--on-accent)' : 'var(--bad-strong)',
                                }}
                              >
                                {overdueTotal}
                              </span>
                            )}
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        aria-pressed={hideCompleted}
                        onClick={() => setHideCompleted((prev) => !prev)}
                        className="min-h-[36px] px-3 py-1 text-[12px] font-medium rounded-[var(--radius-pill)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                        style={{
                          backgroundColor: hideCompleted ? 'var(--accent-soft)' : 'var(--bg-card)',
                          color: hideCompleted ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {hideCompleted ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>Tamamlananları gizle</span>
                      </button>

                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setActiveFilter('all');
                            setHideCompleted(false);
                          }}
                          className="min-h-[36px] px-3 py-1 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-[var(--radius-pill)] cursor-pointer"
                        >
                          Temizle
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* 3 Eşit Sütun (Masaüstünde yan yana, mobilde yatay swipe + scroll-snap) */}
          <div
            ref={kanbanScrollRef}
            onScroll={handleKanbanScroll}
            className="flex overflow-x-auto snap-x snap-mandatory scroll-smooth gap-3 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:grid md:grid-cols-3 md:gap-4 lg:gap-5 md:overflow-visible md:snap-none md:pb-0 md:items-stretch"
          >
            {columns.map((col) => {
              const isDropTarget = Boolean(
                draggingTask && dropTarget?.column === col.key && !dropTarget.overTaskId && draggingTask.task.status !== col.key,
              );
              return (
                <div
                  key={col.key}
                  data-kanban-column={col.key}
                  className="flex flex-col w-full shrink-0 snap-center snap-always md:w-auto md:shrink md:snap-align-none min-h-[260px] md:h-full min-w-0 p-3.5 sm:p-5 border border-[var(--border-subtle)] md:border-t-2 md:border-t-[var(--accent-primary)] rounded-[var(--radius-lg)]"
                  style={{
                    backgroundColor: 'var(--bg-sidebar)',
                    borderColor: isDropTarget ? 'var(--accent-primary)' : 'var(--border-subtle)',
                    boxShadow: isDropTarget ? 'inset 0 0 0 1px var(--accent-primary)' : undefined,
                  }}
                >
                  <div
                    className="flex items-center justify-between pb-2.5 md:pb-3 mb-3 md:mb-3.5 border-b shrink-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-[var(--radius-pill)] shrink-0"
                        style={{ backgroundColor: col.dotColor }}
                      />
                      <h3 className="text-[12.5px] font-bold uppercase tracking-wider text-[var(--text-secondary)] truncate">
                        {col.title}
                      </h3>
                    </div>
                    <span
                      className="text-[12px] font-mono px-2 py-0.5 font-semibold border rounded-[var(--radius-pill)] tabular-nums shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {col.items.length}
                    </span>
                  </div>

                  {isDropTarget && (
                    <div
                      className="mb-2.5 py-2 px-3 border border-dashed rounded-[var(--radius-md)] text-center text-[12px] font-medium shrink-0"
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
                      <React.Fragment key={task.id}>
                        {renderTaskCard(task)}
                      </React.Fragment>
                    ))}

                    {col.items.length === 0 && !isDropTarget && (
                      <div className="flex-1 min-h-[160px] md:min-h-[180px] py-8 px-4 text-center border border-dashed border-[var(--border-subtle)] bg-[var(--bg-card)] flex flex-col items-center justify-center gap-1.5 rounded-[var(--radius-lg)]">
                        {col.emptyIcon}
                        <p className="text-[13px] text-[var(--text-muted)] font-medium">{col.emptyTitle}</p>
                        {col.emptySub && (
                          <p className="text-[12px] text-[var(--text-muted)] opacity-75 max-w-[260px]">{col.emptySub}</p>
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

      {/* Inline fallback Undo toast (only shown when parent doesn't supply onNotify) */}
      {inlineToast && !onNotify && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 border rounded-[var(--radius-md)] flex items-center gap-3 max-w-[min(420px,92vw)]"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-strong)',
            borderTop: '2px solid var(--accent-primary)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          <span className="text-[13px] text-[var(--text-primary)]">{inlineToast.message}</span>
          {inlineToast.onUndo && (
            <button
              type="button"
              onClick={() => {
                const fn = inlineToast.onUndo;
                dismissInlineToast();
                fn?.();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] font-semibold rounded-[var(--radius-xs)] border cursor-pointer shrink-0"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent-border)',
                color: 'var(--accent-primary)',
              }}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Geri al</span>
            </button>
          )}
          <button
            type="button"
            onClick={dismissInlineToast}
            aria-label="Bildirimi kapat"
            className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Detaylı görev ekleme / düzenleme dialogu (2 katmanlı alt sheet uyumlu) */}
      {dialog && (() => {
        const tomorrowIso = addDaysIso(todayIso, 1);
        const weekendIso = getNextWeekendIso(todayIso);
        const quickDates: { label: string; value: string }[] = [
          { label: 'Bugün', value: todayIso },
          { label: 'Yarın', value: tomorrowIso },
          { label: 'Hafta sonu', value: weekendIso },
        ];
        const isCustomDate = Boolean(dialog.dueDate) && !quickDates.some((q) => q.value === dialog.dueDate);
        const extraDetailCount =
          (dialog.description.trim() ? 1 : 0) +
          (dialog.linkedNoteId ? 1 : 0) +
          (dialog.status !== 'todo' ? 1 : 0);
        return (
          <PersonalDialog
            title={dialog.mode === 'create' ? 'Yeni görev' : 'Görevi düzenle'}
            subtitle={dialog.mode === 'create' ? 'Ad, tarih ve öncelikle hızlıca ekle.' : 'Görev ayrıntılarını güncelle.'}
            size="md"
            onClose={() => setDialog(null)}
          >
            <form onSubmit={handleDialogSubmit} className="space-y-4">
              {/* Katman 1: Ad + hızlı Tarih ve Öncelik çipleri */}
              <div className="space-y-1.5">
                <label htmlFor="task-dialog-title" className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                  Görev adı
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
                  className="w-full min-h-[44px] px-3.5 py-2 text-[14px] border rounded-[var(--radius-md)] bg-[var(--bg-input)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--text-secondary)]">Tarih</span>
                  {dialog.dueDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setDialog((prev) => prev ? { ...prev, dueDate: '' } : null);
                        setDialogDatePickerOpen(false);
                      }}
                      className="text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      Temizle
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Hızlı tarih seçimi">
                  {quickDates.map((item) => {
                    const active = dialog.dueDate === item.value;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setDialog((prev) => prev ? { ...prev, dueDate: prev.dueDate === item.value ? '' : item.value } : null);
                          setDialogDatePickerOpen(false);
                        }}
                        className="min-h-[36px] px-3 py-1.5 text-[12.5px] font-medium border rounded-[var(--radius-pill)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-card)',
                          borderColor: active ? 'var(--accent-primary)' : 'var(--border-subtle)',
                          color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    aria-expanded={dialogDatePickerOpen || isCustomDate}
                    onClick={() => setDialogDatePickerOpen((prev) => !prev)}
                    className="min-h-[36px] px-3 py-1.5 text-[12.5px] font-medium border rounded-[var(--radius-pill)] inline-flex items-center gap-1.5 cursor-pointer transition-colors tabular-nums"
                    style={{
                      backgroundColor: isCustomDate ? 'var(--accent-soft)' : 'var(--bg-card)',
                      borderColor: isCustomDate || dialogDatePickerOpen ? 'var(--accent-primary)' : 'var(--border-subtle)',
                      color: isCustomDate ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isCustomDate ? formatShortDate(dialog.dueDate) : 'Tarih seç'}</span>
                  </button>
                </div>

                {(dialogDatePickerOpen || isCustomDate) && (
                  <div className="relative pt-1">
                    <input
                      id="task-dialog-due"
                      type="date"
                      value={dialog.dueDate}
                      onChange={(e) => setDialog((prev) => prev ? { ...prev, dueDate: e.target.value } : null)}
                      aria-label="Son tarih"
                      className="w-full min-h-[42px] pl-3.5 pr-9 py-2 text-[13.5px] border rounded-[var(--radius-md)] bg-[var(--bg-input)] text-[var(--accent-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] tabular-nums [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-y-0 [&::-webkit-calendar-picker-indicator]:right-0 [&::-webkit-calendar-picker-indicator]:w-9 [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                    />
                    <Calendar
                      size={15}
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 pt-0.5 text-[var(--accent-primary)]"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <span className="block text-[12px] font-semibold text-[var(--text-secondary)]">Öncelik</span>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Öncelik seçimi">
                  {(['low', 'medium', 'high'] as TaskPriority[]).map((level) => {
                    const meta = PRIORITY_META[level];
                    const active = dialog.priority === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDialog((prev) => prev ? { ...prev, priority: prev.priority === level ? '' : level } : null)}
                        className="min-h-[36px] px-3.5 py-1.5 text-[12.5px] font-semibold border rounded-[var(--radius-pill)] cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? meta.bg : 'var(--bg-card)',
                          borderColor: active ? meta.border : 'var(--border-subtle)',
                          color: active ? meta.color : 'var(--text-secondary)',
                        }}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Katman 2: Kapalı "Ayrıntı ekle" bölümü */}
              <div className="border-t border-[var(--border-subtle)] pt-3">
                <button
                  type="button"
                  aria-expanded={dialogDetailsOpen}
                  onClick={() => setDialogDetailsOpen((prev) => !prev)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 -mx-1 rounded-[var(--radius-md)] flex items-center justify-between gap-2 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
                    <span>Ayrıntı ekle</span>
                    {extraDetailCount > 0 && (
                      <span
                        className="px-1.5 py-0.5 text-[11px] font-semibold rounded-[var(--radius-pill)] tabular-nums"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        {extraDetailCount}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-150 ${dialogDetailsOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {dialogDetailsOpen && (
                  <div className="mt-3 space-y-3.5">
                    <div className="space-y-1.5">
                      <label htmlFor="task-dialog-desc" className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                        Açıklama <span className="font-normal text-[var(--text-muted)]">(isteğe bağlı)</span>
                      </label>
                      <textarea
                        id="task-dialog-desc"
                        value={dialog.description}
                        onChange={(e) => setDialog((prev) => prev ? { ...prev, description: e.target.value } : null)}
                        maxLength={MAX_TASK_DESCRIPTION_LENGTH}
                        rows={3}
                        placeholder="Kısa not veya adımlar…"
                        className="w-full px-3.5 py-2 text-[13.5px] border rounded-[var(--radius-md)] bg-[var(--bg-input)] text-[var(--text-primary)] border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent-primary)] resize-y"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label htmlFor="task-dialog-status" className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                          Durum
                        </label>
                        <PersonalSelect
                          id="task-dialog-status"
                          ariaLabel="Durum"
                          value={dialog.status}
                          onChange={(value) => setDialog((prev) => prev ? { ...prev, status: value as TaskStatus } : null)}
                          className="w-full min-h-[42px]"
                          options={[
                            { value: 'todo', label: 'Yapılacaklar' },
                            { value: 'inprogress', label: 'Üzerinde Çalışılan' },
                            { value: 'completed', label: 'Tamamlandı' },
                          ]}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="task-dialog-note" className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                          İlişkili not <span className="font-normal text-[var(--text-muted)]">(isteğe bağlı)</span>
                        </label>
                        <PersonalSelect
                          id="task-dialog-note"
                          ariaLabel="İlişkili not"
                          value={dialog.linkedNoteId}
                          onChange={(value) => setDialog((prev) => prev ? { ...prev, linkedNoteId: value } : null)}
                          className="w-full min-h-[42px]"
                          options={[
                            { value: '', label: 'Bağlantı yok' },
                            ...linkableNotes.map((n) => ({
                              value: n.id,
                              label: n.title || 'Başlıksız not',
                            })),
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className="min-h-[44px] px-4 py-2 text-[13.5px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-md)] cursor-pointer transition-colors"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={!dialog.title.trim()}
                  className="min-h-[44px] px-5 py-2 text-[13.5px] font-semibold rounded-[var(--radius-md)] disabled:opacity-45 cursor-pointer transition-colors"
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
        );
      })()}

      {/* Sürüklenen kartın imleç/parmak takip eden önizlemesi */}
      {draggingTask && (
        <div
          aria-hidden="true"
          className="fixed z-50 pointer-events-none p-3.5 rounded-[var(--radius-lg)] flex items-start gap-2.5"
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
            <div className="text-[14.5px] font-medium leading-relaxed text-[var(--text-primary)] break-words line-clamp-2">
              {renderFormattedTaskText(draggingTask.task.title)}
            </div>
            {(draggingTask.task.linkedNoteTitle || draggingTask.task.noteTitle) && (
              <div className="text-[12px] text-[var(--text-muted)] truncate mt-0.5">
                {draggingTask.task.linkedNoteTitle || draggingTask.task.noteTitle}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
