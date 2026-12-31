import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { pushBackLayer } from '../personal/backLayerStack';
import './PersonalSelect.css';

export interface PersonalSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** Opsiyonel sol ikon (tür ikonu, klasör ikonu vb.). */
  icon?: ReactNode;
  /** Opsiyonel kısa tür rozeti (örn. `Not`, `Defter`, `Tuval`, `PDF`, `Klasör`). */
  badge?: string;
  /** Opsiyonel alt metin / meta bilgisi (örn. klasör adı, tarih, boyut). */
  meta?: string;
  /** Arama eşleşmesine eklenecek ek anahtar kelimeler. */
  keywords?: string;
}

export interface PersonalSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly PersonalSelectOption[];
  ariaLabel?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Menü içinde arama girişi gösterir. */
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
}

export type EntityComboboxOption = PersonalSelectOption;

export interface EntityComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly EntityComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  ariaLabel?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
}

interface MenuPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
  placement: 'bottom' | 'top';
}

const VIEWPORT_MARGIN = 8;
const MENU_OFFSET = 4;
const MAX_MENU_HEIGHT = 280;
const MIN_MENU_WIDTH = 160;
const MIN_BELOW_SPACE = 160;
const ESTIMATED_OPTION_HEIGHT = 36;
const ESTIMATED_RICH_OPTION_HEIGHT = 48;
const SEARCH_HEADER_HEIGHT = 44;
const TYPEAHEAD_RESET_MS = 600;

const TR_DIACRITIC_MAP: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  i̇: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
};

function normalizeTurkish(text: string): string {
  return text.toLocaleLowerCase('tr').trim();
}

function foldTurkish(text: string): string {
  return normalizeTurkish(text).replace(/[çğıöşüâîû]|i̇/g, (ch) => TR_DIACRITIC_MAP[ch] ?? ch);
}

function matchesQuery(option: PersonalSelectOption, rawQuery: string): boolean {
  const qNorm = normalizeTurkish(rawQuery);
  if (!qNorm) return true;
  const qFold = foldTurkish(rawQuery);
  const haystack = [option.label, option.badge ?? '', option.meta ?? '', option.keywords ?? ''].join(' ');
  const hNorm = normalizeTurkish(haystack);
  if (hNorm.includes(qNorm)) return true;
  return foldTurkish(haystack).includes(qFold);
}

function findFirstEnabledIndex(options: readonly PersonalSelectOption[]): number {
  return options.findIndex((opt) => !opt.disabled);
}

function findLastEnabledIndex(options: readonly PersonalSelectOption[]): number {
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (!options[i].disabled) return i;
  }
  return -1;
}

function findNextEnabledIndex(
  options: readonly PersonalSelectOption[],
  from: number,
  direction: 1 | -1,
): number {
  if (options.length === 0) return -1;
  for (let step = 1; step <= options.length; step += 1) {
    const idx = (from + direction * step + options.length) % options.length;
    if (!options[idx].disabled) return idx;
  }
  return -1;
}

function findTypeaheadIndex(
  options: readonly PersonalSelectOption[],
  query: string,
  startFrom: number,
): number {
  const qNorm = normalizeTurkish(query);
  const qFold = foldTurkish(query);
  if (!qNorm || options.length === 0) return -1;
  for (let step = 0; step < options.length; step += 1) {
    const idx = (startFrom + step) % options.length;
    const opt = options[idx];
    if (opt.disabled) continue;
    const labelNorm = normalizeTurkish(opt.label);
    const labelFold = foldTurkish(opt.label);
    if (labelNorm.startsWith(qNorm) || labelFold.startsWith(qFold)) {
      return idx;
    }
  }
  return -1;
}

