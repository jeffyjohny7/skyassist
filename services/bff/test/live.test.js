// Live push end to end: real HTTP server, real WebSocket clients, real signed tokens, real CDC consumer.
// Only Kafka itself is faked: the fake hands Debezium-shaped messages to the consumer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { createLiveHub } from '../src/live/hub.js';
import { startCdcConsumer } from '../src/live/cdc.js';
import { issueToken, readUser } from '../src/auth.js';

const quiet = { info() {}, warn() {}, debug() {}, error() {} };

function fakeKafka() {
  const f = { handler: null, failConnect: false };
  f.createKafka = () => ({
    consumer: () => ({
      events: { CRASH: 'crash' },
      on() {},
      async connect() { if (f.failConnect) throw new Error('connect ECONNREFUSED 127.0.0.1:9094'); },
      async subscribe(opts) { f.subscribed = opts; },
      async run({ eachMessage }) { f.handler = eachMessage; },
      async disconnect() {},
    }),
  });
  f.emit = (topic, value) => f.handler({ topic, partition: 0, message: { offset: '1', value: Buffer.from(value) } });
  return f;
}

// Same rule as src/index.js: rooms come from the token (here the "booking lookup" is a fixed map).
const FLIGHT_OF = { 1: '7', 4: '12' };
async function startStack(hubOptions = {}) {
  const server = http.createServer();
  const invalidations = [];
  const kafka = fakeKafka();
  const hub = createLiveHub({
    server, logger: quiet, authTimeoutMs: 200, ...hubOptions,
    authenticate: (token) => readUser(`Bearer ${token}`),
    roomsFor: async (u) => (u.role === 'OPS' ? ['ops', 'all'] : ['all', `pnr:${u.pnr}`, `passenger:${u.id}`, `flight:${FLIGHT_OF[u.id]}`]),
  });
  const cdc = startCdcConsumer({
    brokers: ['fake:9094'], topicPrefix: 'skyassist', groupId: 'bff-live-test', hub, logger: quiet,
    cache: { invalidate: (r) => invalidations.push(r) }, createKafka: kafka.createKafka, retryMs: 50, seatBatchMs: 50,
  });
  await new Promise((r) => server.listen(0, r));
  return {
    port: server.address().port, hub, cdc, kafka, invalidations,
    async close() { hub.close(); await cdc.stop(); server.close(); },
  };
}

