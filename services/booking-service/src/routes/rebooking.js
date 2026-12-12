import { Router } from 'express';
import { withTransaction } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { requirePassenger } from '../auth.js';
import { seatChoiceSchema } from '../validation.js';
import { seatHolds, rebookings } from '../metrics.js';
import { getActiveBooking } from '../queries.js';

export const rebooking = Router();

const CURRENT_BOOKING = `
  SELECT b.id, b.passenger_id, b.flight_id, b.seat_no, f.origin, f.destination
    FROM bookings b
    JOIN passengers p ON p.id = b.passenger_id
    JOIN flights f ON f.id = b.flight_id
   WHERE p.pnr = $1 AND b.status = 'ACTIVE'
     FOR UPDATE OF b`; // lock this booking row until the transaction ends

/**
 * Step 1 of rebooking: HOLD a seat for a few minutes (like BookMyShow).
 * The UPDATE only succeeds if the seat is still free, so two people can never hold the same seat.
 */
rebooking.post('/me/holds', requirePassenger, async (req, res) => {
  const { flightNo, seatNo } = seatChoiceSchema.parse(req.body);
  try {
    const hold = await withTransaction(async (db) => {
      const cur = (await db.query(CURRENT_BOOKING, [req.pnr])).rows[0];
      if (!cur) throw new HttpError(404, 'BOOKING_NOT_FOUND');

      const target = (await db.query('SELECT id, origin, destination, status FROM flights WHERE flight_no = $1', [flightNo])).rows[0];
      if (!target) throw new HttpError(404, 'FLIGHT_NOT_FOUND');
      const sameRoute = target.origin === cur.origin && target.destination === cur.destination;
      if (target.id === cur.flight_id || !sameRoute || ['CANCELLED', 'DEPARTED'].includes(target.status)) {
        throw new HttpError(422, 'NOT_AN_ALTERNATIVE', 'Pick a seat on another open flight on your route');
      }

      // One hold per passenger: let go of any other seat they were holding.
      await db.query(
        `UPDATE seats SET status = 'AVAILABLE', held_by = NULL, held_until = NULL
          WHERE held_by = $1 AND status = 'HELD' AND NOT (flight_id = $2 AND seat_no = $3)`,
        [req.pnr, target.id, seatNo],
      );

      // The atomic grab: free seat, expired hold, or already mine -> mine for N minutes.
      const { rows } = await db.query(
        `UPDATE seats SET status = 'HELD', held_by = $3, held_until = now() + make_interval(mins => $4::int)
          WHERE flight_id = $1 AND seat_no = $2
            AND (status = 'AVAILABLE' OR (status = 'HELD' AND (held_until < now() OR held_by = $3)))
          RETURNING seat_no, held_until`,
        [target.id, seatNo, req.pnr, config.holdMinutes],
      );
      if (!rows.length) {
        const exists = await db.query('SELECT 1 FROM seats WHERE flight_id = $1 AND seat_no = $2', [target.id, seatNo]);
        if (!exists.rows.length) throw new HttpError(404, 'SEAT_NOT_FOUND');
        throw new HttpError(409, 'SEAT_TAKEN', 'Someone just took this seat. Pick another one.');
      }
      return { flightNo, seatNo: rows[0].seat_no, heldUntil: rows[0].held_until };
    });
    seatHolds.inc({ outcome: 'held' });
    req.log.info({ flightNo, seatNo }, 'seat held');
    res.status(201).json(hold);
  } catch (err) {
    seatHolds.inc({ outcome: err.code === 'SEAT_TAKEN' ? 'taken' : 'failed' });
    throw err;
  }
});

/**
 * Step 2: CONFIRM. One transaction moves the passenger: new seat BOOKED, old booking REBOOKED,
 * old seat AVAILABLE for someone else, new booking ACTIVE. All of it happens, or none of it does.
 */
rebooking.post('/me/rebook', requirePassenger, async (req, res) => {
  const { flightNo, seatNo } = seatChoiceSchema.parse(req.body);
  try {
    await withTransaction(async (db) => {
      const cur = (await db.query(CURRENT_BOOKING, [req.pnr])).rows[0];
      if (!cur) throw new HttpError(404, 'BOOKING_NOT_FOUND');
      const target = (await db.query('SELECT id FROM flights WHERE flight_no = $1', [flightNo])).rows[0];
      if (!target) throw new HttpError(404, 'FLIGHT_NOT_FOUND');

      const seat = await db.query(
        `UPDATE seats SET status = 'BOOKED', held_by = NULL, held_until = NULL
          WHERE flight_id = $1 AND seat_no = $2 AND status = 'HELD' AND held_by = $3 AND held_until > now()
          RETURNING seat_no`,
        [target.id, seatNo, req.pnr],
      );
      if (!seat.rows.length) throw new HttpError(409, 'HOLD_EXPIRED', 'You do not hold this seat, or your hold expired. Pick the seat again.');

      await db.query(`UPDATE bookings SET status = 'REBOOKED' WHERE id = $1`, [cur.id]);
      await db.query(`UPDATE seats SET status = 'AVAILABLE' WHERE flight_id = $1 AND seat_no = $2`, [cur.flight_id, cur.seat_no]);
      await db.query(
        `INSERT INTO bookings (passenger_id, flight_id, seat_no, rebooked_from) VALUES ($1, $2, $3, $4)`,
        [cur.passenger_id, target.id, seatNo, cur.id],
      );
    });
    rebookings.inc({ outcome: 'confirmed' });
    req.log.info({ flightNo, seatNo }, 'passenger rebooked');
    res.status(201).json(await getActiveBooking(req.pnr));
  } catch (err) {
    rebookings.inc({ outcome: err.code === 'HOLD_EXPIRED' ? 'hold_expired' : 'failed' });
    throw err;
  }
});
