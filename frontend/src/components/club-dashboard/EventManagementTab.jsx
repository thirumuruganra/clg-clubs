import React, { useMemo, useState } from 'react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Dropdown } from '../ui/dropdown';
import { EmptyState } from '../ui/empty-state';
import { SearchBar } from '../ui/search-bar';
import { StatusBadge } from '../ui/status-badge';
import { Toast } from '../ui/toast';

const EventDateBadgeAvatar = ({ startTime }) => {
  if (!startTime) {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden rounded-md border border-border-strong bg-[#0b1320]">
        <span className="flex h-4 items-center justify-center border-b border-border-strong bg-[#122032] type-label tracking-normal text-text-dark-secondary">TBD</span>
        <span className="flex flex-1 items-center justify-center text-sm font-bold text-white">--</span>
      </div>
    );
  }

  const date = new Date(startTime);
  if (Number.isNaN(date.getTime())) {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden rounded-md border border-border-strong bg-[#0b1320]">
        <span className="flex h-4 items-center justify-center border-b border-border-strong bg-[#122032] type-label tracking-normal text-text-dark-secondary">TBD</span>
        <span className="flex flex-1 items-center justify-center text-sm font-bold text-white">--</span>
      </div>
    );
  }

  const month = date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  const day = date.toLocaleDateString('en-US', { day: '2-digit' });

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-md border border-primary/30 bg-[#081321]">
      <span className="flex h-4 items-center justify-center border-b border-primary/35 bg-primary/20 type-label tracking-normal text-white">{month}</span>
      <span className="flex flex-1 items-center justify-center text-base font-bold leading-none text-white">{day}</span>
    </div>
  );
};

