import React from 'react';
import { cn } from '../../lib/utils';

export function SearchBar({
  id,
  type = 'text',
  name,
  value,
  onChange,
  placeholder = 'Search',
  ariaLabel,
  ariaAutocomplete,
  ariaExpanded,
  className,
  inputClassName,
  iconClassName,
  showEscHint = false,
  escHintClassName,
  clearAriaLabel = 'Clear search',
  onKeyDown,
  onFocus,
  onBlur,
  autoComplete,
  inputRef,
}) {
  const hasValue = Boolean(String(value || '').trim());

  return (
    <label
      htmlFor={id}
      className={cn(
        'flex h-12 w-full items-stretch rounded-2xl border border-border-subtle bg-surface-muted [box-shadow:var(--edge-highlight),var(--shadow-soft-sm)] transition-colors hover:border-border-strong focus-within:border-border-strong focus-within:[box-shadow:var(--edge-highlight),var(--shadow-soft-md)]',
        className,
      )}
    >
      <div className="flex items-center justify-center pl-3">
        <span className={cn('material-symbols-outlined rounded-full bg-surface-panel icon-sm p-1 text-text-secondary', iconClassName)} aria-hidden="true">search</span>
      </div>
      <input
        ref={inputRef}
        id={id}
        type={type}
        name={name}
        value={value}
        maxLength={100}
        onChange={(event) => onChange?.(event.target.value)}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        aria-autocomplete={ariaAutocomplete}
        aria-expanded={ariaExpanded}
        className={cn('w-full flex-1 appearance-none border-none bg-transparent px-3 text-sm font-medium text-text-primary placeholder:font-medium placeholder:text-text-secondary focus:border-none focus:outline-none focus:ring-0 focus-visible:border-none focus-visible:outline-none focus-visible:ring-0 dark:text-white dark:placeholder:text-text-dark-secondary', inputClassName)}
      />
      <div className="mr-2 flex min-w-10 items-center justify-center self-center">
        {hasValue ? (
          <button
            type="button"
            onClick={() => onChange?.('')}
            className="interactive-press inline-flex h-8 w-8 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary"
            aria-label={clearAriaLabel}
          >
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">close</span>
          </button>
        ) : showEscHint ? (
          <span className={cn('rounded-md bg-surface-panel px-2 py-0.5 type-label text-text-tertiary', escHintClassName)}>ESC</span>
        ) : null}
      </div>
    </label>
  );
}
