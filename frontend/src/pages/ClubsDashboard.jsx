import React, { Suspense, lazy, useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth-context';
import { getCached, setCached } from '../lib/pageCache';
import { getClubIconUrl, getClubInitial, getErrorMessage, getShortEventLink } from '../lib/utils';
import { calculateYear } from '../lib/academicYear';
import { defaultEventTimes, getEventFormError, saveEventImages, toEventBody } from '../lib/eventForm';
import { useImagePicker } from '../lib/useImagePicker';
import ClubDashboardSidebar from '../components/club-dashboard/ClubDashboardSidebar';
import EditEventModal from '../components/club-dashboard/EditEventModal';
import AppShell from '../components/layout/AppShell';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { ActionToast } from '../components/ui/action-toast';
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { IconButton } from '../components/ui/icon-button';
import { Skeleton } from '../components/ui/skeleton';
import { Toast } from '../components/ui/toast';

const ClubsCalendarTab = lazy(() => import('../components/club-dashboard/ClubsCalendarTab'));
const FollowersTab = lazy(() => import('../components/club-dashboard/FollowersTab'));
const ClubMembersTab = lazy(() => import('../components/club-dashboard/ClubMembersTab'));
const CreateEventTab = lazy(() => import('../components/club-dashboard/CreateEventTab'));
const EventManagementTab = lazy(() => import('../components/club-dashboard/EventManagementTab'));
const EventWorkspace = lazy(() => import('../components/club-dashboard/EventWorkspace'));

const EMPTY_EVENT_FORM = {
  title: '',
  description: '',
  keywords: '',
  location: '',
  start_time: null,
  end_time: null,
  tag: 'TECH',
  image_url: '',
  payment_link: '',
  is_paid: false,
  registration_fees: '',
  collect_feedback: false,
};

const STUDENT_DEPARTMENT_OPTIONS = [
  'Biomedical Engineering',
  'Chemical Engineering',
  'Civil Engineering',
  'Artificial Intelligence and Data Science',
  'Computer Science and Engineering',
  'Computer Science and Engineering (Internet of Things)',
  'Computer Science and Engineering (Cyber Security)',
  'Electrical and Electronics Engineering',
  'ECE',
  'ECE (VLSI Design and Technology)',
  'IT',
  'Mechanical Engineering',
];

const STUDENT_YEAR_OPTIONS = ['I', 'II', 'III', 'IV', 'V', 'Alumni'];

const DashboardTabFallback = ({ className = '' }) => (
  <div className={`flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 ${className}`.trim()}>
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <Skeleton className="h-28 w-full rounded-3xl" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-36 rounded-2xl" />
        <Skeleton className="h-36 rounded-2xl" />
        <Skeleton className="h-36 rounded-2xl md:col-span-2 xl:col-span-1" />
      </div>
      <Skeleton className="h-72 rounded-3xl" />
    </div>
  </div>
);

const ClubsDashboard = () => {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const { clubId: routeClubId } = useParams();
  const { state: routeState } = useLocation();
  const [activeTab, setActiveTab] = useState(routeState?.tab || 'dashboard');
  const [club, setClub] = useState(() => getCached(`/api/clubs/${routeClubId}`) || null);
  const [events, setEvents] = useState(() => getCached(`/api/clubs/${routeClubId}/events`) || []);
  const [followers, setFollowers] = useState([]);
  const [followersLoading, setFollowersLoading] = useState(false);
  const [followersError, setFollowersError] = useState('');
  const [followersLoaded, setFollowersLoaded] = useState(false);
  const [members, setMembers] = useState([]);
  const [activeEventCount, setActiveEventCount] = useState(0);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState('');
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [memberActionError, setMemberActionError] = useState('');
  const [memberActionSuccess, setMemberActionSuccess] = useState('');
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberDepartmentFilter, setMemberDepartmentFilter] = useState('');
  const [memberYearFilter, setMemberYearFilter] = useState('');
  const [studentResults, setStudentResults] = useState([]);
  const [studentsTruncated, setStudentsTruncated] = useState(false);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState('');
  const [loadingData, setLoadingData] = useState(() => !club || !getCached(`/api/clubs/${routeClubId}/events`));
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [createError, setCreateError] = useState('');
  const [tableError, setTableError] = useState(null); // { title, description }
  const [imageUploadError, setImageUploadError] = useState('');
  const [published, setPublished] = useState(null); // { id, copied, url } of the event just published
  const [notice, setNotice] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  // Quick Create form
  const [newEvent, setNewEvent] = useState(EMPTY_EVENT_FORM);
  const newPoster = useImagePicker({ label: 'Poster', onError: setCreateError });
  const newPaymentQr = useImagePicker({ label: 'Payment QR', onError: setCreateError });
  const [creating, setCreating] = useState(false);
  const [editEvent, setEditEvent] = useState(null);

  // One event's workspace is open when the URL has `event` and `view`. `?event=` alone belongs to the calendar tab.
  const [searchParams, setSearchParams] = useSearchParams();
  const workspaceView = searchParams.get('view');
  const workspaceEventId = workspaceView ? searchParams.get('event') : null;

  const openWorkspace = (eventId, view, qr = false) => {
    navigate({ search: `?${new URLSearchParams({ event: eventId, view, ...(qr && { qr: '1' }) })}` }, { state: { fromDashboard: true } });
  };
  // Replaces the history entry, so Back leaves the workspace from any section.
  const updateWorkspace = (view, qr = false) => {
    setSearchParams({ event: workspaceEventId, view, ...(qr && { qr: '1' }) }, { replace: true, state: routeState });
  };
  const leaveWorkspace = () => {
    if (routeState?.fromDashboard) navigate(-1);
    else setSearchParams({}, { replace: true });
  };
  const openTab = (tab) => {
    setActiveTab(tab);
    if (workspaceEventId) leaveWorkspace();
  };

  const resetCreateEventForm = () => {
    setNewEvent(EMPTY_EVENT_FORM);
    newPoster.reset();
    newPaymentQr.reset();
  };

  const fetchFollowers = useCallback(async (clubId = club?.id, options = {}) => {
    const { force = false } = options;
    if (!clubId || (followersLoaded && !force)) return;

    setFollowersLoading(true);
    setFollowersError('');

    try {
      const response = await fetch(`/api/follow/clubs/${clubId}/followers`);
      if (!response.ok) {
        throw new Error('Could not load followers right now.');
      }

      const payload = await response.json();
      setFollowers(Array.isArray(payload.followers) ? payload.followers : []);
    } catch (err) {
      setFollowers([]);
      setFollowersError(err?.message || 'Could not load followers right now.');
    } finally {
      setFollowersLoading(false);
      setFollowersLoaded(true);
    }
  }, [club?.id, followersLoaded]);

  const fetchMembers = useCallback(async (clubId = club?.id, options = {}) => {
    const { force = false } = options;
    if (!clubId || (membersLoaded && !force)) return;

    setMembersLoading(true);
    setMembersError('');

    try {
      const response = await fetch(`/api/clubs/${clubId}/members`);
      if (!response.ok) {
        throw new Error('Could not load club members right now.');
      }

      const payload = await response.json();
      setMembers(Array.isArray(payload.members) ? payload.members : []);
      setActiveEventCount(payload.active_event_count);
    } catch (err) {
      setMembers([]);
      setMembersError(err?.message || 'Could not load club members right now.');
    } finally {
      setMembersLoading(false);
      setMembersLoaded(true);
    }
  }, [club?.id, membersLoaded]);

  const fetchData = useCallback(async () => {
    if (!user) return;

    try {
      setTableError(null);

      const managedClubs = user.managed_clubs || [];
      if (managedClubs.length === 0) {
        navigate(user.role === 'CLUB_ADMIN' ? '/club/setup' : '/student/dashboard');
        return;
      }

      const isValidRouteClub = routeClubId && managedClubs.some((c) => c.id === routeClubId);
      const targetClubId = isValidRouteClub ? routeClubId : managedClubs[0].id;

      if (targetClubId !== routeClubId) {
        navigate(`/club/dashboard/${targetClubId}`, { replace: true });
        return;
      }

      const [clubRes, eventsRes] = await Promise.all([
        fetch(`/api/clubs/${targetClubId}`),
        fetch(`/api/clubs/${targetClubId}/events`),
      ]);
      if (clubRes.ok) {
        const myClub = await clubRes.json();

        setClub(myClub);
        setCached(`/api/clubs/${targetClubId}`, myClub);
        setFollowers([]);
        setFollowersError('');
        setFollowersLoading(false);
        setFollowersLoaded(false);
        setMembers([]);
        setMembersError('');
        setMembersLoading(false);
        setMembersLoaded(false);

        if (eventsRes.ok) {
          const clubEvents = await eventsRes.json();
          setEvents(clubEvents);
          setCached(`/api/clubs/${targetClubId}/events`, clubEvents);
        } else {
          setTableError({ title: 'Unable to load events', description: 'Could not load events right now.' });
        }
      } else {
        setTableError({ title: 'Unable to load events', description: 'Could not load dashboard data right now.' });
      }
    } catch (err) {
      console.error(err);
      setTableError({ title: 'Unable to load events', description: 'Could not load dashboard data right now.' });
    }
    finally {
      setLoadingData(false);
    }
  }, [navigate, user, routeClubId]);

  useEffect(() => {
    if (!loading && !user) { navigate('/login'); return; }
    if (user) void fetchData();
  }, [user, loading, navigate, fetchData]);

  useEffect(() => {
    if (!club?.id) return;

    if (activeTab === 'followers') {
      void fetchFollowers(club.id);
      return;
    }

    if (activeTab === 'members') {
      void fetchMembers(club.id);
    }
  }, [activeTab, club?.id, fetchFollowers, fetchMembers]);

  const openAddMemberModal = () => {
    setAddMemberOpen(true);
    setMemberActionError('');
    setMemberActionSuccess('');
  };

  const closeAddMemberModal = () => {
    setAddMemberOpen(false);
    setMemberSearch('');
    setMemberDepartmentFilter('');
    setMemberYearFilter('');
    setStudentResults([]);
    setStudentsError('');
  };

  useEffect(() => {
    if (!addMemberOpen || !club?.id) return;

    const controller = new AbortController();
    const timeoutId = setTimeout(async () => {
      setStudentsLoading(true);
      setStudentsError('');

      try {
        const params = new URLSearchParams();
        params.set('exclude_club_id', String(club.id));

        const trimmedSearch = memberSearch.trim();
        if (trimmedSearch) params.set('q', trimmedSearch);
        if (memberDepartmentFilter) params.set('department', memberDepartmentFilter);
        if (memberYearFilter) params.set('year', memberYearFilter);

        const response = await fetch(`/api/users/students?${params.toString()}`, {
          signal: controller.signal,
        });

        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.detail || 'Failed to load registered students.');
        }

        const payload = await response.json();
        setStudentResults(Array.isArray(payload.students) ? payload.students : []);
        setStudentsTruncated(payload.total > payload.students?.length);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setStudentResults([]);
        setStudentsError(err?.message || 'Failed to load registered students.');
      } finally {
        setStudentsLoading(false);
      }
    }, 200);

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [addMemberOpen, club, memberSearch, memberDepartmentFilter, memberYearFilter]);

  const handleAddMember = async (studentId) => {
    if (!club?.id) return;

    setMemberActionError('');
    setMemberActionSuccess('');

    try {
      const response = await fetch(`/api/clubs/${club.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: studentId }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || 'Failed to add club member.');
      }

      const addedMember = await response.json();
      setMembers((prev) => [...prev, addedMember]);
      setMemberActionSuccess('Member added successfully.');
      setStudentResults((prev) => prev.filter((student) => student.id !== studentId));
    } catch (err) {
      setMemberActionError(err?.message || 'Failed to add club member.');
    }
  };

  const handleRemoveMember = async (member) => {
    if (!club?.id) return;

    const memberName = member?.name || member?.email || 'this member';
    const confirmed = window.confirm(`Remove ${memberName} from club members?`);
    if (!confirmed) return;

    setMemberActionError('');
    setMemberActionSuccess('');

    try {
      const response = await fetch(`/api/clubs/${club.id}/members/${member.user_id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || 'Failed to remove club member.');
      }

      setMembers((prev) => prev.filter((existing) => existing.user_id !== member.user_id));
      setMemberActionSuccess('Member removed successfully.');
    } catch (err) {
      setMemberActionError(err?.message || 'Failed to remove club member.');
    }
  };

  const handleToggleAdminAccess = async (member) => {
    if (!club?.id) return;

    setMemberActionError('');
    setMemberActionSuccess('');

    try {
      const response = await fetch(`/api/clubs/${club.id}/members/${member.user_id}/admin-access`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_delegated_admin: !member.is_delegated_admin }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || 'Failed to update admin access.');
      }

      const updated = await response.json();
      setMembers((prev) => prev.map((existing) => (existing.user_id === updated.user_id ? { ...existing, is_delegated_admin: updated.is_delegated_admin } : existing)));
      setMemberActionSuccess(updated.is_delegated_admin ? 'Admin access granted.' : 'Admin access revoked.');
    } catch (err) {
      setMemberActionError(err?.message || 'Failed to update admin access.');
    }
  };

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    if (!club) return;
    const formError = getEventFormError(newEvent);
    setCreateError(formError);
    if (formError) return;

    setCreating(true);
    setPublished(null);
    try {
      const body = { ...toEventBody(newEvent), club_id: club.id, image_url: null };

      const res = await fetch('/api/events/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const createdEvent = await res.json();
        const assetUploadErrors = await saveEventImages(createdEvent.id, {
          posterFile: newPoster.file,
          paymentQrFile: newEvent.is_paid ? newPaymentQr.file : null,
        });

        resetCreateEventForm();
        setCreateError('');
        setImageUploadError(assetUploadErrors.join(' '));
        setPublished({ id: createdEvent.id });
        void fetchData();
        setActiveTab('dashboard');
      } else {
        const data = await res.json();
        setCreateError(getErrorMessage(data, 'Failed to create event.'));
      }
    } catch {
      setCreateError('Error creating event.');
    }
    finally { setCreating(false); }
  };

  const copyPublishedLink = async () => {
    const url = await getShortEventLink(published.id);
    try {
      await navigator.clipboard.writeText(url);
      setPublished((previous) => previous && { ...previous, copied: true, url: '' });
    } catch {
      setPublished((previous) => previous && { ...previous, url });
    }
  };

  const confirmDeleteEvent = async () => {
    if (!deleteTarget) return;
    setTableError(null);
    try {
      const res = await fetch(`/api/events/${deleteTarget.id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchData();
        setDeleteTarget(null);
      } else {
        const data = await res.json();
        setTableError({ title: 'Unable to delete event', description: data.detail || 'Failed to delete event.' });
      }
    } catch (err) {
      console.error(err);
      setTableError({ title: 'Unable to delete event', description: 'Error deleting event.' });
    }
  };

  const handleEventUpdated = (assetUploadErrors) => {
    setEditEvent(null);
    setImageUploadError(assetUploadErrors.join(' '));
    void fetchData();
  };

  const syncEventQrStatus = useCallback((eventId, isOpen) => {
    setEvents(prev => prev.map(event => (
      event.id === eventId ? { ...event, attendance_qr_open: isOpen } : event
    )));
  }, []);

  // The workspace keeps the list's numbers right as it loads and ticks.
  const setEventCounts = useCallback((eventId, rsvps) => {
    setEvents(prev => prev.map(event => (
      event.id === eventId
        ? { ...event, rsvp_count: rsvps.length, attended_count: rsvps.filter((rsvp) => rsvp.attended).length }
        : event
    )));
  }, []);

  const shiftAttendedCount = (eventId, delta) => {
    setEvents(prev => prev.map(event => (
      event.id === eventId ? { ...event, attended_count: (event.attended_count || 0) + delta } : event
    )));
  };

  const closeAttendance = async (eventObj) => {
    setTableError(null);
    try {
      const res = await fetch(`/api/events/${eventObj.id}/attendance-qr/close`, { method: 'POST' });
      if (!res.ok) throw new Error('API Error');
      syncEventQrStatus(eventObj.id, false);
    } catch {
      setTableError({ title: 'Attendance not closed', description: `Attendance for ${eventObj.title} is still open. Try again.` });
    }
  };

  const copyEventLink = async (eventObj) => {
    const url = await getShortEventLink(eventObj.id);
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Link copied');
      setTimeout(() => setNotice(''), 3000);
    } catch {
      window.prompt('Copy this link', url);
    }
  };

  const memberDepartmentOptions = useMemo(() => {
    const values = new Set(STUDENT_DEPARTMENT_OPTIONS);
    studentResults.forEach((student) => {
      const department = String(student.department || '').trim();
      if (department) values.add(department);
    });
    return Array.from(values).sort((a, b) => a.localeCompare(b));
  }, [studentResults]);

  if ((!user && loading) || loadingData) return (
    <div className="ambient-light flex min-h-dvh items-center justify-center text-text-secondary">
      <div className="animate-pulse text-base">Loading club dashboard...</div>
    </div>
  );

  const sideNavItems = [
    { label: 'Event Management', icon: 'dashboard', tab: 'dashboard' },
    { label: 'Followers', icon: 'groups', tab: 'followers' },
    { label: 'Club Members', icon: 'group_add', tab: 'members' },
    { label: 'Event Calendar', icon: 'event', tab: 'events' },
    { label: 'Create Event', icon: 'add_circle', tab: 'create-event' },
  ];
  const shownTab = workspaceEventId ? 'dashboard' : activeTab;
  const activeTabLabel = sideNavItems.find((item) => item.tab === shownTab)?.label || 'Club Dashboard';
  const workspaceEvent = events.find((event) => event.id === workspaceEventId);

  const clubIconUrl = getClubIconUrl(club);
  const clubInitial = getClubInitial(club);

  const sidebarNode = (
    <ClubDashboardSidebar
      mobileMenuOpen={mobileMenuOpen}
      sideNavItems={sideNavItems}
      activeTab={shownTab}
      setActiveTab={openTab}
      setMobileMenuOpen={setMobileMenuOpen}
      club={club}
      clubIconUrl={clubIconUrl}
      clubInitial={clubInitial}
      user={user}
      isClubHead={club?.admin_id === user?.id}
      navigate={navigate}
      logout={logout}
      managedClubs={user?.managed_clubs || []}
      onSwitchClub={(newClubId) => navigate(`/club/dashboard/${newClubId}`)}
    />
  );

  return (
    <AppShell sidebar={sidebarNode} mobileMenuOpen={mobileMenuOpen} onCloseMenu={() => setMobileMenuOpen(false)}>
      <div className="relative isolate flex h-full w-full flex-col overflow-hidden font-body text-text-primary dark:text-white">
        <div className="pointer-events-none absolute inset-0 -z-10 opacity-55">
          <div className="atmosphere-grid"></div>
        </div>

        <header className="glass-chrome relative z-30 flex h-20 shrink-0 items-center gap-2 border-b px-4 sm:px-6 lg:hidden">
          <IconButton ariaLabel="Open sidebar" className="text-text-primary" onClick={() => setMobileMenuOpen(true)}>
            <span className="material-symbols-outlined" aria-hidden="true">menu</span>
          </IconButton>
          <p className="truncate font-display text-base font-semibold">{activeTabLabel}</p>
        </header>

        {published ? (
          <div className="relative mx-4 mt-4 sm:mx-6 lg:mx-8">
            <Toast tone="success" title="Event published" description={published.url ? `Could not copy. The link is ${published.url}` : ''} className="pr-16">
              <Button variant="secondary" size="sm" className="mt-2" onClick={copyPublishedLink}>
                <span className="material-symbols-outlined icon-sm" aria-hidden="true">content_copy</span>
                {published.copied ? 'Link copied' : 'Copy link'}
              </Button>
            </Toast>
            <IconButton ariaLabel="Dismiss published message" size="sm" className="absolute right-2 top-2" onClick={() => setPublished(null)}>
              <span className="material-symbols-outlined icon-sm" aria-hidden="true">close</span>
            </IconButton>
          </div>
        ) : null}

        {imageUploadError ? (
          <div className="relative mx-4 mt-4 sm:mx-6 lg:mx-8">
            <Toast tone="error" title="Event saved, but an image was not updated. Edit the event to try again." description={imageUploadError} className="pr-16" />
            <IconButton ariaLabel="Dismiss message" size="sm" className="absolute right-2 top-2" onClick={() => setImageUploadError('')}>
              <span className="material-symbols-outlined icon-sm" aria-hidden="true">close</span>
            </IconButton>
          </div>
        ) : null}

        {/* Content Area */}
        {workspaceEventId ? (
          workspaceEvent ? (
            <Suspense fallback={<DashboardTabFallback />}>
              <EventWorkspace
                key={workspaceEvent.id}
                event={workspaceEvent}
                view={workspaceView}
                qrOpen={searchParams.get('qr') === '1'}
                members={members}
                fetchMembers={fetchMembers}
                onViewChange={updateWorkspace}
                onQrChange={(qr) => updateWorkspace(workspaceView, qr)}
                onBack={leaveWorkspace}
                onEdit={setEditEvent}
                onCopyLink={copyEventLink}
                onCounts={setEventCounts}
                onShiftAttended={shiftAttendedCount}
                onQrStatus={syncEventQrStatus}
                onAttendanceSaved={() => setMembersLoaded(false)}
              />
            </Suspense>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
              <EmptyState
                icon={tableError ? 'refresh' : 'event_busy'}
                title={tableError ? tableError.title : 'Event not found'}
                description={tableError ? tableError.description : 'It may have been deleted, or it belongs to another club.'}
                actionLabel="Back to events"
                onAction={leaveWorkspace}
              />
            </div>
          )
        ) : activeTab === 'events' ? (
          <Suspense fallback={<DashboardTabFallback className="p-0" />}>
            <div className="flex-1 overflow-hidden p-0">
              <ClubsCalendarTab
                club={club}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onOpenEditModal={setEditEvent}
                onOpenCreateModal={(date) => {
                  setNewEvent({ ...EMPTY_EVENT_FORM, ...defaultEventTimes(date) });
                  newPoster.reset();
                  newPaymentQr.reset();
                  setCreateError('');
                  setActiveTab('create-event');
                }}
              />
            </div>
          </Suspense>
        ) : activeTab === 'followers' ? (
          <Suspense fallback={<DashboardTabFallback />}>
            <FollowersTab
              followers={followers}
              followersLoading={followersLoading}
              followersError={followersError}
              calculateYear={calculateYear}
            />
          </Suspense>
        ) : activeTab === 'members' ? (
          <Suspense fallback={<DashboardTabFallback />}>
            <ClubMembersTab
              members={members}
              activeEventCount={activeEventCount}
              membersLoading={membersLoading}
              membersError={membersError}
              calculateYear={calculateYear}
              memberActionError={memberActionError}
              memberActionSuccess={memberActionSuccess}
              isClubHead={club?.admin_id === user?.id}
              onOpenAddMember={openAddMemberModal}
              onRemoveMember={handleRemoveMember}
              onToggleAdminAccess={handleToggleAdminAccess}
              addMemberOpen={addMemberOpen}
              onCloseAddMember={closeAddMemberModal}
              memberSearch={memberSearch}
              setMemberSearch={setMemberSearch}
              memberDepartmentFilter={memberDepartmentFilter}
              setMemberDepartmentFilter={setMemberDepartmentFilter}
              memberYearFilter={memberYearFilter}
              setMemberYearFilter={setMemberYearFilter}
              studentResults={studentResults}
              studentsTruncated={studentsTruncated}
              studentsLoading={studentsLoading}
              studentsError={studentsError}
              onAddMember={handleAddMember}
              memberDepartmentOptions={memberDepartmentOptions}
              studentYearOptions={STUDENT_YEAR_OPTIONS}
            />
          </Suspense>
        ) : activeTab === 'create-event' ? (
          <Suspense fallback={<DashboardTabFallback />}>
            <CreateEventTab
              createError={createError}
              newEvent={newEvent}
              setNewEvent={setNewEvent}
              handleCreateEvent={handleCreateEvent}
              creating={creating}
              setActiveTab={setActiveTab}
              poster={newPoster}
              paymentQr={newPaymentQr}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<DashboardTabFallback />}>
            <EventManagementTab
              clubName={club?.name || 'Your club'}
              events={events}
              tableError={tableError}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              onCreate={() => setActiveTab('create-event')}
              onOpenEvent={openWorkspace}
              onEdit={setEditEvent}
              onCopyLink={copyEventLink}
              onDelete={setDeleteTarget}
              onCloseQr={closeAttendance}
            />
          </Suspense>
        )}

      {editEvent && (
        <EditEventModal
          key={editEvent.id}
          event={editEvent}
          onClose={() => setEditEvent(null)}
          onSaved={handleEventUpdated}
        />
      )}

      <ActionToast message={notice} />

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete event?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete {deleteTarget?.title || 'this event'} and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDeleteEvent}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </div>
    </AppShell>
  );
};

export default ClubsDashboard;
