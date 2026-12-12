import { pool } from './db.js';
import { toFlight } from './mappers.js';

// The signed-in passenger's active booking with its live flight details (shared by several routes).
export async function getActiveBooking(pnr, db = pool) {
  const { rows } = await db.query(
    `SELECT b.id AS booking_id, b.seat_no AS booked_seat, b.status AS booking_status, b.created_at AS booked_at,
            p.first_name, p.last_name, fo.*
       FROM passengers p
       JOIN bookings b ON b.passenger_id = p.id AND b.status = 'ACTIVE'
       JOIN flight_overview fo ON fo.id = b.flight_id
      WHERE p.pnr = $1`,
    [pnr],
  );
  if (!rows.length) return null;
  const r = rows[0];
  return {
    bookingId: r.booking_id,
    passenger: { firstName: r.first_name, lastName: r.last_name },
    seatNo: r.booked_seat,
    status: r.booking_status,
    bookedAt: r.booked_at,
    flight: toFlight(r),
  };
}
