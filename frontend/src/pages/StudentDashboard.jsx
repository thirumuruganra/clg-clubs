import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth-context';
import calendarImage from '../assets/event-calendar.webp';
import StudentSidebar from '../components/student-dashboard/StudentSidebar';
import AppShell from '../components/layout/AppShell';
import AppTopBar from '../components/layout/AppTopBar';
import { Button } from '../components/ui/button';
import { Dropdown } from '../components/ui/dropdown';
import { EmptyState } from '../components/ui/empty-state';
import { Skeleton } from '../components/ui/skeleton';
import { Toast } from '../components/ui/toast';
import StudentDashboardActivityTracker from '../components/student-dashboard/StudentDashboardActivityTracker';
import StudentDashboardDiscoverItem from '../components/student-dashboard/StudentDashboardDiscoverItem';
import StudentDashboardEventCard from '../components/student-dashboard/StudentDashboardEventCard';
import StudentDashboardEventCardSkeleton from '../components/student-dashboard/StudentDashboardEventCardSkeleton';
import { Reveal } from '../components/ui/reveal';
import { fetchJsonWithRetry } from '../lib/fetchJsonWithRetry';
import { FEED_URL, applyRsvpToFeed, fetchFresh, getCached, recordRsvp, setCached } from '../lib/pageCache';
import { warmPosterCacheForEvents } from '../lib/utils';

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

const ACTIVITY_URL = '/api/rsvp/rsvps/me/activity';

