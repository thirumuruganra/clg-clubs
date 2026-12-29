import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cn } from '../../lib/utils';
import { SidebarContext } from './sidebar-context';

const WIDE_QUERY = '(min-width: 64rem)'; // Tailwind's lg
const watchWidth = (onChange) => {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const isWideScreen = () => window.matchMedia(WIDE_QUERY).matches;

// Kept in storage because every route mounts a new AppShell. Storage can throw when it is blocked.
const LOCKED_KEY = 'wavc.sidebar.locked';
const readLocked = () => {
  try {
    return localStorage.getItem(LOCKED_KEY) === '1';
  } catch {
    return false;
  }
};

export default function AppShell({ sidebar, topbar, mobileMenuOpen = false, onCloseMenu, children }) {
  useEffect(() => {
    if (!mobileMenuOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  const isWide = useSyncExternalStore(watchWidth, isWideScreen);
  const [locked, setLocked] = useState(readLocked);
  const [hovered, setHovered] = useState(false);
  const closeTimer = useRef(null);
  const peeking = isWide && !locked && hovered;

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const openPeek = (event) => {
    if (event.pointerType !== 'mouse' || !isWide || locked) return;
    clearTimeout(closeTimer.current);
    setHovered(true);
  };
  // The delay lets the pointer cross from the icon to the panel.
  const closePeek = () => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setHovered(false), 250);
  };

  const toggleLocked = useCallback(() => {
    clearTimeout(closeTimer.current);
    setHovered(false);
    setLocked((value) => {
      try {
        localStorage.setItem(LOCKED_KEY, value ? '0' : '1');
      } catch {
        // The choice then lasts for this page only.
      }
      return !value;
    });
  }, []);

  useEffect(() => {
    if (!isWide) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === '\\' && (event.ctrlKey || event.metaKey) && !event.repeat) {
        event.preventDefault();
        toggleLocked();
      } else if (event.key === 'Escape' && !event.defaultPrevented) {
        setHovered(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isWide, toggleLocked]);

  return (
    <SidebarContext.Provider value={{ locked, peeking, isWide, toggleLocked, openPeek, closePeek }}>
      {/* --sidebar: the room the locked sidebar takes. */}
      <div className={cn('ambient-light h-dvh overflow-hidden text-text-primary [--sidebar:0px]', locked && 'lg:[--sidebar:calc(var(--shell-gap)_+_16rem)]')}>
        <a
          href="#main-content"
          className="sr-only z-100 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
        >
          Skip to main content
        </a>
        {/* Here and not in the pages, so it also runs behind the sidebar and the bar. */}
        <div className="pointer-events-none fixed inset-0 -z-1 opacity-55" aria-hidden="true">
          <div className="atmosphere-grid"></div>
        </div>
        {isWide && !locked ? (
          <div className="fixed bottom-0 left-0 top-(--shell-bar) z-30 w-2" aria-hidden="true" onPointerEnter={openPeek} onPointerLeave={closePeek} />
        ) : null}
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
            <main id="main-content" className={cn('lg:pl-(--sidebar)', topbar ? 'min-h-[calc(100%-var(--shell-bar))]' : 'h-full')}>
              {children}
            </main>
          </div>
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-(--tab-bar) bg-linear-to-t from-surface-canvas to-transparent" aria-hidden="true" />
        </div>
      </div>
    </SidebarContext.Provider>
  );
}
