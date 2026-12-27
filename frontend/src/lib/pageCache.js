export const FEED_URL = '/api/events/feed?sort=recommended';
export const CLUBS_URL = '/api/clubs/';
export const ALL_EVENTS_URL = '/api/events/all';

// The last data of each page by URL, so going back to a page shows it at once while it reloads.
// Memory only, because it is personal: logout is a full page load, which clears it.
const cache = new Map();
let writes = 0;

export const getCached = (url) => cache.get(url);
export const setCached = (url, data) => { cache.set(url, data); };

function updateCached(url, update) {
  const data = cache.get(url);
  if (data) cache.set(url, update(data));
}

// Asks again if a registration or follow was saved meanwhile, because the answer may be from before it.
export async function fetchFresh(request) {
  for (;;) {
    const writesBefore = writes;
    const result = await request();
    if (writes === writesBefore) return result;
  }
}

// Resolves to undefined if the server answers with an error.
export const fetchJson = (url) => fetchFresh(async () => {
  const res = await fetch(url);
  return res.ok ? res.json() : undefined;
});

// The apply functions change nothing if the data already has the new state, so nothing is counted twice.
export function applyRsvp(event, isRsvped) {
  if (event.is_rsvped === isRsvped) return event;
  const next = { ...event, is_rsvped: isRsvped, rsvp_count: event.rsvp_count + (isRsvped ? 1 : -1) };
  // Only a single event has this. After an unregister only the server knows it.
  if (isRsvped && 'recent_activity' in event) next.recent_activity += 1;
  return next;
}

export function applyRsvpToFeed(feed, eventId, isRsvped) {
  const event = feed.events.find(({ id }) => id === eventId);
  if (!event || event.is_rsvped === isRsvped) return feed;
  return {
    ...feed,
    registered_count: feed.registered_count + (isRsvped ? 1 : -1),
    events: feed.events.map((item) => (item === event ? applyRsvp(item, isRsvped) : item)),
  };
}

export function applyFollow(club, isFollowing) {
  if (club.is_following === isFollowing) return club;
  return { ...club, is_following: isFollowing, follower_count: club.follower_count + (isFollowing ? 1 : -1) };
}

// Call these two once the server has saved the change.
export function recordRsvp(eventId, isRsvped) {
  writes += 1;
  updateCached(FEED_URL, (feed) => applyRsvpToFeed(feed, eventId, isRsvped));
  updateCached(ALL_EVENTS_URL, (events) => events.map((event) => (event.id === eventId ? applyRsvp(event, isRsvped) : event)));
}

export function recordFollow(clubId, isFollowing) {
  writes += 1;
  updateCached(CLUBS_URL, (clubs) => clubs.map((club) => (club.id === clubId ? applyFollow(club, isFollowing) : club)));
  updateCached(`/api/clubs/${clubId}`, (club) => applyFollow(club, isFollowing));
  updateCached(FEED_URL, (feed) => ({
    ...feed,
    events: feed.events.map((event) => (event.club_id === clubId ? { ...event, is_from_followed_club: isFollowing } : event)),
  }));
}
