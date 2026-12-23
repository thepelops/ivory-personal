import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, FolderInput, FolderOpen, FolderX, Link2, MoreHorizontal, Pencil, Pin, Settings, Trash2 } from 'lucide-react';
import type { Folder } from '../types/note';
import { getFolderColor } from './folderColors';

export interface ItemActionMenuProps {
  itemTitle: string;
  folders: Folder[];
  currentFolderId?: string | null;
  isPinned?: boolean;
  onMoveToFolder: (folderId: string | null) => void;
  onManageLinks?: () => void;
  onRename?: () => void;
  onTogglePin?: () => void;
  onOpenSettings?: () => void;
  settingsLabel?: string;
  onDelete: () => void;
  deleteLabel?: string;
  triggerClassName?: string;
  triggerLabel?: string;
}

export function ItemActionMenu({
  itemTitle,
  folders,
  currentFolderId = null,
  isPinned,
  onMoveToFolder,
  onManageLinks,
  onRename,
  onTogglePin,
  onOpenSettings,
  settingsLabel = 'Özellikler',
  onDelete,
  deleteLabel = 'Çöp kutusuna taşı',
  triggerClassName = '',
  triggerLabel,
}: ItemActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = menu?.offsetWidth || 220;
    const menuHeight = menu?.offsetHeight || 220;
    const margin = 8;
    let left = rect.right - menuWidth;
    if (left < margin) left = Math.min(rect.left, window.innerWidth - menuWidth - margin);
    if (left + menuWidth > window.innerWidth - margin) left = window.innerWidth - menuWidth - margin;
    let top = rect.bottom + 4;
    if (top + menuHeight > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - menuHeight - 4);
    }
    setCoords({ top: Math.max(margin, top), left: Math.max(margin, left) });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, foldersOpen]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
      setFoldersOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        setFoldersOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onScrollOrResize = () => updatePosition();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    setFoldersOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`personal-item-menu-trigger ${open ? 'is-open' : ''} ${triggerClassName}`.trim()}
        aria-label={triggerLabel || `${itemTitle || 'Çalışma'} işlemleri`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="İşlemler"
        onClick={e => {
          e.stopPropagation();
          setOpen(prev => {
            if (prev) setFoldersOpen(false);
            return !prev;
          });
        }}
      >
        <MoreHorizontal size={15} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="personal-context-menu"
            role="menu"
            aria-label={`${itemTitle || 'Çalışma'} seçenekleri`}
            style={{ top: coords.top, left: coords.left }}
            onClick={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              className={`personal-context-menu-item ${foldersOpen ? 'is-active' : ''}`}
              aria-expanded={foldersOpen}
              onClick={() => setFoldersOpen(v => !v)}
            >
              <FolderInput size={14} />
              <span>Klasöre taşı</span>
              <ChevronRight size={13} className={`personal-context-menu-chevron ${foldersOpen ? 'is-open' : ''}`} />
            </button>

            {foldersOpen && (
              <div className="personal-context-submenu" role="group" aria-label="Hedef klasör seç">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={!currentFolderId}
                  className={`personal-context-submenu-item ${!currentFolderId ? 'is-selected' : ''}`}
                  onClick={() => {
                    onMoveToFolder(null);
                    close();
                  }}
                >
                  <FolderX size={13} />
                  <span>{currentFolderId ? 'Klasörden çıkar' : 'Klasörsüz'}</span>
                  {!currentFolderId && <Check size={13} className="personal-context-check" />}
                </button>
                {folders.map(folder => {
                  const color = getFolderColor(folder);
                  const selected = currentFolderId === folder.id;
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className={`personal-context-submenu-item ${selected ? 'is-selected' : ''}`}
                      onClick={() => {
                        onMoveToFolder(folder.id);
                        close();
                      }}
                    >
                      <FolderOpen size={13} style={color ? { color } : undefined} />
                      <span>{folder.name}</span>
                      {selected && <Check size={13} className="personal-context-check" />}
                    </button>
                  );
                })}
                {folders.length === 0 && (
                  <div className="personal-context-submenu-empty">Henüz klasör yok.</div>
                )}
              </div>
            )}

            {onManageLinks && (
              <button
                type="button"
                role="menuitem"
                className="personal-context-menu-item"
                onClick={() => {
                  close();
                  onManageLinks();
                }}
              >
                <Link2 size={14} />
                <span>Bağlantılar</span>
              </button>
            )}

            {onRename && (
              <button
                type="button"
                role="menuitem"
                className="personal-context-menu-item"
                onClick={() => {
                  close();
                  onRename();
                }}
              >
                <Pencil size={14} />
                <span>Yeniden adlandır</span>
              </button>
            )}

            {onTogglePin && (
              <button
                type="button"
                role="menuitem"
                className="personal-context-menu-item"
                onClick={() => {
                  close();
                  onTogglePin();
                }}
              >
                <Pin size={14} />
                <span>{isPinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}</span>
              </button>
            )}

            {onOpenSettings && (
              <button
                type="button"
                role="menuitem"
                className="personal-context-menu-item"
                onClick={() => {
                  close();
                  onOpenSettings();
                }}
              >
                <Settings size={14} />
                <span>{settingsLabel}</span>
              </button>
            )}

            <div className="personal-context-menu-sep" aria-hidden="true" />

            <button
              type="button"
              role="menuitem"
              className="personal-context-menu-item is-danger"
              onClick={() => {
                close();
                onDelete();
              }}
            >
              <Trash2 size={14} />
              <span>{deleteLabel}</span>
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
