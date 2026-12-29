import React, { useState } from 'react';
import { calculateYear } from '../../lib/academicYear';
import { getAttendanceRoleLabel, sortAttendanceRows } from '../../lib/clubEvents';
import { escapeCsvFormula, getHeaderIndex, matchPayments, normalizeCompact, normalizeValue, parseCsvRows } from '../../lib/csvPayments';
import { parseApiDateTime } from '../../lib/eventForm';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { SearchBar } from '../ui/search-bar';
import { Skeleton } from '../ui/skeleton';
import { StatusBadge } from '../ui/status-badge';
import { Toast } from '../ui/toast';
import { CHECKBOX_CLASS } from './event-form-fields';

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

const RoleBadge = ({ role }) => (
  <StatusBadge className="whitespace-nowrap" tone={role === 'CLUB_MEMBER' ? 'info' : 'neutral'}>
    {getAttendanceRoleLabel(role)}
  </StatusBadge>
);

// The registrations of one event, to tick as present, or as paid when `payments` is set.
const RosterSection = ({
  event,
  payments,
  rsvps,
  loadFailed,
  onRetry,
  onToggleAttendance,
  onToggleAll,
  onTogglePayment,
  onMarkPaid,
  onError,
}) => {
  const [query, setQuery] = useState('');
  const [paymentFeedback, setPaymentFeedback] = useState(null);

  if (!rsvps) {
    return loadFailed ? (
      <div role="alert">
        <EmptyState icon="refresh" title="Could not load registrations" description="Check your connection, then try again." actionLabel="Try again" onAction={onRetry} />
      </div>
    ) : (
      <div className="flex justify-center py-12"><Skeleton className="size-20 rounded-full" /></div>
    );
  }

  if (rsvps.length === 0) {
    return (
      <EmptyState
        icon="group_off"
        title="No registrations yet"
        description="Participants, club members and volunteers appear here for attendance and payments."
      />
    );
  }

  const field = payments ? 'is_paid' : 'attended';
  const toggle = payments ? onTogglePayment : onToggleAttendance;
  const tickedCount = rsvps.filter((rsvp) => rsvp[field]).length;
  const needle = query.trim().toLowerCase();
  const rows = rsvps
    .map((rsvp, index) => ({ ...rsvp, number: index + 1 }))
    .filter((rsvp) => !needle || [rsvp.user?.name, rsvp.user?.register_number]
      .some((value) => String(value || '').toLowerCase().includes(needle)));

  const handleCsvUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = ''; // so the same file can be picked again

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
      const yearIdx = getHeaderIndex(normalizedHeaders, ['yearofthestudent', 'year']);
      const departmentIdx = getHeaderIndex(normalizedHeaders, ['departmentofstudent', 'department', 'dept']);

      if (paymentStatusIdx === -1) {
        setPaymentFeedback({ type: 'error', text: 'CSV is missing payment status column.' });
        return;
      }

      const paymentRows = [];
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

        paymentRows.push({
          name: studentNameIdx === -1 ? '' : row[studentNameIdx],
          email: emailIdx === -1 ? '' : row[emailIdx],
          year: yearIdx === -1 ? '' : row[yearIdx],
          department: departmentIdx === -1 ? '' : row[departmentIdx],
          row,
        });
      }

      if (!paymentRows.length) {
        setPaymentFeedback({
          type: 'error',
          text: `No captured/success payments found in CSV. Failed/pending rows: ${failedRows}.`,
        });
        return;
      }

      const { ids: idsToUpdate, manualCheck, detailMismatchCount } = matchPayments(rsvps, paymentRows);
      const hiddenCount = manualCheck.length - 5;
      const manualNote = manualCheck.length
        ? ` ${manualCheck.length} rows need a manual check: ${manualCheck.slice(0, 5).join(', ')}${hiddenCount > 0 ? `, and ${hiddenCount} more` : ''}.`
        : '';

      if (idsToUpdate.length > 0) {
        await onMarkPaid(idsToUpdate);

        const summary = [`Marked ${idsToUpdate.length} students as paid from CSV.`];
        summary.push(`Captured/success rows checked: ${capturedRows}.`);
        if (failedRows > 0) summary.push(`Ignored failed/pending rows: ${failedRows}.`);
        if (detailMismatchCount > 0) {
          summary.push(`Review suggested: ${detailMismatchCount} matched records had year/department differences.`);
        }

        setPaymentFeedback({ type: 'success', text: summary.join(' ') + manualNote });
      } else {
        setPaymentFeedback({
          type: 'error',
          text: `No new student matches found from ${capturedRows} captured/success rows. Try including email or clearer student details in payment records.${manualNote}`,
        });
      }
    } catch (err) {
      console.error(err);
      setPaymentFeedback({ type: 'error', text: 'Failed to process CSV file.' });
    }
  };

  const exportAttendanceCSV = () => {
    const attended = rsvps.filter((r) => r.attended);
    if (!attended.length) {
      onError({ title: 'Export failed', description: 'No attendees selected for export.' });
      return;
    }

    const sortedAttended = sortAttendanceRows(attended);

    onError(null);
    const headers = ['S.NO', 'ROLE', 'NAME', 'DEGREE', 'YEAR', 'DEPARTMENT', 'SECTION', 'REGISTER NO'];
    const csvRows = sortedAttended.map((r, index) => {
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
      ...csvRows.map(row => row.map(cell => `"${escapeCsvFormula(cell).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const eventNameSafe = (event.title || 'event').replace(/\s+/g, '_');
    link.setAttribute('download', `${eventNameSafe}_attendance.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const tick = (rsvp, className) => (
    <input
      type="checkbox"
      checked={Boolean(rsvp[field])}
      onChange={() => toggle(rsvp.id, rsvp[field])}
      aria-label={`${rsvp.user?.name || 'Student'} ${rsvp.user?.register_number || ''} ${payments ? 'paid' : 'present'}`}
      className={`${CHECKBOX_CLASS} ${className}`}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      {/* A floating bar. The negative top cancels the page padding, so it sticks to the top (lg: a shell gap below the bar, level with the sidebar, where rows fade out). */}
      <div className="sticky -top-4 z-20 -mx-2 flex flex-col gap-2 rounded-3xl border border-border-subtle bg-surface-canvas p-2 shadow-soft-sm before:absolute before:inset-x-0 before:bottom-full before:h-3 before:bg-linear-to-b before:from-surface-canvas before:to-transparent max-lg:before:hidden sm:-top-6 md:flex-row md:items-center md:justify-between md:gap-4 lg:-top-5">
        <p className="shrink-0 px-3 text-base tabular-nums" aria-live="polite">
          <strong className="font-display text-2xl">{tickedCount}</strong> of {rsvps.length} {payments ? 'paid' : 'present'}
        </p>
        <SearchBar value={query} onChange={setQuery} placeholder="Search name or register number" className="md:max-w-sm" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {payments ? (
          <label className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-white transition-colors hover:bg-primary/90 focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2">
            <span className="material-symbols-outlined icon-sm" aria-hidden="true">upload_file</span>
            Upload CSV
            <input type="file" accept=".csv" className="sr-only" onChange={handleCsvUpload} />
          </label>
        ) : (
          <Button variant="secondary" onClick={onToggleAll}>
            {tickedCount === rsvps.length ? 'Unmark' : 'Mark'} all {rsvps.length} {tickedCount === rsvps.length ? '' : 'present'}
          </Button>
        )}
        <Button variant="secondary" onClick={exportAttendanceCSV}>
          <span className="material-symbols-outlined icon-sm" aria-hidden="true">download</span>
          Export CSV
        </Button>
        {payments && (
          <p className="w-full text-xs text-text-secondary">Upload a payment CSV to tick captured or success rows that match an email or register number.</p>
        )}
      </div>

      {payments && paymentFeedback && (
        <Toast
          tone={paymentFeedback.type === 'success' ? 'success' : 'error'}
          title={paymentFeedback.type === 'success' ? 'Payment match complete' : 'Payment match failed'}
          description={paymentFeedback.text}
        />
      )}

      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-text-secondary">No students match that search.</p>
      ) : (
        <div className="@container">
          <ul className="divide-y divide-border-subtle rounded-2xl border border-border-subtle bg-surface-panel @min-[57rem]:hidden">
            {rows.map((rsvp) => (
              <li key={rsvp.id}>
                <label className="flex min-h-16 cursor-pointer items-center gap-4 px-4 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold wrap-break-word">{rsvp.user?.name || '-'}</span>
                    <span className="block text-xs text-text-secondary">
                      {rsvp.user?.register_number || '-'}
                      {rsvp.attendance_role && rsvp.attendance_role !== 'PARTICIPANT' ? ` · ${getAttendanceRoleLabel(rsvp.attendance_role)}` : ''}
                    </span>
                  </span>
                  {tick(rsvp, 'size-12')}
                </label>
              </li>
            ))}
          </ul>

          <div className="table-scroll hidden rounded-2xl border border-border-subtle bg-surface-panel @min-[57rem]:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border-subtle bg-surface-muted font-bold uppercase tracking-label text-text-secondary">
                <tr>
                  {['S.No', 'Name', 'Role', 'Year', 'Department', 'Section', 'Register no', ...(payments ? [] : ['Marked at'])].map((header) => (
                    <th key={header} className="px-2 py-3">{header}</th>
                  ))}
                  <th className="px-4 py-3 text-center">{payments ? 'Paid' : 'Present'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {rows.map((rsvp) => {
                  const u = rsvp.user || {};
                  return (
                    <tr key={rsvp.id} className="transition-colors hover:bg-surface-muted">
                      <td className="px-2 py-2 font-medium">{rsvp.number}</td>
                      <td className="px-2 py-2 text-sm font-bold">{u.name || '-'}</td>
                      <td className="px-2 py-2"><RoleBadge role={rsvp.attendance_role} /></td>
                      <td className="px-2 py-2">{calculateYear(u.batch, u.degree, u.register_number)}</td>
                      <td className="px-2 py-2">{u.department || '-'}</td>
                      <td className="px-2 py-2">{u.section || '-'}</td>
                      <td className="whitespace-nowrap px-2 py-2 font-mono">{u.register_number || '-'}</td>
                      {!payments && <td className="px-2 py-2">{formatAttendanceMarkedAt(rsvp.attended_marked_at)}</td>}
                      <td className="px-4 py-2 text-center">{tick(rsvp, 'size-6')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default RosterSection;
