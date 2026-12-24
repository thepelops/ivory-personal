import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './PersonalSelect.css';

export interface PersonalSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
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
}

interface MenuPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

const VIEWPORT_MARGIN = 8;
const MENU_OFFSET = 4;
const MAX_MENU_HEIGHT = 260;
const MIN_MENU_WIDTH = 140;
const MIN_BELOW_SPACE = 160;
const ESTIMATED_OPTION_HEIGHT = 36;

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

export const PersonalSelect: React.FC<PersonalSelectProps> = ({
  value,
  onChange,
  options,
  ariaLabel,
  id,
  className,
  disabled = false,
  placeholder,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const isOpen = open && !disabled;

  const generatedId = useId();
  const listboxId = `${generatedId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectedIndex = useMemo(
    () => options.findIndex((opt) => opt.value === value),
    [options, value],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const maxWidth = Math.max(MIN_MENU_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
    const width = Math.min(Math.max(rect.width, MIN_MENU_WIDTH), maxWidth);
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, rect.left),
      Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN),
    );

    const estimatedHeight = Math.min(MAX_MENU_HEIGHT, Math.max(44, options.length * ESTIMATED_OPTION_HEIGHT + 10));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openBelow = spaceBelow >= estimatedHeight || spaceBelow >= MIN_BELOW_SPACE || spaceBelow >= spaceAbove;

    if (openBelow) {
      setPosition({
        left,
        width,
        top: rect.bottom + MENU_OFFSET,
        maxHeight: Math.min(MAX_MENU_HEIGHT, Math.max(120, spaceBelow)),
      });
    } else {
      setPosition({
        left,
        width,
        bottom: window.innerHeight - rect.top + MENU_OFFSET,
        maxHeight: Math.min(MAX_MENU_HEIGHT, Math.max(120, spaceAbove)),
      });
    }
  }, [options.length]);

  const closeMenu = useCallback((returnFocus = false) => {
    setOpen(false);
    setHighlightedIndex(-1);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openMenu = useCallback((initialMode: 'selected' | 'first' | 'last' = 'selected') => {
    if (disabled || options.length === 0) return;
    let nextHighlight = -1;
    if (initialMode === 'first') {
      nextHighlight = findFirstEnabledIndex(options);
    } else if (initialMode === 'last') {
      nextHighlight = findLastEnabledIndex(options);
    } else if (selectedIndex >= 0 && !options[selectedIndex].disabled) {
      nextHighlight = selectedIndex;
    } else {
      nextHighlight = findFirstEnabledIndex(options);
    }
    setHighlightedIndex(nextHighlight);
    updatePosition();
    setOpen(true);
  }, [disabled, options, selectedIndex, updatePosition]);

  const commitOption = useCallback((opt: PersonalSelectOption) => {
    if (opt.disabled) return;
    if (opt.value !== value) {
      onChange(opt.value);
    }
    closeMenu(true);
  }, [closeMenu, onChange, value]);

  // Recalculate position immediately on open before paint
  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, updatePosition]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  // Outside pointerdown, Escape capture, scroll & resize repositioning
  useEffect(() => {
    if (!isOpen) return;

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
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [isOpen, closeMenu, updatePosition]);

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openMenu('selected');
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        openMenu('selected');
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        openMenu(selectedIndex >= 0 ? 'selected' : 'last');
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((prev) => {
        const start = prev >= 0 ? prev : -1;
        return findNextEnabledIndex(options, start, 1);
      });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((prev) => {
        const start = prev >= 0 ? prev : 0;
        return findNextEnabledIndex(options, start, -1);
      });
    } else if (event.key === 'Home') {
      event.preventDefault();
      setHighlightedIndex(findFirstEnabledIndex(options));
    } else if (event.key === 'End') {
      event.preventDefault();
      setHighlightedIndex(findLastEnabledIndex(options));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const target = highlightedIndex >= 0 ? options[highlightedIndex] : undefined;
      if (target && !target.disabled) {
        commitOption(target);
      } else {
        closeMenu(true);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    } else if (event.key === 'Tab') {
      closeMenu(false);
    }
  };

  const activeDescendant =
    isOpen && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined;
  const displayLabel = selectedOption ? selectedOption.label : placeholder ?? '';
  const isPlaceholder = !selectedOption && Boolean(placeholder);

  const triggerClasses = [
    'personal-select-trigger',
    isOpen ? 'is-open' : '',
    className ?? '',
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
        <span className={`personal-select-value${isPlaceholder ? ' is-placeholder' : ''}`}>
          {displayLabel}
        </span>
        <ChevronDown className="personal-select-chevron" size={14} aria-hidden="true" />
      </button>

      {isOpen &&
        position &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            data-canvas-ui=""
            className="personal-select-menu"
            style={{
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              ...(position.top !== undefined ? { top: position.top } : {}),
              ...(position.bottom !== undefined ? { bottom: position.bottom } : {}),
            }}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIndex;
              const optClasses = [
                'personal-select-option',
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
                    // Keep focus on trigger for smooth keyboard continuity
                    event.preventDefault();
                  }}
                  onClick={() => commitOption(opt)}
                >
                  <span className="personal-select-option-label">{opt.label}</span>
                  {isSelected && <Check className="personal-select-check" size={13} aria-hidden="true" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
};
