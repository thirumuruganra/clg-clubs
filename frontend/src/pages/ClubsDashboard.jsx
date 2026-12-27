import React, { Suspense, lazy, useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth-context';
import { getCached, setCached } from '../lib/pageCache';
import { eventMatchesSearch, getClubIconUrl, getClubInitial, getErrorMessage } from '../lib/utils';
import { calculateYear, YEAR_RANK } from '../lib/academicYear';
import { getEventFormError, parseApiDateTime, saveEventImages, toEventBody } from '../lib/eventForm';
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
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Dropdown } from '../components/ui/dropdown';
import { IconButton } from '../components/ui/icon-button';
import { Skeleton } from '../components/ui/skeleton';
import { StatusBadge } from '../components/ui/status-badge';
import { Toast } from '../components/ui/toast';
import { SearchBar } from '../components/ui/search-bar';

const ClubsCalendarTab = lazy(() => import('../components/club-dashboard/ClubsCalendarTab'));
const FollowersTab = lazy(() => import('../components/club-dashboard/FollowersTab'));
const ClubMembersTab = lazy(() => import('../components/club-dashboard/ClubMembersTab'));
const CreateEventTab = lazy(() => import('../components/club-dashboard/CreateEventTab'));
const EventManagementTab = lazy(() => import('../components/club-dashboard/EventManagementTab'));
const AttendanceQrCode = lazy(() => import('../components/club-dashboard/AttendanceQrCode'));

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

