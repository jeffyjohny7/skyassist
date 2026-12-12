import { performance } from 'node:perf_hooks';

const VERSION_KEY = 'cache:flights:version';

/**
 * Cache-aside for live flight data (gates, open seat counts, seat maps).
 *  - Versioned keys: one INCR makes every cached flight entry stale at once.
 *  - Single-flight: if 1,000 passengers refresh on a cache miss at the same moment, only ONE call
 *    goes to the booking service; the other 999 wait for that same answer.
 *  - Redis down? Serve straight from the service: the cache speeds things up, it is never required.
 */
export function createCache(redis, { ttlSeconds, onLookup = () => {}, logger }) {
  const inFlight = new Map();

  async function getOrLoad(key, loader) {
    const t0 = performance.now();
    let fullKey = null;
    try {
      fullKey = `flights:v${(await redis.get(VERSION_KEY)) ?? '0'}:${key}`;
      const hit = await redis.get(fullKey);
      if (hit) {
        onLookup('hit');
        return { value: JSON.parse(hit), source: 'cache', latencyMs: performance.now() - t0 };
      }
      onLookup('miss');
    } catch (err) {
      onLookup('error');
      logger.warn({ err: err.message }, 'redis unavailable, bypassing cache');
    }

    const flightKey = fullKey ?? key;
    if (!inFlight.has(flightKey)) {
      inFlight.set(flightKey, (async () => {
        try {
          const value = await loader();
          if (fullKey) await redis.set(fullKey, JSON.stringify(value), 'EX', ttlSeconds).catch(() => {});
          return value;
        } finally {
          inFlight.delete(flightKey);
        }
      })());
    }
    const value = await inFlight.get(flightKey);
    return { value, source: 'database', latencyMs: performance.now() - t0 };
  }

  async function invalidate(reason) {
    try {
      await redis.incr(VERSION_KEY);
      logger.debug({ reason }, 'flight cache invalidated');
    } catch (err) {
      logger.warn({ err: err.message }, 'cache invalidation failed; entries expire by TTL');
    }
  }

  return { getOrLoad, invalidate };
}
