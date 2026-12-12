import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';

export const bookings = Router();

// One booking by id, with the passenger's PNR and the flight number.
// Agents read booking ids from CDC events (the bookings table has no PNR column) and resolve them here.
bookings.get('/bookings/:id', async (req, res) => {
  const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
  const { rows } = await pool.query(
    `SELECT b.id, b.status, b.seat_no, b.rebooked_from, p.pnr, p.first_name, f.flight_no
       FROM bookings b JOIN passengers p ON p.id = b.passenger_id JOIN flights f ON f.id = b.flight_id
      WHERE b.id = $1`,
    [id],
  );
  if (!rows[0]) throw new HttpError(404, 'BOOKING_NOT_FOUND');
  const r = rows[0];
  res.json({ id: r.id, status: r.status, seatNo: r.seat_no, rebookedFrom: r.rebooked_from, pnr: r.pnr, firstName: r.first_name, flightNo: r.flight_no });
});
