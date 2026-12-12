import pino from 'pino';
import { config } from './config.js';

const mask = (v) => (typeof v === 'string' && v.length > 2 ? `${v.slice(0, 2)}****` : '[redacted]');

export const logger = pino({
  level: config.logLevel,
  base: { svc: 'bff' },
  redact: {
    paths: ['pnr', '*.pnr', 'lastName', '*.lastName', 'token', '*.token', 'password', '*.password',
      'req.headers.authorization', 'req.headers.cookie'],
    censor: mask,
  },
});
