/**
 * Debezium change event  ->  what the app needs to hear.
 * Pure functions (no Kafka, no sockets), so every rule here is unit-tested.
 *
 * A Debezium event (JSON converter, schemas off) looks like:
 *   { op: 'c' | 'u' | 'd' | 'r', before: {...}, after: {...}, source: { ts_ms, ... } }
 *   c = insert, u = update, d = delete, r = "read" during the first snapshot.
 *   Postgres rows arrive as objects. MongoDB documents arrive as an Extended-JSON *string*.
 */

export function topicsFor(prefix) {
  return {
    flights: `${prefix}.public.flights`,
    seats: `${prefix}.public.seats`,
    bookings: `${prefix}.public.bookings`,
    bagScans: `${prefix}.skyassist.bag_scans`,
    notifications: `${prefix}.skyassist.notifications`,
  };
}

/** MongoDB Extended JSON -> plain values: {"$oid"} -> string, {"$date"} -> ISO string, wrapped numbers -> numbers. */
export function reviveEjson(v) {
  if (Array.isArray(v)) return v.map(reviveEjson);
  if (v === null || typeof v !== 'object') return v;
  if ('$oid' in v) return v.$oid;
  if ('$date' in v) {
    const d = v.$date;
    return new Date(typeof d === 'object' && d !== null ? Number(d.$numberLong) : d).toISOString();
  }
  if ('$numberLong' in v) return Number(v.$numberLong);
  if ('$numberInt' in v) return Number(v.$numberInt);
  if ('$numberDouble' in v) return Number(v.$numberDouble);
  if ('$numberDecimal' in v) return v.$numberDecimal;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reviveEjson(x)]));
}

/** Raw Kafka message value -> { op, before, after, committedAt } (null for tombstones). Throws on bad JSON. */
export function parseEnvelope(raw) {
  if (raw === null || raw === undefined) return null;
  let env = typeof raw === 'string' || Buffer.isBuffer(raw) ? JSON.parse(raw.toString()) : raw;
  if (env?.schema && env?.payload) env = env.payload; // in case schemas were left on
  if (!env?.op) return null;
  const doc = (x) => (typeof x === 'string' ? reviveEjson(JSON.parse(x)) : (x ?? null));
  return { op: env.op, before: doc(env.before), after: doc(env.after), committedAt: env.source?.ts_ms ?? env.ts_ms ?? null };
}

const delayMinutes = (f) => Math.max(0, Math.round((Date.parse(f.estimated_dep) - Date.parse(f.scheduled_dep)) / 60_000));

// Columns a passenger can see change on the Flight Status screen.
const FLIGHT_FIELDS = [['status', 'status'], ['gate', 'gate'], ['estimated_dep', 'estimatedDep']];

/**
 * Decide what one change event means:
 *   pushes          messages for rooms ("flight:7", "pnr:K7Q2ZP", "passenger:1", "ops")
 *   seat            one seat changed (batched by the consumer into "seats.changed")
 *   move            a passenger is now on a different flight: switch their live room
 *   invalidateCache cached flight data (gates, open seats) is now stale
 */
export function toLiveActions(topic, env, topics) {
  const out = { pushes: [], seat: null, move: null, invalidateCache: false };
  if (!env || env.op === 'r') return out; // snapshot rows are history, not news
  const row = env.after;
  const before = env.before;

  switch (topic) {
    case topics.flights: {
      out.invalidateCache = true;
      if (!row) return out;
      // eslint-disable-next-line security/detect-object-injection -- column names come from the FLIGHT_FIELDS constant
      const changed = FLIGHT_FIELDS.filter(([col]) => !before || before[col] !== row[col]).map(([, name]) => name);
      if (env.op === 'u' && changed.length === 0) return out; // only updated_at moved
      const data = {
        flightId: String(row.id), flightNo: row.flight_no, status: row.status, gate: row.gate,
        scheduledDep: row.scheduled_dep, estimatedDep: row.estimated_dep, delayMinutes: delayMinutes(row), changed,
      };
      out.pushes.push({ room: `flight:${row.id}`, type: 'flight.updated', data }, { room: 'ops', type: 'flight.updated', data });
      return out;
    }

    case topics.seats: {
      out.invalidateCache = true;
      const r = row ?? before;
      if (!r) return out;
      if (env.op === 'u' && before && before.status === row.status) return out; // hold extended: nothing visible
      // Only seat + status leave the server. Never held_by: that column is a PNR.
      out.seat = { flightId: String(r.flight_id), seatNo: r.seat_no, status: row ? row.status : 'REMOVED' };
      return out;
    }

    case topics.bookings: {
      if (row?.status !== 'ACTIVE') return out; // REBOOKED / CANCELLED rows: the new ACTIVE row tells the story
      if (env.op === 'u' && before?.status === 'ACTIVE' && String(before.flight_id) === String(row.flight_id)) return out;
      out.move = { passengerId: String(row.passenger_id), flightId: String(row.flight_id) };
      out.pushes.push({ room: `passenger:${row.passenger_id}`, type: 'trip.changed', data: { flightId: String(row.flight_id), seatNo: row.seat_no } });
      return out;
    }

    case topics.bagScans: {
      if (env.op !== 'c' || !row?.pnr) return out;
      const { tag, stage, airport, location, flightNo, scannedAt } = row;
      out.pushes.push({ room: `pnr:${row.pnr}`, type: 'bag.scanned', data: { tag, stage, airport, location, flightNo, scannedAt } });
      return out;
    }

    case topics.notifications: {
      if (env.op !== 'c' || !row?.pnr) return out;
      const { kind, title, body, createdAt } = row;
      out.pushes.push({ room: `pnr:${row.pnr}`, type: 'notification', data: { id: row._id, kind, title, body, createdAt } });
      return out;
    }

    default:
      return out;
  }
}
