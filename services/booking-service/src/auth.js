import { timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { HttpError } from './errors.js';

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * This service is private: only the BFF and the agent service may call it.
 * They prove it with a shared service token (production: mTLS / service mesh).
 */
export function requireServiceToken(req, _res, next) {
  if (!safeEqual(req.get('x-service-token'), config.serviceToken)) {
    return next(new HttpError(401, 'UNAUTHORIZED', 'missing or wrong service token'));
  }
  next();
}

/**
 * "Who is the passenger?" The BFF verifies the passenger's JWT and forwards their PNR in the
 * x-pnr header. PNRs never travel in URLs, because URLs end up in logs.
 */
export function requirePassenger(req, _res, next) {
  const pnr = String(req.get('x-pnr') ?? '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(pnr)) return next(new HttpError(401, 'NO_PASSENGER', 'x-pnr header missing'));
  req.pnr = pnr;
  next();
}
