import client from 'prom-client';

export const register = new client.Registry();
client.collectDefaultMetrics({ register });

export const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [register],
});
export const scansIngested = new client.Counter({ name: 'bag_scans_total', help: 'Bag scans received', labelNames: ['stage', 'outcome'], registers: [register] });
export const notificationsCreated = new client.Counter({ name: 'notifications_total', help: 'Passenger notifications created', labelNames: ['kind'], registers: [register] });

export function httpMetrics(req, res, next) {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : 'unmatched';
    end({ method: req.method, route, status: res.statusCode });
  });
  next();
}
