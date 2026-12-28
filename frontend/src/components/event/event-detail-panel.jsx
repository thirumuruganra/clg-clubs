import React from 'react';
import { EventPosterFallback } from '../ui/event-poster-fallback';
import { IconButton } from '../ui/icon-button';
import { EventPaymentInfo } from './event-payment-info';

// Shared body of an event-detail modal: poster, club name and date, title,
// close button, payment info, schedule/location, description, keyword chips. Each
// caller supplies its own `actions` row (RSVP vs. edit/share) since those
// genuinely differ, and renders this inside its own modal shell/overlay.
export function EventDetailPanel({
  event,
  onClose,
  actions,
  belowActions,
  showRsvpCount = false,
  showRecentActivity = false,
}) {
  return (
    <div className="flex flex-col md:aspect-2/1 md:flex-row">
      <div className={`relative w-full overflow-hidden bg-[#0f1720] md:aspect-4/5 md:h-full md:w-2/5 md:shrink-0 ${event.image_url ? 'aspect-4/5' : 'h-40'}`}>
        {event.image_url ? (
          <img src={event.image_url} alt={event.title} loading="lazy" decoding="async" className="h-full w-full object-contain" />
        ) : (
          <EventPosterFallback title={event.title} clubId={event.club_id} clubName={event.club_name} />
        )}
      </div>

      <div className="flex w-full min-h-0 flex-col p-4 sm:p-6 md:h-full md:w-3/5 md:overflow-y-auto">
        <div className="mb-4 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm text-text-secondary">
              {event.club_name || 'Club Event'}{' '}
              {event.start_time ? (
                <span className="whitespace-nowrap">
                  {'• '}
                  {new Date(event.start_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  {' • '}
                  {new Date(event.start_time).toLocaleDateString('en-US', { weekday: 'long' })}
                </span>
              ) : null}
            </p>
            <h2 className="mt-1 text-2xl font-bold text-text-primary">{event.title}</h2>
          </div>
          <IconButton ariaLabel="Close event details" variant="soft" size="sm" onClick={onClose} className="size-11 shrink-0 lg:size-10">
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">close</span>
          </IconButton>
        </div>

        {actions}
        {belowActions}

        <EventPaymentInfo event={event} />

        <div className="mb-4 flex-1 space-y-2">
          {event.start_time ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="material-symbols-outlined icon-sm text-text-secondary" aria-hidden="true">schedule</span>
              <div>
                <p className="font-medium text-text-primary dark:text-white">
                  {new Date(event.start_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                  {' - '}
                  {event.end_time ? new Date(event.end_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''}
                </p>
                <p className="text-xs text-text-secondary">
                  {event.end_time && event.start_time
                    ? `${Math.round((new Date(event.end_time) - new Date(event.start_time)) / 3600000)} hours`
                    : ''}
                </p>
              </div>
            </div>
          ) : null}

          {event.location ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="material-symbols-outlined icon-sm text-text-secondary" aria-hidden="true">location_on</span>
              <p className="font-medium text-text-primary dark:text-white">{event.location}</p>
            </div>
          ) : null}

          {showRsvpCount ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="material-symbols-outlined icon-sm text-text-secondary" aria-hidden="true">group</span>
              <p className="font-medium text-text-primary dark:text-white">{event.rsvp_count || 0} registered</p>
            </div>
          ) : null}

          {showRecentActivity && event.recent_activity > 0 ? (
            <div className="flex items-center gap-2 text-sm">
              <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
              <span className="font-medium italic text-success">{event.recent_activity}+ registered in last hour</span>
            </div>
          ) : null}
        </div>

        {event.description ? (
          <p className="mb-4 whitespace-pre-wrap text-sm text-text-secondary">{event.description}</p>
        ) : null}

        {event.keywords ? (
          <div className="mb-4 flex flex-wrap gap-2">
            {event.keywords.split(',').map((keyword, index) => (
              <span
                key={`${keyword}-${index}`}
                className="rounded-lg border border-border-subtle bg-gray-100 px-2 py-1 text-xs font-medium text-text-secondary dark:border-[#34485c] dark:bg-surface-muted"
              >
                {keyword.trim()}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
