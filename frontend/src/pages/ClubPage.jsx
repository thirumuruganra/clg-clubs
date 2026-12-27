import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import StudentSidebar from '../components/student-dashboard/StudentSidebar';
import StudentDashboardDiscoverItem from '../components/student-dashboard/StudentDashboardDiscoverItem';
import AppShell from '../components/layout/AppShell';
import AppTopBar from '../components/layout/AppTopBar';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { EmptyState } from '../components/ui/empty-state';
import { Skeleton } from '../components/ui/skeleton';
import { Toast } from '../components/ui/toast';
import { fetchJsonWithRetry } from '../lib/fetchJsonWithRetry';
import { applyFollow, fetchFresh, getCached, recordFollow, setCached } from '../lib/pageCache';
import { getClubIconUrl, getClubInitial, getInstagramUrl } from '../lib/utils';

const RECENT_EVENTS = 6;

const toNames = (text) => (text || '').split('\n').map((name) => name.trim()).filter(Boolean);

const cachedResult = (url) => {
  const data = getCached(url);
  return data ? { ok: true, data } : null;
};

const ClubPage = () => {
  const { clubId } = useParams();
  const navigate = useNavigate();
  // Each is null while loading, then { ok, status, data }.
  const [clubResult, setClubResult] = useState(() => cachedResult(`/api/clubs/${clubId}`));
  const [eventsResult, setEventsResult] = useState(() => cachedResult(`/api/clubs/${clubId}/events`));
  const [attempt, setAttempt] = useState(0);
  const [followPending, setFollowPending] = useState(false);
  const [followError, setFollowError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const club = clubResult?.ok ? clubResult.data : null;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async (path, setResult) => {
      const url = `/api/clubs/${clubId}${path}`;
      const result = await fetchFresh(() => fetchJsonWithRetry(url, { signal }));
      if (signal.aborted) return;
      if (result) setCached(url, result.ok ? result.data : undefined);
      // No answer: keep what is already on screen.
      setResult((previous) => result || previous || { ok: false });
    };
    void load('', setClubResult);
    void load('/events', setEventsResult);
    return () => controller.abort();
  }, [clubId, attempt]);

  useEffect(() => {
    if (club?.name) document.title = `WAVC - ${club.name}`;
  }, [club?.name]);

  const retry = () => {
    setClubResult(null);
    setEventsResult(null);
    setAttempt((previous) => previous + 1);
  };

  const toggleFollow = async () => {
    if (followPending) return;
    const follow = !club.is_following;
    setFollowPending(true);
    setFollowError('');
    try {
      const res = await fetch(`/api/follow/clubs/${club.id}/follow`, { method: follow ? 'POST' : 'DELETE' });
      if (!res.ok) throw new Error(`Status ${res.status}`);
      recordFollow(club.id, follow);
      setClubResult((previous) => ({ ...previous, data: applyFollow(previous.data, follow) }));
    } catch (err) {
      console.error(err);
      setFollowError(`Unable to ${follow ? 'follow' : 'unfollow'} this club right now.`);
    } finally {
      setFollowPending(false);
    }
  };

  const renderClub = () => {
    if (!clubResult) {
      return (
        <>
          <Skeleton className="h-44" />
          <Skeleton className="h-28" />
          <Skeleton className="h-64" />
        </>
      );
    }

    if (!club) {
      // 422: the address does not hold a valid club id.
      return clubResult.status === 404 || clubResult.status === 422 ? (
        <EmptyState
          icon="search_off"
          title="Club not found"
          description="This club does not exist, or the link is wrong."
          actionLabel="Browse all clubs"
          onAction={() => navigate('/student/clubs')}
        />
      ) : (
        <EmptyState
          icon="refresh"
          title="Could not load this club"
          description="The server is busy or your connection dropped."
          actionLabel="Try again"
          onAction={retry}
        />
      );
    }

    const iconUrl = getClubIconUrl(club);
    const coordinators = [
      { title: 'Student coordinators', names: toNames(club.student_coordinators) },
      { title: 'Faculty coordinators', names: toNames(club.faculty_coordinators) },
    ].filter((group) => group.names.length > 0);
    // The server decides what is finished, because event times are in IST whatever this device's timezone is.
    const events = eventsResult?.ok ? eventsResult.data : [];
    const eventSections = [
      { title: 'Upcoming events', items: events.filter((event) => !event.is_finished) },
      { title: 'Recent events', items: events.filter((event) => event.is_finished).reverse().slice(0, RECENT_EVENTS) },
    ].filter((section) => section.items.length > 0);

    return (
      <>
        <Card elevated className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-7">
          <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 ring-1 ring-primary/20">
            {iconUrl ? (
              <img src={iconUrl} alt={`${club.name} logo`} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <span className="text-3xl font-bold text-primary">{getClubInitial(club)}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="section-title wrap-anywhere text-text-primary">{club.name}</h2>
            {club.motto ? <p className="type-body mt-1 wrap-anywhere text-text-secondary">{club.motto}</p> : null}
            <p className="mt-2 text-sm wrap-anywhere text-text-secondary">
              {[
                club.department,
                club.category === 'TECH' ? 'Tech' : 'Non-Tech',
                `${club.follower_count} follower${club.follower_count !== 1 ? 's' : ''}`,
              ].filter(Boolean).join(' · ')}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant={club.is_following ? 'secondary' : 'primary'}
                aria-busy={followPending}
                onClick={toggleFollow}
                className={club.is_following ? 'text-primary' : ''}
              >
                {club.is_following ? 'Following' : 'Follow'}
              </Button>
              {club.instagram_handle ? (
                <a
                  href={getInstagramUrl(club)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="interactive-press inline-flex h-9 items-center gap-1.5 rounded-full border border-border-subtle px-3 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Instagram
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">open_in_new</span>
                </a>
              ) : null}
            </div>
          </div>
        </Card>

        {followError ? <Toast tone="error" title="Club action failed" description={followError} /> : null}

        {coordinators.length > 0 ? (
          <Card className="grid gap-5 p-5 sm:grid-cols-2 sm:p-7">
            {coordinators.map((group) => (
              <div key={group.title} className="min-w-0">
                <h3 className="type-label text-text-secondary">{group.title}</h3>
                <ul className="mt-2 space-y-1 text-sm font-medium text-text-primary">
                  {group.names.map((name, index) => <li key={index} className="wrap-anywhere">{name}</li>)}
                </ul>
              </div>
            ))}
          </Card>
        ) : null}

        {club.photos.length > 0 ? (
          <section aria-labelledby="club-gallery-title">
            <h3 id="club-gallery-title" className="section-title mb-4">Gallery</h3>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {club.photos.map((photo, index) => (
                <li key={photo.id}>
                  <a
                    href={photo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block aspect-square overflow-hidden rounded-xl bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  >
                    <img
                      src={photo.url}
                      alt={`${club.name} photo ${index + 1}, open full size`}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {!eventsResult ? <Skeleton className="h-40" /> : null}
        {eventsResult && !eventsResult.ok ? (
          <EmptyState
            icon="refresh"
            title="Could not load events"
            description="The server is busy or your connection dropped."
            actionLabel="Try again"
            onAction={retry}
          />
        ) : null}
        {eventSections.map((section) => (
          <section key={section.title}>
            <h3 className="section-title mb-4">{section.title}</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {section.items.map((event) => (
                <StudentDashboardDiscoverItem
                  key={event.id}
                  event={event}
                  onMoreInfo={() => navigate(`/student/calendar?event=${event.id}`)}
                />
              ))}
            </div>
          </section>
        ))}
      </>
    );
  };

  return (
    <AppShell
      sidebar={<StudentSidebar mobileMenuOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />}
      topbar={<AppTopBar title="Clubs" onOpenMenu={() => setMobileMenuOpen(true)} />}
      mobileMenuOpen={mobileMenuOpen}
      onCloseMenu={() => setMobileMenuOpen(false)}
    >
      <div className="relative isolate flex w-full flex-col font-body text-text-primary dark:text-white">
        <div className="pointer-events-none absolute inset-0 -z-10 opacity-55">
          <div className="atmosphere-grid"></div>
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 pb-10 sm:px-6 sm:pb-12 lg:px-10 lg:pb-14">
          <Link to="/student/clubs" className="inline-flex items-center gap-1 self-start rounded-lg text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_back</span>
            All clubs
          </Link>
          {renderClub()}
        </div>
      </div>
    </AppShell>
  );
};

export default ClubPage;
