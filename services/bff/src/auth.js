import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import { timingSafeEqual } from 'node:crypto';
import { GraphQLError } from 'graphql';
import { config } from './config.js';

const secret = new TextEncoder().encode(config.jwtSecret);
const ISSUER = 'skyassist-bff';
const AUDIENCE = 'skyassist-app';

/** Short-lived signed tokens. The PNR inside is the ONLY source of "who is this passenger". */
export async function issueToken({ subject, role, pnr, name }, ttl) {
  const expiresAt = new Date(Date.now() + ttl * 1000);
  const token = await new SignJWT({ role, pnr, name })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(subject))
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(secret);
  return { token, expiresAt: expiresAt.toISOString() };
}

/** Reads "Authorization: Bearer <token>". Returns the user, null (no token), or { error }. */
export async function readUser(authorization) {
  const m = /^Bearer (.+)$/.exec(authorization ?? '');
  if (!m) return null;
  try {
    const { payload } = await jwtVerify(m[1], secret, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] });
    return { id: payload.sub, role: payload.role, pnr: payload.pnr ?? null, name: payload.name ?? null, exp: payload.exp };
  } catch (err) {
    return { error: err instanceof joseErrors.JWTExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN' };
  }
}

// ---- Authorization guards used by resolvers
export function requirePassenger(ctx) {
  if (ctx.user?.error) throw new GraphQLError('Please sign in again', { extensions: { code: ctx.user.error } });
  if (ctx.user?.role !== 'PASSENGER' || !ctx.user.pnr) {
    throw new GraphQLError('Sign in with your booking reference first', { extensions: { code: 'UNAUTHENTICATED' } });
  }
  return ctx.user.pnr;
}

export function requireOps(ctx) {
  if (ctx.user?.role !== 'OPS') throw new GraphQLError('Staff only', { extensions: { code: 'FORBIDDEN' } });
}

export function checkOpsPassword(given) {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(config.opsPassword);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Sign-in rate limit stored in Redis: at most `max` attempts per key per window.
 * Stops anyone guessing PNRs. If Redis is down we allow the attempt (and log it).
 */
export async function rateLimit(redis, key, { max, windowSeconds }, logger) {
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSeconds);
    if (count > max) {
      throw new GraphQLError('Too many attempts. Wait a few minutes and try again.', { extensions: { code: 'RATE_LIMITED' } });
    }
  } catch (err) {
    if (err instanceof GraphQLError) throw err;
    logger.warn({ err: err.message }, 'rate limiter unavailable');
  }
}
