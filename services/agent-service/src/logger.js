import pino from 'pino';
import { config } from './config.js';

const mask = (v) => (typeof v === 'string' && v.length > 2 ? `${v.slice(0, 2)}****` : '[redacted]');

// PNRs are personal data: logs only ever show the first two characters.
export const logger = pino({
  level: config.logLevel,
  base: { svc: 'agents' },
  redact: { paths: ['pnr', '*.pnr', 'passengers[*].pnr'], censor: mask },
});
