import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth-context';
import StudentSidebar from '../components/student-dashboard/StudentSidebar';
import AppShell from '../components/layout/AppShell';
import AppTopBar from '../components/layout/AppTopBar';
import { ActionToast } from '../components/ui/action-toast';
import { Button } from '../components/ui/button';
import { Dropdown } from '../components/ui/dropdown';
import { EmptyState } from '../components/ui/empty-state';
import { Skeleton } from '../components/ui/skeleton';
import { StudentEventSection, StudentNextUp } from '../components/student-dashboard/StudentEvents';
import { fetchJsonWithRetry } from '../lib/fetchJsonWithRetry';
import { CLUBS_URL, FEED_URL, applyRsvpToFeed, fetchFresh, fetchJson, getCached, recordRsvp, setCached } from '../lib/pageCache';
import { isOpen, matchesFilter, myClubs, sortEvents, splitFeed } from '../lib/studentFeed';
import { eventMatchesSearch, getClubIconUrl, getClubInitial, getErrorMessage, warmPosterCacheForEvents } from '../lib/utils';

const FILTER_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'TECH', label: 'Tech' },
  { value: 'NON_TECH', label: 'Non-tech' },
  { value: 'paid', label: 'Paid' },
  { value: 'week', label: 'This week' },
];

const SORT_OPTIONS = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'soonest', label: 'Soonest' },
  { value: 'popular', label: 'Most Popular' },
];

