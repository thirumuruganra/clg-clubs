import React, { useLayoutEffect, useRef } from 'react';
import { cn } from '../../lib/utils';

// A native modal dialog: the browser keeps it on top, traps focus and gives focus back to the opener.
// The <dialog> is the dimmed layer. `aside` sits next to the panel, for a toast that must stay on top too.
export function Modal({ onClose, label, labelledBy, className, aside, children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      aria-labelledby={labelledBy}
      className="safe-area-y m-0 flex h-dvh max-h-none w-screen max-w-none items-center justify-center border-0 bg-black/60 p-4 text-text-primary backdrop:bg-transparent"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onCancel={(event) => {
        // A file input's cancel event bubbles up to here.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
    >
      {/* Chrome focuses a scrolling panel on open; a ring around the whole pop-up says nothing. */}
      <div className={cn('glass-overlay max-h-full outline-none focus-visible:outline-none w-full overflow-y-auto rounded-2xl', className)}>{children}</div>
      {aside}
    </dialog>
  );
}
