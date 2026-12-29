import React from 'react';
import { cn } from '../../lib/utils';
import { useSidebar } from './sidebar-context';

export default function SideNavShell({
  ariaLabel,
  mobileMenuOpen,
  onNavSelect,
  navItems,
  header,
  bodyContent,
  footer,
}) {
  const { locked, peeking, isWide, openPeek, closePeek } = useSidebar();
  const shownWide = locked || peeking;
  // A closed panel is only moved off screen, so take it out of the Tab order too.
  const hidden = isWide ? !shownWide : !mobileMenuOpen;

  return (
    <aside
      aria-label={ariaLabel}
      inert={hidden}
      data-locked={locked || undefined}
      onPointerEnter={openPeek}
      onPointerLeave={closePeek}
      className={cn(
        'glass-chrome fixed inset-y-(--shell-gap) left-(--shell-gap) z-1000 isolate flex w-64 flex-col overflow-hidden rounded-xl border pt-[env(safe-area-inset-top)] transition-transform duration-200 ease-out-quart lg:top-[calc(var(--shell-bar)_+_var(--shell-gap))] lg:rounded-lg lg:pt-0',
        mobileMenuOpen ? 'translate-x-0' : '-translate-x-[120%]',
        shownWide ? 'lg:translate-x-0' : 'lg:-translate-x-[120%]',
        // Locked, it is beside the page: let modals cover it, as they cover the top bar.
        locked && 'lg:z-30',
      )}
    >
      {header ? <div className="p-3 pb-0">{header}</div> : null}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar mask-b-from-[calc(100%-2rem)]">
          <nav className="space-y-1 p-3">
            {navItems.map((item) => (
              <button
                type="button"
                key={item.key}
                onClick={() => onNavSelect(item)}
                aria-current={item.active ? 'page' : undefined}
                className={cn(
                  'flex h-12 w-full items-center gap-3 rounded-md px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset lg:h-10',
                  item.active ? 'bg-text-primary/10 font-semibold text-text-primary' : 'font-medium text-text-secondary hover:bg-text-primary/5',
                )}
              >
                <span className="material-symbols-outlined icon-sm" aria-hidden="true">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </nav>

          {bodyContent ? <div className="px-3 pb-8">{bodyContent}</div> : null}
        </div>

        {footer ? (
          <div className="shrink-0 p-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
            {footer}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
