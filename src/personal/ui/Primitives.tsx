import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { PersonalDialog } from '../PersonalDialogs';
import './primitives.css';

function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/* ==========================================================================
   FormField
   ========================================================================== */

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  className,
  children,
}: FormFieldProps) {
  return (
    <div className={cx('ip-field', error ? 'has-error' : '', className)}>
      <label className="ip-field-label" htmlFor={htmlFor}>
        <span>{label}</span>
        {required && (
          <span className="ip-field-required" aria-hidden="true">*</span>
        )}
      </label>
      <div className="ip-field-control">{children}</div>
      {error ? (
        <p className="ip-field-error" role="alert">{error}</p>
      ) : hint ? (
        <p className="ip-field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

/* ==========================================================================
   FormSection
   ========================================================================== */

export interface FormSectionProps {
  title: string;
  description?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}

export function FormSection({
  title,
  description,
  collapsible = false,
  defaultOpen = true,
  className,
  children,
}: FormSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const isVisible = collapsible ? open : true;

  return (
    <section className={cx('ip-form-section', isVisible && 'is-open', className)}>
      {collapsible ? (
        <button
          type="button"
          className="ip-form-section-header"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(prev => !prev)}
        >
          <div className="ip-form-section-copy">
            <h3 className="ip-form-section-title">{title}</h3>
            {description && <p className="ip-form-section-desc">{description}</p>}
          </div>
          <ChevronDown size={16} className="ip-form-section-chevron" aria-hidden="true" />
        </button>
      ) : (
        <div className="ip-form-section-header">
          <div className="ip-form-section-copy">
            <h3 className="ip-form-section-title">{title}</h3>
            {description && <p className="ip-form-section-desc">{description}</p>}
          </div>
        </div>
      )}
      {isVisible && (
        <div id={panelId} className="ip-form-section-body">
          {children}
        </div>
      )}
    </section>
  );
}

/* ==========================================================================
   SegmentedControl
   ========================================================================== */

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  badge?: number | string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedControlOption<T>[];
  size?: 'sm' | 'md';
  ariaLabel: string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const firstEnabledIndex = options.findIndex(opt => !opt.disabled);
  const selectedIndex = options.findIndex(opt => opt.value === value && !opt.disabled);
  const tabTargetIndex = selectedIndex >= 0 ? selectedIndex : firstEnabledIndex;

  const moveFocusAndSelect = (targetIndex: number) => {
    const opt = options[targetIndex];
    if (!opt || opt.disabled) return;
    buttonRefs.current[targetIndex]?.focus();
    if (opt.value !== value) onChange(opt.value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    const enabledIndices = options
      .map((opt, idx) => (opt.disabled ? -1 : idx))
      .filter(idx => idx >= 0);
    if (enabledIndices.length === 0) return;

    const pos = enabledIndices.indexOf(currentIndex);
    if (pos < 0) return;

    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = enabledIndices[(pos + 1) % enabledIndices.length];
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === 'Home') {
      nextIndex = enabledIndices[0];
    } else if (event.key === 'End') {
      nextIndex = enabledIndices[enabledIndices.length - 1];
    }

    if (nextIndex !== null) {
      event.preventDefault();
      moveFocusAndSelect(nextIndex);
    }
  };

  return (
    <div
      className={cx('ip-segmented', size === 'sm' ? 'is-sm' : 'is-md', className)}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((opt, index) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={el => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isActive}
            disabled={opt.disabled}
            tabIndex={index === tabTargetIndex ? 0 : -1}
            className={cx('ip-segmented-option', isActive && 'is-active')}
            onClick={() => {
              if (!opt.disabled && opt.value !== value) onChange(opt.value);
            }}
            onKeyDown={e => handleKeyDown(e, index)}
          >
            {opt.icon && <span className="ip-segmented-icon" aria-hidden="true">{opt.icon}</span>}
            <span>{opt.label}</span>
            {opt.badge !== undefined && opt.badge !== null && opt.badge !== '' && (
              <span className="ip-segmented-badge tabular-nums">{opt.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ==========================================================================
   SearchInput
   ========================================================================== */

export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  onClear?: () => void;
  inputRef?: Ref<HTMLInputElement>;
  autoFocus?: boolean;
  className?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Ara…',
  ariaLabel,
  onClear,
  inputRef,
  autoFocus = false,
  className,
}: SearchInputProps) {
  const internalRef = useRef<HTMLInputElement | null>(null);

  const setRefs = (node: HTMLInputElement | null) => {
    internalRef.current = node;
    if (typeof inputRef === 'function') {
      inputRef(node);
    } else if (inputRef && 'current' in inputRef) {
      inputRef.current = node;
    }
  };

  const handleClear = () => {
    if (onClear) {
      onClear();
    } else {
      onChange('');
    }
    internalRef.current?.focus();
  };

  return (
    <div className={cx('ip-search', className)}>
      <Search size={15} className="ip-search-icon" aria-hidden="true" />
      <input
        ref={setRefs}
        type="search"
        className="ip-search-input"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
      />
      {value.length > 0 && (
        <button
          type="button"
          className="ip-search-clear"
          onClick={handleClear}
          aria-label="Aramayı temizle"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/* ==========================================================================
   ChipFilterGroup
   ========================================================================== */

export interface ChipFilterOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: ReactNode;
}

export interface ChipFilterGroupProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: ChipFilterOption<T>[];
  ariaLabel: string;
  className?: string;
}

export function ChipFilterGroup<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
}: ChipFilterGroupProps<T>) {
  return (
    <div className={cx('ip-chip-group', className)} role="group" aria-label={ariaLabel}>
      {options.map(opt => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            className={cx('ip-chip', isActive && 'is-active')}
            aria-pressed={isActive}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon && <span className="ip-chip-icon" aria-hidden="true">{opt.icon}</span>}
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className="ip-chip-count tabular-nums">{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ==========================================================================
   ConfirmDialog
   ========================================================================== */

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Vazgeç',
  destructive = false,
  onConfirm,
  onCancel,
  loading = false,
}: ConfirmDialogProps) {
  if (!open) return null;

  const isStringDescription = typeof description === 'string';

  return (
    <PersonalDialog
      title={title}
      subtitle={isStringDescription ? description : undefined}
      size="sm"
      bodyClassName={isStringDescription || !description ? 'is-flush' : undefined}
      onClose={loading ? () => {} : onCancel}
      footer={
        <div className="ip-confirm-footer">
          <button
            type="button"
            className="ip-btn"
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={cx('ip-btn', destructive ? 'ip-btn-destructive' : 'ip-btn-primary')}
            onClick={onConfirm}
            disabled={loading}
            aria-busy={loading || undefined}
          >
            {confirmLabel}
          </button>
        </div>
      }
    >
      {!isStringDescription && description ? (
        <div className="ip-confirm-description">{description}</div>
      ) : null}
    </PersonalDialog>
  );
}
