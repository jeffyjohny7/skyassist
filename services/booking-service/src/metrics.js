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

// Business metrics: what ops staff actually care about
export const seatHolds = new client.Counter({ name: 'seat_holds_total', help: 'Seat hold attempts', labelNames: ['outcome'], registers: [register] });
export const rebookings = new client.Counter({ name: 'rebookings_total', help: 'Rebooking attempts', labelNames: ['outcome'], registers: [register] });
export const vouchersIssued = new client.Counter({ name: 'vouchers_issued_total', help: 'Vouchers issued', labelNames: ['type'], registers: [register] });

export function httpMetrics(req, res, next) {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : 'unmatched';
    end({ method: req.method, route, status: res.statusCode });
  });
  next();
}
