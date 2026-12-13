import os from 'node:os';

export const config = {
  port: Number(process.env.PORT ?? 4000),
  bookingUrl: process.env.BOOKING_URL ?? 'http://localhost:4101',
  baggageUrl: process.env.BAGGAGE_URL ?? 'http://localhost:4102',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  serviceToken: process.env.SERVICE_TOKEN ?? 'dev-service-token-change-me',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-jwt-secret-change-me-to-32-chars-min',
  // Shared with Alertmanager (infra/alertmanager/alertmanager.yml) so only it can post alerts
  alertWebhookToken: process.env.ALERT_WEBHOOK_TOKEN ?? 'dev-alert-token-change-me',
  opsPassword: process.env.OPS_PASSWORD ?? 'ops-demo-password',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  cacheTtlSeconds: Number(process.env.CACHE_TTL_SECONDS ?? 30),
  // Live push (step 4): Kafka topics written by Debezium, fanned out over WebSockets at /live
  liveEnabled: process.env.LIVE_ENABLED !== 'false',
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? 'localhost:9094').split(','),
  cdcTopicPrefix: process.env.CDC_TOPIC_PREFIX ?? 'skyassist',
  instanceId: process.env.INSTANCE_ID ?? os.hostname(),
  liveMaxEventAgeMs: Number(process.env.LIVE_MAX_EVENT_AGE_MS ?? 60_000),
  production: process.env.NODE_ENV === 'production',
  logLevel: process.env.LOG_LEVEL ?? 'info',
};

if (config.production && [config.serviceToken, config.jwtSecret, config.opsPassword, config.alertWebhookToken].some((s) => s.includes('dev-') || s.includes('demo'))) {
  throw new Error('Refusing to start in production with development secrets');
}
