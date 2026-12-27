// Run: node --test src/lib/studentFeed.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { howSoon, matchesFilter, myClubs, sortEvents, splitFeed } from './studentFeed.js';

const now = new Date('2026-03-10T12:00:00');
const event = (id, start_time, extra = {}) => ({
  id, start_time, end_time: `${start_time.slice(0, 10)}T23:00:00`, is_rsvped: false,
  is_from_followed_club: false, recommendation_score: 0.5, rsvp_count: 0, ...extra,
});
const ids = ({ next, mine, forYou, others }) => [next?.id, ...[mine, forYou, others].map((list) => list.map((item) => item.id))];

test('each event lands in one section, registered ones by time', () => {
  const feed = [
    event('followed', '2026-03-12T10:00:00', { is_from_followed_club: true }),
    event('later', '2026-03-20T10:00:00', { is_rsvped: true }),
    event('interest', '2026-03-13T10:00:00', { recommendation_score: 6.4 }),
    event('other', '2026-03-11T10:00:00'),
    event('soon', '2026-03-11T09:00:00', { is_rsvped: true, is_from_followed_club: true }),
  ];
  const split = splitFeed(feed, now);
  assert.deepEqual(ids(split), ['soon', ['later'], ['followed', 'interest'], ['other']]);
  assert.equal(split.picked, false);
});

test('an event already running is still next, an ended one is gone', () => {
  const feed = [
    event('tonight', '2026-03-10T18:00:00', { is_rsvped: true }),
    event('running', '2026-03-10T11:00:00', { is_rsvped: true }),
    event('over', '2026-03-09T11:00:00', { is_rsvped: true }),
  ];
  assert.deepEqual(ids(splitFeed(feed, now)), ['running', ['tonight'], [], []]);
});

test('nothing registered: the best pick is next and leaves its list', () => {
  const feed = [event('other', '2026-03-11T10:00:00'), event('pick', '2026-03-12T10:00:00', { is_from_followed_club: true })];
  const split = splitFeed(feed, now);
  assert.equal(split.picked, true);
  assert.deepEqual(ids(split), ['pick', [], [], ['other']]);
});

test('empty feed', () => {
  assert.deepEqual(splitFeed([], now), { next: null, picked: false, mine: [], forYou: [], others: [] });
});

test('filters and sorts', () => {
  assert.equal(matchesFilter(event('a', '2026-03-17T11:00:00'), 'week', now), true);
  assert.equal(matchesFilter(event('a', '2026-03-18T11:00:00'), 'week', now), false);
  const list = [event('b', '2026-03-12T10:00:00', { rsvp_count: 1 }), event('a', '2026-03-11T10:00:00', { rsvp_count: 9 })];
  assert.deepEqual(sortEvents(list, 'recommended'), list);
  assert.equal(sortEvents(list, 'soonest')[0].id, 'a');
  assert.equal(sortEvents(list, 'popular')[0].id, 'a');
});

test('how soon', () => {
  const cases = {
    '2026-03-10T11:00:00': 'Happening now',
    '2026-03-10T12:25:00': 'In 25 minutes',
    '2026-03-10T14:00:00': 'In 2 hours',
    '2026-03-11T09:00:00': 'Tomorrow',
    '2026-03-13T09:00:00': 'In 3 days',
    '2026-03-31T09:00:00': 'In 3 weeks',
  };
  for (const [start, label] of Object.entries(cases)) assert.equal(howSoon(start, now), label);
});

test('member clubs first, then followed, none twice', () => {
  const clubs = [{ name: 'Film', is_following: true }, { name: 'Code', is_following: true }, { name: 'Quiz', is_following: false }];
  assert.deepEqual(myClubs(clubs, ['code ', 'Gone']).map((club) => club.name), ['Code', 'Film']);
});
