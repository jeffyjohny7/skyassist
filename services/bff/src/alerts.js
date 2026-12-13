import { timingSafeEqual } from 'node:crypto';
import express from 'express';

/**
 * Prometheus -> Alertmanager -> BFF -> staff console (the brief's "alert ops staff if the rebooking APIs slow down").
 *
 * Alertmanager POSTs firing / resolved alerts to /internal/alerts with a bearer token. The BFF keeps the
 * active set in Redis and PUBLISHes every change on a Redis channel. Every BFF copy subscribes and pushes
 * the change to ITS staff sockets, so it doesn't matter which copy Alertmanager happened to call.
 * Redis down? This copy still pushes to its own staff, and the console shows the alert.
 */
const CHANNEL = 'ops:alerts';
const ACTIVE = 'ops:alerts:active';

export async function readActiveAlerts(redis) {
  try {
    return Object.values(await redis.hgetall(ACTIVE)).map((v) => JSON.parse(v));
  } catch {
    return [];
  }
}

export function toAlertEvent(a) {
  return {
    key: a.fingerprint ?? a.labels?.alertname,
    status: a.status === 'resolved' ? 'resolved' : 'firing',
    alertname: a.labels?.alertname ?? 'Alert',
    severity: a.labels?.severity ?? 'warning',
    summary: a.annotations?.summary ?? a.labels?.alertname ?? 'Alert',
    description: a.annotations?.description ?? '',
    startsAt: a.startsAt ?? null,
  };
}

export function createAlertsRouter({ redis, subscriber, hub, token, logger }) {
  subscriber.on('message', (_channel, msg) => {
    try { hub.publish('ops', 'ops.alert', JSON.parse(msg)); } catch { /* ignore malformed */ }
  });
  subscriber.subscribe(CHANNEL).catch((err) => logger.warn({ err: err.message }, 'alerts: could not subscribe to Redis'));

  const expected = Buffer.from(`Bearer ${token}`);
  const authorized = (header) => {
    const got = Buffer.from(String(header ?? ''));
    return got.length === expected.length && timingSafeEqual(got, expected);
  };

  const router = express.Router();
  router.post('/internal/alerts', express.json({ limit: '256kb' }), async (req, res) => {
    if (!authorized(req.headers.authorization)) return res.status(401).json({ error: 'UNAUTHORIZED' });
    const alerts = Array.isArray(req.body?.alerts) ? req.body.alerts.slice(0, 100) : [];
    for (const raw of alerts) {
      const e = toAlertEvent(raw);
      if (!e.key) continue;
      if (e.status === 'firing') logger.error({ alert: e.alertname }, `ALERT firing: ${e.summary}`);
      else logger.info({ alert: e.alertname }, `ALERT resolved: ${e.summary}`);
      try {
        if (e.status === 'firing') await redis.hset(ACTIVE, e.key, JSON.stringify(e));
        else await redis.hdel(ACTIVE, e.key);
        await redis.publish(CHANNEL, JSON.stringify(e));
      } catch {
        hub.publish('ops', 'ops.alert', e);
      }
    }
    return res.json({ received: alerts.length });
  });
  return router;
}
