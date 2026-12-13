// All settings come from environment variables, with safe defaults for local development.
export const config = {
  port: Number(process.env.PORT ?? 4101),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://skyassist:skyassist@localhost:5432/skyassist',
  serviceToken: process.env.SERVICE_TOKEN ?? 'dev-service-token-change-me',
  voucherSecret: process.env.VOUCHER_SECRET ?? 'dev-voucher-secret-change-me',
  holdMinutes: Number(process.env.SEAT_HOLD_MINUTES ?? 3),
  logLevel: process.env.LOG_LEVEL ?? 'info',
  production: process.env.NODE_ENV === 'production',
};

if (process.env.NODE_ENV === 'production' && (config.serviceToken.startsWith('dev-') || config.voucherSecret.startsWith('dev-'))) {
  throw new Error('Refusing to start in production with development secrets');
}
