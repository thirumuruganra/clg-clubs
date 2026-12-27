import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../ui/button';
import { EventPosterFallback } from '../ui/event-poster-fallback';
import { feeLabel, formatWhen, howSoon } from '../../lib/studentFeed';
import { cn } from '../../lib/utils';

const detailsPath = (event) => `/student/calendar?event=${event.id}`;

const Poster = ({ event, size }) => (event.image_url ? (
  <img src={event.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
) : (
  <EventPosterFallback title={event.title} clubId={event.club_id} clubName={event.club_name} size={size} />
));

const RegisterButton = ({ event, pendingId, onRegister, className }) => (
  <Button
    size="sm"
    className={cn('h-11', className)}
    disabled={pendingId === event.id}
    onClick={() => onRegister(event)}
    aria-label={`Register for ${event.title}`}
  >
    {pendingId === event.id ? 'Saving...' : 'Register'}
  </Button>
);

const Registered = ({ className }) => (
  <span className={cn('inline-flex items-center gap-1 text-xs font-bold text-success', className)}>
    <span className="material-symbols-outlined icon-xs" aria-hidden="true">check_circle</span>
    Registered
  </span>
);

// The one event to look at first: registered and soonest, or else the best pick.
export function StudentNextUp({ event, picked, pendingId, onRegister }) {
  const facts = [
    { icon: 'schedule', text: formatWhen(event.start_time) },
    { icon: 'location_on', text: event.location || 'Venue TBA' },
    { icon: 'payments', text: feeLabel(event) },
  ];

  return (
    <article data-event={event.id} aria-labelledby="next-up-heading" className="bento-card aura-panel enter-rise border-primary/50 shadow-soft-md">
      <div className="flex gap-4 sm:gap-6">
        <div className="min-w-0 flex-1">
          <h2 id="next-up-heading" className="text-base text-primary">
            {picked ? 'Picked for you' : 'Next up'} · {howSoon(event.start_time)}
          </h2>
          <h3 className="mt-2 text-2xl wrap-anywhere text-text-primary sm:text-3xl">
            <Link to={detailsPath(event)} className="line-clamp-3 rounded hover:underline">{event.title}</Link>
          </h3>
          <p className="mt-1 text-sm font-medium wrap-anywhere text-text-secondary">{event.club_name || 'Club'}</p>
          <ul className="mt-4 space-y-2 text-sm font-medium text-text-primary">
            {facts.map((fact) => (
              <li key={fact.icon} className="flex items-start gap-2">
                <span className="material-symbols-outlined icon-sm text-text-secondary" aria-hidden="true">{fact.icon}</span>
                <span className="min-w-0 wrap-anywhere">{fact.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={cn('size-20 shrink-0 overflow-hidden rounded-xl sm:h-48 sm:w-40', !event.image_url && 'sm:h-40')}>
          <Poster event={event} size="compact" />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 sm:gap-4">
        {picked ? <RegisterButton event={event} pendingId={pendingId} onRegister={onRegister} className="flex-1 sm:flex-none sm:px-8" /> : null}
        <Link
          to={detailsPath(event)}
          aria-label={`View details of ${event.title}`}
          className={cn(
            'interactive-press inline-flex h-11 flex-1 items-center justify-center rounded-full border px-6 text-sm font-medium sm:flex-none',
            picked ? 'border-border-subtle bg-surface-muted text-text-primary dark:border-border-strong' : 'border-transparent bg-primary text-white shadow-soft-sm',
          )}
        >
          View details
        </Link>
        {picked ? null : <Registered />}
      </div>
    </article>
  );
}

function StudentEventRow({ event, pendingId, onRegister }) {
  return (
    <li data-event={event.id} className="relative flex items-center gap-3 p-3 transition-colors hover:bg-surface-muted/60 sm:gap-4 sm:px-4">
      <div className="size-14 shrink-0 overflow-hidden rounded-lg sm:size-16">
        <Poster event={event} size="thumb" />
      </div>
      <div className="min-w-0 flex-1 text-xs text-text-secondary">
        <h3 className="text-sm wrap-anywhere text-text-primary sm:text-base">
          {/* The link's ::after covers the row, so a tap anywhere but the button opens the details. */}
          <Link to={detailsPath(event)} className="rounded after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary">
            <span className="line-clamp-2">{event.title}</span>
          </Link>
        </h3>
        <p className="truncate font-semibold">{event.club_name || 'Club'}</p>
        <p>{formatWhen(event.start_time)}</p>
        {/* A long venue gives way, so the fee stays in sight. */}
        <p className="flex max-w-none gap-1">
          <span className="truncate">{event.location || 'Venue TBA'}</span>
          <span className="max-w-1/2 shrink-0 truncate">· {feeLabel(event)}</span>
        </p>
      </div>
      {event.is_rsvped ? (
        <Registered />
      ) : (
        <RegisterButton event={event} pendingId={pendingId} onRegister={onRegister} className="relative z-10 shrink-0 px-3 sm:px-4" />
      )}
    </li>
  );
}

// A titled list of rows. Renders nothing when there is nothing to list.
export function StudentEventSection({ id, title, events, aside, className, ...rowProps }) {
  if (!events.length) return null;

  return (
    <section aria-labelledby={id} className={className}>
      <div className="mb-2 flex min-h-11 items-center justify-between gap-2">
        <h2 id={id} className="text-xl text-text-primary">{title}</h2>
        {aside}
      </div>
      <ul className="bento-card divide-y divide-border-subtle overflow-hidden p-0">
        {events.map((event) => <StudentEventRow key={event.id} event={event} {...rowProps} />)}
      </ul>
    </section>
  );
}
