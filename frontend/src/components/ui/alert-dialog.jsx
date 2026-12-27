import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog';
import { cn } from '../../lib/utils';

export function AlertDialog({ children, ...props }) {
  return <AlertDialogPrimitive.Root {...props}>{children}</AlertDialogPrimitive.Root>;
}

export function AlertDialogTrigger(props) {
  return <AlertDialogPrimitive.Trigger {...props} />;
}

export function AlertDialogPortal(props) {
  return <AlertDialogPrimitive.Portal {...props} />;
}

export function AlertDialogOverlay({ className, ...props }) {
  return (
    <AlertDialogPrimitive.Overlay
      className={cn('fixed inset-0 z-50 bg-black/60', className)}
      {...props}
    />
  );
}

export function AlertDialogContent({ className, ...props }) {
  return (
    // Under an open modal <dialog> the alert has to be its child, or it stays behind it and cannot be used.
    // ponytail: read at render, so this needs a controlled `open` (all callers have one).
    <AlertDialogPortal container={document.querySelector('dialog[open]')}>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        className={cn(
          'glass-overlay fixed left-1/2 top-1/2 z-50 w-[min(92vw,32rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl p-4 text-text-primary sm:p-6',
          className,
        )}
        {...props}
      />
    </AlertDialogPortal>
  );
}

export function AlertDialogHeader({ className, ...props }) {
  return <div className={cn('space-y-2', className)} {...props} />;
}

export function AlertDialogFooter({ className, ...props }) {
  return <div className={cn('mt-6 flex justify-end gap-2', className)} {...props} />;
}

export function AlertDialogTitle(props) {
  return <AlertDialogPrimitive.Title className="text-xl font-bold" {...props} />;
}

export function AlertDialogDescription(props) {
  return <AlertDialogPrimitive.Description className="text-sm text-text-secondary dark:text-text-dark-secondary" {...props} />;
}

export function AlertDialogCancel({ className, ...props }) {
  return (
    <AlertDialogPrimitive.Cancel
      className={cn(
        'h-12 rounded-full border border-border-subtle px-6 text-sm font-bold text-text-secondary transition-colors hover:bg-surface-muted dark:border-border-strong dark:text-text-dark-secondary dark:hover:bg-border-strong',
        className,
      )}
      {...props}
    />
  );
}

export function AlertDialogAction({ className, ...props }) {
  return (
    <AlertDialogPrimitive.Action
      className={cn('h-12 rounded-full bg-red-600 px-6 text-sm font-bold text-white transition-colors hover:bg-red-700', className)}
      {...props}
    />
  );
}
