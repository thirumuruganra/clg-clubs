import React, { useEffect } from 'react';

export default function AppShell({ sidebar, topbar, mobileMenuOpen = false, onCloseMenu, children }) {
  useEffect(() => {
    if (!mobileMenuOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  return (
    <div className="ambient-light h-dvh overflow-hidden text-text-primary">
      <a
        href="#main-content"
        className="sr-only z-100 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to main content
      </a>
      {mobileMenuOpen ? (
        <button
          type="button"
          aria-label="Close menu overlay"
          className="fixed inset-0 z-900 bg-black/40 lg:hidden"
          onClick={onCloseMenu}
        />
      ) : null}
      {/* --tab-bar: the room a floating bottom tab bar needs at the end of the page. */}
      <div className="flex h-full min-h-0 max-lg:has-data-tab-bar:[--tab-bar:calc(var(--shell-bar)_+_env(safe-area-inset-bottom))]">
        {sidebar}
        {/* The top bar scrolls with the page (sticky), so content passes behind its glass. */}
        <div className={`min-h-0 min-w-0 flex-1 overflow-y-auto pb-(--tab-bar) overflow-x-hidden${topbar ? ' scroll-pt-24 scroll-pb-(--tab-bar)' : ''}`}>
          {/* The page fades out behind a floating bar, so it does not show sharp in the gap around it. */}
          {topbar ? (
            <div className="pointer-events-none sticky top-0 z-20 h-0" aria-hidden="true">
              <div className="shell-fade" />
            </div>
          ) : null}
          {topbar}
          <main id="main-content" className={topbar ? 'min-h-[calc(100%-var(--shell-bar))]' : 'h-full'}>
            {children}
          </main>
        </div>
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-(--tab-bar) bg-linear-to-t from-surface-canvas to-transparent" aria-hidden="true" />
      </div>
    </div>
  );
}
