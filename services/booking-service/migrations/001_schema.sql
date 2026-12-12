-- 001: core schema for SkyAssist bookings.
-- Relational data with strict rules lives here: flights, seats, passengers, bookings, vouchers.

CREATE TABLE flights (
  id             SERIAL PRIMARY KEY,
  flight_no      TEXT        NOT NULL UNIQUE,
  origin         CHAR(3)     NOT NULL,
  destination    CHAR(3)     NOT NULL,
  scheduled_dep  TIMESTAMPTZ NOT NULL,
  estimated_dep  TIMESTAMPTZ NOT NULL,
  status         TEXT        NOT NULL DEFAULT 'ON_TIME'
                 CHECK (status IN ('ON_TIME', 'DELAYED', 'BOARDING', 'DEPARTED', 'CANCELLED')),
  gate           TEXT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (origin <> destination),
  CHECK (estimated_dep >= scheduled_dep)
);

-- One row per physical seat: this table IS the live inventory.
CREATE TABLE seats (
  flight_id   INT         NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
  seat_no     TEXT        NOT NULL,
  row_no      INT         NOT NULL CHECK (row_no > 0),
  cabin       TEXT        NOT NULL CHECK (cabin IN ('BUSINESS', 'ECONOMY')),
  status      TEXT        NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'HELD', 'BOOKED')),
  held_by     CHAR(6),
  held_until  TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (flight_id, seat_no),
  -- a HELD seat must say who holds it and until when; other states must not
  CHECK ((status = 'HELD') = (held_by IS NOT NULL AND held_until IS NOT NULL))
);

CREATE TABLE passengers (
  id          SERIAL PRIMARY KEY,
  pnr         CHAR(6) NOT NULL UNIQUE CHECK (pnr ~ '^[A-Z0-9]{6}$'),
  first_name  TEXT    NOT NULL,
  last_name   TEXT    NOT NULL,
  email       TEXT    NOT NULL
);

CREATE TABLE bookings (
  id             SERIAL PRIMARY KEY,
  passenger_id   INT  NOT NULL REFERENCES passengers(id),
  flight_id      INT  NOT NULL,
  seat_no        TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REBOOKED', 'CANCELLED')),
  rebooked_from  INT  REFERENCES bookings(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (flight_id, seat_no) REFERENCES seats(flight_id, seat_no)
);
-- A passenger can hold only ONE active booking at a time (enforced by the database, not by code)
CREATE UNIQUE INDEX one_active_booking_per_passenger ON bookings (passenger_id) WHERE status = 'ACTIVE';

CREATE TABLE vouchers (
  id           SERIAL PRIMARY KEY,
  booking_id   INT           NOT NULL REFERENCES bookings(id),
  type         TEXT          NOT NULL CHECK (type IN ('MEAL', 'HOTEL')),
  amount       NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  currency     CHAR(3)       NOT NULL DEFAULT 'INR',
  status       TEXT          NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED', 'REDEEMED', 'EXPIRED')),
  reason       TEXT          NOT NULL,
  expires_at   TIMESTAMPTZ   NOT NULL,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  redeemed_at  TIMESTAMPTZ,
  UNIQUE (booking_id, type)   -- one meal + one hotel voucher per booking: makes issuing idempotent
);

CREATE INDEX seats_flight_status ON seats (flight_id, status);
CREATE INDEX flights_route_dep ON flights (origin, destination, estimated_dep);

-- Keep updated_at honest on every UPDATE
CREATE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER flights_touch  BEFORE UPDATE ON flights  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER seats_touch    BEFORE UPDATE ON seats    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER bookings_touch BEFORE UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- CDC (step 4) needs the full "before" row on updates, e.g. status ON_TIME -> DELAYED
ALTER TABLE flights  REPLICA IDENTITY FULL;
ALTER TABLE seats    REPLICA IDENTITY FULL;
ALTER TABLE bookings REPLICA IDENTITY FULL;
ALTER TABLE vouchers REPLICA IDENTITY FULL;

-- Read model used by the API: delay and live open-seat count per flight.
-- An expired hold counts as open again.
CREATE VIEW flight_overview AS
SELECT f.*,
       GREATEST(0, ROUND(EXTRACT(EPOCH FROM (f.estimated_dep - f.scheduled_dep)) / 60))::int AS delay_minutes,
       (SELECT count(*) FROM seats s
         WHERE s.flight_id = f.id
           AND (s.status = 'AVAILABLE' OR (s.status = 'HELD' AND s.held_until < now())))::int AS seats_open
FROM flights f;
