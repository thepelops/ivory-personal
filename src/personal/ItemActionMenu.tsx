import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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

interface MenuCoords {
  top: number;
  left: number;
  maxHeight: number;
}

const VIEWPORT_MARGIN = 8;
const MENU_OFFSET = 4;
const ESTIMATED_WIDTH = 224;
const ESTIMATED_HEIGHT = 240;

function getFocusableMenuItems(container: HTMLElement | null): HTMLButtonElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled), button[role="menuitemradio"]:not(:disabled)'),
  );
}

function getMainMenuItems(container: HTMLElement | null): HTMLButtonElement[] {
  if (!container) return [];
  return Array.from(
    container.querySelectorAll<HTMLButtonElement>(':scope > button[role="menuitem"]:not(:disabled)'),
  );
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
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [inDialog, setInDialog] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const folderTriggerRef = useRef<HTMLButtonElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const focusFirstSubmenuRef = useRef(false);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const maxViewportHeight = Math.max(120, window.innerHeight - VIEWPORT_MARGIN * 2);
    const menuWidth = menu?.offsetWidth || ESTIMATED_WIDTH;
    const rawMenuHeight = menu ? menu.scrollHeight : ESTIMATED_HEIGHT;
    const menuHeight = Math.min(rawMenuHeight, maxViewportHeight);

    let left = rect.right - menuWidth;
    if (left < VIEWPORT_MARGIN) {
      left = Math.min(rect.left, window.innerWidth - menuWidth - VIEWPORT_MARGIN);
    }
    if (left + menuWidth > window.innerWidth - VIEWPORT_MARGIN) {
      left = window.innerWidth - menuWidth - VIEWPORT_MARGIN;
    }

    const spaceBelow = window.innerHeight - rect.bottom - MENU_OFFSET - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - MENU_OFFSET - VIEWPORT_MARGIN;

    let top: number;
    let maxHeight: number;
    if (spaceBelow >= menuHeight || spaceBelow >= spaceAbove) {
      top = Math.max(VIEWPORT_MARGIN, rect.bottom + MENU_OFFSET);
      maxHeight = Math.max(120, Math.min(maxViewportHeight, spaceBelow));
    } else {
      maxHeight = Math.max(120, Math.min(maxViewportHeight, spaceAbove));
      const effectiveHeight = Math.min(menuHeight, maxHeight);
      top = Math.max(VIEWPORT_MARGIN, rect.top - effectiveHeight - MENU_OFFSET);
    }

    setCoords({
      top,
      left: Math.max(VIEWPORT_MARGIN, left),
      maxHeight,
    });
  }, []);

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    setFoldersOpen(false);
    setCoords(null);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  // Measure and place menu in a single pass before paint (no visual jump)
  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, foldersOpen, folders.length, updatePosition]);

  // Focus first item when opening menu
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const items = getMainMenuItems(menuRef.current);
      items[0]?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // Focus first submenu item when opened via ArrowRight
  useEffect(() => {
    if (!open || !foldersOpen || !focusFirstSubmenuRef.current) return;
    focusFirstSubmenuRef.current = false;
    const raf = window.requestAnimationFrame(() => {
      const subItems = getFocusableMenuItems(submenuRef.current);
      subItems[0]?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, foldersOpen]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (foldersOpen) {
          setFoldersOpen(false);
          folderTriggerRef.current?.focus();
        } else {
          close(true);
        }
      }
    };
    const onScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      updatePosition();
    };
    const onResize = () => updatePosition();

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, foldersOpen, close, updatePosition]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const active = document.activeElement as HTMLButtonElement | null;
    const insideSubmenu = Boolean(active && submenuRef.current?.contains(active));

    if (insideSubmenu) {
      const subItems = getFocusableMenuItems(submenuRef.current);
      if (subItems.length === 0) return;
      const idx = active ? subItems.indexOf(active) : -1;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        subItems[(idx + 1) % subItems.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        subItems[(idx - 1 + subItems.length) % subItems.length]?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        subItems[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        subItems[subItems.length - 1]?.focus();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setFoldersOpen(false);
        folderTriggerRef.current?.focus();
      }
      return;
    }

    const items = getMainMenuItems(menuRef.current);
    if (items.length === 0) return;
    const idx = active ? items.indexOf(active) : -1;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'ArrowRight' && active === folderTriggerRef.current) {
      e.preventDefault();
      if (foldersOpen) {
        getFocusableMenuItems(submenuRef.current)[0]?.focus();
      } else {
        focusFirstSubmenuRef.current = true;
        setFoldersOpen(true);
      }
    } else if (e.key === 'ArrowLeft' && active === folderTriggerRef.current && foldersOpen) {
      e.preventDefault();
      setFoldersOpen(false);
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  const openMenu = () => {
    setInDialog(Boolean(triggerRef.current?.closest('[role="dialog"], .personal-dialog')));
    setOpen(true);
  };

  const menuClass = ['personal-context-menu', inDialog ? 'is-in-dialog' : ''].filter(Boolean).join(' ');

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
          if (open) {
            close(false);
          } else {
            openMenu();
          }
        }}
        onKeyDown={e => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            e.stopPropagation();
            openMenu();
          }
        }}
      >
        <MoreHorizontal size={15} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className={menuClass}
            role="menu"
            aria-label={`${itemTitle || 'Çalışma'} seçenekleri`}
            style={{
              top: coords?.top ?? 0,
              left: coords?.left ?? 0,
              maxHeight: coords?.maxHeight,
              visibility: coords ? 'visible' : 'hidden',
            }}
            onKeyDown={handleMenuKeyDown}
            onClick={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
          >
            <button
              ref={folderTriggerRef}
              type="button"
              role="menuitem"
              className={`personal-context-menu-item ${foldersOpen ? 'is-active' : ''}`}
              aria-expanded={foldersOpen}
              aria-haspopup="menu"
              onClick={() => setFoldersOpen(v => !v)}
            >
              <FolderInput size={14} />
              <span>Klasöre taşı</span>
              <ChevronRight size={13} className={`personal-context-menu-chevron ${foldersOpen ? 'is-open' : ''}`} />
            </button>

            {foldersOpen && (
              <div ref={submenuRef} className="personal-context-submenu" role="group" aria-label="Hedef klasör seç">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={!currentFolderId}
                  className={`personal-context-submenu-item ${!currentFolderId ? 'is-selected' : ''}`}
                  onClick={() => {
                    onMoveToFolder(null);
                    close(true);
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
                        close(true);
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
                  close(true);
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
                  close(true);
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
                  close(true);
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
                  close(true);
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
                close(true);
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
