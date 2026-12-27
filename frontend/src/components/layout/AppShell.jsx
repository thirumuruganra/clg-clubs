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
      {/* A sidebar with a bottom tab bar gets room under the page for it. */}
      <div className="flex h-full min-h-0 max-lg:has-data-tab-bar:pb-[calc(4rem+env(safe-area-inset-bottom))]">
        {sidebar}
        {/* The top bar scrolls with the page (sticky), so content passes behind its glass. It is h-20: the 5rem and scroll-pt-24 here follow it. */}
        <div className={`min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden${topbar ? ' scroll-pt-24' : ''}`}>
          {topbar}
          <main id="main-content" className={topbar ? 'h-[calc(100%-5rem)]' : 'h-full'}>
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
