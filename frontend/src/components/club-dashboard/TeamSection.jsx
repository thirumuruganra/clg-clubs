import React, { useCallback, useEffect, useState } from 'react';
import { calculateYear } from '../../lib/academicYear';
import { getAttendanceRoleLabel, sortWorkforce } from '../../lib/clubEvents';
import { Button } from '../ui/button';
import { Dropdown } from '../ui/dropdown';
import { EmptyState } from '../ui/empty-state';
import { SearchBar } from '../ui/search-bar';
import { Skeleton } from '../ui/skeleton';
import { StatusBadge } from '../ui/status-badge';
import { Toast } from '../ui/toast';

const TeamSection = ({ event, members, fetchMembers }) => {
  const [workforce, setWorkforce] = useState(null); // null until loaded
  const [loadFailed, setLoadFailed] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [memberUserId, setMemberUserId] = useState('');
  const [volunteerQuery, setVolunteerQuery] = useState('');
  const [volunteerResults, setVolunteerResults] = useState([]);
  const [volunteerLoading, setVolunteerLoading] = useState(false);
  const [volunteerError, setVolunteerError] = useState('');

  useEffect(() => {
    void fetchMembers(event.club_id);
  }, [fetchMembers, event.club_id]);

  const loadWorkforce = useCallback(async () => {
    try {
      const res = await fetch(`/api/events/${event.id}/workforce`);
      if (!res.ok) throw new Error('API Error');
      setWorkforce(sortWorkforce((await res.json()).workers || []));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [event.id]);

  useEffect(() => {
    void loadWorkforce();
  }, [loadWorkforce]);

  const changeVolunteerQuery = (value) => {
    setVolunteerQuery(value);
    setVolunteerError('');
    if (!value.trim()) {
      setVolunteerResults([]);
      setVolunteerLoading(false);
    }
  };

  useEffect(() => {
    const query = volunteerQuery.trim();
    if (!query) return undefined;

    const controller = new AbortController();
    const timeoutId = setTimeout(async () => {
      setVolunteerLoading(true);
      setVolunteerError('');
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
        setVolunteerResults(Array.isArray(payload.students) ? payload.students : []);
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setVolunteerResults([]);
        setVolunteerError(err?.message || 'Failed to load volunteer candidates.');
      } finally {
        if (!controller.signal.aborted) setVolunteerLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [volunteerQuery]);

  const handleAddEventWorker = async (userId, role) => {
    if (!userId) return;

    setActionError('');
    setActionSuccess('');

    try {
      const response = await fetch(`/api/events/${event.id}/workforce`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, role }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || 'Failed to assign worker.');
      }

      const assignedWorker = await response.json();
      setWorkforce((previous) => sortWorkforce([...(previous || []), assignedWorker]));
      setActionSuccess(role === 'CLUB_MEMBER' ? 'Club member assigned to event.' : 'Volunteer assigned to event.');

      if (role === 'CLUB_MEMBER') {
        setMemberUserId('');
      }
    } catch (err) {
      setActionError(err?.message || 'Failed to assign worker.');
    }
  };

  const handleRemoveEventWorker = async (worker) => {
    const workerName = worker?.name || worker?.email || 'this user';
    const confirmed = window.confirm(`Remove ${workerName} from this event?`);
    if (!confirmed) return;

    setActionError('');
    setActionSuccess('');

    try {
      const response = await fetch(`/api/events/${event.id}/workforce/${worker.id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail || 'Failed to remove worker.');
      }

      setWorkforce((previous) => previous.filter((entry) => entry.id !== worker.id));
      setActionSuccess('Worker removed from event.');
    } catch (err) {
      setActionError(err?.message || 'Failed to remove worker.');
    }
  };

  const assigned = new Set((workforce || []).map((worker) => worker.user_id));
  const availableMembers = members.filter((member) => !assigned.has(member.user_id));
  const candidates = volunteerResults.filter((student) => !assigned.has(student.id));

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-2 rounded-2xl border border-border-subtle bg-surface-panel p-4">
          <h2 className="text-sm font-semibold">Assign club member</h2>
          <Dropdown
            id="event-team-member-select"
            ariaLabel="Select club member"
            value={memberUserId}
            onChange={setMemberUserId}
            placeholder="Select member"
            options={[
              { value: '', label: 'Select member' },
              ...availableMembers.map((member) => ({
                value: String(member.user_id),
                label: `${member.name || member.email || 'Student'}${member.register_number ? ` (${member.register_number})` : ''}`,
              })),
            ]}
          />
          <Button onClick={() => handleAddEventWorker(memberUserId, 'CLUB_MEMBER')} disabled={!memberUserId} className="w-full">
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">group_add</span>
            Add club member
          </Button>
        </div>

        <div className="space-y-2 rounded-2xl border border-border-subtle bg-surface-panel p-4">
          <h2 className="text-sm font-semibold">Assign volunteer</h2>
          <SearchBar
            value={volunteerQuery}
            onChange={changeVolunteerQuery}
            placeholder="Search student by name, email, register number"
            className="rounded-xl"
            inputClassName="px-2"
            iconClassName="bg-transparent p-0"
          />
          {volunteerLoading ? (
            <p className="text-xs text-text-secondary">Searching students...</p>
          ) : volunteerQuery.trim() ? (
            candidates.length > 0 ? (
              <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                {candidates.slice(0, 8).map((student) => (
                  <div key={student.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted px-4 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{student.name || student.email}</p>
                      <p className="truncate text-xs text-text-secondary">{student.register_number || student.email}</p>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => handleAddEventWorker(student.id, 'VOLUNTEER')}>
                      Add
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-text-secondary">No available students found for this search.</p>
            )
          ) : (
            <p className="text-xs text-text-secondary">Type to search volunteer candidates.</p>
          )}
          {volunteerError ? <p className="text-xs text-danger">{volunteerError}</p> : null}
        </div>
      </div>

      {actionError ? <Toast tone="error" title="Team update failed" description={actionError} /> : null}
      {actionSuccess ? <Toast tone="success" title="Team updated" description={actionSuccess} /> : null}

      {!workforce ? (
        loadFailed ? (
          <div role="alert">
            <EmptyState icon="refresh" title="Could not load the event team" description="Check your connection, then try again." actionLabel="Try again" onAction={() => { setLoadFailed(false); void loadWorkforce(); }} />
          </div>
        ) : (
          <div className="flex justify-center py-12"><Skeleton className="size-20 rounded-full" /></div>
        )
      ) : workforce.length === 0 ? (
        <EmptyState icon="group_off" title="No students assigned" description="Add club members and volunteers who will work for this event." />
      ) : (
        <>
          <h2 className="text-xl font-bold">Event team ({workforce.length})</h2>
          <ul className="divide-y divide-border-subtle rounded-2xl border border-border-subtle bg-surface-panel">
            {workforce.map((worker) => (
              <li key={worker.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold wrap-break-word">
                    {worker.name || worker.email || '-'}{' '}
                    <StatusBadge className="whitespace-nowrap" tone={worker.role === 'CLUB_MEMBER' ? 'info' : 'neutral'}>
                      {getAttendanceRoleLabel(worker.role)}
                    </StatusBadge>
                  </p>
                  <p className="mt-1 text-xs text-text-secondary">
                    {[calculateYear(worker.batch, worker.degree, worker.register_number), worker.department, worker.section, worker.register_number].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <Button variant="danger" size="sm" onClick={() => handleRemoveEventWorker(worker)} aria-label={`Remove ${worker.name || worker.email || 'this user'}`}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
};

export default TeamSection;
