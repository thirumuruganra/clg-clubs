// Run: node --test src/lib/csvPayments.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeCsvFormula, matchPayments } from './csvPayments.js';

const rsvp = (id, name, email, registerNumber, extra = {}) => (
  { id, is_paid: false, user: { name, email, register_number: registerNumber }, ...extra }
);
const asha = rsvp('a', 'Asha Kumar', 'asha@x.in', '3122225001001');
const ravi = rsvp('r', 'Ravi', 'ravi@x.in', '3122225001002');
const payment = (name, email, ...rest) => ({ name, email, row: [name, email, ...rest] });

test('one match by email or register number is marked, once', () => {
  const rows = [payment('P', 'ASHA@x.in'), payment('Q', '', 'reg 3122225001001'), payment('R', '', '3122225001002')];
  assert.deepEqual(matchPayments([asha, ravi], rows).ids, ['a', 'r']);
});

test('name-only and shared register number mark nobody', () => {
  const copycat = rsvp('c', 'Copy', 'copy@x.in', asha.user.register_number);
  const rows = [payment('Kumar Asha', 'other@x.in'), payment('Ravi', '')];
  assert.deepEqual(matchPayments([asha, ravi], rows), { ids: [], manualCheck: ['Kumar Asha', 'Ravi'], detailMismatchCount: 0 });
  const shared = matchPayments([asha, copycat], [payment('Asha', '', asha.user.register_number)]);
  assert.deepEqual([shared.ids, shared.manualCheck], [[], ['Asha']]);
});

test('email and register number of different students is ambiguous', () => {
  const result = matchPayments([asha, ravi], [payment('P', asha.user.email, ravi.user.register_number)]);
  assert.deepEqual([result.ids, result.manualCheck], [[], ['P']]);
});

test("a paid student's payment is never given to another", () => {
  const paid = { ...asha, is_paid: true };
  const copycat = rsvp('c', 'Asha Kumar', 'copy@x.in', asha.user.register_number);
  assert.deepEqual(matchPayments([copycat, paid], [payment('Asha Kumar', asha.user.email, asha.user.register_number)]).ids, []);
  assert.deepEqual(matchPayments([copycat, paid], [payment('Asha Kumar', asha.user.email)]).ids, []);
});

test('formula cells are quoted, the empty mark is not', () => {
  for (const value of ['=1+1', '+1', '-1', '@a', '  =x', '\tx', '\rx']) assert.equal(escapeCsvFormula(value), `'${value}`);
  for (const value of ['-', 'Asha', 'a=b', '3122225001001']) assert.equal(escapeCsvFormula(value), value);
});
