import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDisruptionAgent } from '../src/agents/disruption.js';
import { createRebookingAgent } from '../src/agents/rebooking.js';
import { createBagAgent } from '../src/agents/bags.js';

const quiet = { info() {}, warn() {}, debug() {}, error() {} };
const P = { mealAfterMinutes: 120, hotelAfterMinutes: 240, mealAmount: 800, hotelAmount: 4500 };
const at = (min) => new Date(Date.UTC(2026, 11, 12, 13, 30) + min * 60_000).toISOString();

// Fake services that record every call and answer like the real ones.
function fakes(routes) {
  const calls = [];
  const make = (name) => async (method, path, opts = {}) => {
    calls.push({ svc: name, method, path, ...opts });
    const key = `${method} ${path}`;
    const hit = Object.entries(routes).find(([k]) => key.startsWith(k));
    return hit ? (typeof hit[1] === 'function' ? hit[1](opts) : hit[1]) : {};
  };
  return { calls, booking: make('booking'), baggage: make('baggage') };
}

test('disruption: every passenger gets a meal voucher and one message; PNRs never reach the writer', async () => {
  const f = fakes({
    'GET /api/flights/SA%20101/passengers': [{ pnr: 'K7Q2ZP', firstName: 'Asha', bookingId: 1 }, { pnr: 'M3X9LT', firstName: 'Rahul', bookingId: 2 }],
    'GET /api/flights/SA%20101/alternatives': [{ flightNo: 'SA 105', estimatedDep: at(240), seatsOpen: 0 }, { flightNo: 'SA 103', estimatedDep: at(120), seatsOpen: 5 }],
    'POST /api/vouchers/issue': { created: true, voucher: {} },
  });
  const seen = [];
  const agent = createDisruptionAgent({ ...f, policy: P, logger: quiet, write: async (facts) => { seen.push(facts); return { title: 't', body: 'b', source: 'template' }; } });
  const before = { flight_no: 'SA 101', status: 'ON_TIME', scheduled_dep: at(0), estimated_dep: at(0) };
  const result = await agent({ op: 'u', before, after: { ...before, status: 'DELAYED', estimated_dep: at(150) } });

  assert.deepEqual(result, { flightNo: 'SA 101', level: 1, passengers: 2 });
  const vouchers = f.calls.filter((c) => c.path === '/api/vouchers/issue');
  assert.deepEqual(vouchers.map((c) => [c.body.pnr, c.body.type, c.body.amount]), [['K7Q2ZP', 'MEAL', 800], ['M3X9LT', 'MEAL', 800]]);
  const notes = f.calls.filter((c) => c.path === '/api/notifications');
  assert.deepEqual(notes.map((c) => c.body.dedupeKey).sort(), ['care:SA 101:1:K7Q2ZP', 'care:SA 101:1:M3X9LT']);
  assert.deepEqual(seen[0].alternatives.map((a) => a.flightNo), ['SA 103'], 'sold-out SA 105 is not offered');
  assert.ok(!JSON.stringify(seen).includes('K7Q2ZP'), 'no PNR in what the LLM could see');
});

test('disruption: no new care level -> no calls at all', async () => {
  const f = fakes({});
  const agent = createDisruptionAgent({ ...f, policy: P, logger: quiet, write: async () => ({}) });
  const before = { flight_no: 'SA 101', status: 'DELAYED', scheduled_dep: at(0), estimated_dep: at(150) };
  assert.deepEqual(await agent({ op: 'u', before, after: { ...before, gate: 'C7' } }), { skipped: 'no new care level' });
  assert.equal(f.calls.length, 0);
});

test('rebooking: bags move to the new flight and the passenger is told', async () => {
  const f = fakes({
    'GET /api/bookings/12': { id: 12, pnr: 'K7Q2ZP', flightNo: 'SA 103', seatNo: '2F' },
    'POST /api/bags/retag': { moved: 2, flightNo: 'SA 103' },
  });
  const agent = createRebookingAgent({ ...f, logger: quiet });
  assert.deepEqual(await agent({ op: 'c', after: { id: 12, status: 'ACTIVE', rebooked_from: 3 } }), { bookingId: 12, bagsMoved: 2 });
  assert.deepEqual(f.calls.find((c) => c.path === '/api/bags/retag').body, { pnr: 'K7Q2ZP', flightNo: 'SA 103' });
  const note = f.calls.find((c) => c.path === '/api/notifications').body;
  assert.equal(note.title, "You're on SA 103");
  assert.match(note.body, /2 checked bags have been moved to SA 103/);
  assert.equal(note.dedupeKey, 'rebook:12');
});

test('rebooking: a first booking (no rebooked_from) is ignored', async () => {
  const f = fakes({});
  const agent = createRebookingAgent({ ...f, logger: quiet });
  assert.ok((await agent({ op: 'c', after: { id: 1, status: 'ACTIVE', rebooked_from: null } })).skipped);
  assert.equal(f.calls.length, 0);
});

test('bags: a scan alerts the owner; LOADED on the wrong flight raises a mismatch alert', async () => {
  const f = fakes({ 'GET /api/me/booking': { flight: { flightNo: 'SA 103' } } });
  const agent = createBagAgent({ ...f, logger: quiet });
  const scan = { scanId: 'SA101-0001:LOADED:COK', tag: 'SA101-0001', pnr: 'K7Q2ZP', flightNo: 'SA 101', stage: 'LOADED', airport: 'COK' };
  assert.deepEqual(await agent({ op: 'c', after: scan }), { tag: 'SA101-0001', mismatch: true });
  const notes = f.calls.filter((c) => c.path === '/api/notifications').map((c) => c.body);
  assert.deepEqual(notes.map((n) => n.title), ['Bag on board', 'Bag on a different flight']);
  assert.equal(f.calls.find((c) => c.path === '/api/me/booking').pnr, 'K7Q2ZP', 'PNR goes in a header, not the URL');
});
