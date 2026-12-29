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
  const navClassName = 'px-3 py-2 space-y-1';
  const isWide = useSyncExternalStore(watchWidth, isWideScreen);
  // A closed drawer is only moved off screen, so take it out of the Tab order too.
  const hidden = !mobileMenuOpen && (mobileOnly || !isWide);

  return (
    <>
      {showDesktopSpacer ? <div className={cn('hidden lg:block box-content shrink-0 pl-(--shell-gap)', widthClass)} aria-hidden="true" /> : null}
      <aside
        aria-label={ariaLabel}
        inert={hidden}
        className={cn(
          'glass-chrome fixed inset-y-(--shell-gap) left-(--shell-gap) z-1000 isolate transform rounded-3xl border flex flex-col overflow-hidden transition-transform duration-300 ease-in-out',
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-[120%]',
          mobileOnly ? 'lg:-translate-x-[120%]' : 'lg:translate-x-0',
          widthClass,
        )}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        {header ? <div className={cn('p-4 sm:p-6', headerClassName)}>{header}</div> : null}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto no-scrollbar mask-b-from-[calc(100%-2rem)]">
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

            {bodyContent ? <div className="px-3 pb-8">{bodyContent}</div> : null}
          </div>

          {footer ? (
            <div className="shrink-0 p-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
              {footer}
            </div>
          ) : null}
        </div>
      </aside>
    </>
  );
}
