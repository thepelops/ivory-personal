import { Check, FolderOpen, FolderX, Plus } from 'lucide-react';
import type { Folder } from '../types/note';
import { getFolderColor } from './folderColors';

export interface FolderPickerProps {
  folders: Folder[];
  value: string | null;
  onChange: (folderId: string | null) => void;
  label?: string;
  onCreateFolder?: () => void;
  onSelectImmediate?: (folderId: string | null) => void;
  emptyLabel?: string;
}

export function FolderPicker({
  folders,
  value,
  onChange,
  label = 'Klasör',
  onCreateFolder,
  onSelectImmediate,
  emptyLabel = 'Klasörsüz (Genel)',
}: FolderPickerProps) {
  const handlePick = (folderId: string | null) => {
    onChange(folderId);
    onSelectImmediate?.(folderId);
  };

  return (
    <div className="personal-folder-picker">
      <div className="personal-folder-picker-head">
        <span>{label}</span>
        {onCreateFolder && (
          <button
            type="button"
            className="personal-folder-picker-new"
            onClick={onCreateFolder}
          >
            <Plus size={13} />
            <span>Yeni klasör</span>
          </button>
        )}
      </div>
      <div className="personal-folder-picker-list" role="listbox" aria-label={label}>
        <button
          type="button"
          role="option"
          aria-selected={!value}
          className={`personal-folder-picker-option ${!value ? 'is-selected' : ''}`}
          onClick={() => handlePick(null)}
        >
          <FolderX size={15} />
          <span>{emptyLabel}</span>
          {!value && <Check size={14} className="personal-folder-picker-check" />}
        </button>
        {folders.map(folder => {
          const color = getFolderColor(folder);
          const selected = value === folder.id;
          return (
            <button
              key={folder.id}
              type="button"
              role="option"
              aria-selected={selected}
              className={`personal-folder-picker-option ${selected ? 'is-selected' : ''}`}
              style={color ? { ['--folder-accent' as string]: color } : undefined}
              onClick={() => handlePick(folder.id)}
            >
              <FolderOpen size={15} style={color ? { color } : undefined} />
              <span>{folder.name}</span>
              {selected && <Check size={14} className="personal-folder-picker-check" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
