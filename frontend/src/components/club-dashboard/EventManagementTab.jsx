import React, { useId, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Dropdown } from '../ui/dropdown';
import { EmptyState } from '../ui/empty-state';
import { SearchBar } from '../ui/search-bar';
import { StatusBadge } from '../ui/status-badge';
import { Toast } from '../ui/toast';
import { formatEventWhen, groupClubEvents } from '../../lib/clubEvents';
import { parseApiDateTime } from '../../lib/eventForm';
import { eventMatchesSearch } from '../../lib/utils';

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

const EventThumb = ({ event }) => (
  <div className="h-12 w-10 shrink-0 overflow-hidden rounded-md bg-[#0f1720]">
    {event.image_url ? <img src={event.image_url} alt="" className="h-full w-full object-cover" /> : <EventDateBadgeAvatar startTime={event.start_time} />}
  </div>
);

const formatDate = (event) => parseApiDateTime(event.start_time)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) || '-';

const MENU_ITEM_CLASS = 'flex h-12 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

// A native popover: it sits above everything, so no scroll container clips it. It is placed by hand beside its button.
function MoreMenu({ event, showFeedback, onEdit, onCopyLink, onFeedback, onDelete }) {
  const id = useId();
  const menuRef = useRef(null);
  const run = (action) => () => {
    menuRef.current.hidePopover();
    action(event);
  };

  const handleToggle = (toggleEvent) => {
    if (toggleEvent.newState !== 'open') return;
    const menu = menuRef.current;
    const button = menu.previousElementSibling.getBoundingClientRect();
    const below = button.bottom + 4;
    menu.style.top = `${below + menu.offsetHeight > window.innerHeight ? button.top - menu.offsetHeight - 4 : below}px`;
    menu.style.left = `${Math.max(8, button.right - menu.offsetWidth)}px`;
    // Fixed to the window, so it would stay put while the page scrolls under it.
    window.addEventListener('scroll', () => menu.isConnected && menu.togglePopover(false), { capture: true, once: true });
  };

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={`More actions for ${event.title}`}
        className="flex size-10 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span className="material-symbols-outlined icon-sm" aria-hidden="true">more_vert</span>
      </button>
      <div ref={menuRef} id={id} popover="auto" onToggle={handleToggle} className="glass-overlay fixed inset-auto m-0 w-48 rounded-xl p-1 text-left text-text-primary">
        <button type="button" className={MENU_ITEM_CLASS} onClick={run(onEdit)}>
          <span className="material-symbols-outlined icon-sm" aria-hidden="true">edit</span>
          Edit
        </button>
        <button type="button" className={MENU_ITEM_CLASS} onClick={run(onCopyLink)}>
          <span className="material-symbols-outlined icon-sm" aria-hidden="true">content_copy</span>
          Copy link
        </button>
        {showFeedback && (
          <button type="button" className={MENU_ITEM_CLASS} onClick={run(onFeedback)}>
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">forum</span>
            Feedback
          </button>
        )}
        <hr className="my-1 border-border-subtle" />
        <button type="button" className={`${MENU_ITEM_CLASS} text-danger`} onClick={run(onDelete)}>
          <span className="material-symbols-outlined icon-sm" aria-hidden="true">delete</span>
          Delete
        </button>
      </div>
    </>
  );
}

