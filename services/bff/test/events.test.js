import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topicsFor, parseEnvelope, toLiveActions, reviveEjson } from '../src/live/events.js';

const T = topicsFor('skyassist');
const flight = (over = {}) => ({
  id: 7, flight_no: 'SA 101', origin: 'COK', destination: 'DXB', status: 'ON_TIME', gate: 'B4',
  scheduled_dep: '2026-12-12T12:00:00Z', estimated_dep: '2026-12-12T12:00:00Z', updated_at: '2026-12-12T09:00:00Z', ...over,
});
// What Debezium actually puts on Kafka (JSON converter, schemas off)
const pgEvent = (op, before, after) => JSON.stringify({ op, before, after, source: { ts_ms: Date.now(), table: 'x' }, ts_ms: Date.now() });

test('gate change -> flight.updated to that flight room and to ops, cache invalidated', () => {
  const env = parseEnvelope(pgEvent('u', flight(), flight({ gate: 'C7', updated_at: 'later' })));
  const a = toLiveActions(T.flights, env, T);
  assert.equal(a.invalidateCache, true);
  assert.deepEqual(a.pushes.map((p) => p.room), ['flight:7', 'ops']);
  assert.equal(a.pushes[0].type, 'flight.updated');
  assert.deepEqual(a.pushes[0].data.changed, ['gate']);
  assert.equal(a.pushes[0].data.gate, 'C7');
});

test('delay is computed from scheduled vs estimated departure', () => {
  const env = parseEnvelope(pgEvent('u', flight(), flight({ status: 'DELAYED', estimated_dep: '2026-12-12T14:30:00.000000Z' })));
  const { data } = toLiveActions(T.flights, env, T).pushes[0];
  assert.equal(data.delayMinutes, 150);
  assert.deepEqual(data.changed, ['status', 'estimatedDep']);
});

test('only updated_at changed -> no push (but the cache still refreshes)', () => {
  const env = parseEnvelope(pgEvent('u', flight(), flight({ updated_at: 'later' })));
  const a = toLiveActions(T.flights, env, T);
  assert.equal(a.pushes.length, 0);
  assert.equal(a.invalidateCache, true);
});

test('snapshot rows (op r) are history, not news', () => {
  const a = toLiveActions(T.flights, parseEnvelope(pgEvent('r', null, flight())), T);
  assert.deepEqual(a, { pushes: [], seat: null, move: null, invalidateCache: false });
});

test('seat held -> seat change WITHOUT the holder PNR leaving the server', () => {
  const before = { flight_id: 9, seat_no: '4D', status: 'AVAILABLE', held_by: null, held_until: null };
  const after = { ...before, status: 'HELD', held_by: 'K7Q2ZP', held_until: '2026-12-12T10:03:00Z' };
  const a = toLiveActions(T.seats, parseEnvelope(pgEvent('u', before, after)), T);
  assert.deepEqual(a.seat, { flightId: '9', seatNo: '4D', status: 'HELD' });
  assert.equal(a.invalidateCache, true);
  assert.ok(!JSON.stringify(a).includes('K7Q2ZP'), 'PNR must never be pushed to other passengers');
});

test('hold extended (status unchanged) -> nothing visible to push', () => {
  const before = { flight_id: 9, seat_no: '4D', status: 'HELD', held_by: 'K7Q2ZP', held_until: 'a' };
  const a = toLiveActions(T.seats, parseEnvelope(pgEvent('u', before, { ...before, held_until: 'b' })), T);
  assert.equal(a.seat, null);
});

test('new ACTIVE booking -> move the passenger to the new flight room + trip.changed', () => {
  const after = { id: 11, passenger_id: 1, flight_id: 9, seat_no: '4D', status: 'ACTIVE' };
  const a = toLiveActions(T.bookings, parseEnvelope(pgEvent('c', null, after)), T);
  assert.deepEqual(a.move, { passengerId: '1', flightId: '9' });
  assert.deepEqual(a.pushes, [{ room: 'passenger:1', type: 'trip.changed', data: { flightId: '9', seatNo: '4D' } }]);
});

test('old booking marked REBOOKED -> ignored (the new ACTIVE row carries the news)', () => {
  const before = { id: 3, passenger_id: 1, flight_id: 7, seat_no: '8C', status: 'ACTIVE' };
  const a = toLiveActions(T.bookings, parseEnvelope(pgEvent('u', before, { ...before, status: 'REBOOKED' })), T);
  assert.equal(a.move, null);
  assert.equal(a.pushes.length, 0);
});

test('MongoDB bag scan (Extended-JSON string, $date as number) -> bag.scanned to the owner', () => {
  const doc = { _id: { $oid: '6750aa000000000000000001' }, tag: 'SA101-0001', pnr: 'K7Q2ZP', flightNo: 'SA 101',
    stage: 'SECURITY', airport: 'COK', location: 'Belt 2', scannedAt: { $date: 1797060081000 } };
  const env = parseEnvelope(JSON.stringify({ op: 'c', after: JSON.stringify(doc), source: { ts_ms: Date.now() } }));
  const a = toLiveActions(T.bagScans, env, T);
  assert.equal(a.pushes[0].room, 'pnr:K7Q2ZP');
  assert.equal(a.pushes[0].type, 'bag.scanned');
  assert.equal(a.pushes[0].data.scannedAt, new Date(1797060081000).toISOString());
  assert.equal(a.pushes[0].data.stage, 'SECURITY');
});

test('MongoDB notification ($date as ISO string, relaxed mode) -> notification to the owner', () => {
  const doc = { _id: { $oid: '6750aa000000000000000002' }, pnr: 'K7Q2ZP', kind: 'DELAY', title: 'SA 101 delayed',
    body: 'New departure 14:30', createdAt: { $date: '2026-12-12T09:00:00Z' }, readAt: null };
  const env = parseEnvelope(JSON.stringify({ op: 'c', after: JSON.stringify(doc), source: { ts_ms: Date.now() } }));
  const [p] = toLiveActions(T.notifications, env, T).pushes;
  assert.deepEqual(p, { room: 'pnr:K7Q2ZP', type: 'notification',
    data: { id: '6750aa000000000000000002', kind: 'DELAY', title: 'SA 101 delayed', body: 'New departure 14:30', createdAt: '2026-12-12T09:00:00.000Z' } });
});

test('envelope edge cases: tombstone, schema wrapper, canonical numbers', () => {
  assert.equal(parseEnvelope(null), null);
  const wrapped = JSON.stringify({ schema: {}, payload: { op: 'c', after: { id: 1 }, source: { ts_ms: 5 } } });
  assert.equal(parseEnvelope(wrapped).committedAt, 5);
  assert.deepEqual(reviveEjson({ n: { $numberInt: '3' }, l: { $numberLong: '9' } }), { n: 3, l: 9 });
  assert.throws(() => parseEnvelope('{not json'));
});
