import http from 'node:http';
import { randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { Redis } from 'ioredis';
import { createYoga, createSchema } from 'graphql-yoga';
import { getOperationAST } from 'graphql';
import { config } from './config.js';
import { logger } from './logger.js';
import { register, httpMetrics, graphqlOps, graphqlDuration, cacheLookups } from './metrics.js';
import { createServiceClient } from './clients.js';
import { createCache } from './cache.js';
import { readUser } from './auth.js';
import { typeDefs } from './schema/typeDefs.js';
import { buildResolvers } from './schema/resolvers.js';
import { createLiveHub } from './live/hub.js';
import { startCdcConsumer } from './live/cdc.js';
import { createAlertsRouter, readActiveAlerts } from './alerts.js';

// ---- dependencies
const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
redis.on('error', (err) => logger.debug({ err: err.message }, 'redis error'));
const cache = createCache(redis, { ttlSeconds: config.cacheTtlSeconds, onLookup: (result) => cacheLookups.inc({ result }), logger });
const booking = createServiceClient('booking-service', config.bookingUrl, logger);
const baggage = createServiceClient('baggage-service', config.baggageUrl, logger);

// ---- metrics for every GraphQL operation (name, outcome, duration)
const metricsPlugin = {
  onExecute({ args }) {
    const op = getOperationAST(args.document, args.operationName);
    const operation = op?.name?.value ?? op?.operation ?? 'anonymous';
    const end = graphqlDuration.startTimer({ operation });
    return {
      onExecuteDone({ result }) {
        end();
        graphqlOps.inc({ operation, outcome: result?.errors?.length ? 'error' : 'success' });
      },
    };
  },
};

const yoga = createYoga({
  schema: createSchema({ typeDefs, resolvers: buildResolvers({ booking, baggage, cache, redis, logger, activeAlerts: () => readActiveAlerts(redis) }) }),
  graphqlEndpoint: '/graphql',
  graphiql: !config.production,          // the in-browser explorer only outside production
  landingPage: false,
  cors: { origin: config.corsOrigin === '*' ? '*' : config.corsOrigin.split(','), methods: ['GET', 'POST', 'OPTIONS'] },
  plugins: [metricsPlugin],
  logging: false,
  // Built per request: who is calling (from the token), request id, client IP.
  context: async ({ req }) => ({
    user: await readUser(req.headers.authorization),
    reqId: req.id,
    ip: req.ip,
  }),
});

// ---- HTTP server
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind the Codespaces / cloud proxy: read the real client IP
app.use(pinoHttp({
  logger,
  genReqId: (req) => req.headers['x-request-id'] || randomUUID(),
  autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/metrics' },
}));
app.use(httpMetrics);
app.use('/graphql', yoga);
app.use(helmet());

app.get('/health', async (_req, res) => {
  const redisOk = await redis.ping().then(() => true).catch(() => false);
  res.json({ status: 'ok', redis: redisOk, live: { kafka: cdc?.state.status ?? 'disabled', ...hub.stats() } });
});
app.get('/metrics', async (_req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

const server = http.createServer(app);

// ---- Live push (step 4): WebSockets at /live, fed by Debezium events from Kafka
const hub = createLiveHub({
  server,
  logger,
  allowedOrigins: config.corsOrigin.split(','),
  authenticate: async (token) => {
    const user = await readUser(`Bearer ${token}`);
    if (user && !user.error && !(user.role === 'OPS' || (user.role === 'PASSENGER' && user.pnr))) return { error: 'FORBIDDEN' };
    return user;
  },
  // The server decides what each caller may hear, from the token alone.
  roomsFor: async (user) => {
    if (user.role === 'OPS') return ['ops', 'all'];
    const rooms = ['all', `pnr:${user.pnr}`, `passenger:${user.id}`];
    try {
      const mine = await booking('GET', '/api/me/booking', { pnr: user.pnr, route: '/api/me/booking' });
      if (mine?.flight?.id) rooms.push(`flight:${mine.flight.id}`);
    } catch (err) {
      logger.warn({ err: err.message }, 'live: booking lookup failed; flight updates start after the next change');
    }
    return rooms;
  },
});

// ---- Alerts (step 7): Alertmanager -> /internal/alerts -> Redis pub/sub -> every BFF copy -> staff consoles
const subscriber = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
subscriber.on('error', (err) => logger.debug({ err: err.message }, 'redis subscriber error'));
app.use(createAlertsRouter({ redis, subscriber, hub, token: config.alertWebhookToken, logger }));

const cdc = config.liveEnabled
  ? startCdcConsumer({
    brokers: config.kafkaBrokers,
    topicPrefix: config.cdcTopicPrefix,
    groupId: `bff-live-${config.instanceId}`,
    maxEventAgeMs: config.liveMaxEventAgeMs,
    hub,
    cache,
    logger,
  })
  : null;

server.listen(config.port, () => logger.info({ port: config.port }, 'bff listening: GraphQL at /graphql, live updates at /live'));

const shutdown = async (signal) => {
  logger.info({ signal }, 'shutting down');
  hub.close();
  await cdc?.stop();
  server.close();
  subscriber.quit().catch(() => {});
  redis.quit().finally(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
