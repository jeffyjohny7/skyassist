import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCache } from '../src/cache.js';

const quiet = { warn() {}, debug() {} };
function fakeRedis({ broken = false } = {}) {
  const m = new Map();
  const guard = () => { if (broken) throw new Error('down'); };
  return {
    get: async (k) => { guard(); return m.get(k) ?? null; },
    set: async (k, v) => { guard(); m.set(k, v); return 'OK'; },
    incr: async (k) => { guard(); const n = Number(m.get(k) ?? 0) + 1; m.set(k, String(n)); return n; },
  };
}

test('miss loads once, then hits; invalidation forces a reload', async () => {
  const cache = createCache(fakeRedis(), { ttlSeconds: 30, logger: quiet });
  let loads = 0;
  const load = async () => { loads += 1; return { n: loads }; };
  assert.equal((await cache.getOrLoad('k', load)).source, 'database');
  assert.equal((await cache.getOrLoad('k', load)).source, 'cache');
  await cache.invalidate('test');
  assert.equal((await cache.getOrLoad('k', load)).value.n, 2);
});

test('single-flight: 100 simultaneous misses cause ONE upstream call', async () => {
  const cache = createCache(fakeRedis(), { ttlSeconds: 30, logger: quiet });
  let calls = 0;
  const slow = () => new Promise((r) => { calls += 1; setTimeout(() => r({ ok: true }), 50); });
  const results = await Promise.all(Array.from({ length: 100 }, () => cache.getOrLoad('busy', slow)));
  assert.equal(calls, 1);
  assert.ok(results.every((r) => r.value.ok));
});

test('redis down: still answers from the source', async () => {
  const cache = createCache(fakeRedis({ broken: true }), { ttlSeconds: 30, logger: quiet });
  const r = await cache.getOrLoad('k', async () => 'fresh');
  assert.equal(r.value, 'fresh');
});
