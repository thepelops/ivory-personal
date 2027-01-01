import { memo, useEffect, useRef, useState, type TouchEvent } from 'react';
import {
  BookOpen,
  CheckSquare,
  CreditCard,
  FileText,
  FileUp,
  FolderOpen,
  Home,
  Network,
  PenTool,
  Plus,
  Settings,
  Trash2,
  User,
  Wifi,
} from 'lucide-react';
import type { AppViewType, Folder } from '../types/note';
import { getFolderColor, IVORY_DRAG_ITEM_MIME } from './folderColors';
import { SidebarFolderMenu } from './SidebarFolderMenu';

const DRAWER_BREAKPOINT_QUERY = '(max-width: 1180px)';
const SWIPE_DEADZONE_PX = 10;
const SWIPE_CLOSE_DISTANCE_PX = 64;
const SWIPE_FLICK_DISTANCE_PX = 32;
const SWIPE_FLICK_VELOCITY = 0.35;

const navigationGroups = [
  {
    id: 'general',
    label: 'Genel',
    items: [
      { id: 'home', label: 'Başlangıç', Icon: Home },
      { id: 'profile', label: 'Profil', Icon: User },
    ],
  },
  {
    id: 'workspace',
    label: 'Çalışma Alanı',
    items: [
      { id: 'notes', label: 'Notlar', Icon: FileText },
      { id: 'notebooks', label: 'Defterler', Icon: BookOpen },
      { id: 'canvas', label: 'Tuvaller', Icon: PenTool },
      { id: 'pdfs', label: "PDF'ler", Icon: FileUp },
      { id: 'graph', label: 'Bağlantılar', Icon: Network },
    ],
  },
  {
    id: 'planning',
    label: 'Takip & Planlama',
    items: [
      { id: 'kanban', label: 'Görevler', Icon: CheckSquare },
      { id: 'payments', label: 'Ödemeler', Icon: CreditCard },
    ],
  },
] as const;

export interface PersonalNavDrawerProps {
  open: boolean;
  view: AppViewType;
  folderId: string | null;
  folders: Folder[];
  graphEnabled: boolean;
  paymentAlertCount: number;
  hasUrgentPaymentAlert: boolean;
  trashCount: number;
  onClose: () => void;
  onSelectView: (next: AppViewType) => void;
  onOpenFolder: (id: string) => void;
  onCreateFolder: () => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (folder: Folder) => void;
  onMoveItemToFolder: (itemId: string, nextFolderId: string | null) => void;
  onOpenLanSync: () => void;
  onOpenSettings: () => void;
}

interface SwipeState {
  active: boolean;
  captured: boolean;
  startX: number;
  startY: number;
  startTime: number;
  lastX: number;
}

