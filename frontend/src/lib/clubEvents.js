// The .js extensions let `node --test` load this file.
import { calculateYear, YEAR_RANK } from './academicYear.js';
import { parseApiDateTime } from './eventForm.js';

// Splits a club's events for the dashboard. `upcoming` holds everything not finished (live ones too)
// and `past` the rest, so today's events are in one of those as well as in `today`.
export const groupClubEvents = (events, now = new Date()) => {
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  const timed = events
    .map((event) => {
      const start = parseApiDateTime(event.start_time);
      return { event, start, end: parseApiDateTime(event.end_time) || start };
    })
    .sort((a, b) => (a.start?.getTime() ?? Infinity) - (b.start?.getTime() ?? Infinity));

  const today = [];
  const upcoming = [];
  const past = [];
  const qrOpen = [];
  const unmarked = [];
  const noPoster = [];
  let next = null;

  for (const { event, start, end } of timed) {
    const finished = Boolean(end) && end < now;
    if (start && start < dayEnd && end > dayStart) today.push(event);
    if (finished) {
      past.unshift(event);
      if (event.attendance_qr_open) qrOpen.unshift({ type: 'qr', event });
      if (event.rsvp_count > 0 && !event.attended_count) unmarked.unshift({ type: 'attendance', event });
    } else {
      upcoming.push(event);
      if (!event.image_url) noPoster.push({ type: 'poster', event });
      if (!next && start > now) next = event;
    }
  }

  return { today, next: today.length ? null : next, upcoming, past, attention: [...qrOpen, ...unmarked, ...noPoster] };
};

export const formatEventWhen = (event, now = new Date()) => {
  const start = parseApiDateTime(event.start_time);
  if (!start) return 'Date to be announced';
  const end = parseApiDateTime(event.end_time);
  const day = (date) => date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const time = (date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const sameDay = end && start.toDateString() === end.toDateString();
  const from = sameDay && start.toDateString() === now.toDateString() ? time(start) : `${day(start)}, ${time(start)}`;
  if (!end) return from;
  return `${from} – ${sameDay ? '' : `${day(end)}, `}${time(end)}`;
};

export const getAttendanceRoleLabel = (attendanceRole) => {
  if (attendanceRole === 'CLUB_MEMBER') return 'Club Member';
  if (attendanceRole === 'VOLUNTEER') return 'Volunteer';
  return 'Participant';
};

export const sortAttendanceRows = (rsvpList) => {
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

export const sortWorkforce = (workforceList) => {
  return [...workforceList].sort((left, right) => {
    if (left.role !== right.role) {
      return left.role === 'CLUB_MEMBER' ? -1 : 1;
    }
    const leftName = String(left.name || left.email || '').toLowerCase();
    const rightName = String(right.name || right.email || '').toLowerCase();
    return leftName.localeCompare(rightName);
  });
};