export const PersonalSelect: React.FC<PersonalSelectProps> = ({
  value,
  onChange,
  options,
  ariaLabel,
  id,
  className,
  disabled = false,
  placeholder,
  searchable = false,
  searchPlaceholder = 'Ara…',
  emptyMessage = 'Eşleşen öğe bulunamadı',
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [searchQuery, setSearchQuery] = useState('');
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [inDialog, setInDialog] = useState(false);
  const isOpen = open && !disabled;

  const generatedId = useId();
  const listboxId = `${generatedId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const typeaheadRef = useRef<{ buffer: string; timer: number | null }>({ buffer: '', timer: null });

  const hasRichContent = useMemo(
    () => options.some((opt) => Boolean(opt.icon || opt.badge || opt.meta)),
    [options],
  );

  const filteredOptions = useMemo(() => {
    if (!searchable || !searchQuery.trim()) return options;
    return options.filter((opt) => matchesQuery(opt, searchQuery));
  }, [options, searchable, searchQuery]);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  );

  const selectedFilteredIndex = useMemo(
    () => filteredOptions.findIndex((opt) => opt.value === value),
    [filteredOptions, value],
  );

  const clearTypeahead = useCallback(() => {
    if (typeaheadRef.current.timer !== null) {
      window.clearTimeout(typeaheadRef.current.timer);
      typeaheadRef.current.timer = null;
    }
    typeaheadRef.current.buffer = '';
  }, []);

  useEffect(() => () => clearTypeahead(), [clearTypeahead]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const maxAllowedWidth = Math.max(MIN_MENU_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
    const preferredMinWidth = hasRichContent || searchable ? Math.max(rect.width, 240) : Math.max(rect.width, MIN_MENU_WIDTH);
    const width = Math.min(preferredMinWidth, maxAllowedWidth);

    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), maxLeft);

    const menuEl = menuRef.current;
    const itemHeight = hasRichContent ? ESTIMATED_RICH_OPTION_HEIGHT : ESTIMATED_OPTION_HEIGHT;
    const rowCount = Math.max(1, filteredOptions.length);
    const fallbackHeight = Math.min(
      MAX_MENU_HEIGHT,
      (searchable ? SEARCH_HEADER_HEIGHT : 0) + rowCount * itemHeight + 12,
    );
    const measuredHeight = menuEl ? Math.min(MAX_MENU_HEIGHT, Math.max(44, menuEl.scrollHeight + 2)) : fallbackHeight;

    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN - MENU_OFFSET;
    const spaceAbove = rect.top - VIEWPORT_MARGIN - MENU_OFFSET;
    const openBelow =
      spaceBelow >= measuredHeight ||
      (spaceBelow >= MIN_BELOW_SPACE && spaceBelow >= spaceAbove) ||
      spaceBelow >= spaceAbove;

    if (openBelow) {
      setPosition({
        left,
        width,
        top: Math.max(VIEWPORT_MARGIN, rect.bottom + MENU_OFFSET),
        maxHeight: Math.min(MAX_MENU_HEIGHT, Math.max(110, spaceBelow)),
        placement: 'bottom',
      });
    } else {
      setPosition({
        left,
        width,
        bottom: Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.top + MENU_OFFSET),
        maxHeight: Math.min(MAX_MENU_HEIGHT, Math.max(110, spaceAbove)),
        placement: 'top',
      });
    }
  }, [filteredOptions.length, hasRichContent, searchable]);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    setHighlightedIndex(-1);
    setSearchQuery('');
    clearTypeahead();
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, [clearTypeahead]);

  const openMenu = useCallback((initialMode: 'selected' | 'first' | 'last' = 'selected') => {
    if (disabled) return;
    if (!searchable && options.length === 0) return;

    setInDialog(Boolean(triggerRef.current?.closest('[role="dialog"], .personal-dialog')));
    setSearchQuery('');
    let nextHighlight = -1;
    if (initialMode === 'first') {
      nextHighlight = findFirstEnabledIndex(options);
    } else if (initialMode === 'last') {
      nextHighlight = findLastEnabledIndex(options);
    } else {
      const idx = options.findIndex((opt) => opt.value === value);
      if (idx >= 0 && !options[idx].disabled) {
        nextHighlight = idx;
      } else {
        nextHighlight = findFirstEnabledIndex(options);
      }
    }
    setHighlightedIndex(nextHighlight);
    updatePosition();
    setOpen(true);
  }, [disabled, options, searchable, value, updatePosition]);

  const commitOption = useCallback((opt: PersonalSelectOption) => {
    if (opt.disabled) return;
    if (opt.value !== value) {
      onChange(opt.value);
    }
    closeMenu(true);
  }, [closeMenu, onChange, value]);

  // Keep highlightedIndex valid whenever search filter changes
  useEffect(() => {
    if (!isOpen || !searchable) return;
    setHighlightedIndex((prev) => {
      if (prev >= 0 && prev < filteredOptions.length && !filteredOptions[prev].disabled) {
        return prev;
      }
      if (selectedFilteredIndex >= 0 && !filteredOptions[selectedFilteredIndex].disabled) {
        return selectedFilteredIndex;
      }
      return findFirstEnabledIndex(filteredOptions);
    });
  }, [filteredOptions, isOpen, searchable, selectedFilteredIndex]);

  // Recalculate position immediately before paint on open & list changes
  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, filteredOptions.length, updatePosition]);

  // Focus search input when searchable menu opens
  useEffect(() => {
    if (!isOpen || !searchable) return;
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, searchable]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  // Register on back-layer stack + outside pointerdown, Escape capture, scroll & resize repositioning
  useEffect(() => {
    if (!isOpen) return;

    const unregisterBackLayer = pushBackLayer(() => closeMenu(true), 'select');

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      closeMenu(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
      }
    };

    const handleScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current?.contains(target)) {
        return;
      }
      updatePosition();
    };

    const handleResize = () => {
      updatePosition();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);

    return () => {
      unregisterBackLayer();
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, closeMenu, updatePosition]);

  const handleListKeyNavigation = (event: React.KeyboardEvent<HTMLElement>, allowSpaceSelect: boolean) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((prev) => findNextEnabledIndex(filteredOptions, prev >= 0 ? prev : -1, 1));
      return true;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((prev) => findNextEnabledIndex(filteredOptions, prev >= 0 ? prev : 0, -1));
      return true;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      setHighlightedIndex(findFirstEnabledIndex(filteredOptions));
      return true;
    }
    if (event.key === 'End') {
      event.preventDefault();
      setHighlightedIndex(findLastEnabledIndex(filteredOptions));
      return true;
    }
    if (event.key === 'Enter' || (allowSpaceSelect && event.key === ' ')) {
      event.preventDefault();
      const target = highlightedIndex >= 0 ? filteredOptions[highlightedIndex] : undefined;
      if (target && !target.disabled) {
        commitOption(target);
      } else if (filteredOptions.length === 1 && !filteredOptions[0].disabled) {
        commitOption(filteredOptions[0]);
      } else if (!searchable) {
        closeMenu(true);
      }
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return true;
    }
    if (event.key === 'Tab') {
      closeMenu(false);
      return true;
    }
    return false;
  };

  const handleTypeahead = (key: string) => {
    if (key.length !== 1 || key === ' ') return;
    if (typeaheadRef.current.timer !== null) {
      window.clearTimeout(typeaheadRef.current.timer);
    }
    typeaheadRef.current.buffer += key;
    typeaheadRef.current.timer = window.setTimeout(() => {
      typeaheadRef.current.buffer = '';
      typeaheadRef.current.timer = null;
    }, TYPEAHEAD_RESET_MS);

    const startFrom = isOpen ? Math.max(0, highlightedIndex) : Math.max(0, selectedFilteredIndex);
    const matchIndex = findTypeaheadIndex(options, typeaheadRef.current.buffer, startFrom);
    if (matchIndex >= 0) {
      if (isOpen) {
        setHighlightedIndex(matchIndex);
      } else {
        onChange(options[matchIndex].value);
      }
    }
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault();
        openMenu('selected');
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        openMenu(selectedFilteredIndex >= 0 ? 'selected' : 'last');
      } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (searchable) {
          event.preventDefault();
          openMenu('selected');
          setSearchQuery(event.key);
        } else {
          handleTypeahead(event.key);
        }
      }
      return;
    }

    if (handleListKeyNavigation(event, true)) return;
    if (!searchable && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      handleTypeahead(event.key);
    }
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    handleListKeyNavigation(event, false);
  };

  const activeDescendant =
    isOpen && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined;
  const displayLabel = selectedOption ? selectedOption.label : placeholder ?? '';
  const isPlaceholder = !selectedOption && Boolean(placeholder);

  const triggerClasses = [
    'personal-select-trigger',
    hasRichContent ? 'has-rich-options' : '',
    isOpen ? 'is-open' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const menuClasses = [
    'personal-select-menu',
    searchable ? 'is-searchable' : '',
    inDialog ? 'is-in-dialog' : '',
    position?.placement === 'top' ? 'is-above' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={activeDescendant}
        aria-label={ariaLabel}
        disabled={disabled}
        className={triggerClasses}
        onClick={() => {
          if (isOpen) {
            closeMenu(false);
          } else {
            openMenu('selected');
          }
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        {selectedOption?.icon && (
          <span className="personal-select-trigger-icon" aria-hidden="true">
            {selectedOption.icon}
          </span>
        )}
        <span className={`personal-select-value${isPlaceholder ? ' is-placeholder' : ''}`}>
          {displayLabel}
        </span>
        {selectedOption?.badge && (
          <span className="personal-select-badge is-trigger">{selectedOption.badge}</span>
        )}
        <ChevronDown className="personal-select-chevron" size={14} aria-hidden="true" />
      </button>

      {isOpen &&
        position &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            data-canvas-ui=""
            className={menuClasses}
            style={{
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              ...(position.top !== undefined ? { top: position.top } : {}),
              ...(position.bottom !== undefined ? { bottom: position.bottom } : {}),
            }}
          >
            {searchable && (
              <div className="personal-select-search">
                <Search size={13} className="personal-select-search-icon" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="text"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={isOpen}
                  aria-controls={listboxId}
                  aria-activedescendant={activeDescendant}
                  aria-label={searchPlaceholder}
                  placeholder={searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setHighlightedIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                />
              </div>
            )}

            <div
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              className="personal-select-options"
            >
              {filteredOptions.length === 0 ? (
                <div className="personal-select-empty" role="status">
                  {emptyMessage}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightedIndex;
                  const isRich = Boolean(opt.icon || opt.badge || opt.meta);
                  const optClasses = [
                    'personal-select-option',
                    isRich ? 'is-rich' : '',
                    isSelected ? 'is-selected' : '',
                    isHighlighted ? 'is-highlighted' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');

                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isSelected}
                      aria-disabled={opt.disabled || undefined}
                      disabled={opt.disabled}
                      className={optClasses}
                      onMouseEnter={() => {
                        if (!opt.disabled) setHighlightedIndex(idx);
                      }}
                      onMouseDown={(event) => {
                        // Keep focus continuity with trigger / search input
                        event.preventDefault();
                      }}
                      onClick={() => commitOption(opt)}
                    >
                      {opt.icon && (
                        <span className="personal-select-option-icon" aria-hidden="true">
                          {opt.icon}
                        </span>
                      )}
                      <span className="personal-select-option-copy">
                        <span className="personal-select-option-row">
                          <span className="personal-select-option-label">{opt.label}</span>
                          {opt.badge && <span className="personal-select-badge">{opt.badge}</span>}
                        </span>
                        {opt.meta && <span className="personal-select-option-meta">{opt.meta}</span>}
                      </span>
                      {isSelected && <Check className="personal-select-check" size={13} aria-hidden="true" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

export const EntityCombobox: React.FC<EntityComboboxProps> = ({
  placeholder = 'Öğe seç…',
  searchPlaceholder = 'Ada veya türe göre ara…',
  emptyMessage = 'Eşleşen öğe bulunamadı',
  className,
  ...rest
}) => (
  <PersonalSelect
    {...rest}
    searchable
    placeholder={placeholder}
    searchPlaceholder={searchPlaceholder}
    emptyMessage={emptyMessage}
    className={className ? `personal-entity-combobox ${className}` : 'personal-entity-combobox'}
  />
);