const formatAttendanceMarkedAt = (rawValue) => {
  const parsed = parseApiDateTime(rawValue);
  if (!parsed) return '-';

  return parsed.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const normalizeValue = (value) => (value ? String(value).trim().toLowerCase() : '');

const normalizeAlphaNum = (value) =>
  normalizeValue(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

const normalizeCompact = (value) => normalizeAlphaNum(value).replace(/\s+/g, '');

const normalizeNameKey = (value) => {
  const parts = normalizeAlphaNum(value).split(' ').filter(Boolean);
  return parts.sort().join(' ');
};

const nameParts = (value) => normalizeAlphaNum(value).split(' ').filter(Boolean);

const normalizeDepartment = (value) => {
  const compact = normalizeCompact(value);
  if (!compact) return '';

  if (compact.includes('computer') && compact.includes('science')) return 'cse';
  if (compact.includes('cse')) return 'cse';
  if (compact.includes('ece')) return 'ece';
  if (compact.includes('mech')) return 'mech';
  if (compact.includes('civil')) return 'civil';
  if (compact.includes('it')) return 'it';

  return compact;
};

const normalizeYearLabel = (value) => {
  const raw = normalizeValue(value);
  if (!raw) return '';

  if (/\b(v|5|5th|fifth)\b/.test(raw)) return 'V';
  if (/\b(iv|4|4th|fourth)\b/.test(raw)) return 'IV';
  if (/\b(iii|3|3rd|third)\b/.test(raw)) return 'III';
  if (/\b(ii|2|2nd|second)\b/.test(raw)) return 'II';
  if (/\b(i|1|1st|first)\b/.test(raw)) return 'I';

  return '';
};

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

const parseCsvRows = (text) => {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (char === '"') {
      if (inQuotes && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      row.push(field);
      field = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }

    field += char;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
};

const buildTokenSet = (row) => {
  const tokens = new Set();

  row.forEach((value) => {
    const normalized = normalizeAlphaNum(value);
    if (!normalized) return;

    normalized.split(' ').forEach((token) => {
      if (token) tokens.add(token);
    });

    tokens.add(normalizeCompact(value));
  });

  tokens.delete('');
  return tokens;
};

const getHeaderIndex = (normalizedHeaders, headerAliases) => {
  for (const alias of headerAliases) {
    const idx = normalizedHeaders.indexOf(alias);
    if (idx !== -1) return idx;
  }
  return -1;
};

const evaluatePaymentMatch = (user, payment, calculatedYear) => {
  const userEmail = normalizeValue(user.email);
  const userRegister = normalizeCompact(user.register_number);
  const userNameKey = normalizeNameKey(user.name);
  const userNameParts = nameParts(user.name);
  const userDepartment = normalizeDepartment(user.department);
  const userYear = normalizeYearLabel(calculatedYear);

  const paymentEmail = payment.email;
  const paymentNameKey = payment.nameKey;
  const paymentNameParts = payment.nameParts;

  const emailMatch = Boolean(userEmail && paymentEmail && userEmail === paymentEmail);
  const registerMatch = Boolean(userRegister && payment.tokens.has(userRegister));
  const nameKeyMatch = Boolean(userNameKey && paymentNameKey && userNameKey === paymentNameKey);

  let overlapCount = 0;
  if (userNameParts.length && paymentNameParts.length) {
    const paymentPartSet = new Set(paymentNameParts);
    overlapCount = userNameParts.filter((part) => paymentPartSet.has(part)).length;
  }

  const nameOverlapMatch = overlapCount >= 2;
  const departmentMatch = Boolean(userDepartment && payment.department && userDepartment === payment.department);
  const yearMatch = Boolean(userYear && payment.year && userYear === payment.year);

  const departmentConflict = Boolean(userDepartment && payment.department && userDepartment !== payment.department);
  const yearConflict = Boolean(userYear && payment.year && userYear !== payment.year);

  const primaryMatch = emailMatch || registerMatch || nameKeyMatch || (nameOverlapMatch && (departmentMatch || yearMatch));
  if (!primaryMatch) {
    return { isMatch: false, score: 0, detailConflicts: [] };
  }

  let score = 0;
  if (emailMatch) score += 220;
  if (registerMatch) score += 200;
  if (nameKeyMatch) score += 160;
  if (nameOverlapMatch) score += 100;
  if (departmentMatch) score += 25;
  if (yearMatch) score += 20;
  if (departmentConflict) score -= 15;
  if (yearConflict) score -= 10;

  const detailConflicts = [];
  if (departmentConflict) detailConflicts.push('department');
  if (yearConflict) detailConflicts.push('year');

  return {
    isMatch: true,
    score,
    detailConflicts,
  };
};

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
  const [tableError, setTableError] = useState('');
  const [imageUploadError, setImageUploadError] = useState('');
  const [rsvpError, setRsvpError] = useState('');
  const [paymentFeedback, setPaymentFeedback] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const calendarConsentUrl = '/api/auth/login/calendar?next=/club/dashboard';

  // Quick Create form
  const [newEvent, setNewEvent] = useState(EMPTY_EVENT_FORM);
  const newPoster = useImagePicker({ label: 'Poster', onError: setCreateError });
  const newPaymentQr = useImagePicker({ label: 'Payment QR', onError: setCreateError });
  const [creating, setCreating] = useState(false);
  const [editEvent, setEditEvent] = useState(null);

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
      setTableError('');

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
          setTableError('Could not load events right now.');
        }
      }
    } catch (err) {
      console.error(err);
      setTableError('Could not load dashboard data right now.');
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

  const confirmDeleteEvent = async () => {
    if (!deleteTarget) return;
    setTableError('');
    try {
      const res = await fetch(`/api/events/${deleteTarget.id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchData();
        setDeleteTarget(null);
      } else {
        const data = await res.json();
        setTableError(data.detail || 'Failed to delete event.');
      }
    } catch (err) {
      console.error(err);
      setTableError('Error deleting event.');
    }
  };

  const handleEventUpdated = (assetUploadErrors) => {
    setEditEvent(null);
    setImageUploadError(assetUploadErrors.join(' '));
    void fetchData();
  };

  const [rsvpModal, setRsvpModal] = useState({
    open: false,
    event: null,
    rsvps: [],
    workforce: [],
    loading: false,
    workforceLoading: false,
    tab: 'team',
    availableTabs: ['team', 'attendance'],
  });
  useEffect(() => {
    setRsvpModal((prev) => (prev.open ? { ...prev, open: false } : prev));
  }, [activeTab]);
  const [workforceActionError, setWorkforceActionError] = useState('');
  const [workforceActionSuccess, setWorkforceActionSuccess] = useState('');
  const [workforceMemberUserId, setWorkforceMemberUserId] = useState('');
  const [workforceVolunteerQuery, setWorkforceVolunteerQuery] = useState('');
  const [workforceVolunteerResults, setWorkforceVolunteerResults] = useState([]);
  const [workforceVolunteerLoading, setWorkforceVolunteerLoading] = useState(false);
  const [workforceVolunteerError, setWorkforceVolunteerError] = useState('');
  const [qrModal, setQrModal] = useState({
    open: false,
    event: null,
    loading: false,
    checkinUrl: '',
    error: '',
    notice: '',
  });

  const [feedbackModal, setFeedbackModal] = useState({
    open: false,
    event: null,
    loading: false,
    responses: [],
    error: '',
  });

  const getAttendanceRoleLabel = (attendanceRole) => {
    if (attendanceRole === 'CLUB_MEMBER') return 'Club Member';
    if (attendanceRole === 'VOLUNTEER') return 'Volunteer';
    return 'Participant';
  };

  const sortAttendanceRows = (rsvpList) => {
    return [...rsvpList].sort((left, right) => {
      const leftUser = left?.user || {};
      const rightUser = right?.user || {};

      const leftYear = YEAR_RANK[calculateYear(leftUser.batch, leftUser.degree, leftUser.register_number)] ?? -1;
      const rightYear = YEAR_RANK[calculateYear(rightUser.batch, rightUser.degree, rightUser.register_number)] ?? -1;
      if (leftYear !== rightYear) return rightYear - leftYear;

      const leftName = String(leftUser.name || '').trim();
      const rightName = String(rightUser.name || '').trim();
      return leftName.localeCompare(rightName, undefined, { sensitivity: 'base' });
    });
  };

  const closeRsvpModal = () => {
    setRsvpModal({
      open: false,
      event: null,
      rsvps: [],
      workforce: [],
      loading: false,
      workforceLoading: false,
      tab: 'team',
      availableTabs: ['team', 'attendance'],
    });
    setWorkforceActionError('');
    setWorkforceActionSuccess('');
    setWorkforceMemberUserId('');
    setWorkforceVolunteerQuery('');
    setWorkforceVolunteerResults([]);
    setWorkforceVolunteerError('');
    setWorkforceVolunteerLoading(false);
    setRsvpError('');
    setPaymentFeedback(null);
  };

  const sortWorkforce = (workforceList) => {
    return [...workforceList].sort((left, right) => {
      if (left.role !== right.role) {
        return left.role === 'CLUB_MEMBER' ? -1 : 1;
      }
      const leftName = String(left.name || left.email || '').toLowerCase();
      const rightName = String(right.name || right.email || '').toLowerCase();
      return leftName.localeCompare(rightName);
    });
  };

  const openRsvpModal = async (eventObj, initialTab = 'team', viewMode = 'full') => {
    const availableTabs = viewMode === 'od-only'
      ? ['attendance', ...(eventObj?.is_paid ? ['payment'] : [])]
      : ['team', 'attendance', ...(eventObj?.is_paid ? ['payment'] : [])];
    const safeInitialTab = availableTabs.includes(initialTab) ? initialTab : availableTabs[0] || 'attendance';

    setRsvpError('');
    setPaymentFeedback(null);
    setWorkforceActionError('');
    setWorkforceActionSuccess('');
    setWorkforceMemberUserId('');
    setWorkforceVolunteerQuery('');
    setWorkforceVolunteerResults([]);
    setWorkforceVolunteerError('');
    setRsvpModal({
      open: true,
      event: eventObj,
      rsvps: [],
      workforce: [],
      loading: true,
      workforceLoading: true,
      tab: safeInitialTab,
      availableTabs,
    });

    if (availableTabs.includes('team')) {
      void fetchMembers(eventObj.club_id || club?.id);
    }

    try {
      const [rsvpRes, workforceRes] = await Promise.all([
        fetch(`/api/rsvp/events/${eventObj.id}/rsvps`),
        fetch(`/api/events/${eventObj.id}/workforce`),
      ]);

      const rsvps = rsvpRes.ok ? sortAttendanceRows((await rsvpRes.json()).rsvps || []) : [];
      const workforce = workforceRes.ok ? sortWorkforce((await workforceRes.json()).workers || []) : [];

      setRsvpModal(prev => ({
        ...prev,
        rsvps,
        workforce,
        loading: false,
        workforceLoading: false,
      }));
    } catch {
      setRsvpModal(prev => ({ ...prev, loading: false, workforceLoading: false }));
    }
  };

  const openOdSheet = (eventObj) => {
    void openRsvpModal(eventObj, 'attendance', 'od-only');
  };

  const handleAddEventWorker = async (userId, role) => {
    if (!rsvpModal.event || !userId) return;

    setWorkforceActionError('');
    setWorkforceActionSuccess('');

    try {
      const response = await fetch(`/api/events/${rsvpModal.event.id}/workforce`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, role }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || 'Failed to assign worker.');
      }

      const assignedWorker = await response.json();
      setRsvpModal((prev) => ({
        ...prev,
        workforce: sortWorkforce([...prev.workforce, assignedWorker]),
      }));
      setWorkforceActionSuccess(role === 'CLUB_MEMBER' ? 'Club member assigned to event.' : 'Volunteer assigned to event.');

      if (role === 'CLUB_MEMBER') {
        setWorkforceMemberUserId('');
      }
    } catch (err) {
      setWorkforceActionError(err?.message || 'Failed to assign worker.');
    }
  };

  const handleRemoveEventWorker = async (worker) => {
    if (!rsvpModal.event) return;

    const workerName = worker?.name || worker?.email || 'this user';
    const confirmed = window.confirm(`Remove ${workerName} from this event?`);
    if (!confirmed) return;

    setWorkforceActionError('');
    setWorkforceActionSuccess('');

    try {
      const response = await fetch(`/api/events/${rsvpModal.event.id}/workforce/${worker.id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || 'Failed to remove worker.');
      }

      setRsvpModal((prev) => ({
        ...prev,
        workforce: prev.workforce.filter((entry) => entry.id !== worker.id),
      }));
      setWorkforceActionSuccess('Worker removed from event.');
    } catch (err) {
      setWorkforceActionError(err?.message || 'Failed to remove worker.');
    }
  };

  const closeQrModal = () => {
    setQrModal({ open: false, event: null, loading: false, checkinUrl: '', error: '', notice: '' });
  };

  const closeFeedbackModal = () => {
    setFeedbackModal({ open: false, event: null, loading: false, responses: [], error: '' });
  };

  const openFeedbackModal = async (eventObj) => {
    setFeedbackModal({ open: true, event: eventObj, loading: true, responses: [], error: '' });
    try {
      const res = await fetch(`/api/events/${eventObj.id}/feedback`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Failed to load feedback.');
      }
      const data = await res.json();
      const responses = [...(data.responses || [])].sort((a, b) => {
        const yearDiff = (YEAR_RANK[calculateYear(b.batch, b.degree, b.register_number)] ?? -1)
          - (YEAR_RANK[calculateYear(a.batch, a.degree, a.register_number)] ?? -1);
        if (yearDiff !== 0) return yearDiff;
        return (a.name || a.email || '').localeCompare(b.name || b.email || '');
      });
      setFeedbackModal(prev => ({ ...prev, loading: false, responses }));
    } catch (err) {
      setFeedbackModal(prev => ({ ...prev, loading: false, error: err.message || 'Failed to load feedback.' }));
    }
  };

  const syncEventQrStatus = (eventId, isOpen) => {
    setEvents(prev => prev.map(event => (
      event.id === eventId ? { ...event, attendance_qr_open: isOpen } : event
    )));
  };

  const openQrModal = async (eventObj) => {
    setQrModal({ open: true, event: eventObj, loading: true, checkinUrl: '', error: '', notice: '' });
    try {
      const res = await fetch(`/api/events/${eventObj.id}/attendance-qr`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Failed to load attendance QR.');
      }
      const data = await res.json();
      setQrModal(prev => ({
        ...prev,
        loading: false,
        checkinUrl: data.checkin_url || '',
        event: prev.event ? { ...prev.event, attendance_qr_open: Boolean(data.attendance_qr_open) } : prev.event,
      }));
      syncEventQrStatus(eventObj.id, Boolean(data.attendance_qr_open));
    } catch (err) {
      setQrModal(prev => ({
        ...prev,
        loading: false,
        error: err.message || 'Failed to load attendance QR.',
      }));
    }
  };

  const toggleQrAttendance = async (open) => {
    if (!qrModal.event) return;
    setQrModal(prev => ({ ...prev, loading: true, error: '', notice: '' }));
    try {
      const endpoint = open ? 'open' : 'close';
      const res = await fetch(`/api/events/${qrModal.event.id}/attendance-qr/${endpoint}`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `Failed to ${open ? 'open' : 'close'} attendance QR.`);
      }

      const data = await res.json();
      const isOpen = Boolean(data.attendance_qr_open);

      setQrModal(prev => ({
        ...prev,
        loading: false,
        checkinUrl: data.checkin_url || prev.checkinUrl,
        event: prev.event ? { ...prev.event, attendance_qr_open: isOpen } : prev.event,
        notice: `Attendance QR is now ${isOpen ? 'open' : 'closed'}.`,
      }));
      syncEventQrStatus(qrModal.event.id, isOpen);
    } catch (err) {
      setQrModal(prev => ({
        ...prev,
        loading: false,
        error: err.message || 'Failed to update attendance QR status.',
      }));
    }
  };

  const copyQrLink = async () => {
    if (!qrModal.checkinUrl) return;
    try {
      await navigator.clipboard.writeText(qrModal.checkinUrl);
      setQrModal(prev => ({ ...prev, notice: 'Attendance link copied.' }));
    } catch {
      setQrModal(prev => ({ ...prev, error: 'Could not copy link. Please copy it manually.' }));
    }
  };

  const handleToggleAttendance = async (rsvpId, currentStatus) => {
    const newStatus = !currentStatus;
    // Optimistic UI update
    setRsvpModal(prev => ({
      ...prev,
      rsvps: prev.rsvps.map(r => r.id === rsvpId ? { ...r, attended: newStatus } : r)
    }));
    setEvents(prev => prev.map(e => {
        if (e.id === rsvpModal.event.id) {
            return { ...e, attended_count: (e.attended_count || 0) + (newStatus ? 1 : -1) };
        }
        return e;
    }));
    try {
      const res = await fetch(`/api/rsvp/rsvps/${rsvpId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attended: newStatus })
      });
      if (!res.ok) throw new Error('API Error');
      setMembersLoaded(false); // attendance decides who is active
    } catch (e) {
      console.error('Failed to update attendance:', e);
      // Rollback on error
      setRsvpModal(prev => ({
        ...prev,
        rsvps: prev.rsvps.map(r => r.id === rsvpId ? { ...r, attended: currentStatus } : r)
      }));
      setEvents(prev => prev.map(e => {
          if (e.id === rsvpModal.event.id) {
              return { ...e, attended_count: (e.attended_count || 0) + (currentStatus ? 1 : -1) };
          }
          return e;
      }));
    }
  };


  const handleToggleAllAttendance = async () => {
    const rsvps = rsvpModal.rsvps;
    if (rsvps.length === 0) return;
    const newStatus = !rsvps.every((r) => r.attended);
    const toUpdate = rsvps.filter((r) => r.attended !== newStatus);
    if (toUpdate.length === 0) return;

    setRsvpModal(prev => ({
      ...prev,
      rsvps: prev.rsvps.map(r => ({ ...r, attended: newStatus }))
    }));
    setEvents(prev => prev.map(e => {
      if (e.id === rsvpModal.event.id) {
        const delta = newStatus ? toUpdate.length : -toUpdate.length;
        return { ...e, attended_count: (e.attended_count || 0) + delta };
      }
      return e;
    }));

    try {
      const res = await fetch(`/api/rsvp/events/${rsvpModal.event.id}/bulk-attendance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rsvp_ids: toUpdate.map((r) => r.id), attended: newStatus })
      });
      if (!res.ok) throw new Error('API Error');
      setMembersLoaded(false); // attendance decides who is active
    } catch (e) {
      console.error('Failed to update attendance:', e);
      const failedIds = new Set(toUpdate.map((r) => r.id));
      setRsvpModal(prev => ({
        ...prev,
        rsvps: prev.rsvps.map(r => failedIds.has(r.id) ? { ...r, attended: !newStatus } : r)
      }));
      setEvents(prev => prev.map(e => {
        if (e.id === rsvpModal.event.id) {
          const delta = newStatus ? -failedIds.size : failedIds.size;
          return { ...e, attended_count: (e.attended_count || 0) + delta };
        }
        return e;
      }));
    }
  };

  const handleTogglePayment = async (rsvpId, currentStatus) => {
    const newStatus = !currentStatus;
    setRsvpModal(prev => ({
      ...prev,
      rsvps: prev.rsvps.map(r => r.id === rsvpId ? { ...r, is_paid: newStatus } : r)
    }));
    try {
      const res = await fetch(`/api/rsvp/rsvps/${rsvpId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_paid: newStatus })
      });
      if (!res.ok) throw new Error("API Error");
    } catch (e) {
      console.error("Failed to update payment status:", e);
      setRsvpModal(prev => ({
        ...prev,
        rsvps: prev.rsvps.map(r => r.id === rsvpId ? { ...r, is_paid: currentStatus } : r)
      }));
    }
  };

  const handleCsvUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    try {
      setPaymentFeedback(null);
      const text = await file.text();
      const parsedRows = parseCsvRows(text)
        .map((row) => row.map((cell) => String(cell || '').trim()))
        .filter((row) => row.some((cell) => normalizeValue(cell)));

      if (parsedRows.length < 2) {
        setPaymentFeedback({ type: 'error', text: 'CSV looks empty or has no payment rows.' });
        return;
      }

      const headers = parsedRows[0];
      const normalizedHeaders = headers.map((header) => normalizeCompact(header));

      const paymentStatusIdx = getHeaderIndex(normalizedHeaders, ['paymentstatus', 'status']);
      const studentNameIdx = getHeaderIndex(normalizedHeaders, ['nameofthestudent', 'studentname', 'name']);
      const emailIdx = getHeaderIndex(normalizedHeaders, ['email', 'studentemail']);
      const phoneIdx = getHeaderIndex(normalizedHeaders, ['phone', 'mobilenumber']);
      const yearIdx = getHeaderIndex(normalizedHeaders, ['yearofthestudent', 'year']);
      const departmentIdx = getHeaderIndex(normalizedHeaders, ['departmentofstudent', 'department', 'dept']);

      if (paymentStatusIdx === -1) {
        setPaymentFeedback({ type: 'error', text: 'CSV is missing payment status column.' });
        return;
      }

      const payments = [];
      let capturedRows = 0;
      let failedRows = 0;

      for (let i = 1; i < parsedRows.length; i += 1) {
        const row = parsedRows[i];
        const status = normalizeValue(row[paymentStatusIdx]);
        if (!status) continue;

        const isCaptured = ['captured', 'success', 'succeeded', 'paid'].includes(status);
        if (!isCaptured) {
          failedRows += 1;
          continue;
        }

        capturedRows += 1;

        const paymentName = studentNameIdx === -1 ? '' : row[studentNameIdx];
        const paymentEmail = emailIdx === -1 ? '' : row[emailIdx];
        const paymentPhone = phoneIdx === -1 ? '' : row[phoneIdx];
        const paymentYear = yearIdx === -1 ? '' : row[yearIdx];
        const paymentDepartment = departmentIdx === -1 ? '' : row[departmentIdx];

        payments.push({
          name: paymentName,
          nameKey: normalizeNameKey(paymentName),
          nameParts: nameParts(paymentName),
          email: normalizeValue(paymentEmail),
          phone: normalizeCompact(paymentPhone),
          year: normalizeYearLabel(paymentYear),
          department: normalizeDepartment(paymentDepartment),
          tokens: buildTokenSet(row),
        });
      }

      if (!payments.length) {
        setPaymentFeedback({
          type: 'error',
          text: `No captured/success payments found in CSV. Failed/pending rows: ${failedRows}.`,
        });
        return;
      }

      const usedPaymentIndexes = new Set();
      const idsToUpdate = [];
      let detailMismatchCount = 0;
      
      setRsvpModal((prev) => {
        const newRsvps = prev.rsvps.map((rsvp) => {
          if (rsvp.is_paid) return rsvp;

          const userData = rsvp.user || {};
          const currentYear = calculateYear(userData.batch, userData.degree, userData.register_number);

          let bestPaymentIndex = -1;
          let bestMatch = null;

          payments.forEach((payment, paymentIndex) => {
            if (usedPaymentIndexes.has(paymentIndex)) return;

            const match = evaluatePaymentMatch(userData, payment, currentYear);
            if (!match.isMatch) return;

            if (!bestMatch || match.score > bestMatch.score) {
              bestMatch = match;
              bestPaymentIndex = paymentIndex;
            }
          });

          if (bestPaymentIndex !== -1 && bestMatch) {
            usedPaymentIndexes.add(bestPaymentIndex);
            idsToUpdate.push(rsvp.id);
            if (bestMatch.detailConflicts.length > 0) detailMismatchCount += 1;
            return { ...rsvp, is_paid: true };
          }

          return rsvp;
        });
        
        return { ...prev, rsvps: newRsvps };
      });
      
      if (idsToUpdate.length > 0) {
        const updateRes = await fetch(`/api/rsvp/events/${rsvpModal.event.id}/bulk-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rsvp_ids: idsToUpdate, is_paid: true })
        });

        if (!updateRes.ok) throw new Error('Bulk payment update failed');

        const summary = [`Marked ${idsToUpdate.length} students as paid from CSV.`];
        summary.push(`Captured/success rows checked: ${capturedRows}.`);
        if (failedRows > 0) summary.push(`Ignored failed/pending rows: ${failedRows}.`);
        if (detailMismatchCount > 0) {
          summary.push(`Review suggested: ${detailMismatchCount} matched records had year/department differences.`);
        }

        setPaymentFeedback({ type: 'success', text: summary.join(' ') });
      } else {
        setPaymentFeedback({
          type: 'error',
          text: `No new student matches found from ${capturedRows} captured/success rows. Try including email or clearer student details in payment records.`,
        });
      }
    } catch (err) {
      console.error(err);
      setPaymentFeedback({ type: 'error', text: 'Failed to process CSV file.' });
    }
    
    e.target.value = null; // reset
  };

  const exportAttendanceCSV = () => {
    const rsvps = rsvpModal.rsvps || [];
    const attended = rsvps.filter(r => r.attended);
    if (!attended.length) {
      setRsvpError('No attendees selected for export.');
      return;
    }

    const sortedAttended = sortAttendanceRows(attended);

    setRsvpError('');
    const headers = ['S.NO', 'ROLE', 'NAME', 'DEGREE', 'YEAR', 'DEPARTMENT', 'SECTION', 'REGISTER NO'];
    const rows = sortedAttended.map((r, index) => {
      const u = r.user || {};
      return [
        index + 1,
        getAttendanceRoleLabel(r.attendance_role),
        u.name || '-',
        u.degree || '-',
        calculateYear(u.batch, u.degree, u.register_number),
        u.department || '-',
        u.section || '-',
        u.register_number || '-'
      ];
    });

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const eventNameSafe = (rsvpModal.event?.title || 'event').replace(/\s+/g, '_');
    link.setAttribute('download', `${eventNameSafe}_attendance.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  useEffect(() => {
    if (!rsvpModal.open || rsvpModal.tab !== 'team') return;

    const query = workforceVolunteerQuery.trim();
    if (!query) {
      setWorkforceVolunteerResults([]);
      setWorkforceVolunteerError('');
      setWorkforceVolunteerLoading(false);
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(async () => {
      setWorkforceVolunteerLoading(true);
      setWorkforceVolunteerError('');
      try {
        const params = new URLSearchParams();
        params.set('q', query);
        params.set('limit', '50');

        const response = await fetch(`/api/users/students?${params.toString()}`, {
          signal: controller.signal,
        });

        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.detail || 'Failed to load volunteer candidates.');
        }

        const payload = await response.json();
        setWorkforceVolunteerResults(Array.isArray(payload.students) ? payload.students : []);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setWorkforceVolunteerResults([]);
        setWorkforceVolunteerError(err?.message || 'Failed to load volunteer candidates.');
      } finally {
        setWorkforceVolunteerLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [rsvpModal.open, rsvpModal.tab, workforceVolunteerQuery]);

  const assignedEventWorkerUserIds = useMemo(() => {
    return new Set((rsvpModal.workforce || []).map((worker) => worker.user_id));
  }, [rsvpModal.workforce]);

  const availableClubMembersForEvent = useMemo(() => {
    return members.filter((member) => !assignedEventWorkerUserIds.has(member.user_id));
  }, [members, assignedEventWorkerUserIds]);

  const volunteerCandidateResults = useMemo(() => {
    return workforceVolunteerResults.filter((student) => !assignedEventWorkerUserIds.has(student.id));
  }, [workforceVolunteerResults, assignedEventWorkerUserIds]);

  const memberDepartmentOptions = useMemo(() => {
    const values = new Set(STUDENT_DEPARTMENT_OPTIONS);
    studentResults.forEach((student) => {
      const department = String(student.department || '').trim();
      if (department) values.add(department);
    });
    return Array.from(values).sort((a, b) => a.localeCompare(b));
  }, [studentResults]);

  if ((!user && loading) || loadingData) return (
    <div className="flex min-h-dvh items-center justify-center bg-background-dark text-white">
      <div className="animate-pulse text-lg">Loading club dashboard...</div>
    </div>
  );

  // Stats
  const totalEvents = events.length;
  const upcomingEventsCount = events.filter((e) => e.start_time && new Date(e.start_time).getTime() >= Date.now()).length;
  const totalRSVPs = events.reduce((sum, e) => sum + (e.rsvp_count || 0), 0);
  const totalAttended = events.reduce((sum, e) => sum + (e.attended_count || 0), 0);
  const attendanceRate = totalRSVPs > 0 ? Math.round((totalAttended / totalRSVPs) * 100) : 0;

  const sideNavItems = [
    { label: 'Event Management', icon: 'dashboard', tab: 'dashboard' },
    { label: 'Followers', icon: 'groups', tab: 'followers' },
    { label: 'Club Members', icon: 'group_add', tab: 'members' },
    { label: 'Event Calendar', icon: 'event', tab: 'events' },
    { label: 'Create Event', icon: 'add_circle', tab: 'create-event' },
  ];
  const activeTabLabel = sideNavItems.find((item) => item.tab === activeTab)?.label || 'Club Dashboard';

  const clubIconUrl = getClubIconUrl(club);
  const clubInitial = getClubInitial(club);

  const sidebarNode = (
    <ClubDashboardSidebar
      mobileMenuOpen={mobileMenuOpen}
      sideNavItems={sideNavItems}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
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

        <header className="relative z-30 flex items-center gap-2 border-b border-border-subtle bg-surface-panel px-3 py-3 dark:border-border-strong dark:bg-surface-elevated lg:hidden">
          <IconButton ariaLabel="Open sidebar" onClick={() => setMobileMenuOpen(true)}>
            <span className="material-symbols-outlined text-[24px]" aria-hidden="true">menu</span>
          </IconButton>
          <h1 className="truncate text-base font-semibold">{activeTabLabel}</h1>
        </header>

        {user && user.has_google_calendar_access === false && (
          <div className="relative mx-4 mt-4 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-amber-900 shadow-soft-sm dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200 lg:mx-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm">
                Grant Google Calendar access only when needed for calendar-integrated admin actions.
              </p>
              <Button
                type="button"
                size="sm"
                className="bg-amber-600 text-xs text-white hover:bg-amber-700"
                onClick={() => {
                  window.location.href = calendarConsentUrl;
                }}
              >
                Connect Google Calendar
              </Button>
            </div>
          </div>
        )}

        {imageUploadError ? (
          <div className="relative mx-4 mt-4 lg:mx-8">
            <Toast tone="error" title="Event saved, but an image was not updated. Edit the event to try again." description={imageUploadError} className="pr-14" />
            <IconButton ariaLabel="Dismiss message" size="sm" className="absolute right-2 top-2" onClick={() => setImageUploadError('')}>
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
            </IconButton>
          </div>
        ) : null}

        {/* Content Area */}
        {activeTab === 'events' ? (
          <Suspense fallback={<DashboardTabFallback className="p-0" />}>
            <div className="flex-1 overflow-hidden p-0">
              <ClubsCalendarTab
                club={club}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onOpenEditModal={setEditEvent}
                onOpenCreateModal={(date) => {
                  setNewEvent({ ...EMPTY_EVENT_FORM, start_time: date, end_time: new Date(date.getTime() + 60 * 60 * 1000) });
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
              setActiveTab={setActiveTab}
              totalEvents={totalEvents}
              upcomingEventsCount={upcomingEventsCount}
              totalRSVPs={totalRSVPs}
              attendanceRate={attendanceRate}
              tableError={tableError}
              events={events}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              eventMatchesSearch={eventMatchesSearch}
              openRsvpModal={openRsvpModal}
              openOdSheet={openOdSheet}
              openQrModal={openQrModal}
              openFeedbackModal={openFeedbackModal}
              openEditModal={setEditEvent}
              setDeleteTarget={setDeleteTarget}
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

      {qrModal.open && (
        <div className="fixed inset-y-0 left-0 right-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 safe-area-y lg:left-64" onClick={closeQrModal}>
          <div className="bg-white dark:bg-[#1a2632] rounded-2xl shadow-2xl w-full max-w-lg border border-border-subtle dark:border-border-strong flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-border-subtle dark:border-border-strong">
              <div>
                <h2 className="text-lg font-bold">Attendance QR</h2>
                <p className="mt-1 text-xs text-text-secondary dark:text-text-dark-secondary">{qrModal.event?.title || 'Event'}</p>
              </div>
              <IconButton ariaLabel="Close attendance QR dialog" onClick={closeQrModal} size="sm">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </IconButton>
            </div>

            <div className="p-5 flex flex-col gap-4">
              <div className="rounded-xl border border-border-subtle dark:border-border-strong bg-surface-muted dark:bg-[#111a22] p-3 text-sm flex items-center justify-between">
                <span className="text-text-secondary dark:text-text-dark-secondary">Status</span>
                <StatusBadge tone={qrModal.event?.attendance_qr_open ? 'success' : 'neutral'}>
                  {qrModal.event?.attendance_qr_open ? 'OPEN' : 'CLOSED'}
                </StatusBadge>
              </div>

              {qrModal.error ? <Toast tone="error" title="QR action failed" description={qrModal.error} /> : null}
              {qrModal.notice ? <Toast tone="success" title="QR updated" description={qrModal.notice} /> : null}

              <div className="rounded-xl border border-border-subtle dark:border-border-strong p-4 flex items-center justify-center min-h-72 bg-white dark:bg-[#1a2632]">
                {qrModal.loading ? (
                  <Skeleton className="size-20 rounded-full" />
                ) : qrModal.checkinUrl ? (
                  <Suspense fallback={<Skeleton className="size-60 rounded-3xl" />}>
                    <AttendanceQrCode value={qrModal.checkinUrl} size={240} bgColor="#ffffff" fgColor="#111418" includeMargin />
                  </Suspense>
                ) : (
                  <EmptyState
                    icon="qr_code_2"
                    title="QR pending"
                    description="Open attendance QR to generate and share check-in access."
                  />
                )}
              </div>

              {qrModal.checkinUrl && (
                <div className="rounded-xl border border-border-subtle dark:border-border-strong bg-surface-muted dark:bg-[#111a22] p-3">
                  <p className="mb-2 text-xs text-text-secondary dark:text-text-dark-secondary">Attendance link</p>
                  <p className="text-xs font-mono break-all text-slate-700 dark:text-slate-200">{qrModal.checkinUrl}</p>
                </div>
              )}

              <div className="flex flex-wrap gap-3 justify-end">
                <Button
                  onClick={() => toggleQrAttendance(true)}
                  disabled={qrModal.loading}
                  variant="secondary"
                  className="bg-green-600/15 text-green-700 hover:bg-green-600/25 dark:text-green-400"
                >
                  <span className="material-symbols-outlined text-[18px]">play_arrow</span>
                  Open QR
                </Button>
                <Button
                  onClick={() => toggleQrAttendance(false)}
                  disabled={qrModal.loading}
                  variant="secondary"
                  className="bg-red-600/15 text-red-600 hover:bg-red-600/25 dark:text-red-400"
                >
                  <span className="material-symbols-outlined text-[18px]">stop</span>
                  Close QR
                </Button>
                <Button
                  onClick={copyQrLink}
                  disabled={qrModal.loading || !qrModal.checkinUrl}
                  variant="secondary"
                  className="text-primary"
                >
                  <span className="material-symbols-outlined text-[18px]">content_copy</span>
                  Copy Link
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {feedbackModal.open && (
        <div className="fixed inset-y-0 left-0 right-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 safe-area-y lg:left-64" onClick={closeFeedbackModal}>
          <div className="bg-white dark:bg-[#1a2632] rounded-2xl shadow-2xl w-full max-w-3xl max-h-[80vh] border border-border-subtle dark:border-border-strong flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-border-subtle dark:border-border-strong shrink-0">
              <div>
                <h2 className="text-lg font-bold">Attendee Feedback</h2>
                <p className="mt-1 text-xs text-text-secondary dark:text-text-dark-secondary">{feedbackModal.event?.title || 'Event'}</p>
              </div>
              <IconButton ariaLabel="Close feedback dialog" onClick={closeFeedbackModal} size="sm">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </IconButton>
            </div>

            <div className="p-5 flex flex-col gap-3 overflow-y-auto flex-1 min-h-0">
              {feedbackModal.error ? <Toast tone="error" title="Failed to load feedback" description={feedbackModal.error} /> : null}

              {feedbackModal.loading ? (
                <Skeleton className="h-32 w-full rounded-xl" />
              ) : feedbackModal.responses.length === 0 ? (
                <EmptyState
                  icon="forum"
                  title="No feedback yet"
                  description="Responses will appear here as attendees check in."
                />
              ) : (
                <div className="feedback-table-scroll rounded-xl border border-border-subtle dark:border-border-strong">
                  <table className="w-full min-w-130 text-sm text-left">
                    <thead className="bg-surface-muted dark:bg-[#111a22] border-b border-border-subtle dark:border-border-strong text-xs uppercase text-text-secondary dark:text-text-dark-secondary font-bold">
                      <tr>
                        <th className="px-4 py-3">NAME</th>
                        <th className="px-4 py-3">YEAR</th>
                        <th className="px-4 py-3">FEEDBACK</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle dark:divide-border-strong">
                      {feedbackModal.responses.map((entry) => (
                        <tr key={entry.rsvp_id} className="transition-colors hover:bg-surface-muted dark:hover:bg-border-strong/30">
                          <td className="px-4 py-3 font-bold text-slate-800 dark:text-white whitespace-nowrap">{entry.name || entry.email}</td>
                          <td className="px-4 py-3 whitespace-nowrap">{calculateYear(entry.batch, entry.degree, entry.register_number)}</td>
                          <td className="px-4 py-3">{entry.feedback_text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* RSVP / Attendance Modal */}
      {rsvpModal.open && (
        <div className="fixed inset-y-0 left-0 right-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 safe-area-y lg:left-64" onClick={closeRsvpModal}>
          <div className="bg-white dark:bg-[#1a2632] rounded-2xl shadow-2xl w-full max-w-6xl border border-border-subtle dark:border-border-strong flex flex-col modal-panel" onClick={e => e.stopPropagation()}>
            <div className="flex flex-col gap-4 border-b border-border-subtle p-6 dark:border-border-strong lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <h2 className="text-xl font-bold wrap-break-word">{rsvpModal.event?.title || 'Event'}</h2>
                <p className="mt-1 text-xs text-text-secondary dark:text-text-dark-secondary">
                  {rsvpModal.tab === 'team'
                    ? `${rsvpModal.workforce.length} Assigned Workers`
                    : `${rsvpModal.rsvps.length} Attendance Records`}
                  {rsvpModal.tab === 'attendance' && (
                    <span> &middot; {rsvpModal.rsvps.filter((rsvp) => getAttendanceRoleLabel(rsvp.attendance_role) === 'Participant').length} Student Attendees</span>
                  )}
                </p>
              </div>

              <div className="flex w-full flex-wrap items-center gap-3 md:flex-nowrap lg:w-auto lg:justify-end">
                <div className="flex w-full rounded-xl bg-surface-muted p-1 dark:bg-border-strong md:w-auto">
                  {rsvpModal.availableTabs.includes('team') && (
                    <Button
                      onClick={() => setRsvpModal((previous) => ({ ...previous, tab: 'team' }))}
                      variant={rsvpModal.tab === 'team' ? 'primary' : 'ghost'}
                      size="sm"
                      className="min-w-0 flex-1 px-3 enabled:hover:translate-y-0 md:min-w-26 md:flex-none md:whitespace-nowrap"
                    >
                      Event Team
                    </Button>
                  )}
                  {rsvpModal.availableTabs.includes('attendance') && (
                    <Button
                      onClick={() => setRsvpModal((previous) => ({ ...previous, tab: 'attendance' }))}
                      variant={rsvpModal.tab === 'attendance' ? 'primary' : 'ghost'}
                      size="sm"
                      className="min-w-0 flex-1 px-3 enabled:hover:translate-y-0 md:min-w-26 md:flex-none md:whitespace-nowrap"
                    >
                      Attendance
                    </Button>
                  )}
                  {rsvpModal.availableTabs.includes('payment') && (
                    <Button
                      onClick={() => setRsvpModal((previous) => ({ ...previous, tab: 'payment' }))}
                      variant={rsvpModal.tab === 'payment' ? 'primary' : 'ghost'}
                      size="sm"
                      className="min-w-0 flex-1 px-3 enabled:hover:translate-y-0 md:min-w-26 md:flex-none md:whitespace-nowrap"
                    >
                      Payments
                    </Button>
                  )}
                </div>

                {rsvpModal.tab !== 'team' && (
                  <Button
                    onClick={exportAttendanceCSV}
                    disabled={rsvpModal.loading || rsvpModal.rsvps.length === 0}
                    variant="secondary"
                    className="shrink-0 whitespace-nowrap text-green-600 hover:bg-green-600/20 dark:text-green-400 enabled:hover:translate-y-0"
                  >
                    <span className="material-symbols-outlined text-[18px]">download</span>
                    Export CSV
                  </Button>
                )}
                <IconButton ariaLabel="Close attendees dialog" onClick={closeRsvpModal} size="sm" className="shrink-0">
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </IconButton>
              </div>
            </div>
            
            <div className="p-6 overflow-y-auto flex-1">
              {rsvpModal.tab === 'team' ? (
                rsvpModal.workforceLoading ? (
                  <div className="flex justify-center py-12"><Skeleton className="size-20 rounded-full" /></div>
                ) : (
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <div className="rounded-xl border border-border-subtle dark:border-border-strong p-4 space-y-3">
                        <p className="text-sm font-semibold">Assign Club Member</p>
                        <Dropdown
                          id="event-team-member-select"
                          ariaLabel="Select club member"
                          value={workforceMemberUserId}
                          onChange={setWorkforceMemberUserId}
                          placeholder="Select member"
                          options={[
                            { value: '', label: 'Select member' },
                            ...availableClubMembersForEvent.map((member) => ({
                              value: String(member.user_id),
                              label: `${member.name || member.email || 'Student'}${member.register_number ? ` (${member.register_number})` : ''}`,
                            })),
                          ]}
                        />
                        <Button
                          type="button"
                          onClick={() => handleAddEventWorker(workforceMemberUserId, 'CLUB_MEMBER')}
                          disabled={!workforceMemberUserId}
                          className="w-full"
                        >
                          <span className="material-symbols-outlined text-[18px]">group_add</span>
                          Add Club Member
                        </Button>
                      </div>

                      <div className="rounded-xl border border-border-subtle dark:border-border-strong p-4 space-y-3">
                        <p className="text-sm font-semibold">Assign Volunteer</p>
                        <SearchBar
                          value={workforceVolunteerQuery}
                          onChange={setWorkforceVolunteerQuery}
                          placeholder="Search student by name, email, register number"
                          className="h-10 rounded-xl"
                          inputClassName="px-2"
                          iconClassName="bg-transparent p-0 text-[18px]"
                        />
                        {workforceVolunteerLoading ? (
                          <p className="text-xs text-text-secondary dark:text-text-dark-secondary">Searching students...</p>
                        ) : workforceVolunteerQuery.trim() ? (
                          volunteerCandidateResults.length > 0 ? (
                            <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                              {volunteerCandidateResults.slice(0, 8).map((student) => (
                                <div key={student.id} className="flex items-center justify-between rounded-lg bg-surface-muted dark:bg-border-strong px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">{student.name || student.email}</p>
                                    <p className="truncate text-xs text-text-secondary dark:text-text-dark-secondary">{student.register_number || student.email}</p>
                                  </div>
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => handleAddEventWorker(student.id, 'VOLUNTEER')}
                                  >
                                    Add
                                  </Button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-text-secondary dark:text-text-dark-secondary">No available students found for this search.</p>
                          )
                        ) : (
                          <p className="text-xs text-text-secondary dark:text-text-dark-secondary">Type to search volunteer candidates.</p>
                        )}
                        {workforceVolunteerError ? <p className="text-xs text-red-500">{workforceVolunteerError}</p> : null}
                      </div>
                    </div>

                    {workforceActionError ? <Toast tone="error" title="Team update failed" description={workforceActionError} /> : null}
                    {workforceActionSuccess ? <Toast tone="success" title="Team updated" description={workforceActionSuccess} /> : null}

                    {rsvpModal.workforce.length === 0 ? (
                      <EmptyState
                        icon="group_off"
                        title="No students assigned"
                        description="Add club members and volunteers who will work for this event."
                      />
                    ) : (
                      <div className="border border-border-subtle dark:border-border-strong rounded-xl overflow-hidden table-scroll">
                        <table className="w-full min-w-205 text-sm text-left">
                          <thead className="bg-surface-muted dark:bg-[#111a22] border-b border-border-subtle dark:border-border-strong text-xs uppercase text-text-secondary dark:text-text-dark-secondary font-bold">
                            <tr>
                              <th className="px-4 py-3">S.NO</th>
                              <th className="px-4 py-3">NAME</th>
                              <th className="px-4 py-3">ROLE</th>
                              <th className="px-4 py-3">YEAR</th>
                              <th className="px-4 py-3">DEPARTMENT</th>
                              <th className="px-4 py-3">SECTION</th>
                              <th className="px-4 py-3">REGISTER NO</th>
                              <th className="px-4 py-3 text-center">ACTIONS</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border-subtle dark:divide-border-strong">
                            {rsvpModal.workforce.map((worker, index) => (
                              <tr key={worker.id} className="transition-colors hover:bg-surface-muted dark:hover:bg-border-strong/30">
                                <td className="px-4 py-3 font-medium">{index + 1}</td>
                                <td className="px-4 py-3 font-bold text-slate-800 dark:text-white">{worker.name || worker.email || '-'}</td>
                                <td className="px-4 py-3">
                                  <StatusBadge tone={worker.role === 'CLUB_MEMBER' ? 'info' : 'neutral'}>
                                    {getAttendanceRoleLabel(worker.role)}
                                  </StatusBadge>
                                </td>
                                <td className="px-4 py-3">{calculateYear(worker.batch, worker.degree, worker.register_number)}</td>
                                <td className="px-4 py-3">{worker.department || '-'}</td>
                                <td className="px-4 py-3">{worker.section || '-'}</td>
                                <td className="px-4 py-3 font-mono text-xs">{worker.register_number || '-'}</td>
                                <td className="px-4 py-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveEventWorker(worker)}
                                    className="rounded-lg border border-red-500/25 px-2.5 py-1 text-xs font-semibold text-red-500 transition-colors hover:bg-red-500/10"
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )
              ) : rsvpModal.loading ? (
                <div className="flex justify-center py-12"><Skeleton className="size-20 rounded-full" /></div>
              ) : rsvpModal.rsvps.length === 0 ? (
                <EmptyState
                  icon="group_off"
                  title="No attendance records yet"
                  description="Participants, club members, and volunteers will appear here for attendance and payment tracking."
                />
              ) : (
                <div className="flex flex-col gap-4">
                  {rsvpModal.tab === 'payment' && rsvpModal.event?.is_paid && (
                    <div className="flex items-center justify-between gap-3 pb-2">
                      <div className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-sm text-text-secondary dark:text-text-dark-secondary">
                        Upload payment CSV to auto-match captured or success rows by name, email, register no, year, and department.
                      </div>
                      <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl bg-surface-muted px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-surface-muted/80 focus-within:outline-none focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2">
                        <span className="material-symbols-outlined text-[18px]">upload_file</span>
                        Upload CSV
                        <input type="file" accept=".csv" className="hidden" onChange={handleCsvUpload} />
                      </label>
                    </div>
                  )}
                  {paymentFeedback && (
                    <Toast
                      tone={paymentFeedback.type === 'success' ? 'success' : 'error'}
                      title={paymentFeedback.type === 'success' ? 'Payment match complete' : 'Payment match failed'}
                      description={paymentFeedback.text}
                    />
                  )}
                  {rsvpError ? <Toast tone="error" title="Export failed" description={rsvpError} /> : null}

                  <div className="border border-border-subtle dark:border-border-strong rounded-xl overflow-hidden table-scroll">
                    <table className="w-full min-w-205 text-xs text-left">
                      <thead className="bg-surface-muted dark:bg-[#111a22] border-b border-border-subtle dark:border-border-strong text-[11px] uppercase text-text-secondary dark:text-text-dark-secondary font-bold">
                        <tr>
                          <th className="px-2.5 py-2">S.NO</th>
                          <th className="px-2.5 py-2">NAME</th>
                          <th className="px-2.5 py-2">ROLE</th>
                          <th className="px-2.5 py-2">YEAR</th>
                          <th className="px-2.5 py-2">DEPARTMENT</th>
                          <th className="px-2.5 py-2">SECTION</th>
                          <th className="px-2.5 py-2">REGISTER NO</th>
                          {rsvpModal.tab !== 'payment' && (
                            <th className="px-2.5 py-2">ATTENDANCE MARKED AT</th>
                          )}
                          <th className="px-2.5 py-2 text-center border-l border-border-subtle dark:border-border-strong">
                              {rsvpModal.tab === 'payment' ? 'PAID' : (
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={rsvpModal.rsvps.length > 0 && rsvpModal.rsvps.every((rsvp) => rsvp.attended)}
                                    onChange={handleToggleAllAttendance}
                                    className="size-4 rounded border border-border-subtle bg-surface-muted text-primary focus:ring-primary cursor-pointer"
                                  />
                                  ATTENDED
                                </label>
                              )}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle dark:divide-border-strong">
                        {rsvpModal.rsvps.map((rsvp, index) => {
                          const u = rsvp.user || {};
                          return (
                            <tr key={rsvp.id} className="transition-colors hover:bg-surface-muted dark:hover:bg-border-strong/30">
                              <td className="px-2.5 py-1.5 font-medium">{index + 1}</td>
                              <td className="px-2.5 py-1.5 font-bold text-slate-800 dark:text-white">{u.name || '-'}</td>
                              <td className="px-2.5 py-1.5">
                                <StatusBadge tone={rsvp.attendance_role === 'CLUB_MEMBER' ? 'info' : 'neutral'}>
                                  {getAttendanceRoleLabel(rsvp.attendance_role)}
                                </StatusBadge>
                              </td>
                              <td className="px-2.5 py-1.5">{calculateYear(u.batch, u.degree, u.register_number)}</td>
                              <td className="px-2.5 py-1.5">{u.department || '-'}</td>
                              <td className="px-2.5 py-1.5">{u.section || '-'}</td>
                              <td className="px-2.5 py-1.5 font-mono text-[11px]">{u.register_number || '-'}</td>
                              {rsvpModal.tab !== 'payment' && (
                                <td className="px-2.5 py-1.5 text-[11px] whitespace-nowrap">
                                  {formatAttendanceMarkedAt(rsvp.attended_marked_at)}
                                </td>
                              )}
                              <td className="px-2.5 py-1.5 text-center border-l border-border-subtle dark:border-border-strong">
                                {rsvpModal.tab === 'payment' ? (
                                    <input
                                      type="checkbox"
                                      checked={rsvp.is_paid || false}
                                      onChange={() => handleTogglePayment(rsvp.id, rsvp.is_paid)}
                                      className="size-4 rounded border border-border-subtle bg-surface-muted text-primary focus:ring-primary cursor-pointer"
                                    />
                                ) : (
                                    <input
                                      type="checkbox"
                                      checked={rsvp.attended || false}
                                      onChange={() => handleToggleAttendance(rsvp.id, rsvp.attended)}
                                      className="size-4 rounded border border-border-subtle bg-surface-muted text-primary focus:ring-primary cursor-pointer"
                                    />
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
