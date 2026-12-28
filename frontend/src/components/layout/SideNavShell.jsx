import React, { useSyncExternalStore } from 'react';
import { cn } from '../../lib/utils';

const WIDE_QUERY = '(min-width: 64rem)'; // Tailwind's lg
const watchWidth = (onChange) => {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const isWideScreen = () => window.matchMedia(WIDE_QUERY).matches;

export default function SideNavShell({
  ariaLabel,
  mobileMenuOpen,
  onNavSelect,
  navItems,
  header,
  headerClassName,
  bodyContent,
  footer,
  showDesktopSpacer = true,
  widthClass = 'w-64',
  mobileOnly = false,
}) {
  const navClassName = 'p-4 space-y-1';
  const isWide = useSyncExternalStore(watchWidth, isWideScreen);
  // A closed drawer is only moved off screen, so take it out of the Tab order too.
  const hidden = !mobileMenuOpen && (mobileOnly || !isWide);

  return (
    <>
      {showDesktopSpacer ? <div className={cn('hidden lg:block shrink-0', widthClass)} aria-hidden="true" /> : null}
      <aside
        aria-label={ariaLabel}
        inert={hidden}
        className={cn(
          'glass-chrome fixed inset-y-0 left-0 z-1000 isolate h-dvh max-h-dvh transform border-r flex flex-col overflow-hidden transition-transform duration-300 ease-in-out',
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full',
          mobileOnly ? 'lg:-translate-x-full' : 'lg:translate-x-0',
          widthClass,
        )}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        {header ? <div className={cn('border-b border-border-subtle p-4 sm:p-6', headerClassName)}>{header}</div> : null}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar">
            <nav className={navClassName}>
              {navItems.map((item) => (
                <button
                  type="button"
                  key={item.key}
                  onClick={() => onNavSelect(item)}
                  className={cn(
                    'interactive-press flex h-12 w-full items-center gap-3 rounded-full px-4 text-left text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                    item.active ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'text-text-secondary hover:bg-surface-muted',
                  )}
                >
                  <span className="material-symbols-outlined icon-sm" aria-hidden="true">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </nav>

            {bodyContent ? <div className="px-4 pb-4">{bodyContent}</div> : null}
          </div>

          {footer ? (
            <div className="shrink-0 border-t border-border-subtle p-4" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
              {footer}
            </div>
          ) : null}
        </div>
      </aside>
    </>
  );
}
