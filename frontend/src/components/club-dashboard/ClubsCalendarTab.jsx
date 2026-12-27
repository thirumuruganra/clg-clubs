import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth-context';
import { ALL_EVENTS_URL, fetchJson, getCached, setCached } from '../../lib/pageCache';
import { eventMatchesSearch, getShortEventLink, warmPosterCacheForEvents, warmPosterImageCache } from '../../lib/utils';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { IconButton } from '../ui/icon-button';
import { SearchBar } from '../ui/search-bar';
import { Skeleton } from '../ui/skeleton';
import { EventDetailPanel } from '../event/event-detail-panel';

const SEARCH_FIELDS = ['title', 'description', 'tag'];

const ClubsCalendarTab = ({
  club = null,
  searchQuery = '',
  setSearchQuery = () => {},
  onOpenEditModal = () => {},
  onOpenCreateModal = () => {},
}) => {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [allEvents, setAllEvents] = useState(() => getCached(ALL_EVENTS_URL) || []);
  const [loadingEvents, setLoadingEvents] = useState(() => !getCached(ALL_EVENTS_URL));
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [loadingEventDetail, setLoadingEventDetail] = useState(false);
  const [dayEventsModal, setDayEventsModal] = useState({ open: false, day: null, events: [] });
  const [shareCopied, setShareCopied] = useState(false);

  useEffect(() => {
    if (user) {
      fetchAllEvents();
    }
  }, [user, club]);

  const fetchAllEvents = async () => {
    try {
      const eventRows = await fetchJson(ALL_EVENTS_URL);
      if (eventRows) {
        warmPosterCacheForEvents(eventRows);
        setAllEvents(eventRows);
        setCached(ALL_EVENTS_URL, eventRows);
      }
    } catch (err) { console.error(err); }
    finally { setLoadingEvents(false); }
  };

  const openEventDetail = async (eventId) => {
    try {
      setLoadingEventDetail(true);
      const res = await fetch(`/api/events/${eventId}`);
      if (res.ok) {
        const eventDetail = await res.json();
        warmPosterImageCache(eventDetail?.image_url);
        setSelectedEvent({ ...eventDetail, __isOwnClub: eventDetail.club_id === club?.id });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingEventDetail(false);
    }
  };

  useEffect(() => {
    const sharedEventId = searchParams.get('event');
    if (sharedEventId && user) {
      void openEventDetail(sharedEventId);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('event');
      setSearchParams(nextParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const shareEvent = async (event) => {
    if (!event) return;
    const url = await getShortEventLink(event.id);
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch (err) {
      console.error(err);
    }
  };

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const today = new Date();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const monthName = currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const prevMonth = () => setCurrentMonth(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentMonth(new Date(year, month + 1, 1));

  const filteredEvents = allEvents.filter(e => eventMatchesSearch(e, searchQuery, SEARCH_FIELDS));

  const eventsByDate = {};
  filteredEvents.forEach(e => {
    if (!e.start_time) return;
    const d = new Date(e.start_time);
    if (d.getFullYear() === year && d.getMonth() === month) {
      const day = d.getDate();
      if (!eventsByDate[day]) eventsByDate[day] = [];
      eventsByDate[day].push(e);
    }
  });

  const handleDayClick = (day) => {
    const d = new Date(year, month, day);
    // Open Quick Create modal prefilled with this date
    onOpenCreateModal(d);
  };

  const openDayEventsModal = (day, dayEvents) => {
    setDayEventsModal({
      open: true,
      day,
      events: [...dayEvents].sort((a, b) => new Date(a.start_time || 0) - new Date(b.start_time || 0)),
    });
  };

  const calendarDays = [];
  const prevMonthDays = new Date(year, month, 0).getDate();
  for (let i = firstDayOfWeek - 1; i >= 0; i -= 1) calendarDays.push({ day: prevMonthDays - i, current: false });
  for (let day = 1; day <= daysInMonth; day += 1) calendarDays.push({ day, current: true });
  const remaining = 42 - calendarDays.length;
  for (let day = 1; day <= remaining; day += 1) calendarDays.push({ day, current: false });

  const isToday = (day) => today.getFullYear() === year && today.getMonth() === month && today.getDate() === day;

  return (
    <div className="flex flex-col h-full bg-white dark:bg-surface-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-surface-panel px-4 py-4 md:flex-nowrap lg:px-8">
        <h1 className="truncate text-balance text-xl font-semibold text-text-primary">{monthName}</h1>

        {/* On phones the search goes on its own row, below the month buttons. */}
        <div className="contents min-w-0 flex-1 items-center justify-end gap-3 md:flex">
          <div className="order-last w-full md:order-none md:max-w-xl">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search events"
              showEscHint
              escHintClassName="hidden lg:inline"
            />
          </div>

          <div className="flex items-center gap-2">
            <IconButton ariaLabel="Previous month" variant="soft" size="sm" onClick={prevMonth}>
              <span className="material-symbols-outlined text-subheading" aria-hidden="true">chevron_left</span>
            </IconButton>
            <IconButton ariaLabel="Next month" variant="soft" size="sm" onClick={nextMonth}>
              <span className="material-symbols-outlined text-subheading" aria-hidden="true">chevron_right</span>
            </IconButton>
          </div>
        </div>
      </div>

      {loadingEvents ? (
        <div className="grid flex-1 place-content-center gap-3 px-6">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-28 w-72 max-w-full" />
        </div>
      ) : (
        <section className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-4 md:p-6">
          <div className="mb-2 grid grid-cols-7">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
              <div key={day} className="py-2 text-center text-xs font-medium text-text-secondary">{day}</div>
            ))}
          </div>

          <div className="grid flex-1 grid-cols-7 border-l border-t border-border-subtle">
            {calendarDays.map((dayItem, index) => {
              const dayEvents = dayItem.current ? (eventsByDate[dayItem.day] || []) : [];

              return (
                <div
                  key={`${dayItem.day}-${index}`}
                  onClick={() => {
                    if (dayItem.current) handleDayClick(dayItem.day);
                  }}
                  className={`min-h-20 border-b border-r border-border-subtle p-1 sm:min-h-24 md:min-h-28 ${
                    !dayItem.current ? 'bg-[#f9fafb] dark:bg-[#0c1218]' : 'bg-white dark:bg-[#111a22]'
                  } ${dayItem.current ? 'cursor-pointer' : ''}`}
                >
                  <div className={`mb-1 flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                    isToday(dayItem.day) && dayItem.current
                      ? 'bg-primary font-bold text-white'
                      : dayItem.current
                        ? 'text-text-primary dark:text-white'
                        : 'text-text-secondary/40'
                  }`}
                  >
                    {dayItem.day}
                  </div>

                  <div className="flex-1 overflow-y-auto space-y-0.5">
                    {dayEvents.slice(0, 2).map(e => {
                        const isOwnClub = e.club_id === club?.id;
                        return (
                      <button 
                        key={e.id} 
                        onClick={(ev) => {
                          ev.stopPropagation(); // so it doesn't click the day
                          void openEventDetail(e.id);
                        }}
                        className={`mb-0.5 w-full truncate rounded px-1.5 py-0.5 text-left text-xs font-medium transition-colors
                          ${!isOwnClub ? 'bg-gray-500/10 text-gray-500 hover:bg-gray-500/20 cursor-pointer' : 
                            e.tag === 'TECH' ? 'bg-primary/20 text-primary hover:bg-primary/30 cursor-pointer' : 
                            'bg-green-500/20 text-green-400 hover:bg-green-500/30 cursor-pointer'}`}
                        title={e.title + (isOwnClub ? ' (View details and edit)' : ' (View details)')}
                      >
                        {e.title}
                      </button>
                    )})}
                    {dayEvents.length > 2 ? (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          openDayEventsModal(dayItem.day, dayEvents);
                        }}
                        className="px-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
                      >
                        +{dayEvents.length - 2} more
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!loadingEvents && filteredEvents.length === 0 ? (
        <div className="px-3 pb-4 sm:px-4 md:px-6">
          <EmptyState
            icon="event_busy"
            title="No events found"
            description="Try a different search, or create a new event for this month."
          />
        </div>
      ) : null}

      {loadingEventDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-[#1a2632] rounded-2xl shadow-2xl w-full max-w-md border border-border-subtle dark:border-border-strong p-8 flex flex-col items-center gap-4">
            <span className="material-symbols-outlined animate-spin text-primary text-[36px]">progress_activity</span>
            <p className="text-sm text-text-secondary dark:text-text-dark-secondary">Loading event details...</p>
          </div>
        </div>
      )}

      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 safe-area-y" onClick={() => { setSelectedEvent(null); setShareCopied(false); }}>
          <div
            className="bg-white dark:bg-[#1a2632] rounded-2xl shadow-2xl w-full max-w-2xl modal-panel overflow-y-auto md:overflow-hidden border border-border-subtle dark:border-border-strong"
            onClick={(e) => e.stopPropagation()}
          >
            <EventDetailPanel
              event={selectedEvent}
              onClose={() => { setSelectedEvent(null); setShareCopied(false); }}
              showRsvpCount
              actions={(
                <>
                  <div className="flex items-center gap-3 mb-4">
                    {selectedEvent.__isOwnClub && (
                      <Button
                        type="button"
                        onClick={() => {
                          onOpenEditModal(selectedEvent);
                          setSelectedEvent(null);
                        }}
                        className="flex-1 text-sm font-bold"
                      >
                        Edit Event
                      </Button>
                    )}
                    <Button type="button" variant="secondary" onClick={() => shareEvent(selectedEvent)} className="flex-1 border border-border-subtle">
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{shareCopied ? 'check' : 'share'}</span>
                      {shareCopied ? 'Link Copied!' : 'Share Event'}
                    </Button>
                  </div>
                  {!selectedEvent.__isOwnClub && (
                    <p className="text-xs text-text-secondary dark:text-text-dark-secondary mb-4">
                      View-only event details for other clubs. Use your event management tab to edit your own events.
                    </p>
                  )}
                </>
              )}
            />
          </div>
        </div>
      )}

      {dayEventsModal.open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm safe-area-y" onClick={() => setDayEventsModal({ open: false, day: null, events: [] })}>
          <div
            className="w-full max-w-md rounded-2xl border border-border-subtle bg-white p-4 shadow-2xl dark:border-border-strong dark:bg-[#1a2632]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold">Events on {new Date(year, month, dayEventsModal.day).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}</h3>
              <IconButton ariaLabel="Close day events" variant="soft" size="sm" onClick={() => setDayEventsModal({ open: false, day: null, events: [] })}>
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
              </IconButton>
            </div>
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {dayEventsModal.events.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => {
                    setDayEventsModal({ open: false, day: null, events: [] });
                    void openEventDetail(event.id);
                  }}
                  className="w-full rounded-xl border border-border-subtle bg-surface-muted px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-surface-muted/80 dark:border-border-strong"
                >
                  <p className="text-sm font-semibold">{event.title}</p>
                  <p className="mt-0.5 text-xs text-text-secondary dark:text-text-dark-secondary">
                    {event.start_time ? new Date(event.start_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : 'Time TBA'}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default ClubsCalendarTab;