const EventManagementTab = ({
  setActiveTab,
  totalEvents,
  upcomingEventsCount,
  totalRSVPs,
  attendanceRate,
  tableError,
  events,
  searchQuery,
  setSearchQuery,
  eventMatchesSearch,
  openRsvpModal,
  openOdSheet,
  openQrModal,
  openFeedbackModal,
  openEditModal,
  setDeleteTarget,
}) => {
  const [tagFilter, setTagFilter] = useState('all');
  const [sortMode, setSortMode] = useState('soonest');

  const actionIconBaseClass = 'inline-flex h-8 w-8 items-center justify-center rounded-full border border-transparent bg-transparent transition-all duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 hover:-translate-y-0.5';
  const actionIconNeutralClass = `${actionIconBaseClass} focus-visible:ring-primary/35 text-text-secondary hover:border-border-subtle hover:bg-surface-muted hover:text-primary dark:text-text-dark-secondary dark:hover:border-border-strong dark:hover:bg-border-strong/60`;
  const actionIconActiveClass = `${actionIconBaseClass} focus-visible:ring-primary/35 border-primary/45 bg-primary/18 text-primary hover:border-primary/70 hover:bg-primary/26`;
  const actionIconDangerClass = `${actionIconBaseClass} focus-visible:ring-red-500 text-text-secondary hover:border-red-500/35 hover:bg-red-500/12 hover:text-danger focus-visible:text-danger`;

  const filteredEvents = useMemo(() => {
    const filtered = events.filter((event) => {
      const matchesQuery = eventMatchesSearch(event, searchQuery);
      const matchesTag = tagFilter === 'all' || event.tag === tagFilter;
      return matchesQuery && matchesTag;
    });

    if (sortMode === 'latest') {
      filtered.sort((a, b) => {
        const aTime = a.start_time ? new Date(a.start_time).getTime() : Number.MIN_SAFE_INTEGER;
        const bTime = b.start_time ? new Date(b.start_time).getTime() : Number.MIN_SAFE_INTEGER;
        return bTime - aTime;
      });
      return filtered;
    }

    if (sortMode === 'most-registered') {
      filtered.sort((a, b) => (b.rsvp_count || 0) - (a.rsvp_count || 0));
      return filtered;
    }

    // Soonest: upcoming and live events first, soonest at the top, then finished ones, newest at the top.
    filtered.sort((a, b) => {
      if (a.is_finished !== b.is_finished) return a.is_finished ? 1 : -1;
      const aTime = a.start_time ? new Date(a.start_time).getTime() : Number.MAX_SAFE_INTEGER;
      const bTime = b.start_time ? new Date(b.start_time).getTime() : Number.MAX_SAFE_INTEGER;
      return a.is_finished ? bTime - aTime : aTime - bTime;
    });
    return filtered;
  }, [events, eventMatchesSearch, searchQuery, sortMode, tagFilter]);

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="dashboard-hero hero-bleed hero-bleed-tab mb-8 py-6 sm:py-8">
        <div className="enter-rise relative z-10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="kicker-label border-white/28 bg-white/10 text-white">Operations Deck</span>
              <h1 className="mt-4 font-display text-3xl font-bold text-white sm:text-4xl">Event Management</h1>
              <p className="mt-2 text-white/82">Create, edit, and track participation for every club activity from one command surface.</p>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/24 px-3 py-2 text-sm text-white/84">
              <span className="material-symbols-outlined icon-sm">insights</span>
              <span>{totalEvents} total events</span>
            </div>
          </div>
          <Button onClick={() => setActiveTab('create-event')} className="mt-6 w-full sm:w-auto">
            <span className="material-symbols-outlined icon-sm">add</span> Create Event
          </Button>
        </div>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4 lg:gap-6">
        {[
          { label: 'Upcoming Events', value: upcomingEventsCount, icon: 'event_available' },
          { label: 'Total Registrations', value: totalRSVPs, icon: 'group' },
          { label: 'Attendance Rate', value: attendanceRate, icon: 'analytics' },
        ].map((stat, index) => (
          <Card key={stat.label} className={index === 0 ? 'enter-rise enter-delay-1' : index === 1 ? 'enter-rise enter-delay-2' : 'enter-rise enter-delay-3'}>
            <div className="mb-1 flex items-center gap-2 text-text-secondary">
              <span className="material-symbols-outlined icon-sm" aria-hidden="true">{stat.icon}</span>
              <p className="text-sm">{stat.label}</p>
            </div>
            <p className="type-metric">{stat.value}</p>
          </Card>
        ))}
      </div>

      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
        <SearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search events"
          className="lg:max-w-2xl"
        />
        <div className="flex items-center gap-2">
          <label htmlFor="event-management-sort" className="type-label text-text-secondary dark:text-text-dark-secondary">
            Sort
          </label>
          <Dropdown
            id="event-management-sort"
            ariaLabel="Sort events"
            value={sortMode}
            onChange={setSortMode}
            options={[
              { value: 'soonest', label: 'Soonest' },
              { value: 'latest', label: 'Latest' },
              { value: 'most-registered', label: 'Most Registered' },
            ]}
            className="w-48"
            buttonClassName="rounded-full"
            menuClassName="w-52"
          />
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {[
          { value: 'all', label: 'All' },
          { value: 'TECH', label: 'Tech' },
          { value: 'NON_TECH', label: 'Non-Tech' },
        ].map((filter) => (
          <Button
            key={filter.value}
            onClick={() => setTagFilter(filter.value)}
            variant={tagFilter === filter.value ? 'primary' : 'secondary'}
            size="sm"
            className="h-8 rounded-full px-3 text-xs font-semibold"
          >
            {filter.label}
          </Button>
        ))}
      </div>

      {tableError ? <Toast tone="error" title={tableError.title} description={tableError.description} className="mb-4" /> : null}

      <div className="table-scroll overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-soft-sm dark:border-border-strong dark:bg-surface-elevated">
        <table className="w-full min-w-180">
          <thead className="bg-surface-muted dark:bg-border-strong/55">
            <tr className="border-b border-border-subtle dark:border-border-strong">
              {['Event Name', 'Category', 'Date', 'Registered', 'Actions'].map((header) => (
                <th key={header} className="px-4 py-3 text-left type-label text-text-secondary dark:text-text-dark-secondary">{header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredEvents.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8">
                  <EmptyState
                    icon="event_busy"
                    title="No events match filters"
                    description="Adjust category filters or create a new event."
                    actionLabel="Create Event"
                    onAction={() => setActiveTab('create-event')}
                  />
                </td>
              </tr>
            )}
            {filteredEvents.map((event) => (
              <tr key={event.id} className="border-b border-border-subtle transition-colors hover:bg-surface-muted dark:border-border-strong dark:hover:bg-border-strong/40">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-10 shrink-0 overflow-hidden rounded-md bg-[#0f1720]">
                      {event.image_url ? <img src={event.image_url} alt={event.title} className="h-full w-full object-cover" /> : <EventDateBadgeAvatar startTime={event.start_time} />}
                    </div>
                    <div>
                      <button type="button" onClick={() => openRsvpModal(event)} className="block cursor-pointer rounded text-left text-sm font-bold transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{event.title}</button>
                      <p className="text-xs text-text-secondary dark:text-text-dark-secondary">{event.location || 'No location'}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge tone={event.tag === 'TECH' ? 'info' : 'neutral'}>
                    {event.tag || 'General'}
                  </StatusBadge>
                </td>
                <td className="px-4 py-3 text-sm">{event.start_time ? new Date(event.start_time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '-'}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold">{event.rsvp_count || 0}</span>
                    <div className="h-2 w-16 overflow-hidden rounded-full bg-border-subtle dark:bg-border-strong">
                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, (event.rsvp_count || 0) / 2)}%` }}></div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    <button
                      aria-label={`Attendance QR for ${event.title}`}
                      title={`Attendance QR for ${event.title}`}
                      onClick={() => openQrModal(event)}
                      className={event.attendance_qr_open ? actionIconActiveClass : actionIconNeutralClass}
                    >
                      <span className="material-symbols-outlined icon-sm">qr_code_2</span>
                    </button>
                    {event.collect_feedback && (
                      <button
                        aria-label={`View feedback for ${event.title}`}
                        title={`View feedback for ${event.title}`}
                        onClick={() => openFeedbackModal(event)}
                        className={actionIconNeutralClass}
                      >
                        <span className="material-symbols-outlined icon-sm">forum</span>
                      </button>
                    )}
                    <button
                      aria-label={`Open OD sheet for ${event.title}`}
                      title={`Open OD sheet for ${event.title}`}
                      onClick={() => openOdSheet(event)}
                      className={actionIconNeutralClass}
                    >
                      <span className="material-symbols-outlined icon-sm">table_view</span>
                    </button>
                    <button aria-label={`Edit ${event.title}`} title={`Edit ${event.title}`} onClick={() => openEditModal(event)} className={actionIconNeutralClass}>
                      <span className="material-symbols-outlined icon-sm">edit</span>
                    </button>
                    <button aria-label={`Delete ${event.title}`} title={`Delete ${event.title}`} onClick={() => setDeleteTarget(event)} className={actionIconDangerClass}>
                      <span className="material-symbols-outlined icon-sm">delete</span>
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default EventManagementTab;
