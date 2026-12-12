import pino from 'pino';
import { config } from './config.js';

// PNRs and names are personal data: they are masked in every log line ("K7****").
const mask = (value) => (typeof value === 'string' && value.length > 2 ? `${value.slice(0, 2)}****` : '[redacted]');

export const logger = pino({
  level: config.logLevel,
  base: { svc: 'baggage-service' },
  redact: {
    paths: [
      'pnr', '*.pnr', 'lastName', '*.lastName',
      'req.headers.authorization', 'req.headers["x-service-token"]', 'req.headers["x-pnr"]',
    ],
    censor: mask,
  },
});
