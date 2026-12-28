import type { Note } from '../types/note';

export type TaskStatus = 'todo' | 'inprogress' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high';

export const MAX_TASK_TITLE_LENGTH = 300;
export const MAX_TASK_DESCRIPTION_LENGTH = 5000;

export interface TaskRecord {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  dueDate?: string;
  priority?: TaskPriority;
  linkedNoteId?: string;
  order?: number;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  status?: TaskStatus;
  dueDate?: string;
  priority?: TaskPriority;
  linkedNoteId?: string;
  order?: number;
}

export interface ParsedTask {
  id: string; noteId: string; noteTitle: string; text: string; description?: string; completed: boolean;
  status: TaskStatus; lineIndex: number;
}

export interface UnifiedTaskItem {
  id: string;
  source: 'task' | 'note';
  title: string;
  description?: string;
  status: TaskStatus;
  completed: boolean;
  dueDate?: string;
  priority?: TaskPriority;
  linkedNoteId?: string;
  linkedNoteTitle?: string;
  order?: number;
  createdAt?: number;
  updatedAt?: number;
  lineIndex?: number;
  noteId?: string;
  noteTitle?: string;
  taskRecord?: TaskRecord;
}

export interface TaskSummary {
  total: number;
  todo: number;
  inProgress: number;
  completed: number;
  open: number;
  overdue: number;
}

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Shared with the task workspace: parses legacy markdown checkboxes inside notes.
export function extractTasks(notes: Note[]): ParsedTask[] {
  return notes.filter(note => !note.isTrashed && !note.isLocked).flatMap(note => {
    const lines = note.content.split('\n');
    const tasks: ParsedTask[] = [];
    let activeFence: { char: '`' | '~'; length: number } | null = null;

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        const char = marker[0] as '`' | '~';
        if (!activeFence) {
          activeFence = { char, length: marker.length };
        } else if (activeFence.char === char && marker.length >= activeFence.length && !fenceMatch[2].trim()) {
          activeFence = null;
        }
        continue;
      }
      if (activeFence) continue;

      const taskMatch = line.match(/^\s*[-*]\s+\[([ xX])\]\s*(.*)$/);
      if (!taskMatch) continue;

      const completed = taskMatch[1].toLowerCase() === 'x';
      const rawText = taskMatch[2].trim();
      const inProgress = rawText.toLowerCase().includes('#inprogress') || rawText.toLowerCase().includes('sürüyor');
      const description = note.tags.includes('quick-task') && lineIndex === 0
        ? lines.slice(1).join('\n').trim()
        : lineIndex + 1 < lines.length && /^> Açıklama: /.test(lines[lineIndex + 1])
          ? lines[lineIndex + 1].replace(/^> Açıklama: /, '').trim()
          : undefined;

      tasks.push({
        id: `${note.id}-line-${lineIndex}`,
        noteId: note.id,
        noteTitle: note.title,
        text: rawText.replace(/\s*#inprogress\b/i, '').trim(),
        ...(description ? { description } : {}),
        completed,
        status: completed ? 'completed' : inProgress ? 'inprogress' : 'todo',
        lineIndex,
      });
    }

    return tasks;
  });
}

export function mergeUnifiedTasks(taskRecords: TaskRecord[], notes: Note[]): UnifiedTaskItem[] {
  const noteMap = new Map(notes.filter(n => !n.isTrashed).map(n => [n.id, n]));
  const firstClassItems: UnifiedTaskItem[] = taskRecords
    .filter(task => !task.deleted)
    .sort((a, b) => {
      const orderA = a.order ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.order ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return b.updatedAt - a.updatedAt;
    })
    .map(task => {
      const linkedNote = task.linkedNoteId ? noteMap.get(task.linkedNoteId) : undefined;
      return {
        id: task.id,
        source: 'task',
        title: task.title,
        ...(task.description ? { description: task.description } : {}),
        status: task.status,
        completed: task.status === 'completed',
        ...(task.dueDate ? { dueDate: task.dueDate } : {}),
        ...(task.priority ? { priority: task.priority } : {}),
        ...(task.linkedNoteId ? { linkedNoteId: task.linkedNoteId } : {}),
        ...(linkedNote ? { linkedNoteTitle: linkedNote.title } : {}),
        ...(task.order !== undefined ? { order: task.order } : {}),
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        taskRecord: task,
      };
    });

  const noteItems: UnifiedTaskItem[] = extractTasks(notes).map(parsed => ({
    id: parsed.id,
    source: 'note',
    title: parsed.text,
    ...(parsed.description ? { description: parsed.description } : {}),
    status: parsed.status,
    completed: parsed.completed,
    lineIndex: parsed.lineIndex,
    noteId: parsed.noteId,
    noteTitle: parsed.noteTitle,
  }));

  return [...firstClassItems, ...noteItems];
}

export function summarizeTasks(taskRecords: TaskRecord[], notes: Note[], todayIso: string = getTodayIsoLocal()): TaskSummary {
  const items = mergeUnifiedTasks(taskRecords, notes);
  let todo = 0;
  let inProgress = 0;
  let completed = 0;
  let overdue = 0;

  for (const item of items) {
    if (item.status === 'completed') completed++;
    else if (item.status === 'inprogress') inProgress++;
    else todo++;

    if (item.status !== 'completed' && item.dueDate && item.dueDate < todayIso) {
      overdue++;
    }
  }

  return {
    total: items.length,
    todo,
    inProgress,
    completed,
    open: todo + inProgress,
    overdue,
  };
}
