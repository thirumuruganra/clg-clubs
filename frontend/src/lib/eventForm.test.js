// Run: node --test src/lib/eventForm.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultEventTimes } from './eventForm.js';

const day = new Date(2027, 2, 15);
const times = (now, on = day) => {
  const { start_time: start, end_time: end } = defaultEventTimes(on, now);
  assert.equal(end - start, 60 * 60 * 1000);
  return [start.getDate(), start.getHours(), start.getMinutes()];
};

test('another day, and today before 10, start at 10:00', () => {
  assert.deepEqual(times(new Date(2027, 2, 1, 18, 30)), [15, 10, 0]);
  assert.deepEqual(times(new Date(2027, 2, 20, 18, 30)), [15, 10, 0]);
  assert.deepEqual(times(new Date(2027, 2, 15, 9, 59)), [15, 10, 0]);
});

test('today after 10 starts at the next full hour, even past midnight', () => {
  assert.deepEqual(times(new Date(2027, 2, 15, 10, 1)), [15, 11, 0]);
  assert.deepEqual(times(new Date(2027, 2, 15, 14, 45)), [15, 15, 0]);
  assert.deepEqual(times(new Date(2027, 2, 15, 23, 10)), [16, 0, 0]);
});
