import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatEventWhen, getAttendanceRoleLabel, sortAttendanceRows } from '../../lib/clubEvents';
import { Button } from '../ui/button';
import { IconButton } from '../ui/icon-button';
import { StatusBadge } from '../ui/status-badge';
import { Toast } from '../ui/toast';
import { cn } from '../../lib/utils';
import FeedbackSection from './FeedbackSection';
import QrModal from './QrModal';
import RosterSection from './RosterSection';
import TeamSection from './TeamSection';

const SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'team', label: 'Team' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'payments', label: 'Payments', paidOnly: true },
  { id: 'feedback', label: 'Feedback' },
];

const Overview = ({ event, rsvps, onEdit, onCopyLink }) => {
  const stats = [
    ['Registered', rsvps ? rsvps.length : event.rsvp_count || 0],
    ['Present', rsvps ? rsvps.filter((rsvp) => rsvp.attended).length : event.attended_count || 0],
    ...(rsvps ? [['Participants', rsvps.filter((rsvp) => getAttendanceRoleLabel(rsvp.attendance_role) === 'Participant').length]] : []),
  ];
  const details = [
    ['When', formatEventWhen(event)],
    ['Venue', event.location || 'No venue'],
    ['Category', event.tag === 'NON_TECH' ? 'Non-Tech' : event.tag === 'TECH' ? 'Tech' : 'General'],
    ...(event.is_paid ? [['Fee', event.registration_fees || 'Paid']] : []),
    ...(event.description ? [['About', event.description]] : []),
  ];

  return (
    <section className="bento-card flex flex-col gap-6">
      <dl className="grid grid-cols-3 gap-4">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-text-secondary">{label}</dt>
            <dd className="type-metric">{value}</dd>
          </div>
        ))}
      </dl>

      <dl className="flex flex-col gap-2 text-sm">
        {details.map(([label, value]) => (
          <div key={label} className="flex gap-4">
            <dt className="w-20 shrink-0 text-text-secondary">{label}</dt>
            <dd className="min-w-0 wrap-break-word">{value}</dd>
          </div>
        ))}
        <div className="flex gap-4">
          <dt className="w-20 shrink-0 text-text-secondary">QR</dt>
          <dd>
            <StatusBadge tone={event.attendance_qr_open ? 'success' : 'neutral'}>
              {event.attendance_qr_open ? 'Attendance open' : 'Attendance closed'}
            </StatusBadge>
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => onEdit(event)}>
          <span className="material-symbols-outlined icon-sm" aria-hidden="true">edit</span>
          Edit event
        </Button>
        <Button variant="secondary" onClick={() => onCopyLink(event)}>
          <span className="material-symbols-outlined icon-sm" aria-hidden="true">content_copy</span>
          Copy link
        </Button>
      </div>
    </section>
  );
};