function client(port, token, headers = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/live`, { headers });
    const inbox = [];
    const closed = new Promise((r) => ws.on('close', (code, reason) => r({ code, reason: reason.toString() })));
    ws.on('message', (d) => inbox.push(JSON.parse(d)));
    ws.on('open', () => {
      // eslint-disable-next-line security/detect-possible-timing-attacks -- not a secret comparison
      if (token !== undefined) ws.send(JSON.stringify({ type: 'auth', token }));
      resolve({ ws, inbox, closed });
    });
    ws.on('error', reject);
  });
}
async function until(fn, ms = 2000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(10); }
  throw new Error('timed out waiting');
}
const of = (inbox, type) => inbox.filter((m) => m.type === type);
const passengerToken = async (id, pnr, ttl = 60) => (await issueToken({ subject: id, role: 'PASSENGER', pnr, name: 'x' }, ttl)).token;
const now = () => Date.now();
const pg = (op, before, after, ts = now()) => JSON.stringify({ op, before, after, source: { ts_ms: ts } });
const flightRow = (id, gate) => ({ id, flight_no: `SA ${id}`, status: 'ON_TIME', gate, scheduled_dep: '2026-12-12T12:00:00Z', estimated_dep: '2026-12-12T12:00:00Z' });

test('each passenger hears only their own flight and bags; seat changes reach everyone in one batch', async () => {
  const s = await startStack();
  const asha = await client(s.port, await passengerToken(1, 'K7Q2ZP'));
  const arjun = await client(s.port, await passengerToken(4, 'T2R6BK'));
  await until(() => of(asha.inbox, 'ready').length && of(arjun.inbox, 'ready').length);

  await s.kafka.emit('skyassist.public.flights', pg('u', flightRow(7, 'B4'), flightRow(7, 'C7')));
  const bag = { _id: { $oid: '6750aa000000000000000001' }, tag: 'SA101-0001', pnr: 'K7Q2ZP', stage: 'LOADED', airport: 'COK', scannedAt: { $date: now() } };
  await s.kafka.emit('skyassist.skyassist.bag_scans', JSON.stringify({ op: 'c', after: JSON.stringify(bag), source: { ts_ms: now() } }));
  for (const seatNo of ['2F', '3A']) {
    await s.kafka.emit('skyassist.public.seats', pg('u', { flight_id: 9, seat_no: seatNo, status: 'AVAILABLE' }, { flight_id: 9, seat_no: seatNo, status: 'HELD', held_by: 'M3X9LT' }));
  }

  await until(() => of(asha.inbox, 'seats.changed').length && of(arjun.inbox, 'seats.changed').length);
  assert.equal(of(asha.inbox, 'flight.updated')[0].data.gate, 'C7');
  assert.equal(of(asha.inbox, 'bag.scanned')[0].data.stage, 'LOADED');
  assert.equal(of(arjun.inbox, 'flight.updated').length, 0, 'Arjun is on another flight');
  assert.equal(of(arjun.inbox, 'bag.scanned').length, 0, 'not his bag');
  assert.equal(of(arjun.inbox, 'seats.changed').length, 1, 'two seat changes arrive as one batch');
  assert.equal(of(arjun.inbox, 'seats.changed')[0].data.seats.length, 2);
  assert.ok(!JSON.stringify(arjun.inbox).includes('M3X9LT'), "the holder's PNR is never pushed");
  await until(() => s.invalidations.length);
  assert.equal(s.invalidations.length, 1, '3 cache-relevant changes -> one debounced invalidation');
  await s.close();
});

test('after rebooking, the passenger follows the new flight', async () => {
  const s = await startStack();
  const asha = await client(s.port, await passengerToken(1, 'K7Q2ZP'));
  await until(() => of(asha.inbox, 'ready').length);
  await s.kafka.emit('skyassist.public.bookings', pg('c', null, { id: 20, passenger_id: 1, flight_id: 9, seat_no: '4D', status: 'ACTIVE' }));
  await s.kafka.emit('skyassist.public.flights', pg('u', flightRow(7, 'B4'), flightRow(7, 'B5'))); // old flight
  await s.kafka.emit('skyassist.public.flights', pg('u', flightRow(9, 'B6'), flightRow(9, 'B8'))); // new flight
  await until(() => of(asha.inbox, 'flight.updated').length);
  await sleep(50);
  assert.deepEqual(of(asha.inbox, 'trip.changed')[0].data, { flightId: '9', seatNo: '4D' });
  assert.deepEqual(of(asha.inbox, 'flight.updated').map((m) => m.data.flightNo), ['SA 9']);
  await s.close();
});

test('ops staff see every flight change but no passenger alerts', async () => {
  const s = await startStack();
  const ops = await client(s.port, (await issueToken({ subject: 'ops', role: 'OPS' }, 60)).token);
  await until(() => of(ops.inbox, 'ready').length);
  await s.kafka.emit('skyassist.public.flights', pg('u', flightRow(12, 'A1'), flightRow(12, 'A2')));
  const note = { _id: { $oid: '6750aa000000000000000002' }, pnr: 'K7Q2ZP', kind: 'INFO', title: 't', body: 'b', createdAt: { $date: now() } };
  await s.kafka.emit('skyassist.skyassist.notifications', JSON.stringify({ op: 'c', after: JSON.stringify(note), source: { ts_ms: now() } }));
  await until(() => of(ops.inbox, 'flight.updated').length);
  await sleep(50);
  assert.equal(of(ops.inbox, 'notification').length, 0);
  await s.close();
});

test('old events (replayed after a restart) fix the cache but do not alert phones', async () => {
  const s = await startStack();
  const asha = await client(s.port, await passengerToken(1, 'K7Q2ZP'));
  await until(() => of(asha.inbox, 'ready').length);
  await s.kafka.emit('skyassist.public.flights', pg('u', flightRow(7, 'B4'), flightRow(7, 'C9'), now() - 5 * 60_000));
  await until(() => s.invalidations.length);
  assert.equal(of(asha.inbox, 'flight.updated').length, 0);
  await s.close();
});

test('an unreadable message is skipped and the stream keeps going', async () => {
  const s = await startStack();
  const asha = await client(s.port, await passengerToken(1, 'K7Q2ZP'));
  await until(() => of(asha.inbox, 'ready').length);
  await s.kafka.emit('skyassist.public.flights', '{broken');
  await s.kafka.emit('skyassist.public.flights', pg('u', flightRow(7, 'B4'), flightRow(7, 'D1')));
  await until(() => of(asha.inbox, 'flight.updated').length);
  await s.close();
});

test('security: bad token, no token, expired token, foreign origin, oversized message', async () => {
  const s = await startStack({ allowedOrigins: ['https://app.skyassist.example'] });

  const forged = await client(s.port, `${await passengerToken(1, 'K7Q2ZP')}x`);
  assert.equal((await forged.closed).code, 4401);
  assert.equal(of(forged.inbox, 'error')[0].data.code, 'INVALID_TOKEN');

  const silent = await client(s.port, undefined);
  assert.deepEqual(await silent.closed, { code: 4401, reason: 'auth timeout' });

  const shortLived = await client(s.port, await passengerToken(1, 'K7Q2ZP', 1));
  assert.equal((await shortLived.closed).code, 4401);
  assert.equal(of(shortLived.inbox, 'error')[0].data.code, 'TOKEN_EXPIRED');

  await assert.rejects(client(s.port, undefined, { origin: 'https://evil.example' }), /403/);

  const big = await client(s.port, undefined);
  big.ws.send('x'.repeat(10_000));
  assert.equal((await big.closed).code, 1009);
  await s.close();
});

test('Kafka down: the consumer reports "retrying", then connects when Kafka is back', async () => {
  const kafka = fakeKafka();
  kafka.failConnect = true;
  const hub = { publish() {}, moveToFlight() {} };
  const cdc = startCdcConsumer({ brokers: ['x'], topicPrefix: 'skyassist', groupId: 'g', hub, logger: quiet,
    cache: { invalidate() {} }, createKafka: kafka.createKafka, retryMs: 30 });
  await until(() => cdc.state.status === 'retrying');
  kafka.failConnect = false;
  await until(() => cdc.state.status === 'connected');
  assert.equal(kafka.subscribed.topics.length, 5);
  assert.equal(kafka.subscribed.fromBeginning, false);
  await cdc.stop();
});
