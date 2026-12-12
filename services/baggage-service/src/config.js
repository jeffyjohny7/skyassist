export const config = {
  port: Number(process.env.PORT ?? 4102),
  // directConnection: talk straight to our single Mongo node (needed outside Docker, see docker-compose.yml)
  mongoUrl: process.env.MONGO_URL ?? 'mongodb://localhost:27017/?directConnection=true',
  mongoDb: process.env.MONGO_DB ?? 'skyassist',
  serviceToken: process.env.SERVICE_TOKEN ?? 'dev-service-token-change-me',
  logLevel: process.env.LOG_LEVEL ?? 'info',
};

if (process.env.NODE_ENV === 'production' && config.serviceToken.startsWith('dev-')) {
  throw new Error('Refusing to start in production with a development service token');
}
