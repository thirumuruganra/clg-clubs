import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth-context';
import { fetchJsonWithRetry } from '../lib/fetchJsonWithRetry';

const FEEDBACK_MAX_LENGTH = 100;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const checkinRequest = (eventId, body) => [`/api/rsvp/events/${encodeURIComponent(eventId)}/attendance/checkin`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
}];

const StudentAttendanceCheckin = () => {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  // Anything else in the request path could point the POST at another endpoint.
  const rawEventId = params.get('event_id');
  const eventId = UUID_PATTERN.test(rawEventId) ? rawEventId : null;
  const qrCode = params.get('qr');

  // status: 'sending' | 'retrying' | 'marked' | 'failed'
  const [checkin, setCheckin] = useState({ status: 'sending' });
  const [run, setRun] = useState(0);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackDone, setFeedbackDone] = useState(false);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  const buildSuccessMessage = (action, attendanceRole) => {
    const roleLabel = attendanceRole === 'CLUB_MEMBER'
      ? 'club member'
      : attendanceRole === 'VOLUNTEER'
        ? 'volunteer'
        : 'student participant';

    if (action === 'registered_and_marked_attended') {
      return `You were registered as a ${roleLabel} and your attendance is marked.`;
    }
    if (action === 'already_attended') {
      return `Your attendance was already marked as a ${roleLabel}.`;
    }
    return `Your attendance is marked successfully as a ${roleLabel}.`;
  };

  const submitFeedback = async (feedbackValue) => {
    setFeedbackSubmitting(true);
    setFeedbackError('');

    try {
      const res = await fetch(...checkinRequest(eventId, { qr_code: qrCode, feedback: feedbackValue }));

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Unable to submit feedback.');
      }

      setFeedbackDone(true);
    } catch (err) {
      setFeedbackError(err.message || 'Unable to submit feedback.');
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  // Attendance is marked the moment the QR is scanned; feedback (if the event
  // collects it) is a separate, optional follow-up shown after. Depends on the
  // user's id because the user object is replaced each time it is refetched.
  const userId = user?.id;
  useEffect(() => {
    if (!userId || !eventId || !qrCode) return undefined;

    const controller = new AbortController();
    const { signal } = controller;
    const [url, options] = checkinRequest(eventId, { qr_code: qrCode });
    // Safe to repeat: a second check-in never duplicates attendance.
    void fetchJsonWithRetry(url, { ...options, signal, onRetry: () => setCheckin({ status: 'retrying' }) }).then((result) => {
      if (signal.aborted) return;
      if (result?.ok) {
        setCheckin({ status: 'marked', data: result.data });
        return;
      }
      const fallback = result ? 'Unable to mark attendance.' : 'The server is busy or your connection dropped.';
      const detail = result?.data?.detail;
      setCheckin({ status: 'failed', error: typeof detail === 'string' ? detail : fallback });
    });

    return () => controller.abort();
  }, [userId, eventId, qrCode, run]);

  const handleRetry = () => {
    setCheckin({ status: 'sending' });
    setRun((previous) => previous + 1);
  };

  const handleFeedbackSubmit = (e) => {
    e.preventDefault();
    const trimmedFeedback = feedbackText.trim();
    if (!trimmedFeedback) return;
    void submitFeedback(trimmedFeedback);
  };

  const showFeedbackPrompt = Boolean(checkin.data?.collect_feedback) && !feedbackDone;

  const renderBody = () => {
    if (!eventId || !qrCode) {
      return (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">
          Invalid attendance QR link. Ask the club to display a valid QR code.
        </div>
      );
    }

    if (loading && !user) {
      return <p className="text-sm text-text-secondary dark:text-text-dark-secondary">Checking your account...</p>;
    }

    if (!user) {
      return (
        <div className="space-y-4">
          <p className="text-sm text-text-secondary dark:text-text-dark-secondary">
            Login or create your account first, then scan this QR again to mark attendance.
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href="/api/auth/login"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary/90 transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">login</span>
              Continue with Google
            </a>
            <Link
              to="/login"
              className="inline-flex items-center gap-2 rounded-lg border border-border-subtle px-4 py-2 text-sm font-bold text-slate-700 transition-colors hover:bg-surface-muted dark:border-border-strong dark:text-white dark:hover:bg-border-strong"
            >
              Open Login Page
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {(checkin.status === 'sending' || checkin.status === 'retrying') && (
          <div role="status" className="flex items-center gap-2 text-sm text-text-secondary dark:text-text-dark-secondary">
            <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary"></span>
            {checkin.status === 'sending' ? 'Marking your attendance...' : 'Not marked yet. Trying again, keep this page open...'}
          </div>
        )}

        {checkin.status === 'failed' && (
          <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">
            <p className="text-base font-bold">Attendance NOT marked</p>
            <p>{checkin.error}</p>
          </div>
        )}

        {checkin.status === 'marked' && (
          <>
            <p className="text-sm text-text-secondary dark:text-text-dark-secondary">
              Event: <span className="font-semibold text-slate-800 dark:text-white">{checkin.data.event_title}</span>
            </p>
            <div role="status" className="rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-600 dark:text-green-400">
              <p className="text-base font-bold">Attendance marked</p>
              <p>{buildSuccessMessage(checkin.data.action, checkin.data.attendance_role)}</p>
            </div>
          </>
        )}

        {showFeedbackPrompt && (
          <form onSubmit={handleFeedbackSubmit} className="space-y-3">
            <div>
              <label htmlFor="attendance-feedback" className="mb-1 block text-sm font-semibold text-slate-800 dark:text-white">
                Your attendance is already marked. Feedback is optional.
              </label>
              <textarea
                id="attendance-feedback"
                required
                maxLength={FEEDBACK_MAX_LENGTH}
                value={feedbackText}
                onChange={(e) => setFeedbackText(e.target.value)}
                placeholder="What did you think of this event?"
                rows={3}
                className="w-full rounded-lg border border-border-subtle bg-transparent px-3 py-2 text-sm text-slate-800 focus:border-primary focus:outline-none dark:border-border-strong dark:text-white"
              />
              <p className="mt-1 text-right text-xs text-text-secondary dark:text-text-dark-secondary">
                {feedbackText.length}/{FEEDBACK_MAX_LENGTH}
              </p>
            </div>
            {feedbackError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500">
                {feedbackError}
              </div>
            )}
            <button
              type="submit"
              disabled={feedbackSubmitting || !feedbackText.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {feedbackSubmitting ? (
                <>
                  <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></span>
                  Submitting...
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[18px]">check_circle</span>
                  Submit Feedback
                </>
              )}
            </button>
          </form>
        )}

        {feedbackDone && (
          <div className="rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-600 dark:text-green-400">
            Thanks for your feedback!
          </div>
        )}

        {!showFeedbackPrompt && (checkin.status === 'marked' || checkin.status === 'failed') && (
          <div className="flex flex-wrap gap-3">
            {checkin.status === 'failed' && (
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary/90 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">refresh</span>
                Tap to retry
              </button>
            )}
            <Link
              to="/student/dashboard"
              className="inline-flex items-center gap-2 rounded-lg border border-border-subtle px-4 py-2 text-sm font-bold text-slate-700 transition-colors hover:bg-surface-muted dark:border-border-strong dark:text-white dark:hover:bg-border-strong"
            >
              <span className="material-symbols-outlined text-[18px]">dashboard</span>
              Go to Dashboard
            </Link>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-dvh bg-background-light px-4 py-10 font-body dark:bg-background-dark flex items-center justify-center">
      <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-white p-6 shadow-lg space-y-4 dark:border-border-strong dark:bg-[#1a2632]">
        <div>
          <h1 className="type-page-title text-slate-900 dark:text-white sm:text-4xl">Event Attendance Check-In</h1>
          <p className="type-body mt-1 text-text-secondary dark:text-text-dark-secondary">
            Scan-based attendance for WAVC events.
          </p>
        </div>

        {renderBody()}
      </div>
    </div>
  );
};

export default StudentAttendanceCheckin;
