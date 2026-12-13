import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { logger } from './logger.js';
import { pool } from './db.js';
import { migrate } from './migrate.js';
import { register, httpMetrics } from './metrics.js';
import { errorHandler } from './errors.js';
import { requireServiceToken } from './auth.js';
import { passengers } from './routes/passengers.js';
import { flights } from './routes/flights.js';
import { rebooking } from './routes/rebooking.js';
import { vouchers } from './routes/vouchers.js';
import { bookings } from './routes/bookings.js';
import { chaos, chaosDelay } from './chaos.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '32kb' }));
app.use(pinoHttp({
  logger,
  genReqId: (req) => req.headers['x-request-id'] || randomUUID(), // one id across BFF + services
  autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/metrics' },
}));
app.use(httpMetrics);

// Open endpoints for the platform (health checks, Prometheus)
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'database unavailable' });
  }
});
app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

// Everything under /api is private: callers must present the service token.
const api = express.Router();
api.use(requireServiceToken);
api.use(chaosDelay);             // demo-only slowdown of rebooking routes (off unless switched on)
api.use(chaos);                  // GET/PUT /api/chaos (refused in production)
api.use(passengers);           // POST /api/auth/verify, GET /api/me/booking
api.use('/flights', flights);  // GET /api/flights, /:no, /:no/alternatives, /:no/seats, /:no/passengers, PATCH /:no
api.use(rebooking);            // POST /api/me/holds, POST /api/me/rebook
api.use(vouchers);             // POST /api/vouchers/issue, GET /api/me/vouchers, POST /api/vouchers/redeem
api.use(bookings);             // GET /api/bookings/:id (agents)
app.use('/api', api);

app.use((_req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
app.use(errorHandler(logger));

// Expired holds go back on sale every 30 s, so every screen sees the seat free up (via CDC in step 4).
async function releaseExpiredHolds() {
  try {
    const { rowCount } = await pool.query(
      `UPDATE seats SET status = 'AVAILABLE', held_by = NULL, held_until = NULL
        WHERE status = 'HELD' AND held_until < now()`,
    );
    if (rowCount) logger.info({ released: rowCount }, 'expired seat holds released');
  } catch (err) {
    logger.warn({ err: err.message }, 'could not release expired holds');
  }
}

// Postgres may still be starting (e.g. right after `docker compose up`): retry instead of crashing.
async function migrateWithRetry(attempts = 15) {
  for (let i = 1; ; i += 1) {
    try {
      return await migrate(pool, logger);
    } catch (err) {
      if (i >= attempts || !['ECONNREFUSED', '57P03', 'ENOTFOUND'].includes(err.cause?.code ?? err.code)) throw err;
      logger.warn({ attempt: i }, 'postgres not ready yet, retrying in 2 s');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function main() {
  await migrateWithRetry();
  const server = app.listen(config.port, () => logger.info({ port: config.port }, 'booking-service listening'));
  const timer = setInterval(releaseExpiredHolds, 30_000);

  const shutdown = async (signal) => {
    logger.info({ signal }, 'shutting down');
    clearInterval(timer);
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err: err.message || err.code }, 'booking-service failed to start');
  process.exit(1);
});
