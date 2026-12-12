import { Router } from 'express';
import { pool } from '../db.js';
import { HttpError } from '../errors.js';
import { flightParam, flightUpdateSchema } from '../validation.js';
import { toFlight, toSeat } from '../mappers.js';

export const flights = Router();

// Every flight with live seat counts: the ops console's departures board.
flights.get('/', async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM flight_overview ORDER BY scheduled_dep, flight_no');
  res.json(rows.map(toFlight));
});

flights.get('/:flightNo', async (req, res) => {
  const { flightNo } = flightParam.parse(req.params);
  const { rows } = await pool.query('SELECT * FROM flight_overview WHERE flight_no = $1', [flightNo]);
  if (!rows.length) throw new HttpError(404, 'FLIGHT_NOT_FOUND');
  res.json(toFlight(rows[0]));
});

// Other flights on the same route that have not left: the rebooking options, with live seat counts.
flights.get('/:flightNo/alternatives', async (req, res) => {
  const { flightNo } = flightParam.parse(req.params);
  const { rows } = await pool.query(
    `SELECT alt.* FROM flight_overview cur
       JOIN flight_overview alt
         ON alt.origin = cur.origin AND alt.destination = cur.destination AND alt.id <> cur.id
      WHERE cur.flight_no = $1
        AND alt.status NOT IN ('CANCELLED', 'DEPARTED')
        AND alt.estimated_dep > now()
      ORDER BY alt.estimated_dep
      LIMIT 5`,
    [flightNo],
  );
  res.json(rows.map(toFlight));
});

// Who is booked on this flight right now (agents use it to look after everyone on a disrupted flight).
// Internal only: the service token guards all of /api; the BFF exposes no GraphQL field for it.
flights.get('/:flightNo/passengers', async (req, res) => {
  const { flightNo } = flightParam.parse(req.params);
  const { rows } = await pool.query(
    `SELECT p.pnr, p.first_name, b.id AS booking_id, b.seat_no
       FROM bookings b
       JOIN passengers p ON p.id = b.passenger_id
       JOIN flights f ON f.id = b.flight_id
      WHERE f.flight_no = $1 AND b.status = 'ACTIVE'
      ORDER BY p.pnr`,
    [flightNo],
  );
  res.json(rows.map((r) => ({ pnr: r.pnr, firstName: r.first_name, bookingId: r.booking_id, seatNo: r.seat_no })));
});

// The seat map. An expired hold is shown as AVAILABLE.
flights.get('/:flightNo/seats', async (req, res) => {
  const { flightNo } = flightParam.parse(req.params);
  const { rows } = await pool.query(
    `SELECT s.seat_no, s.row_no, s.cabin,
            CASE WHEN s.status = 'HELD' AND s.held_until < now() THEN 'AVAILABLE' ELSE s.status END AS status
       FROM seats s JOIN flights f ON f.id = s.flight_id
      WHERE f.flight_no = $1
      ORDER BY s.row_no, right(s.seat_no, 1)`,
    [flightNo],
  );
  if (!rows.length) throw new HttpError(404, 'FLIGHT_NOT_FOUND');
  res.json(rows.map(toSeat));
});

// Operations / simulator: change status, delay or gate. (The BFF only lets the "ops" role call this.)
flights.patch('/:flightNo', async (req, res) => {
  const { flightNo } = flightParam.parse(req.params);
  const { status, delayMinutes, gate } = flightUpdateSchema.parse(req.body);
  const { rows } = await pool.query(
    `UPDATE flights SET
        status        = COALESCE($2, status),
        estimated_dep = CASE WHEN $3::int IS NULL THEN estimated_dep ELSE scheduled_dep + make_interval(mins => $3::int) END,
        gate          = COALESCE($4, gate)
      WHERE flight_no = $1
      RETURNING flight_no`,
    [flightNo, status ?? null, delayMinutes ?? null, gate ?? null],
  );
  if (!rows.length) throw new HttpError(404, 'FLIGHT_NOT_FOUND');
  req.log.info({ flightNo, status, delayMinutes, gate }, 'flight updated');
  const fresh = await pool.query('SELECT * FROM flight_overview WHERE flight_no = $1', [flightNo]);
  res.json(toFlight(fresh.rows[0]));
});
