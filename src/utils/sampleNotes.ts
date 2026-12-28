import type { Folder, Note } from '../types/note';

export const initialFolders: Folder[] = [
  { id: 'folder-personal', name: 'Kişisel', icon: 'User', color: '#B87342' },
  { id: 'folder-work', name: 'İş & Projeler', icon: 'FolderGit2', color: '#2563EB' },
  { id: 'folder-ideas', name: 'Fikirler & Notlar', icon: 'Sparkles', color: '#4E7A58' },
  { id: 'folder-archive', name: 'Arşiv', icon: 'BookOpen', color: '#8C5B9E' },
];

export const baseNotes: Note[] = [];

export const graphDemoNotes: Note[] = [];

export const initialNotes: Note[] = [];

export function mergeDemoNotes(existingNotes: Note[], demoNotes: Note[] = graphDemoNotes): Note[] {
  const existingIds = new Set(existingNotes.map((note) => note.id));
  const missingDemoNotes = demoNotes.filter((note) => !existingIds.has(note.id));
  return missingDemoNotes.length > 0 ? [...existingNotes, ...missingDemoNotes] : existingNotes;
}
