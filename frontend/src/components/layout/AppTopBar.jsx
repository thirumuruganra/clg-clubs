import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import wavcIcon from '../../assets/WAVC-edit.png';
import { IconButton } from '../ui/icon-button';
import { SearchBar } from '../ui/search-bar';
import { useSidebar } from './sidebar-context';

export default function AppTopBar({
  title,
  titleTag = 'h1',
  onOpenMenu,
  showSearch = false,
  searchQuery = '',
  onSearchChange,
  searchPlaceholder = 'Search...',
  actions,
}) {
  const desktopSearchId = 'app-topbar-search-desktop';
  const mobileSearchId = 'app-topbar-search-mobile';
  const hasSearchValue = Boolean(String(searchQuery || '').trim());
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef(null);
  const isMobileSearchVisible = showSearch && mobileSearchOpen;
  const { locked, peeking, isWide, toggleLocked, openPeek, closePeek } = useSidebar();
  const Title = titleTag;
  const lockLabel = locked ? 'Close sidebar' : 'Lock sidebar open';

  useEffect(() => {
    if (isMobileSearchVisible) {
      mobileSearchInputRef.current?.focus();
    }
  }, [isMobileSearchVisible]);

  const clearSearch = () => {
    onSearchChange?.('');
  };

  const onSearchKeyDown = (event, isMobile = false) => {
    if (event.key !== 'Escape') return;

    if (hasSearchValue) {
      clearSearch();
      return;
    }

    if (isMobile) {
      setMobileSearchOpen(false);
      event.currentTarget.blur();
    }
  };

  return (
    <>
      <header className="shell-bar glass-chrome sticky top-(--shell-gap) z-30 justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <IconButton
            ariaLabel={isWide ? lockLabel : 'Open sidebar'}
            title={isWide ? `${lockLabel} (Ctrl+\\)` : undefined}
            aria-expanded={isWide ? locked || peeking : undefined}
            aria-keyshortcuts={isWide ? 'Control+\\' : undefined}
            className="shrink-0 text-text-primary lg:size-10 lg:rounded-md"
            onClick={isWide ? toggleLocked : onOpenMenu}
            onPointerEnter={openPeek}
            onPointerLeave={closePeek}
          >
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="3" />
              <path d="M6.25 7v6" />
            </svg>
          </IconButton>
          <Link to="/student/dashboard" aria-label="WAVC dashboard" className="flex size-11 shrink-0 items-center justify-center rounded-md">
            <img src={wavcIcon} alt="" className="size-8 object-contain" />
          </Link>
          <Title className="truncate text-balance font-heading text-xl font-semibold tracking-tight text-text-primary">{title}</Title>
        </div>

        <div className="ml-2 flex min-w-0 flex-1 items-center justify-end gap-2">
          {showSearch ? (
            <>
              <div className="hidden md:flex md:w-full md:max-w-xl md:ml-2">
                <SearchBar
                  id={desktopSearchId}
                  value={searchQuery}
                  onChange={onSearchChange}
                  onKeyDown={(event) => onSearchKeyDown(event, false)}
                  placeholder={searchPlaceholder}
                  showEscHint
                  escHintClassName="hidden lg:inline"
                />
              </div>

              <IconButton
                ariaLabel="Open search"
                className="text-text-primary md:hidden"
                onClick={() => setMobileSearchOpen(true)}
              >
                <span className="material-symbols-outlined icon-sm" aria-hidden="true">search</span>
              </IconButton>
            </>
          ) : null}

          {actions ? <div className="hidden items-center gap-2 md:flex">{actions}</div> : null}
        </div>
      </header>

      {isMobileSearchVisible ? (
        <div className="fixed inset-0 z-40 touch-pinch-zoom md:hidden" role="dialog" aria-modal="true" aria-label="Search panel">
          <button
            type="button"
            className="absolute inset-0 bg-black/60"
            onClick={() => setMobileSearchOpen(false)}
            aria-label="Close search panel"
          />
          <div className="shell-bar glass-chrome relative">
            <SearchBar
              inputRef={mobileSearchInputRef}
              id={mobileSearchId}
              value={searchQuery}
              onChange={onSearchChange}
              onKeyDown={(event) => onSearchKeyDown(event, true)}
              placeholder={searchPlaceholder}
              className="[&_button]:size-11"
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
