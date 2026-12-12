import client from 'prom-client';

export const register = new client.Registry();
client.collectDefaultMetrics({ register });

export const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds', help: 'HTTP request latency',
  labelNames: ['method', 'route', 'status'], buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5], registers: [register],
});
export const graphqlOps = new client.Counter({
  name: 'graphql_operations_total', help: 'GraphQL operations', labelNames: ['operation', 'outcome'], registers: [register],
});
export const graphqlDuration = new client.Histogram({
  name: 'graphql_operation_duration_seconds', help: 'GraphQL operation latency', labelNames: ['operation'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5], registers: [register],
});
export const cacheLookups = new client.Counter({
  name: 'cache_lookups_total', help: 'Redis cache lookups', labelNames: ['result'], registers: [register],
});
export const upstreamDuration = new client.Histogram({
  name: 'upstream_request_duration_seconds', help: 'BFF -> service latency', labelNames: ['service', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5], registers: [register],
});
export const circuitOpen = new client.Gauge({
  name: 'circuit_breaker_open', help: '1 while the circuit to a service is open', labelNames: ['service'], registers: [register],
});
export const authEvents = new client.Counter({
  name: 'auth_events_total', help: 'Sign-in outcomes', labelNames: ['role', 'outcome'], registers: [register],
});

const KNOWN = new Set(['/graphql', '/health', '/metrics', '/ws']);
export function httpMetrics(req, res, next) {
  const end = httpDuration.startTimer();
  const path = req.path;
  res.on('finish', () => end({ method: req.method, route: KNOWN.has(path) ? path : 'other', status: res.statusCode }));
  next();
}

// ---- Live push (step 4)
export const liveConnections = new client.Gauge({
  name: 'live_connections', help: 'Open WebSocket connections (signed in)', registers: [register],
});
export const liveMessages = new client.Counter({
  name: 'live_messages_sent_total', help: 'Messages pushed to apps', labelNames: ['type'], registers: [register],
});
export const cdcEvents = new client.Counter({
  name: 'cdc_events_total', help: 'Change events read from Kafka', labelNames: ['table', 'op'], registers: [register],
});
export const cdcEventAge = new client.Histogram({
  name: 'cdc_event_age_seconds', help: 'Database commit -> BFF processing delay',
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30], registers: [register],
});