const StudentDashboard = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  const [sortMode, setSortMode] = useState('recommended');
  const [feed, setFeed] = useState(() => getCached(FEED_URL));
  const [loadingEvents, setLoadingEvents] = useState(!feed);
  const [feedFailed, setFeedFailed] = useState(false);
  const [feedAttempt, setFeedAttempt] = useState(0); // "Try again" asks once more
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [pendingRsvpId, setPendingRsvpId] = useState(null);
  const [activities, setActivities] = useState(() => getCached(ACTIVITY_URL) || []);
  const [loadingActivities, setLoadingActivities] = useState(() => !getCached(ACTIVITY_URL));
  const [actionError, setActionError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const forYouEvents = feed?.events || [];
  const discoverEvents = forYouEvents.filter((event) => !event.is_from_followed_club);
  const upcomingWeekCount = feed?.upcoming_week_count || 0;
  const registeredCount = feed?.registered_count || 0;
  const feedUnavailable = feedFailed && !feed;

  // Debounce the search box so it doesn't refetch on every keystroke; filter
  // chips and sort still refetch immediately since they're discrete clicks.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearchQuery(searchQuery), 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchEvents = useCallback(async (signal) => {
    const params = new URLSearchParams({ sort: sortMode });
    if (debouncedSearchQuery.trim()) params.set('search', debouncedSearchQuery.trim());
    if (activeFilter === 'TECH' || activeFilter === 'NON_TECH') params.set('tag', activeFilter);
    if (activeFilter === 'paid') params.set('is_paid', 'true');
    if (activeFilter === 'week') params.set('starts_within_days', '7');
    const url = `/api/events/feed?${params.toString()}`;

    // Only the unfiltered first view is ever cached.
    const cachedFeed = getCached(url);
    if (cachedFeed) setFeed(cachedFeed);
    setLoadingEvents(!cachedFeed);
    setFeedFailed(false);
    let loaded = false;
    try {
      const result = await fetchFresh(() => fetchJsonWithRetry(url, { signal }));
      if (signal?.aborted) return;
      if (result?.ok) {
        loaded = true;
        warmPosterCacheForEvents(result.data.events);
        setFeed(result.data);
        if (url === FEED_URL) setCached(url, result.data);
      }
    } catch (err) {
      console.error('Error fetching events:', err);
    } finally {
      // An aborted request was replaced by a newer one, which is still loading.
      if (!signal?.aborted) {
        setLoadingEvents(false);
        if (!loaded) {
          setFeedFailed(true);
          // A cached copy of this view stays; results of another search or filter do not.
          if (!cachedFeed) setFeed(undefined);
        }
      }
    }
  }, [sortMode, activeFilter, debouncedSearchQuery]);

  const fetchActivities = useCallback(async () => {
    try {
      const res = await fetch(ACTIVITY_URL);
      if (res.ok) {
        const data = await res.json();
        setActivities(data);
        setCached(ACTIVITY_URL, data);
      }
    } catch (err) {
      console.error('Error fetching activities:', err);
    } finally {
      setLoadingActivities(false);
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
    void fetchActivities();
    return () => controller.abort();
  }, [user, loading, navigate, fetchEvents, fetchActivities, feedAttempt]);

  const handleRSVP = async (eventId, isRegistered) => {
    if (isRegistered && !window.confirm('Unregister from this event?')) return;
    setActionError('');
    setPendingRsvpId(eventId);
    try {
      const method = isRegistered ? 'DELETE' : 'POST';
      const res = await fetch(`/api/rsvp/events/${eventId}/rsvp`, { method });
      if (res.ok) {
        recordRsvp(eventId, !isRegistered);
        setFeed((previous) => {
          const next = applyRsvpToFeed(previous, eventId, !isRegistered);
          // The server sorts this view by the count that just changed.
          return sortMode === 'popular'
            ? { ...next, events: [...next.events].sort((a, b) => b.rsvp_count - a.rsvp_count) }
            : next;
        });
      } else {
        const data = await res.json();
        setActionError(data.detail || (isRegistered ? 'Failed to unregister.' : 'Already registered for this event.'));
      }
    } catch (err) {
      console.error(err);
      setActionError('Unable to update registration right now.');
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

  const name = user?.name || 'Student';
  const currentDate = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  const sidebarNode = <StudentSidebar mobileMenuOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />;

  const topbarNode = (
    <AppTopBar
      title="Student Dashboard"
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
          <div className="dashboard-hero hero-bleed py-6 sm:py-8">
            <Reveal className="relative z-10 px-4 sm:px-6 lg:px-8" distance={18}>
              <div className="mx-auto flex max-w-240 flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-medium text-white/78">
                    <span className="material-symbols-outlined icon-sm">calendar_today</span>
                    <span>{currentDate}</span>
                  </p>
                  <h2 className="wrap-break-word type-page-title mt-2 text-white">Welcome back, {name}!</h2>
                  <p className="type-lead mt-2 text-white/84">Track campus buzz, pick your next event, and keep your momentum visible.</p>
                </div>
                {feedUnavailable ? null : (
                    <div className="grid grid-cols-[repeat(3,auto)] gap-2 text-white sm:gap-4">
                      <div className="flex h-full flex-col items-center justify-center rounded-xl border border-white/15 bg-black/26 px-1 py-3 text-center sm:px-2">
                        <p className="type-metric text-white">{forYouEvents.length}</p>
                        <p className="type-label mt-1 whitespace-nowrap text-white/75">Matches</p>
                      </div>
                      <div className="flex h-full flex-col items-center justify-center rounded-xl border border-white/15 bg-black/26 px-1 py-3 text-center sm:px-2">
                        <p className="type-metric text-white">{upcomingWeekCount}</p>
                        <p className="type-label mt-1 whitespace-nowrap text-white/75">This Week</p>
                      </div>
                      <div className="flex h-full flex-col items-center justify-center rounded-xl border border-white/15 bg-black/26 px-1 py-3 text-center sm:px-2">
                        <p className="type-metric text-white">{registeredCount}</p>
                        <p className="type-label mt-1 whitespace-nowrap text-white/75">Registered</p>
                      </div>
                    </div>
                  )}
                </div>
              </Reveal>
            </div>

            <div className="flex justify-center overflow-x-hidden px-4 pb-6 sm:px-6 lg:px-8 lg:pb-8">
              <div className="layout-content-container flex w-full max-w-240 min-w-0 flex-col pb-8 md:pb-12">

              <Reveal as="section" className="mt-8 lg:mt-12" delay={120} threshold={0}>
                <div className="flex items-start justify-between gap-2 pb-4">
                  <div className="min-w-0">
                    <h2 className="section-title">For You</h2>
                    <p className="mt-1 text-sm text-text-secondary dark:text-text-dark-secondary">Interest-matched events ranked for you.</p>
                  </div>
                  <Button onClick={() => navigate('/student/calendar')} variant="ghost" size="sm" className="h-8 shrink-0 px-2 text-sm font-bold text-primary">View All</Button>
                </div>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  {FILTER_OPTIONS.map((option) => (
                    <Button
                      key={option.value}
                      onClick={() => setActiveFilter(option.value)}
                      variant={activeFilter === option.value ? 'primary' : 'secondary'}
                      size="sm"
                      className="h-8 rounded-full px-3 text-xs font-semibold titlecase"
                      aria-pressed={activeFilter === option.value}
                      aria-label={`Filter events: ${option.label}`}
                    >
                      {option.label}
                    </Button>
                  ))}
                  <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
                    <label htmlFor="event-sort" className="type-label text-text-secondary dark:text-text-dark-secondary">
                      Sort
                    </label>
                    <Dropdown
                      id="event-sort"
                      ariaLabel="Sort events"
                      value={sortMode}
                      onChange={setSortMode}
                      options={SORT_OPTIONS}
                      buttonClassName="interactive-press h-10 min-w-42 rounded-full border-primary/45 px-4 font-bold hover:border-primary/60 focus-visible:ring-primary/30"
                      menuClassName="left-auto right-0 z-60 mt-2 w-44 [&_button]:font-semibold [&_span]:leading-5"
                    />
                  </div>
                </div>

                {actionError && (
                  <div className="mb-4">
                    <Toast tone="error" title="Action failed" description={actionError} />
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {loadingEvents && Array.from({ length: 3 }).map((_, index) => <StudentDashboardEventCardSkeleton key={`for-you-skeleton-${index}`} />)}
                  {!loadingEvents && feedFailed && (
                    <div className="col-span-full" role="alert">
                      <EmptyState
                        icon="refresh"
                        title="Could not load events"
                        description="Check your connection, then try again."
                        actionLabel="Try again"
                        onAction={() => setFeedAttempt((attempt) => attempt + 1)}
                      />
                    </div>
                  )}
                  {!loadingEvents && feed && forYouEvents.length === 0 && (
                    <div className="col-span-3">
                      <EmptyState
                        icon="search_off"
                        title="No matching events"
                        description="No events match current search and filters. Adjust filters or browse all events."
                        actionLabel="Open Calendar"
                        onAction={() => navigate('/student/calendar')}
                      />
                    </div>
                  )}
                  {!loadingEvents && forYouEvents.slice(0, 3).map((event) => (
                    <StudentDashboardEventCard
                      key={event.id}
                      event={event}
                      pendingRsvpId={pendingRsvpId}
                      onToggleRsvp={handleRSVP}
                    />
                  ))}
                </div>
              </Reveal>

              {feedUnavailable ? null : (
              <Reveal as="section" className="mt-8 lg:mt-12" delay={180}>
                <div className="flex items-center justify-between pb-4">
                  <div>
                    <h2 className="section-title">Explore Beyond Your Clubs</h2>
                    <p className="mt-1 text-sm text-text-secondary dark:text-text-dark-secondary">Recommended events from clubs you do not follow yet.</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {loadingEvents && Array.from({ length: 2 }).map((_, index) => <StudentDashboardEventCardSkeleton key={`discover-skeleton-${index}`} />)}
                  {!loadingEvents && discoverEvents.length === 0 && (
                    <div className="col-span-2">
                      <EmptyState
                        icon="interests"
                        title="No extra recommendations"
                        description="No recommendations beyond followed clubs right now. Check calendar for upcoming events."
                        actionLabel="View Calendar"
                        onAction={() => navigate('/student/calendar')}
                      />
                    </div>
                  )}
                  {!loadingEvents && discoverEvents.slice(0, 4).map((event) => (
                    <StudentDashboardDiscoverItem
                      key={event.id}
                      event={event}
                      onMoreInfo={() => navigate(`/student/calendar?event=${event.id}`)}
                    />
                  ))}
                </div>
              </Reveal>
            )}
            <div className="mt-8 grid grid-cols-1 lg:mt-12">
              <button type="button" onClick={() => navigate('/student/calendar')} className="interactive-press dashboard-hero group relative h-40 transition-all">
                <img
                  src={calendarImage}
                  alt="Students attending campus event"
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-overlay-scrim" aria-hidden="true"></div>
                <div className="absolute inset-0 p-4 text-left sm:p-6">
                  <div className="flex h-full min-w-0 flex-col items-start justify-between">
                    <span className="kicker-label border-white/30 bg-white/8 text-white">Live Calendar</span>
                    <div>
                      <h2 className="section-title mb-1 text-white">Event Calendar</h2>
                      <p className="line-clamp-2 max-w-2xl text-sm text-white/90 sm:text-base">Check scheduled activities, compare overlaps, and plan your semester rhythm.</p>
                    </div>
                  </div>
                  <span className="material-symbols-outlined absolute right-4 top-4 rounded-full border border-white/20 bg-black/24 p-3 text-white sm:right-6 sm:top-6">calendar_month</span>
                </div>
              </button>
            </div>

            <StudentDashboardActivityTracker
              loadingActivities={loadingActivities}
              activities={activities}
              onBrowseEvents={() => navigate('/student/calendar')}
            />
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
};

export default StudentDashboard;
