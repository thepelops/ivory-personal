import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialog } from '../utils/useDialog';

export interface PersonalDialogProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  headerExtra?: ReactNode;
  className?: string;
  bodyClassName?: string;
  ariaLabel?: string;
  children: ReactNode;
  onClose: () => void;
}

export function PersonalDialog({
  title,
  subtitle,
  icon,
  size = 'md',
  headerExtra,
  className = '',
  bodyClassName = '',
  ariaLabel,
  children,
  onClose,
}: PersonalDialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialog(true, ref, onClose);
  const sizeClass = size === 'sm' ? 'is-sm' : size === 'lg' ? 'is-lg' : size === 'xl' ? 'is-xl' : '';
  const isSettingsFullscreen = className.includes('personal-settings-dialog');

  const node = (
    <div
      className={`personal-dialog-shade${isSettingsFullscreen ? ' is-fullscreen-mobile' : ''}`}
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`personal-dialog ${sizeClass} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || title}
        aria-labelledby={ariaLabel ? undefined : titleId}
        ref={ref}
        tabIndex={-1}
      >
        <header className="personal-dialog-header">
          <div className="personal-dialog-title-wrap">
            {icon && <span className="personal-dialog-title-icon" aria-hidden="true">{icon}</span>}
            <div className="personal-dialog-title-copy">
              <h2 id={titleId}>{title}</h2>
              {subtitle && <p className="personal-dialog-subtitle">{subtitle}</p>}
            </div>
          </div>
          <div className="personal-dialog-header-actions">
            {headerExtra}
            <button type="button" className="personal-dialog-close" onClick={onClose} aria-label="Pencereyi kapat">
              <X size={18} />
            </button>
          </div>
        </header>
        <div className={bodyClassName ? `personal-dialog-body ${bodyClassName}` : 'personal-dialog-body'}>
          {children}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
