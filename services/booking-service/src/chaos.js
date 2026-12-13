import { Router } from 'express';
import { z } from 'zod';
import { config } from './config.js';

/**
 * Demo-only fault injection: make the rebooking routes slow on purpose, to prove the alert fires
 * ("alert ops staff if the rebooking APIs slow down"). Behind the service token like all of /api,
 * and refused outright in production.
 */
const state = { latencyMs: 0 };
const REBOOKING_ROUTES = [/^\/me\/holds$/, /^\/me\/rebook$/, /^\/flights\/[^/]+\/(alternatives|seats)$/];

export function chaosDelay(req, _res, next) {
  if (!state.latencyMs || !REBOOKING_ROUTES.some((r) => r.test(req.path))) return next();
  return setTimeout(next, state.latencyMs);
}

export const chaos = Router();
chaos.get('/chaos', (_req, res) => res.json(state));
chaos.put('/chaos', (req, res) => {
  if (config.production) return res.status(403).json({ error: 'CHAOS_DISABLED_IN_PRODUCTION' });
  const { latencyMs } = z.object({ latencyMs: z.number().int().min(0).max(3000) }).parse(req.body);
  state.latencyMs = latencyMs;
  return res.json(state);
});
