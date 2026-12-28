import React, { useCallback, useEffect, useState } from 'react';
import { calculateYear, YEAR_RANK } from '../../lib/academicYear';
import { EmptyState } from '../ui/empty-state';
import { Skeleton } from '../ui/skeleton';

const FeedbackSection = ({ event }) => {
  const [responses, setResponses] = useState(null); // null until loaded
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/events/${event.id}/feedback`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Failed to load feedback.');
      }
      const data = await res.json();
      setResponses([...(data.responses || [])].sort((a, b) => {
        const yearDiff = (YEAR_RANK[calculateYear(b.batch, b.degree, b.register_number)] ?? -1)
          - (YEAR_RANK[calculateYear(a.batch, a.degree, a.register_number)] ?? -1);
        if (yearDiff !== 0) return yearDiff;
        return (a.name || a.email || '').localeCompare(b.name || b.email || '');
      }));
    } catch (err) {
      setError(err.message || 'Failed to load feedback.');
    }
  }, [event.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div role="alert">
        <EmptyState icon="refresh" title="Failed to load feedback" description={error} actionLabel="Try again" onAction={() => { setError(''); void load(); }} />
      </div>
    );
  }
  if (!responses) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (responses.length === 0) {
    return (
      <EmptyState
        icon="forum"
        title="No feedback yet"
        description={event.collect_feedback
          ? 'Responses appear here as attendees check in.'
          : 'This event does not collect feedback. Edit the event to turn it on.'}
      />
    );
  }

  return (
    <ul className="divide-y divide-border-subtle rounded-2xl border border-border-subtle bg-surface-panel">
      {responses.map((entry) => (
        <li key={entry.rsvp_id} className="px-4 py-3">
          <p className="text-xs text-text-secondary">
            <strong className="text-sm text-text-primary">{entry.name || entry.email}</strong> · {calculateYear(entry.batch, entry.degree, entry.register_number)}
          </p>
          <p className="mt-1 text-sm wrap-break-word">{entry.feedback_text}</p>
        </li>
      ))}
    </ul>
  );
};

export default FeedbackSection;
