import React from 'react';
import { cn } from '../../lib/utils';

const variants = {
  primary: 'border border-transparent bg-primary text-white shadow-soft-sm hover:bg-primary/90 hover:shadow-soft-md',
  secondary: 'border border-border-subtle bg-surface-muted text-text-primary hover:bg-surface-muted/80 dark:border-border-strong',
  ghost: 'border border-transparent bg-transparent text-text-secondary hover:bg-surface-muted hover:text-text-primary',
  danger: 'border border-border-subtle bg-transparent text-red-600 hover:border-red-500/40 hover:bg-red-500/10 focus-visible:border-red-500/40 focus-visible:bg-red-500/10 focus-visible:ring-red-500 dark:border-border-strong dark:text-red-400',
};

const sizes = {
  sm: 'h-10 px-4 text-sm',
  md: 'h-12 px-4 text-sm',
};

export const Button = React.forwardRef(function Button(
  { className, variant = 'primary', size = 'md', loading = false, type = 'button', disabled, children, ...props },
  ref,
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      className={cn(
        'interactive-press inline-flex items-center justify-center gap-2 rounded-full font-medium transition-[background-color,color,border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {loading ? <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" /> : null}
      {children}
    </button>
  );
});
