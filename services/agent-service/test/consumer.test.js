import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { startAgents } from '../src/consumer.js';

const quiet = { info() {}, warn() {}, debug() {}, error() {} };
function fakeKafka() {
  const f = { handler: null, sent: [] };
  f.createKafka = () => ({
    producer: () => ({ connect: async () => {}, disconnect: async () => {}, send: async (m) => { f.sent.push(m); } }),
    consumer: () => ({ events: {}, on() {}, connect: async () => {}, disconnect: async () => {}, subscribe: async (o) => { f.subscribed = o; }, run: async ({ eachMessage }) => { f.handler = eachMessage; } }),
  });
  f.emit = (topic, value) => f.handler({ topic, partition: 0, message: { offset: '7', key: null, value: Buffer.from(value) } });
  return f;
}
const flightEvent = JSON.stringify({ op: 'u', before: {}, after: { flight_no: 'SA 101' }, source: { ts_ms: 1 } });
async function start(handlers) {
  const k = fakeKafka();
  const a = startAgents({ brokers: ['x'], groupId: 'skyassist-agents', topicPrefix: 'skyassist', handlers, logger: quiet, backoffMs: 5, createKafka: k.createKafka });
  while (!k.handler) await sleep(5);
  return { k, a };
}

test('one shared group subscribes to flights, bookings and bag scans', async () => {
  const { k, a } = await start({});
  assert.deepEqual(k.subscribed.topics, ['skyassist.public.flights', 'skyassist.public.bookings', 'skyassist.skyassist.bag_scans']);
  await a.stop();
});

test('a temporary failure is retried and then succeeds', async () => {
  let calls = 0;
  const { k, a } = await start({ onFlightChange: async () => { calls += 1; if (calls < 3) throw Object.assign(new Error('503'), { retriable: true }); return {}; } });
  await k.emit('skyassist.public.flights', flightEvent);
  assert.equal(calls, 3);
  assert.equal(k.sent.length, 0);
  await a.stop();
});

test('a permanent failure goes to the dead-letter topic with the error', async () => {
  const { k, a } = await start({ onFlightChange: async () => { throw Object.assign(new Error('400 INVALID_INPUT'), { retriable: false }); } });
  await k.emit('skyassist.public.flights', flightEvent);
  assert.equal(k.sent[0].topic, 'skyassist.agents.dlq');
  assert.equal(k.sent[0].messages[0].headers['x-source-topic'], 'skyassist.public.flights');
  assert.equal(a.state.deadLettered, 1);
  await a.stop();
});

test('unreadable JSON is dead-lettered; snapshot rows are skipped', async () => {
  let called = false;
  const { k, a } = await start({ onFlightChange: async () => { called = true; } });
  await k.emit('skyassist.public.flights', '{oops');
  await k.emit('skyassist.public.flights', JSON.stringify({ op: 'r', after: {} }));
  assert.equal(k.sent.length, 1);
  assert.equal(called, false);
  await a.stop();
});