// Everything one event needs on the day. Give it a `key` per event: its state belongs to that event only.
const EventWorkspace = ({
  event,
  view,
  qrOpen,
  members,
  fetchMembers,
  onViewChange,
  onQrChange,
  onBack,
  onEdit,
  onCopyLink,
  onCounts,
  onShiftAttended,
  onQrStatus,
  onAttendanceSaved,
}) => {
  const [rsvps, setRsvps] = useState(null); // null until loaded
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState(null); // { title, description, rsvpId }
  const saves = useRef({ busy: 0, done: 0 });
  const headingRef = useRef(null);
  const eventId = event.id;

  const sections = SECTIONS.filter((section) => !section.paidOnly || event.is_paid);
  const activeView = sections.some((section) => section.id === view) ? view : 'overview';

  // Resolves to false if the registrations could not be loaded.
  const loadRsvps = useCallback(async () => {
    const { done } = saves.current;
    try {
      const res = await fetch(`/api/rsvp/events/${eventId}/rsvps`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error('API Error');
      const list = sortAttendanceRows((await res.json()).rsvps || []);
      // A save that overlapped this request may be missing from it, so keep what is on screen.
      if (!saves.current.busy && saves.current.done === done) {
        setRsvps(list);
        onCounts(eventId, list);
      }
      setLoadFailed(false);
      return true;
    } catch {
      setLoadFailed(true);
      return false;
    }
  }, [eventId, onCounts]);

  useEffect(() => {
    headingRef.current.focus();
  }, []);

  useEffect(() => {
    void loadRsvps();
  }, [loadRsvps]);

  const save = async (url, method, body) => {
    saves.current.busy += 1;
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error('API Error');
    } finally {
      saves.current.busy -= 1;
      saves.current.done += 1;
    }
  };

  const patchRows = (ids, patch) => {
    const changed = new Set(ids);
    setRsvps((previous) => previous.map((rsvp) => (changed.has(rsvp.id) ? { ...rsvp, ...patch } : rsvp)));
  };

  const studentName = (rsvpId) => rsvps.find((rsvp) => rsvp.id === rsvpId)?.user?.name || 'this student';

  // Trying the same row again clears its message; other rows' messages stay.
  const clearRowError = (rsvpId) => setError((previous) => (previous?.rsvpId === rsvpId ? null : previous));

  const toggleAttendance = async (rsvpId, currentStatus) => {
    const newStatus = !currentStatus;
    const name = studentName(rsvpId);
    clearRowError(rsvpId);
    // Optimistic UI update
    patchRows([rsvpId], { attended: newStatus });
    onShiftAttended(eventId, newStatus ? 1 : -1);
    try {
      await save(`/api/rsvp/rsvps/${rsvpId}`, 'PATCH', { attended: newStatus });
      onAttendanceSaved(); // attendance decides who is active
    } catch (e) {
      console.error('Failed to update attendance:', e);
      patchRows([rsvpId], { attended: Boolean(currentStatus) });
      onShiftAttended(eventId, newStatus ? -1 : 1);
      setError({ rsvpId, title: 'Attendance not saved', description: `Attendance for ${name} was not saved. Try again.` });
    }
  };

  const toggleAllAttendance = async () => {
    const newStatus = !rsvps.every((rsvp) => rsvp.attended);
    const ids = rsvps.filter((rsvp) => Boolean(rsvp.attended) !== newStatus).map((rsvp) => rsvp.id);
    if (ids.length === 0) return;
    if (!window.confirm(`Mark all ${rsvps.length} students as ${newStatus ? 'present' : 'not present'}?`)) return;
    setError(null);

    patchRows(ids, { attended: newStatus });
    onShiftAttended(eventId, newStatus ? ids.length : -ids.length);
    try {
      await save(`/api/rsvp/events/${eventId}/bulk-attendance`, 'POST', { rsvp_ids: ids, attended: newStatus });
      onAttendanceSaved();
    } catch (e) {
      console.error('Failed to update attendance:', e);
      patchRows(ids, { attended: !newStatus });
      onShiftAttended(eventId, newStatus ? -ids.length : ids.length);
      setError({ title: 'Attendance not saved', description: `Attendance for ${ids.length} student${ids.length === 1 ? '' : 's'} was not saved. Try again.` });
    }
  };

  const togglePayment = async (rsvpId, currentStatus) => {
    const newStatus = !currentStatus;
    const name = studentName(rsvpId);
    clearRowError(rsvpId);
    patchRows([rsvpId], { is_paid: newStatus });
    try {
      await save(`/api/rsvp/rsvps/${rsvpId}`, 'PATCH', { is_paid: newStatus });
    } catch (e) {
      console.error('Failed to update payment status:', e);
      patchRows([rsvpId], { is_paid: Boolean(currentStatus) });
      setError({ rsvpId, title: 'Payment status not saved', description: `Payment status for ${name} was not saved. Try again.` });
    }
  };

  // Throws if the server did not save it.
  const markPaid = async (ids) => {
    await save(`/api/rsvp/events/${eventId}/bulk-payment`, 'POST', { rsvp_ids: ids, is_paid: true });
    patchRows(ids, { is_paid: true });
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 px-2">
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">arrow_back</span>
            Back
          </Button>
          <Button onClick={() => onQrChange(true)}>
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">qr_code_2</span>
            Show QR
          </Button>
        </div>

        <div>
          <h1 ref={headingRef} tabIndex={-1} className="font-display text-2xl font-bold wrap-break-word focus:outline-none sm:text-3xl">{event.title}</h1>
          <p className="text-sm text-text-secondary">{formatEventWhen(event)} · {event.location || 'No venue'}</p>
        </div>

        <nav aria-label="Event sections" className="flex rounded-2xl bg-surface-muted p-1">
          {sections.map((section) => (
            <button
              key={section.id}
              type="button"
              aria-current={activeView === section.id ? 'page' : undefined}
              onClick={() => onViewChange(section.id)}
              className={cn(
                'h-10 flex-auto rounded-xl px-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:text-sm',
                activeView === section.id ? 'bg-primary text-white' : 'text-text-secondary hover:text-text-primary',
              )}
            >
              {section.label}
            </button>
          ))}
        </nav>

        {activeView === 'overview' && <Overview event={event} rsvps={rsvps} onEdit={onEdit} onCopyLink={onCopyLink} />}
        {activeView === 'team' && <TeamSection event={event} members={members} fetchMembers={fetchMembers} />}
        {(activeView === 'attendance' || activeView === 'payments') && (
          <RosterSection
            event={event}
            payments={activeView === 'payments'}
            rsvps={rsvps}
            loadFailed={loadFailed}
            onRetry={() => { setLoadFailed(false); void loadRsvps(); }}
            onToggleAttendance={toggleAttendance}
            onToggleAll={toggleAllAttendance}
            onTogglePayment={togglePayment}
            onMarkPaid={markPaid}
            onError={setError}
          />
        )}
        {activeView === 'feedback' && <FeedbackSection event={event} />}
      </div>

      {/* Fixed, so it is seen from any row. */}
      {error ? (
        <div className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-lg rounded-xl bg-surface-panel lg:left-[calc(var(--sidebar)_+_1rem)]">
          <Toast role="alert" tone="error" title={error.title} description={error.description} className="pr-16" />
          <IconButton ariaLabel="Dismiss message" size="sm" className="absolute right-2 top-2" onClick={() => setError(null)}>
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">close</span>
          </IconButton>
        </div>
      ) : null}

      {qrOpen && (
        <QrModal
          event={event}
          rsvps={rsvps}
          refresh={loadRsvps}
          onStatus={onQrStatus}
          onClose={() => onQrChange(false)}
        />
      )}
    </div>
  );
};

export default EventWorkspace;
