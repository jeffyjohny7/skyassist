import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { logger } from './logger.js';
import { client, connectMongo } from './db.js';
import { register, httpMetrics } from './metrics.js';
import { errorHandler } from './errors.js';
import { requireServiceToken } from './auth.js';
import { bags } from './routes/bags.js';
import { notifications } from './routes/notifications.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '32kb' }));
app.use(pinoHttp({
  logger,
  genReqId: (req) => req.headers['x-request-id'] || randomUUID(),
  autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/metrics' },
}));
app.use(httpMetrics);

app.get('/health', async (_req, res) => {
  try {
    await client.db('admin').command({ ping: 1 });
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'database unavailable' });
  }
});
app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

const api = express.Router();
api.use(requireServiceToken);
api.use(bags);           // GET /api/me/bags, POST /api/scans, POST /api/bags/retag
api.use(notifications);  // POST /api/notifications, GET /api/me/notifications, POST /api/me/notifications/read
app.use('/api', api);

app.use((_req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
app.use(errorHandler(logger));

async function main() {
  await connectMongo(logger);
  const server = app.listen(config.port, () => logger.info({ port: config.port }, 'baggage-service listening'));
  const shutdown = async (signal) => {
    logger.info({ signal }, 'shutting down');
    server.close();
    await client.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  logger.fatal({ err: err.message || err.code }, 'baggage-service failed to start');
  process.exit(1);
});