export const PersonalNavDrawer = memo(function PersonalNavDrawer({
  open,
  view,
  folderId,
  folders,
  graphEnabled,
  paymentAlertCount,
  hasUrgentPaymentAlert,
  trashCount,
  onClose,
  onSelectView,
  onOpenFolder,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onMoveItemToFolder,
  onOpenLanSync,
  onOpenSettings,
}: PersonalNavDrawerProps) {
  const [dropFolderId, setDropFolderId] = useState<string | null>(null);
  const [isDrawerMode, setIsDrawerMode] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia(DRAWER_BREAKPOINT_QUERY).matches : false,
  );
  const asideRef = useRef<HTMLElement>(null);
  const shadeRef = useRef<HTMLButtonElement>(null);
  const swipeRef = useRef<SwipeState | null>(null);
  const openRef = useRef(open);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    openRef.current = open;
    onCloseRef.current = onClose;
  }, [open, onClose]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia(DRAWER_BREAKPOINT_QUERY);
    const syncBreakpoint = () => {
      const nextIsDrawer = mq.matches;
      setIsDrawerMode(nextIsDrawer);
      if (!nextIsDrawer && openRef.current) {
        onCloseRef.current();
      }
    };
    syncBreakpoint();
    mq.addEventListener('change', syncBreakpoint);
    window.addEventListener('resize', syncBreakpoint);
    return () => {
      mq.removeEventListener('change', syncBreakpoint);
      window.removeEventListener('resize', syncBreakpoint);
    };
  }, []);

  useEffect(() => {
    if (!open || !isDrawerMode || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, isDrawerMode]);

  const resetSwipeStyles = () => {
    const asideEl = asideRef.current;
    const shadeEl = shadeRef.current;
    if (asideEl) {
      asideEl.style.transition = '';
      asideEl.style.transform = '';
    }
    if (shadeEl) {
      shadeEl.style.transition = '';
      shadeEl.style.opacity = '';
    }
  };

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (!isDrawerMode || !open || e.touches.length !== 1) return;
    const touch = e.touches[0];
    swipeRef.current = {
      active: true,
      captured: false,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: performance.now(),
      lastX: touch.clientX,
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    const state = swipeRef.current;
    if (!state || !state.active || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    state.lastX = touch.clientX;

    if (!state.captured) {
      if (Math.abs(dx) < SWIPE_DEADZONE_PX && Math.abs(dy) < SWIPE_DEADZONE_PX) return;
      if (dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        state.captured = true;
        if (asideRef.current) asideRef.current.style.transition = 'none';
        if (shadeRef.current) shadeRef.current.style.transition = 'none';
      } else {
        state.active = false;
        return;
      }
    }

    const clamped = Math.min(0, dx);
    const asideEl = asideRef.current;
    if (asideEl) {
      asideEl.style.transform = `translate3d(${clamped}px, 0, 0)`;
    }
    const shadeEl = shadeRef.current;
    if (shadeEl && asideEl) {
      const width = asideEl.offsetWidth || 292;
      shadeEl.style.opacity = String(Math.max(0, 1 + clamped / width));
    }
  };

  const handleTouchEnd = () => {
    const state = swipeRef.current;
    swipeRef.current = null;
    if (!state) return;
    resetSwipeStyles();
    if (!state.captured) return;
    const dx = state.lastX - state.startX;
    const elapsed = Math.max(1, performance.now() - state.startTime);
    const velocity = Math.abs(dx) / elapsed;
    if (dx < -SWIPE_CLOSE_DISTANCE_PX || (dx < -SWIPE_FLICK_DISTANCE_PX && velocity > SWIPE_FLICK_VELOCITY)) {
      onClose();
    }
  };

  return (
    <>
      <button
        ref={shadeRef}
        type="button"
        className={`personal-nav-shade ${open ? 'is-open' : ''}`}
        aria-label="Gezinmeyi kapat"
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        onClick={onClose}
      />
      <aside
        ref={asideRef}
        className={`personal-nav ${open ? 'is-open' : ''}`}
        role={isDrawerMode ? 'dialog' : undefined}
        aria-modal={isDrawerMode && open ? 'true' : undefined}
        aria-label="Ana gezinme"
        aria-hidden={isDrawerMode ? !open : undefined}
        inert={isDrawerMode && !open ? true : undefined}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        <nav aria-label="Ana gezinme">
          {navigationGroups.map((group, groupIndex) => (
            <div key={group.id} className={`personal-nav-group ${groupIndex > 0 ? 'has-sep' : ''}`}>
              <div className="personal-nav-group-label">{group.label}</div>
              {group.items.map(({ id, label, Icon }) => {
                const isComingSoon = id === 'graph' && !graphEnabled;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-label={isComingSoon ? `${label} (Yakında)` : label}
                    aria-disabled={isComingSoon ? 'true' : undefined}
                    aria-current={!isComingSoon && view === id ? 'page' : undefined}
                    disabled={isComingSoon}
                    className={isComingSoon ? 'is-coming-soon' : undefined}
                    title={isComingSoon ? 'Bağlantılar yakında kullanıma açılacak' : undefined}
                    onClick={isComingSoon ? undefined : () => onSelectView(id)}
                  >
                    <Icon size={17} />
                    <span>{label}</span>
                    {isComingSoon && <small className="personal-nav-soon">Yakında</small>}
                    {id === 'payments' && paymentAlertCount > 0 && (
                      <small
                        data-testid="nav-payments-badge"
                        style={hasUrgentPaymentAlert
                          ? { background: 'var(--bad-soft)', border: '1px solid var(--bad-border)', color: 'var(--bad-strong)', padding: '1px 5px', fontVariantNumeric: 'tabular-nums' }
                          : { fontVariantNumeric: 'tabular-nums' }}
                      >
                        {paymentAlertCount}
                      </small>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="personal-folder-heading">
          Klasörler
          <button type="button" aria-label="Klasör oluştur" onClick={onCreateFolder}>
            <Plus size={15} />
          </button>
        </div>
        <div className="personal-folders">
          {folders.map(folder => {
            const color = getFolderColor(folder);
            const isActive = view === 'folder' && folderId === folder.id;
            const isDropTarget = dropFolderId === folder.id;
            return (
              <div
                key={folder.id}
                className={`personal-folder-row ${isActive ? 'is-active' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
                style={color ? { ['--folder-accent' as string]: color } : undefined}
                onDragOver={e => {
                  if (e.dataTransfer.types.includes(IVORY_DRAG_ITEM_MIME) || e.dataTransfer.types.includes('text/plain')) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropFolderId !== folder.id) setDropFolderId(folder.id);
                  }
                }}
                onDragLeave={e => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setDropFolderId(curr => (curr === folder.id ? null : curr));
                  }
                }}
                onDrop={e => {
                  e.preventDefault();
                  setDropFolderId(null);
                  const droppedId = e.dataTransfer.getData(IVORY_DRAG_ITEM_MIME) || e.dataTransfer.getData('text/plain');
                  if (droppedId) onMoveItemToFolder(droppedId, folder.id);
                }}
              >
                <button
                  type="button"
                  className="personal-folder-select-btn"
                  aria-pressed={isActive}
                  style={{ paddingLeft: folder.parentId ? 26 : undefined }}
                  onClick={() => onOpenFolder(folder.id)}
                >
                  <FolderOpen size={15} style={color ? { color } : undefined} />
                  <span>{folder.name}</span>
                </button>
                <SidebarFolderMenu
                  folderName={folder.name}
                  onEdit={() => onEditFolder(folder)}
                  onDelete={() => onDeleteFolder(folder)}
                />
              </div>
            );
          })}
          {!folders.length && <p>Henüz klasör yok.</p>}
        </div>
        <div className="personal-nav-system">
          <button type="button" className="personal-nav-utility" aria-label="Yerel Wi-Fi Eşitleme" onClick={onOpenLanSync}>
            <Wifi size={16} />
            <span>Yerel Wi-Fi Eşitleme</span>
          </button>
          <button
            type="button"
            className="personal-nav-utility"
            aria-label="Çöp kutusu"
            aria-current={view === 'trash' ? 'page' : undefined}
            onClick={() => onSelectView('trash')}
          >
            <Trash2 size={16} />
            <span>Çöp kutusu</span>
            {trashCount > 0 && (
              <small className="tabular-nums" data-testid="nav-trash-badge">
                {trashCount}
              </small>
            )}
          </button>
          <button type="button" className="personal-nav-utility" aria-label="Ayarlar" onClick={onOpenSettings}>
            <Settings size={16} />
            <span>Ayarlar</span>
          </button>
        </div>
      </aside>
    </>
  );
});
