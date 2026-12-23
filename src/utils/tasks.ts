import type { Note } from '../types/note';

export interface ParsedTask {
  id: string; noteId: string; noteTitle: string; text: string; description?: string; completed: boolean;
  status: 'todo' | 'inprogress' | 'completed'; lineIndex: number;
}

// Shared with the task workspace: no separate task state or storage.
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
