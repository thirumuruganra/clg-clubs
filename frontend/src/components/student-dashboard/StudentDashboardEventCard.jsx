import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../ui/card';
import { EventPosterFallback } from '../ui/event-poster-fallback';
import { StatusBadge } from '../ui/status-badge';
import { formatEventMonthDay } from '../../lib/utils';

const StudentDashboardEventCard = ({ event, pendingRsvpId, onToggleRsvp }) => {
  const navigate = useNavigate();
  const { month, day } = formatEventMonthDay(event.start_time);
  const isPending = pendingRsvpId === event.id;
  const isFinished = event.end_time ? new Date(event.end_time) < new Date() : false;

  return (
    <Card
      interactive
      onClick={() => navigate(`/student/calendar?event=${event.id}`)}
      className="flex flex-col overflow-hidden border-border-subtle/90 bg-surface-panel/95 p-0"
    >
      <div className="relative h-36 overflow-hidden bg-background-dark sm:h-40">
        {event.image_url ? (
          <img
            src={event.image_url}
            alt={`${event.title} poster`}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <EventPosterFallback title={event.title} className="px-8" />
        )}
        <div className="absolute right-2 top-2 whitespace-nowrap rounded-lg border border-white/15 bg-black/70 px-2 py-1 text-center">
          <p className="text-xs font-bold uppercase text-white">{month}</p>
          <p className="text-xl font-bold text-white">{day}</p>
        </div>
        <div className="absolute bottom-2 left-2">
          <StatusBadge className="bg-black/70 text-white">{event.club_name || 'Club'}</StatusBadge>
        </div>
      </div>
      <CardContent className="flex flex-1 flex-col p-4 sm:p-6">
        <CardHeader className="mb-2 block space-y-1">
          <CardTitle className="font-bold">
            {/* No handler: the click (also from Enter or Space) reaches the card, which opens the details. */}
            <button type="button" className="block cursor-pointer rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              <span className="line-clamp-2">{event.title}</span>
            </button>
          </CardTitle>
          <p className="line-clamp-2 text-sm text-text-secondary">{event.description}</p>
        </CardHeader>

        {event.keywords && (
          <p className="mb-2 truncate text-xs text-text-secondary">
            {event.keywords.split(',').slice(0, 4).map((keyword) => keyword.trim()).join(' · ')}
          </p>
        )}

        {event.is_paid && (
          <div className="mb-2 flex flex-col gap-1 rounded-lg border border-border-subtle bg-background-light p-2 text-xs dark:border-border-strong dark:bg-surface-panel">
            <div className="flex items-center gap-1 font-medium text-text-secondary dark:text-text-dark-secondary">
              <span className="material-symbols-outlined icon-xs">payments</span>
              <span>Registration Fee: {event.registration_fees || 'TBA'}</span>
            </div>
            {event.payment_link && (
              <a href={event.payment_link} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-primary hover:underline" onClick={(eventObj) => eventObj.stopPropagation()}>
                <span className="material-symbols-outlined icon-xs">link</span>
                <span>Payment Link</span>
              </a>
            )}
            {event.payment_qr_url && (
              <a href={event.payment_qr_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-primary hover:underline" onClick={(eventObj) => eventObj.stopPropagation()}>
                <span className="material-symbols-outlined icon-xs">qr_code_2</span>
                <span>Payment QR</span>
              </a>
            )}
          </div>
        )}

        <CardFooter className="mt-auto items-center justify-between px-0 pb-0 pt-2">
          <div className="inline-flex items-center gap-1 text-text-secondary dark:text-text-dark-secondary">
            <span className="inline-flex size-4 items-center justify-center">
              <span className="material-symbols-outlined icon-xs">group</span>
            </span>
            <span className="text-xs font-semibold leading-none">{event.rsvp_count || 0} registered</span>
          </div>
          <Button
            onClick={(eventObj) => {
              eventObj.stopPropagation();
              onToggleRsvp(event.id, event.is_rsvped);
            }}
            disabled={isPending || isFinished}
            size="sm"
            variant={isFinished ? 'secondary' : event.is_rsvped ? 'danger' : 'primary'}
          >
            {isPending ? 'Updating...' : isFinished ? 'Event Ended' : event.is_rsvped ? 'Unregister' : 'Register'}
          </Button>
        </CardFooter>
      </CardContent>
    </Card>
  );
};

export default StudentDashboardEventCard;
