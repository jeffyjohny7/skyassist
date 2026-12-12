-- Demo data, relative to NOW so it is always "today". Safe to run again: it wipes and refills.
BEGIN;
TRUNCATE vouchers, bookings, passengers, seats, flights RESTART IDENTITY CASCADE;

-- Flights. Kochi -> Dubai has one flight passengers are on (SA 101) and three alternatives.
INSERT INTO flights (flight_no, origin, destination, scheduled_dep, estimated_dep, gate) VALUES
  ('SA 101', 'COK', 'DXB', date_trunc('hour', now()) + interval '3 hours',  date_trunc('hour', now()) + interval '3 hours',  'B4'),
  ('SA 103', 'COK', 'DXB', date_trunc('hour', now()) + interval '5 hours',  date_trunc('hour', now()) + interval '5 hours',  'B6'),
  ('SA 105', 'COK', 'DXB', date_trunc('hour', now()) + interval '7 hours',  date_trunc('hour', now()) + interval '7 hours',  'B2'),
  ('SA 107', 'COK', 'DXB', date_trunc('hour', now()) + interval '10 hours', date_trunc('hour', now()) + interval '10 hours', 'C1'),
  ('SA 211', 'TRV', 'BLR', date_trunc('hour', now()) + interval '2 hours',  date_trunc('hour', now()) + interval '2 hours',  'A3'),
  ('SA 213', 'TRV', 'BLR', date_trunc('hour', now()) + interval '4 hours',  date_trunc('hour', now()) + interval '4 hours',  'A5'),
  ('SA 215', 'TRV', 'BLR', date_trunc('hour', now()) + interval '6 hours',  date_trunc('hour', now()) + interval '6 hours',  'A1');

-- Seats: rows 1-10, letters A-F (rows 1-2 business). "every" controls how full each flight is:
-- 0 = sold out, otherwise a seat is open when (row*7 + letter) % every = 0 (deterministic, so demos repeat).
WITH fill(flight_no, every) AS (VALUES
  ('SA 101', 4), ('SA 103', 12), ('SA 105', 0), ('SA 107', 2),
  ('SA 211', 3), ('SA 213', 9), ('SA 215', 2))
INSERT INTO seats (flight_id, seat_no, row_no, cabin, status)
SELECT f.id, r || l, r,
       CASE WHEN r <= 2 THEN 'BUSINESS' ELSE 'ECONOMY' END,
       CASE WHEN fill.every = 0 THEN 'BOOKED'
            WHEN (r * 7 + ascii(l)) % fill.every = 0 THEN 'AVAILABLE'
            ELSE 'BOOKED' END
FROM flights f
JOIN fill ON fill.flight_no = f.flight_no
CROSS JOIN generate_series(1, 10) AS r
CROSS JOIN unnest(ARRAY['A', 'B', 'C', 'D', 'E', 'F']) AS l;

INSERT INTO passengers (pnr, first_name, last_name, email) VALUES
  ('K7Q2ZP', 'Asha',  'Menon',  'asha@example.com'),
  ('M3X9LT', 'Rahul', 'Nair',   'rahul@example.com'),
  ('P4D8WN', 'Meera', 'Pillai', 'meera@example.com'),
  ('T2R6BK', 'Arjun', 'Das',    'arjun@example.com');

-- Their current seats (marked BOOKED so the inventory stays consistent)
WITH b(pnr, flight_no, seat_no) AS (VALUES
  ('K7Q2ZP', 'SA 101', '8C'), ('M3X9LT', 'SA 101', '9A'),
  ('P4D8WN', 'SA 101', '4F'), ('T2R6BK', 'SA 211', '6B'))
, s AS (
  UPDATE seats SET status = 'BOOKED'
  FROM b JOIN flights f ON f.flight_no = b.flight_no
  WHERE seats.flight_id = f.id AND seats.seat_no = b.seat_no
  RETURNING seats.flight_id, seats.seat_no
)
INSERT INTO bookings (passenger_id, flight_id, seat_no)
SELECT p.id, f.id, b.seat_no
FROM b
JOIN passengers p ON p.pnr = b.pnr
JOIN flights f ON f.flight_no = b.flight_no;

COMMIT;
