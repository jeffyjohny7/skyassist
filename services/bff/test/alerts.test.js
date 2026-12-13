import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import express from 'express';
import { createAlertsRouter, readActiveAlerts, toAlertEvent } from '../src/alerts.js';

const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const firing = {
  status: 'firing', fingerprint: 'abc123', startsAt: '2026-12-13T08:00:00Z',
  labels: { alertname: 'RebookingApiSlow', severity: 'critical' },
  annotations: { summary: 'Rebooking API is slow', description: 'p95 is 0.91s' },
};

function fakeRedis({ broken = false } = {}) {
  const store = new Map();
  const published = [];
  const fail = () => { if (broken) throw new Error('redis down'); };
  return {
    store, published,
    async hset(_k, f, v) { fail(); store.set(f, v); },
    async hdel(_k, f) { fail(); store.delete(f); },
    async hgetall() { fail(); return Object.fromEntries(store); },
    async publish(ch, msg) { fail(); published.push([ch, msg]); },
  };
}
async function serve(redis) {
  const subscriber = Object.assign(new EventEmitter(), { subscribe: async () => {} });
  const pushed = [];
  const hub = { publish: (room, type, data) => pushed.push({ room, type, data }) };
  const app = express();
  app.use(createAlertsRouter({ redis, subscriber, hub, token: 't0k3n', logger: quiet }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const post = (body, auth = 'Bearer t0k3n') => fetch(`http://localhost:${server.address().port}/internal/alerts`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) }, body: JSON.stringify(body),
  });
  return { post, subscriber, pushed, close: () => server.close() };
}

test('maps an Alertmanager alert to what the console shows', () => {
  assert.deepEqual(toAlertEvent(firing), {
    key: 'abc123', status: 'firing', alertname: 'RebookingApiSlow', severity: 'critical',
    summary: 'Rebooking API is slow', description: 'p95 is 0.91s', startsAt: '2026-12-13T08:00:00Z',
  });
});

test('only Alertmanager (with the token) may post alerts', async () => {
  const s = await serve(fakeRedis());
  assert.equal((await s.post({ alerts: [firing] }, null)).status, 401);
  assert.equal((await s.post({ alerts: [firing] }, 'Bearer wrong!')).status, 401);
  s.close();
});

test('firing -> stored + published to every BFF copy; resolved -> removed', async () => {
  const redis = fakeRedis();
  const s = await serve(redis);
  assert.equal((await s.post({ alerts: [firing] })).status, 200);
  assert.equal(redis.published[0][0], 'ops:alerts');
  assert.equal((await readActiveAlerts(redis)).length, 1);
  await s.post({ alerts: [{ ...firing, status: 'resolved' }] });
  assert.equal((await readActiveAlerts(redis)).length, 0);
  // what each BFF copy does when the Redis message arrives:
  s.subscriber.emit('message', 'ops:alerts', redis.published[0][1]);
  assert.deepEqual(s.pushed[0].room, 'ops');
  assert.equal(s.pushed[0].type, 'ops.alert');
  s.close();
});

test('Redis down: this copy still pushes the alert to its staff', async () => {
  const s = await serve(fakeRedis({ broken: true }));
  await s.post({ alerts: [firing] });
  assert.equal(s.pushed.length, 1);
  assert.equal(s.pushed[0].data.summary, 'Rebooking API is slow');
  assert.deepEqual(await readActiveAlerts(fakeRedis({ broken: true })), []);
  s.close();
});
