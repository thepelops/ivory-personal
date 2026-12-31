import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { pushBackLayer } from './backLayerStack';

interface SidebarFolderMenuProps {
  folderName: string;
  onEdit: () => void;
  onDelete: () => void;
}

export function SidebarFolderMenu({ folderName, onEdit, onDelete }: SidebarFolderMenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = menu?.offsetWidth || 168;
    const menuHeight = menu?.offsetHeight || 88;
    const margin = 8;
    let left = rect.right + 4;
    if (left + menuWidth > window.innerWidth - margin) {
      left = Math.max(margin, rect.left - menuWidth - 4);
    }
    let top = rect.top;
    if (top + menuHeight > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - menuHeight - margin);
    }
    setCoords({ top: Math.max(margin, top), left: Math.max(margin, left) });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const unregisterBackLayer = pushBackLayer(() => {
      setOpen(false);
      triggerRef.current?.focus();
    }, 'menu');
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onScrollOrResize = () => updatePosition();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      unregisterBackLayer();
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`personal-folder-row-menu-btn ${open ? 'is-open' : ''}`}
        aria-label={`${folderName} klasör işlemleri`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Klasör işlemleri"
        onClick={e => {
          e.stopPropagation();
          setOpen(prev => !prev);
        }}
      >
        <MoreHorizontal size={14} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="personal-context-menu is-compact"
            role="menu"
            aria-label={`${folderName} klasör seçenekleri`}
            style={{ top: coords.top, left: coords.left }}
            onClick={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              className="personal-context-menu-item"
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
            >
              <Pencil size={14} />
              <span>Düzenle</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="personal-context-menu-item is-danger"
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
            >
              <Trash2 size={14} />
              <span>Klasörü sil</span>
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
