import React, { useState } from 'react';
import { CLUBS_URL, getCached } from '../../lib/pageCache';
import { cn, getClubIconUrl } from '../../lib/utils';

const SIZE_CLASS = {
  default: 'size-24 text-3xl',
  compact: 'size-16 text-2xl',
  thumb: 'size-10 text-sm',
};

export function EventPosterFallback({ clubId, clubName, size = 'default', className }) {
  const [failedLogo, setFailedLogo] = useState('');
  // Events carry no logo, so it comes from the club data a page has already loaded.
  const club = clubId && (getCached(CLUBS_URL)?.find(({ id }) => id === clubId) || getCached(`/api/clubs/${clubId}`));
  const logo = getClubIconUrl(club);
  const initials = String(clubName || '').trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join('').toUpperCase();

  return (
    <div aria-hidden="true" className={cn('flex h-full w-full items-center justify-center bg-surface-muted bg-linear-to-br from-primary/25 via-transparent to-accent/25', className)}>
      <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-panel font-heading font-bold text-text-primary shadow-soft-sm', SIZE_CLASS[size] || SIZE_CLASS.default)}>
        {logo && logo !== failedLogo ? (
          <img src={logo} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" onError={() => setFailedLogo(logo)} />
        ) : initials || (
          // The caller did not say which club.
          <span className={cn('material-symbols-outlined', size === 'thumb' ? 'icon-sm' : 'icon-lg')}>event</span>
        )}
      </span>
    </div>
  );
}
