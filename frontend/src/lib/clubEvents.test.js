// Run: node --test src/lib/clubEvents.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupClubEvents } from './clubEvents.js';

const now = new Date(2026, 11, 27, 0, 30);
const event = (id, start, end, extra = {}) => (
  { id, start_time: start, end_time: end, image_url: 'x', rsvp_count: 0, attended_count: 0, ...extra }
);
const ids = (list) => list.map((item) => item.id);
const night = event('night', '2026-12-26T22:00:00', '2026-12-27T01:00:00');
const later = event('later', '2026-12-30T10:00:00', '2026-12-30T12:00:00');

test('an event that crosses midnight is today and, while live, upcoming', () => {
  const groups = groupClubEvents([later, night], now);
  assert.deepEqual(ids(groups.today), ['night']);
  assert.deepEqual(ids(groups.upcoming), ['night', 'later']);
  assert.equal(groups.next, null);
  assert.deepEqual(groups.past, []);
});

test('with nothing today, next is the first event still to start', () => {
  const groups = groupClubEvents([later], new Date(2026, 11, 28, 9, 0));
  assert.deepEqual(groups.today, []);
  assert.equal(groups.next, later);
});

test('an event ending at midnight is not on the next day', () => {
  const groups = groupClubEvents([event('e', '2026-12-26T22:00:00', '2026-12-27T00:00:00')], now);
  assert.deepEqual(groups.today, []);
  assert.deepEqual(ids(groups.past), ['e']);
});

test('no events', () => {
  assert.deepEqual(groupClubEvents([], now), { today: [], next: null, upcoming: [], past: [], attention: [] });
});

test('attention: open QR, finished with nobody present, upcoming without a poster', () => {
  const groups = groupClubEvents([
    event('old', '2026-12-01T10:00:00', '2026-12-01T12:00:00', { rsvp_count: 5 }),
    event('marked', '2026-12-02T10:00:00', '2026-12-02T12:00:00', { rsvp_count: 5, attended_count: 1 }),
    event('empty', '2026-12-03T10:00:00', '2026-12-03T12:00:00', { attendance_qr_open: true }),
    { ...later, image_url: null },
  ], now);
  assert.deepEqual(groups.attention.map((item) => `${item.type}:${item.event.id}`), ['qr:empty', 'attendance:old', 'poster:later']);
  assert.deepEqual(ids(groups.past), ['empty', 'marked', 'old']);
});
