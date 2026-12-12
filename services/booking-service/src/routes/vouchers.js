import { Router } from 'express';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';
import { requirePassenger } from '../auth.js';
import { issueVoucherSchema, redeemSchema } from '../validation.js';
import { voucherCode, parseVoucherCode } from '../vouchers.js';
import { vouchersIssued } from '../metrics.js';

export const vouchers = Router();

const toVoucher = (r) => ({
  id: r.id,
  code: voucherCode(r.id), // what the QR code contains
  type: r.type,
  amount: Number(r.amount),
  currency: r.currency,
  status: r.status === 'ISSUED' && new Date(r.expires_at) < new Date() ? 'EXPIRED' : r.status,
  reason: r.reason,
  flightNo: r.flight_no,
  expiresAt: r.expires_at,
  createdAt: r.created_at,
  redeemedAt: r.redeemed_at,
});

const WITH_FLIGHT = `SELECT v.*, f.flight_no FROM vouchers v JOIN bookings b ON b.id = v.booking_id JOIN flights f ON f.id = b.flight_id`;

// Called by the agent service when a delay crosses the threshold. Idempotent: issuing twice returns the same voucher.
vouchers.post('/vouchers/issue', async (req, res) => {
  const { pnr, type, amount, reason, validHours } = issueVoucherSchema.parse(req.body);
  const inserted = await pool.query(
    `INSERT INTO vouchers (booking_id, type, amount, reason, expires_at)
     SELECT b.id, $2, $3, $4, now() + make_interval(hours => $5::int)
       FROM bookings b JOIN passengers p ON p.id = b.passenger_id
      WHERE p.pnr = $1 AND b.status = 'ACTIVE'
     ON CONFLICT (booking_id, type) DO NOTHING
     RETURNING id`,
    [pnr, type, amount, reason, validHours],
  );
  let id = inserted.rows[0]?.id;
  const created = Boolean(id);
  if (!id) {
    const existing = await pool.query(
      `SELECT v.id FROM vouchers v JOIN bookings b ON b.id = v.booking_id JOIN passengers p ON p.id = b.passenger_id
        WHERE p.pnr = $1 AND b.status = 'ACTIVE' AND v.type = $2`,
      [pnr, type],
    );
    id = existing.rows[0]?.id;
    if (!id) throw new HttpError(404, 'BOOKING_NOT_FOUND');
  }
  if (created) vouchersIssued.inc({ type });
  const { rows } = await pool.query(`${WITH_FLIGHT} WHERE v.id = $1`, [id]);
  res.status(created ? 201 : 200).json({ created, voucher: toVoucher(rows[0]) });
});

// The signed-in passenger's vouchers (across all their bookings).
vouchers.get('/me/vouchers', requirePassenger, async (req, res) => {
  const { rows } = await pool.query(
    `${WITH_FLIGHT} JOIN passengers p ON p.id = b.passenger_id WHERE p.pnr = $1 ORDER BY v.created_at DESC`,
    [req.pnr],
  );
  res.json(rows.map(toVoucher));
});

// Used at the food court / hotel desk when the QR code is scanned. Works exactly once.
vouchers.post('/vouchers/redeem', async (req, res) => {
  const { code } = redeemSchema.parse(req.body);
  const id = parseVoucherCode(code);
  if (!id) throw new HttpError(400, 'INVALID_CODE', 'This voucher code is not genuine');
  const { rows } = await pool.query(
    `UPDATE vouchers SET status = 'REDEEMED', redeemed_at = now()
      WHERE id = $1 AND status = 'ISSUED' AND expires_at > now()
      RETURNING id`,
    [id],
  );
  if (!rows.length) {
    const v = (await pool.query('SELECT status, expires_at FROM vouchers WHERE id = $1', [id])).rows[0];
    if (!v) throw new HttpError(404, 'VOUCHER_NOT_FOUND');
    throw new HttpError(409, v.status === 'REDEEMED' ? 'ALREADY_REDEEMED' : 'EXPIRED');
  }
  const fresh = await pool.query(`${WITH_FLIGHT} WHERE v.id = $1`, [id]);
  res.json(toVoucher(fresh.rows[0]));
});
