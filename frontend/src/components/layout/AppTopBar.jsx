import React, { useEffect, useRef, useState } from 'react';
import { IconButton } from '../ui/icon-button';
import { SearchBar } from '../ui/search-bar';

export default function AppTopBar({
  title,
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
      <header className="glass-chrome sticky top-0 z-30 flex h-20 shrink-0 items-center justify-between border-b px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2">
          <IconButton ariaLabel="Open sidebar" className="text-text-primary lg:hidden" onClick={onOpenMenu}>
            <span className="material-symbols-outlined" aria-hidden="true">menu</span>
          </IconButton>
          <h1 className="truncate text-balance text-xl font-semibold text-text-primary">{title}</h1>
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
          <div className="glass-chrome relative border-b p-4 sm:px-6">
            <SearchBar
              inputRef={mobileSearchInputRef}
              id={mobileSearchId}
              value={searchQuery}
              onChange={onSearchChange}
              onKeyDown={(event) => onSearchKeyDown(event, true)}
              placeholder={searchPlaceholder}
              className="rounded-xl [&_button]:size-11"
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
