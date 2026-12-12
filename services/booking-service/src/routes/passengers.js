import { Router } from 'express';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';
import { requirePassenger } from '../auth.js';
import { verifySchema } from '../validation.js';
import { getActiveBooking } from '../queries.js';

export const passengers = Router();

// Sign-in check used by the BFF: does this PNR + last name exist? (The BFF then issues a JWT.)
passengers.post('/auth/verify', async (req, res) => {
  const { pnr, lastName } = verifySchema.parse(req.body);
  const { rows } = await pool.query(
    'SELECT id, pnr, first_name, last_name FROM passengers WHERE pnr = $1 AND lower(last_name) = lower($2)',
    [pnr, lastName],
  );
  // Same answer for "no such PNR" and "wrong name": don't tell an attacker which part was right.
  if (!rows.length) throw new HttpError(401, 'INVALID_CREDENTIALS');
  const p = rows[0];
  res.json({ passengerId: p.id, pnr: p.pnr, firstName: p.first_name, lastName: p.last_name });
});

// The signed-in passenger's current booking, with its flight.
passengers.get('/me/booking', requirePassenger, async (req, res) => {
  const booking = await getActiveBooking(req.pnr);
  if (!booking) throw new HttpError(404, 'BOOKING_NOT_FOUND');
  res.json(booking);
});
