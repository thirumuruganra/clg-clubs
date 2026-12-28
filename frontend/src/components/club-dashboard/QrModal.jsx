import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { IconButton } from '../ui/icon-button';
import { Modal } from '../ui/modal';
import { Skeleton } from '../ui/skeleton';

const AttendanceQrCode = lazy(() => import('./AttendanceQrCode'));

const POLL_MS = 10000;
// The panel is white in both themes, so nothing on it uses theme text colours.
const LIGHT_BUTTON = 'border-slate-300 bg-slate-100 text-slate-900 hover:bg-slate-200 dark:border-slate-300';

// The attendance QR, full screen for a room to scan. Registrations reload while the code is on show.
const QrModal = ({ event, rsvps, refresh, onStatus, onClose }) => {
  const [qr, setQr] = useState({ loading: true, checkinUrl: '', error: '', notice: '' });
  const [stale, setStale] = useState(false);
  const open = Boolean(event.attendance_qr_open);
  const eventId = event.id;

  const request = useCallback(async (path, method, fallback) => {
    try {
      const res = await fetch(`/api/events/${eventId}/attendance-qr${path}`, { method });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || fallback);
      }
      const data = await res.json();
      onStatus(eventId, Boolean(data.attendance_qr_open));
      setQr((previous) => ({
        ...previous,
        loading: false,
        checkinUrl: data.checkin_url || previous.checkinUrl,
        error: '',
      }));
    } catch (err) {
      setQr((previous) => ({ ...previous, loading: false, error: err.message || fallback }));
    }
  }, [eventId, onStatus]);

  const load = useCallback(() => request('', 'GET', 'Failed to load attendance QR.'), [request]);

  useEffect(() => {
    void load();
  }, [load]);

  // One request at a time, 10 seconds apart, and none while the tab is hidden.
  useEffect(() => {
    if (!open) return undefined;
    let timer;
    let run = 0;
    const poll = async (id) => {
      const ok = await refresh();
      if (id !== run) return;
      setStale(!ok);
      timer = setTimeout(poll, POLL_MS, id);
    };
    const restart = () => {
      clearTimeout(timer);
      run += 1;
      if (!document.hidden) void poll(run);
    };
    restart();
    document.addEventListener('visibilitychange', restart);
    return () => {
      run += 1;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', restart);
    };
  }, [open, refresh]);

  const toggle = () => {
    setQr((previous) => ({ ...previous, loading: true, error: '', notice: '' }));
    void request(open ? '/close' : '/open', 'POST', `Failed to ${open ? 'close' : 'open'} attendance QR.`);
  };

  // Each opening makes a new code, so a code shown while closed would not work.
  const checkinUrl = open ? qr.checkinUrl : '';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(checkinUrl);
      setQr((previous) => ({ ...previous, notice: 'Attendance link copied.' }));
    } catch {
      setQr((previous) => ({ ...previous, error: 'Could not copy link. Please copy it manually.' }));
    }
  };

  return (
    <Modal onClose={onClose} label="Attendance QR" className="flex h-full max-w-2xl flex-col gap-2 bg-white p-4 text-center text-slate-900 sm:p-6">
      <div className="flex items-start justify-between gap-2 text-left">
        <h2 className="min-w-0 font-display text-xl font-bold wrap-break-word sm:text-2xl">{event.title}</h2>
        <IconButton ariaLabel="Close QR code" size="sm" onClick={onClose} className="shrink-0 text-slate-700 hover:bg-slate-100">
          <span className="material-symbols-outlined icon-sm" aria-hidden="true">close</span>
        </IconButton>
      </div>

      {qr.error ? (
        <div role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-800">
          {qr.error}
          {!qr.checkinUrl && (
            <button type="button" onClick={() => { setQr((previous) => ({ ...previous, loading: true, error: '' })); void load(); }} className="ml-2 font-semibold underline">
              Try again
            </button>
          )}
        </div>
      ) : null}

      <div className="relative min-h-60 flex-1">
        {qr.loading ? (
          <Skeleton className="absolute inset-0 m-auto size-20 rounded-full bg-slate-200" />
        ) : checkinUrl ? (
          <Suspense fallback={<Skeleton className="absolute inset-0 bg-slate-200" />}>
            <AttendanceQrCode value={checkinUrl} size={512} bgColor="#ffffff" fgColor="#111418" includeMargin className="absolute inset-0 h-full w-full" />
          </Suspense>
        ) : open ? null : (
          <p className="absolute inset-0 flex items-center justify-center text-base text-slate-600">
            Attendance is closed. Open it to show the code.
          </p>
        )}
      </div>

      <p className="text-base tabular-nums" aria-live="polite">
        {rsvps ? (
          <><strong className="font-display text-3xl">{rsvps.filter((rsvp) => rsvp.attended).length}</strong> of {rsvps.length} present</>
        ) : 'Loading the count...'}
      </p>
      {stale ? <p role="alert" className="text-xs text-red-800">Could not update the count. Trying again.</p> : null}

      <Button onClick={toggle} disabled={qr.loading} variant={open ? 'secondary' : 'primary'} className={open ? LIGHT_BUTTON : ''}>
        <span className="material-symbols-outlined icon-sm" aria-hidden="true">{open ? 'stop' : 'play_arrow'}</span>
        {open ? 'Close attendance' : 'Open attendance'}
      </Button>
      <p className="text-xs text-slate-600">Opening again while it is open keeps the same code. Closing and opening makes a new one.</p>

      {checkinUrl && (
        <div className="flex items-center gap-2 text-left">
          <p className="min-w-0 flex-1 break-all font-mono text-xs text-slate-600">{checkinUrl}</p>
          <Button size="sm" variant="secondary" onClick={copyLink} className={`shrink-0 ${LIGHT_BUTTON}`}>
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">content_copy</span>
            Copy link
          </Button>
        </div>
      )}
      {qr.notice ? <p role="status" className="text-xs font-semibold text-slate-700">{qr.notice}</p> : null}
    </Modal>
  );
};

export default QrModal;
