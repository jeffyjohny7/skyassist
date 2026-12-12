import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

/**
 * A voucher code is "V-<id>-<signature>". The signature is an HMAC of the id made with a
 * server-only secret, so nobody can invent a valid code by guessing ids.
 * The QR code shown in the app simply encodes this string.
 */
const sign = (id) => createHmac('sha256', config.voucherSecret).update(`voucher:${id}`).digest('hex').slice(0, 16);

export const voucherCode = (id) => `V-${id}-${sign(id)}`;

export function parseVoucherCode(code) {
  const m = /^V-(\d+)-([a-f0-9]{16})$/.exec(String(code ?? ''));
  if (!m) return null;
  const expected = Buffer.from(sign(m[1]));
  const given = Buffer.from(m[2]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? Number(m[1]) : null;
}