// Upcoming or past events: cards on phones, a table from md up.
const EventList = ({ events, past = false, todayIds, onOpenEvent, onEdit, onCopyLink, onDelete }) => {
  const openFeedback = (event) => onOpenEvent(event.id, 'feedback');

  const title = (event) => (
    <>
      <button type="button" onClick={() => onOpenEvent(event.id, 'overview')} className="rounded text-left text-sm font-bold wrap-break-word hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{event.title}</button>
      <p className="text-xs text-text-secondary">{event.location || 'No location'}</p>
      {event.attendance_qr_open ? <StatusBadge tone="success" className="mt-1">QR open</StatusBadge> : null}
    </>
  );

  const attendance = (event) => (past
    ? `${event.attended_count || 0} of ${event.rsvp_count || 0} came`
    : `${event.rsvp_count || 0} registered`);

  const actions = (event) => {
    const isToday = todayIds.has(event.id);
    return (
      <div className="flex items-center justify-end gap-2">
        {past && event.collect_feedback && (
          <Button variant="ghost" size="sm" className="px-2 text-primary" onClick={() => openFeedback(event)}>Feedback</Button>
        )}
        <Button variant="secondary" size="sm" className="whitespace-nowrap" onClick={() => onOpenEvent(event.id, isToday ? 'attendance' : 'overview')}>
          {isToday ? 'Take attendance' : 'Manage'}
        </Button>
        <MoreMenu event={event} showFeedback={!past && event.collect_feedback} onEdit={onEdit} onCopyLink={onCopyLink} onFeedback={openFeedback} onDelete={onDelete} />
      </div>
    );
  };

  return (
    <>
      <ul className="space-y-2 md:hidden">
        {events.map((event) => (
          <li key={event.id} className="flex flex-col gap-2 rounded-2xl border border-border-subtle bg-surface-panel p-4">
            <div className="flex items-start gap-3">
              <EventThumb event={event} />
              <div className="min-w-0">{title(event)}</div>
            </div>
            <p className="text-xs text-text-secondary">{formatDate(event)} · <strong className="text-text-primary">{attendance(event)}</strong></p>
            {actions(event)}
          </li>
        ))}
      </ul>

      <div className="table-scroll hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-soft-sm md:block">
        <table className="w-full">
          <thead className="bg-surface-muted">
            <tr className="border-b border-border-subtle">
              {['Event', 'Category', 'Date', past ? 'Attendance' : 'Registered'].map((header) => (
                <th key={header} className="px-3 py-3 text-left type-label text-text-secondary">{header}</th>
              ))}
              <th className="px-3 py-3 text-right type-label text-text-secondary">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {events.map((event) => (
              <tr key={event.id} className="transition-colors hover:bg-surface-muted">
                <td className="px-3 py-3">
                  <div className="flex items-center gap-3">
                    <EventThumb event={event} />
                    <div className="min-w-0">{title(event)}</div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <StatusBadge className="whitespace-nowrap" tone={event.tag === 'TECH' ? 'info' : 'neutral'}>
                    {event.tag || 'General'}
                  </StatusBadge>
                </td>
                <td className="px-3 py-3 text-sm">{formatDate(event)}</td>
                <td className="px-3 py-3 text-sm font-bold tabular-nums">{past ? attendance(event) : event.rsvp_count || 0}</td>
                <td className="px-3 py-3">{actions(event)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

const ATTENTION = {
  qr: { action: 'Close attendance', note: () => 'Attendance is still open' },
  attendance: { action: 'Take attendance', note: (event) => `${event.rsvp_count} registered, nobody marked present` },
  poster: { action: 'Add poster', note: () => 'No poster yet' },
};
const ATTENTION_SHOWN = 3;

const EventManagementTab = ({
  clubName,
  events,
  tableError,
  searchQuery,
  setSearchQuery,
  onCreate,
  onOpenEvent,
  onEdit,
  onCopyLink,
  onDelete,
  onCloseQr,
}) => {
  const [tagFilter, setTagFilter] = useState('all');
  const [sortMode, setSortMode] = useState('soonest');
  const [showAllAttention, setShowAllAttention] = useState(false);

  const { today, next, upcoming, past, attention } = groupClubEvents(events);
  const todayIds = new Set(today.map((event) => event.id));

  // 'soonest' is the order they come in: upcoming soonest first, past newest first.
  const arrange = (list) => {
    const matching = list.filter((event) => eventMatchesSearch(event, searchQuery) && (tagFilter === 'all' || event.tag === tagFilter));
    if (sortMode === 'latest') matching.sort((a, b) => String(b.start_time || '').localeCompare(String(a.start_time || '')));
    if (sortMode === 'most-registered') matching.sort((a, b) => (b.rsvp_count || 0) - (a.rsvp_count || 0));
    return matching;
  };
  const shownUpcoming = arrange(upcoming);
  const shownPast = arrange(past);

  const fixAttention = ({ type, event }) => {
    if (type === 'qr') onCloseQr(event);
    else if (type === 'attendance') onOpenEvent(event.id, 'attendance');
    else onEdit(event);
  };

  const listProps = { todayIds, onOpenEvent, onEdit, onCopyLink, onDelete };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="dashboard-hero hero-bleed hero-bleed-tab mb-6 py-4 sm:py-6">
        <div className="enter-rise relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="min-w-0 font-display text-2xl font-bold text-white wrap-break-word sm:text-3xl">{clubName}</h1>
          <Button onClick={onCreate} className="shrink-0">
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">add</span>
            Create event
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-8">
        {tableError ? <Toast role="alert" tone="error" title={tableError.title} description={tableError.description} /> : null}

        {today.length > 0 && (
          <section aria-labelledby="today-title">
            <h2 id="today-title" className="mb-2 font-display text-2xl font-bold">Today</h2>
            <ul className="divide-y divide-border-subtle rounded-2xl border-2 border-primary/60 bg-surface-elevated shadow-soft-md">
              {today.map((event) => (
                <li key={event.id} className="flex flex-col gap-4 p-4 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-xl font-bold wrap-break-word">{event.title}</h3>
                    <p className="text-sm text-text-secondary">{formatEventWhen(event)} · {event.location || 'No venue'}</p>
                    <p className="mt-2 text-base font-semibold tabular-nums">{event.rsvp_count || 0} registered, {event.attended_count || 0} present</p>
                  </div>
                  <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
                    <Button variant="secondary" onClick={() => onOpenEvent(event.id, 'attendance', true)}>
                      <span className="material-symbols-outlined icon-sm" aria-hidden="true">qr_code_2</span>
                      Show QR
                    </Button>
                    <Button className="whitespace-nowrap" onClick={() => onOpenEvent(event.id, 'attendance')}>Take attendance</Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {next && (
          <section aria-labelledby="next-title">
            <h2 id="next-title" className="mb-2 text-xl font-bold">Next event</h2>
            <div className="flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface-elevated p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div className="min-w-0">
                <h3 className="text-xl font-bold wrap-break-word">{next.title}</h3>
                <p className="text-sm text-text-secondary">{formatEventWhen(next)} · {next.location || 'No venue'}</p>
                <p className="mt-2 text-base font-semibold tabular-nums">{next.rsvp_count || 0} registered</p>
              </div>
              <Button variant="secondary" className="shrink-0" onClick={() => onOpenEvent(next.id, 'overview')}>Manage</Button>
            </div>
          </section>
        )}

        {attention.length > 0 && (
          <section aria-labelledby="attention-title">
            <h2 id="attention-title" className="mb-2 text-xl font-bold">Needs attention</h2>
            <ul className="divide-y divide-border-subtle rounded-2xl border border-border-subtle bg-surface-panel">
              {(showAllAttention ? attention : attention.slice(0, ATTENTION_SHOWN)).map((item) => (
                <li key={`${item.type}-${item.event.id}`} className="flex items-center justify-between gap-4 px-4 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold wrap-break-word">{item.event.title}</p>
                    <p className="text-xs text-text-secondary">{ATTENTION[item.type].note(item.event)}</p>
                  </div>
                  <Button variant="secondary" size="sm" className="shrink-0 whitespace-nowrap" onClick={() => fixAttention(item)}>
                    {ATTENTION[item.type].action}
                  </Button>
                </li>
              ))}
            </ul>
            {attention.length > ATTENTION_SHOWN && (
              <Button variant="ghost" size="sm" className="mt-2" aria-expanded={showAllAttention} onClick={() => setShowAllAttention((previous) => !previous)}>
                {showAllAttention ? 'Show fewer' : `Show all ${attention.length}`}
              </Button>
            )}
          </section>
        )}

        {events.length === 0 ? (
          // After a failed load there is only the error above: we do not know that there are no events.
          tableError ? null : <EmptyState icon="event_busy" title="No events yet" description="Events you publish appear here." />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:gap-4">
              <SearchBar value={searchQuery} onChange={setSearchQuery} placeholder="Search events" className="xl:max-w-md" />
              <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
                {[
                  { value: 'all', label: 'All' },
                  { value: 'TECH', label: 'Tech' },
                  { value: 'NON_TECH', label: 'Non-Tech' },
                ].map((filter) => (
                  <Button
                    key={filter.value}
                    onClick={() => setTagFilter(filter.value)}
                    variant={tagFilter === filter.value ? 'primary' : 'secondary'}
                    aria-pressed={tagFilter === filter.value}
                    size="sm"
                    className="px-3 text-xs font-semibold"
                  >
                    {filter.label}
                  </Button>
                ))}
                <Dropdown
                  id="event-management-sort"
                  ariaLabel="Sort events"
                  value={sortMode}
                  onChange={setSortMode}
                  options={[
                    { value: 'soonest', label: 'Soonest' },
                    { value: 'latest', label: 'Latest' },
                    { value: 'most-registered', label: 'Most registered' },
                  ]}
                  className="min-w-36 flex-1 md:w-44 md:flex-none"
                  buttonClassName="h-10 rounded-full"
                />
              </div>
            </div>

            {shownUpcoming.length === 0 && shownPast.length === 0 ? (
              <EmptyState icon="event_busy" title="No events match filters" description="Change the search or the category." />
            ) : (
              <>
                <section aria-labelledby="upcoming-title">
                  <h2 id="upcoming-title" className="mb-2 text-xl font-bold">Upcoming</h2>
                  {shownUpcoming.length > 0
                    ? <EventList events={shownUpcoming} {...listProps} />
                    : <p className="text-sm text-text-secondary">No upcoming events.</p>}
                </section>
                {shownPast.length > 0 && (
                  <details className="group" open={Boolean(searchQuery.trim()) || undefined}>
                    <summary className="flex h-12 cursor-pointer list-none items-center gap-2 rounded-lg text-xl font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                      Past ({shownPast.length})
                      <span className="material-symbols-outlined icon-sm transition-transform group-open:rotate-180" aria-hidden="true">expand_more</span>
                    </summary>
                    <div className="mt-2">
                      <EventList events={shownPast} past {...listProps} />
                    </div>
                  </details>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default EventManagementTab;
