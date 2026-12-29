import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialog } from '../utils/useDialog';

export type PersonalDialogSize = 'sm' | 'md' | 'lg' | 'xl';

export interface PersonalDialogProps {
  /** Tipografik başlık (kutulu ikon yok). */
  title: string;
  /** Başlığın altındaki kısa açıklama. */
  subtitle?: string;
  /** `subtitle` için eş anlamlı; ikisi birden verilirse `subtitle` önceliklidir. */
  description?: string;
  /**
   * @deprecated Faz 2'den itibaren başlık ikonları çizilmez.
   * Geriye dönük uyumluluk için kabul edilir ve yok sayılır.
   */
  icon?: ReactNode;
  size?: PersonalDialogSize;
  /** Kapat düğmesinin solunda başlık satırına eklenen ek eylemler. */
  headerExtra?: ReactNode;
  /** Gövdenin altında, `1px` ayraçla ayrılmış sabit eylem alanı (`.personal-dialog-footer`). */
  footer?: ReactNode;
  footerClassName?: string;
  /**
   * `<=767px` ekranlarda alttan açılan sayfa yerine tam ekran açılır.
   * Verilmezse, geriye dönük uyumluluk için `personal-settings-dialog` sınıfı tam ekranı tetikler.
   */
  fullscreenMobile?: boolean;
  className?: string;
  bodyClassName?: string;
  ariaLabel?: string;
  children: ReactNode;
  onClose: () => void;
}

const SIZE_CLASS: Record<PersonalDialogSize, string> = {
  sm: 'is-sm',
  md: '',
  lg: 'is-lg',
  xl: 'is-xl',
};

export function PersonalDialog({
  title,
  subtitle,
  description,
  size = 'md',
  headerExtra,
  footer,
  footerClassName = '',
  fullscreenMobile,
  className = '',
  bodyClassName = '',
  ariaLabel,
  children,
  onClose,
}: PersonalDialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useDialog(true, ref, onClose);

  const lead = subtitle ?? description;
  const isFullscreenMobile = fullscreenMobile ?? className.includes('personal-settings-dialog');
  const hasFooter = footer !== undefined && footer !== null && footer !== false;

  const dialogClass = [
    'personal-dialog',
    SIZE_CLASS[size],
    isFullscreenMobile ? 'is-fullscreen-mobile' : '',
    hasFooter ? 'has-footer' : '',
    className,
  ].filter(Boolean).join(' ');

  const node = (
    <div
      className={`personal-dialog-shade${isFullscreenMobile ? ' is-fullscreen-mobile' : ''}`}
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={dialogClass}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || undefined}
        aria-labelledby={ariaLabel ? undefined : titleId}
        aria-describedby={lead ? descriptionId : undefined}
        ref={ref}
        tabIndex={-1}
      >
        <header className="personal-dialog-header">
          <div className="personal-dialog-title-copy">
            <h2 id={titleId} className="personal-dialog-title">{title}</h2>
            {lead && <p id={descriptionId} className="personal-dialog-subtitle">{lead}</p>}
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
        {hasFooter && (
          <footer className={footerClassName ? `personal-dialog-footer ${footerClassName}` : 'personal-dialog-footer'}>
            {footer}
          </footer>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
}
