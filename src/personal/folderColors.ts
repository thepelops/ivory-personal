import type { Folder } from '../types/note';

export interface FolderColorOption {
  id: string;
  label: string;
  value: string;
}

export const FOLDER_COLORS: readonly FolderColorOption[] = [
  { id: 'neutral', label: 'Nötr', value: '' },
  { id: 'slate-blue', label: 'Kül Mavisi', value: '#6b8cae' },
  { id: 'sage', label: 'Adaçayı', value: '#6e9b7b' },
  { id: 'amber', label: 'Kehribar', value: '#c49a56' },
  { id: 'terracotta', label: 'Terrakota', value: '#be6e63' },
  { id: 'lavender', label: 'Lavanta', value: '#937cb5' },
  { id: 'teal', label: 'Petrol', value: '#5b9ea0' },
  { id: 'rose', label: 'Gül Kurusu', value: '#b8768b' },
  { id: 'olive', label: 'Zeytin', value: '#8f9762' },
  { id: 'stone', label: 'Taş Grisi', value: '#8c929c' },
] as const;

export const IVORY_DRAG_ITEM_MIME = 'application/x-ivory-note-id';

export function getFolderColor(folder?: Folder | null): string | undefined {
  const color = folder?.color?.trim();
  return color ? color : undefined;
}
