import React, { useMemo, useState } from 'react';
import { IconButton } from '../ui/icon-button';

const SidebarProfileFooter = ({
  name,
  subtitle,
  avatarUrl,
  avatarAlt,
  fallbackInitial,
  onProfileClick,
  onLogout,
}) => {
  const [avatarFailed, setAvatarFailed] = useState(false);

  const normalizedAvatarUrl = useMemo(() => {
    const raw = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
    return raw;
  }, [avatarUrl]);

  const showAvatarImage = Boolean(normalizedAvatarUrl) && !avatarFailed;

  return (
    <div className="flex items-center gap-1 border-t border-border-subtle pt-2">
      <button
        type="button"
        onClick={onProfileClick}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-2 text-left transition-colors hover:bg-text-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
      >
        {showAvatarImage ? (
          <img
            src={normalizedAvatarUrl}
            alt={avatarAlt}
            className="size-8 rounded-full object-cover"
            onError={() => setAvatarFailed(true)}
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="flex size-8 items-center justify-center rounded-full bg-primary font-bold text-white">
            {fallbackInitial}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="text-xs text-text-secondary">{subtitle}</p>
        </div>
      </button>
      <IconButton ariaLabel="Sign out" className="lg:size-10 lg:rounded-md" onClick={onLogout}>
        <span className="material-symbols-outlined icon-sm" aria-hidden="true">logout</span>
      </IconButton>
    </div>
  );
};

export default SidebarProfileFooter;