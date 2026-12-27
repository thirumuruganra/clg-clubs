// What the student dashboard does with the event feed. Pure, so `node --test` can check it.
const DAY_MS = 86400000;

const byStart = (a, b) => new Date(a.start_time) - new Date(b.start_time);

export const isOpen = (event, now = new Date()) => !event.end_time || new Date(event.end_time) > now;

// From a followed club, or an interest match: with neither, the server's score is at most 1 (how soon it is).
const isPick = (event) => event.is_from_followed_club || event.recommendation_score > 1;

// Keeps the server's recommended order, except for registered events, which go by time. No event lands twice.
export function splitFeed(events, now = new Date()) {
  const open = events.filter((event) => isOpen(event, now));
  const mine = open.filter((event) => event.is_rsvped).sort(byStart);
  const rest = open.filter((event) => !event.is_rsvped);
  const forYou = rest.filter(isPick);
  const others = rest.filter((event) => !isPick(event));
  const registered = mine.shift();
  const next = registered || forYou.shift() || others.shift() || null;
  return { next, picked: Boolean(next) && !registered, mine, forYou, others };
}

const FILTERS = {
  all: () => true,
  TECH: (event) => event.tag === 'TECH',
  NON_TECH: (event) => event.tag === 'NON_TECH',
  paid: (event) => Boolean(event.is_paid),
  week: (event, now) => {
    const wait = new Date(event.start_time) - now;
    return wait >= 0 && wait <= 7 * DAY_MS;
  },
};

export const matchesFilter = (event, filter, now = new Date()) => FILTERS[filter](event, now);

export function sortEvents(events, sort) {
  if (sort === 'soonest') return [...events].sort(byStart);
  if (sort === 'popular') return [...events].sort((a, b) => b.rsvp_count - a.rsvp_count);
  return events;
}

const plural = (count, unit) => `In ${count} ${unit}${count === 1 ? '' : 's'}`;

export function howSoon(startTime, now = new Date()) {
  const start = new Date(startTime);
  const minutes = Math.round((start - now) / 60000);
  if (minutes <= 0) return 'Happening now';
  if (minutes < 60) return plural(minutes, 'minute');
  const days = Math.round((new Date(start).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY_MS);
  if (days === 0) return plural(Math.round(minutes / 60), 'hour');
  if (days === 1) return 'Tomorrow';
  return days < 14 ? plural(days, 'day') : plural(Math.floor(days / 7), 'week');
}

export function formatWhen(startTime) {
  const start = new Date(startTime);
  const day = start.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  return `${day} · ${start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
}

export const feeLabel = (event) => (event.is_paid ? `Fee: ${event.registration_fees || 'TBA'}` : 'Free');

// Member clubs come as names on the user, followed clubs are flagged in the club list. Members first.
export function myClubs(clubs, joinedNames = []) {
  const key = (name) => String(name).trim().toLowerCase();
  const byName = new Map(clubs.map((club) => [key(club.name), club]));
  const members = joinedNames.map((name) => byName.get(key(name))).filter(Boolean);
  return [...new Set([...members, ...clubs.filter((club) => club.is_following)])];
}