const StudentDashboard = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [sortMode, setSortMode] = useState('recommended');
  const [feed, setFeed] = useState(() => getCached(FEED_URL));
  const [feedFailed, setFeedFailed] = useState(false);
  const [feedAttempt, setFeedAttempt] = useState(0); // "Try again" asks once more
  const [clubs, setClubs] = useState(() => getCached(CLUBS_URL) || []);
  const [pendingRsvpId, setPendingRsvpId] = useState(null);
  const [registeredId, setRegisteredId] = useState(null);
  const [notice, setNotice] = useState({ tone: 'success', message: '' });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // One unfiltered feed: search, filters and sort run here, on this list.
  const fetchEvents = useCallback(async (signal) => {
    setFeedFailed(false);
    const result = await fetchFresh(() => fetchJsonWithRetry(FEED_URL, { signal }));
    if (signal.aborted) return;
    if (result?.ok) {
      warmPosterCacheForEvents(result.data.events);
      setFeed(result.data);
      setCached(FEED_URL, result.data);
    } else {
      setFeedFailed(true);
    }
  }, []);

  const fetchClubs = useCallback(async () => {
    try {
      const data = await fetchJson(CLUBS_URL);
      if (data) {
        setClubs(data);
        setCached(CLUBS_URL, data);
      }
    } catch (err) {
      console.error('Error fetching clubs:', err);
    }
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      navigate('/login');
      return undefined;
    }
    if (!user) return undefined;

    const controller = new AbortController();
    void fetchEvents(controller.signal);
    void fetchClubs();
    return () => controller.abort();
  }, [user, loading, navigate, fetchEvents, fetchClubs, feedAttempt]);

  // The pressed button leaves with its row, so keyboard focus follows the event to its new place.
  useEffect(() => {
    if (registeredId && document.activeElement === document.body) {
      document.querySelector(`[data-event="${registeredId}"] a`)?.focus({ preventScroll: true });
    }
  }, [registeredId]);

  const handleRegister = async (event) => {
    setNotice({ tone: 'success', message: '' });
    setPendingRsvpId(event.id);
    try {
      const res = await fetch(`/api/rsvp/events/${event.id}/rsvp`, { method: 'POST' });
      if (res.ok) {
        recordRsvp(event.id, true);
        setFeed((previous) => applyRsvpToFeed(previous, event.id, true));
        setRegisteredId(event.id);
        setNotice({ tone: 'success', message: `Registered for ${event.title}` });
      } else {
        const data = await res.json().catch(() => null);
        setNotice({ tone: 'error', message: getErrorMessage(data, 'Could not register.') });
      }
    } catch (err) {
      console.error(err);
      setNotice({ tone: 'error', message: 'Could not register. Check your connection.' });
    } finally {
      setPendingRsvpId(null);
    }
  };

  if (loading) {
    return (
      <div className="ambient-light flex min-h-dvh items-center justify-center">
        <div className="w-full max-w-sm space-y-4 px-4">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      </div>
    );
  }

  const events = feed?.events || [];
  const { next, picked, mine, forYou, others } = splitFeed(events);
  const searching = Boolean(searchQuery.trim()) || activeFilter !== 'all';
  const results = searching
    ? sortEvents(events.filter((event) => isOpen(event) && matchesFilter(event, activeFilter) && eventMatchesSearch(event, searchQuery)), sortMode)
    : [];
  const rowProps = { pendingId: pendingRsvpId, onRegister: handleRegister };
  const firstName = user?.name?.trim().split(/\s+/)[0] || 'there';
  const clubLinkClass = 'flex w-20 shrink-0 flex-col items-center gap-2 rounded-xl p-1 text-center text-xs font-medium text-text-primary';

  const sortControl = (
    <Dropdown
      ariaLabel="Sort events"
      value={sortMode}
      onChange={setSortMode}
      options={SORT_OPTIONS}
      buttonClassName="h-11 min-w-40 rounded-full px-4"
      menuClassName="left-auto right-0 z-60 w-44 [&_button]:min-h-11"
    />
  );

  const sidebarNode = <StudentSidebar mobileMenuOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />;

  const topbarNode = (
    <AppTopBar
      title="Dashboard"
      onOpenMenu={() => setMobileMenuOpen(true)}
      showSearch
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Search events"
    />
  );

  return (
    <AppShell sidebar={sidebarNode} topbar={topbarNode} mobileMenuOpen={mobileMenuOpen} onCloseMenu={() => setMobileMenuOpen(false)}>
      <div className="relative isolate flex w-full flex-col font-body text-text-primary dark:text-white">
        <div className="pointer-events-none absolute inset-0 -z-10 opacity-55">
          <div className="atmosphere-grid"></div>
        </div>

        <div className="layout-container relative z-10 flex min-w-0 flex-col">
          <div className="dashboard-hero hero-bleed px-4 py-4 sm:px-6 sm:py-8 lg:px-8">
            <div className="relative z-10 mx-auto max-w-240">
              <h2 className="type-page-title truncate text-white">Hi, {firstName}</h2>
              <p className="mt-1 text-sm text-white/84 sm:text-base">Here is what is coming up.</p>
            </div>
          </div>

          <div className="px-4 pb-8 pt-4 sm:px-6 sm:pt-6 md:pb-12 lg:px-8">
            <div className="mx-auto w-full min-w-0 max-w-240">
              {events.length ? (
                <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:px-0" role="group" aria-label="Filter events">
                  {FILTER_OPTIONS.map((option) => (
                    <Button
                      key={option.value}
                      onClick={() => setActiveFilter(option.value)}
                      variant={activeFilter === option.value ? 'primary' : 'secondary'}
                      size="sm"
                      className="h-11 shrink-0 text-xs font-semibold sm:h-10"
                      aria-pressed={activeFilter === option.value}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              ) : null}

              {feedFailed ? (
                <div className="mt-4" role="alert">
                  <EmptyState
                    icon="refresh"
                    title="Could not load events"
                    description="Check your connection, then try again."
                    actionLabel="Try again"
                    onAction={() => setFeedAttempt((attempt) => attempt + 1)}
                  />
                </div>
              ) : null}

              {!feed && !feedFailed ? (
                <div className="space-y-2">
                  <Skeleton className="h-64 rounded-xl" />
                  <Skeleton className="h-24 rounded-xl" />
                  <Skeleton className="h-24 rounded-xl" />
                </div>
              ) : null}

              {searching ? (
                <div className="mt-6">
                  <p className="sr-only" role="status">{results.length} {results.length === 1 ? 'result' : 'results'}</p>
                  {results.length ? (
                    <StudentEventSection id="results-title" title={`Results (${results.length})`} events={results} aside={sortControl} {...rowProps} />
                  ) : feed ? (
                    <EmptyState
                      icon="search_off"
                      title="No matching events"
                      description="Try other words or another filter."
                      actionLabel="Show all events"
                      onAction={() => {
                        setSearchQuery('');
                        setActiveFilter('all');
                      }}
                    />
                  ) : null}
                </div>
              ) : (
                <>
                  {next ? (
                    <div className="mt-4">
                      <StudentNextUp key={next.id} event={next} picked={picked} {...rowProps} />
                    </div>
                  ) : feed ? (
                    <div className="mt-4">
                      <EmptyState
                        icon="event_busy"
                        title="No upcoming events"
                        description="New events from clubs show up here."
                        actionLabel="Open calendar"
                        onAction={() => navigate('/student/calendar')}
                      />
                    </div>
                  ) : null}
                  <StudentEventSection id="my-events-title" title="My events" events={mine} className="mt-8" {...rowProps} />
                  <StudentEventSection id="for-you-title" title="For you" events={sortEvents(forYou, sortMode)} aside={sortControl} className="mt-10" {...rowProps} />
                  <StudentEventSection id="other-clubs-title" title="From other clubs" events={sortEvents(others, sortMode)} aside={forYou.length ? null : sortControl} className="mt-10" {...rowProps} />

                  <section aria-labelledby="my-clubs-title" className="mt-12">
                    <h2 id="my-clubs-title" className="mb-4 text-xl text-text-primary">My clubs</h2>
                    <ul className="-mx-1 flex gap-2 overflow-x-auto p-1 lg:flex-wrap">
                      {myClubs(clubs, user?.joined_clubs).map((club) => (
                        <li key={club.id}>
                          <Link to={`/student/clubs/${club.id}`} className={clubLinkClass}>
                            <span className="flex size-16 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xl font-bold text-primary ring-1 ring-primary/20">
                              {getClubIconUrl(club) ? (
                                <img src={getClubIconUrl(club)} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                              ) : getClubInitial(club)}
                            </span>
                            <span className="line-clamp-2 w-full wrap-anywhere">{club.name}</span>
                          </Link>
                        </li>
                      ))}
                      <li>
                        <Link to="/student/clubs" className={clubLinkClass}>
                          <span className="flex size-16 items-center justify-center rounded-full border border-dashed border-border-strong text-text-secondary">
                            <span className="material-symbols-outlined" aria-hidden="true">search</span>
                          </span>
                          Find clubs
                        </Link>
                      </li>
                    </ul>
                  </section>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <div role={notice.tone === 'error' ? 'alert' : 'status'}>
        <ActionToast message={notice.message} tone={notice.tone} className="bottom-20 sm:bottom-20 lg:bottom-6" />
      </div>
    </AppShell>
  );
};

export default StudentDashboard;
