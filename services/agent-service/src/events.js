// Same Debezium envelope as the BFF reads (each service owns its own small copy: no shared runtime code).
export function topicsFor(prefix) {
  return {
    flights: `${prefix}.public.flights`,
    bookings: `${prefix}.public.bookings`,
    bagScans: `${prefix}.skyassist.bag_scans`,
  };
}

function revive(v) {
  if (Array.isArray(v)) return v.map(revive);
  if (v === null || typeof v !== 'object') return v;
  if ('$oid' in v) return v.$oid;
  if ('$date' in v) return new Date(typeof v.$date === 'object' ? Number(v.$date.$numberLong) : v.$date).toISOString();
  if ('$numberLong' in v) return Number(v.$numberLong);
  if ('$numberInt' in v) return Number(v.$numberInt);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
}

export function parseEnvelope(raw) {
  if (raw === null || raw === undefined) return null;
  let env = JSON.parse(raw.toString());
  if (env?.schema && env?.payload) env = env.payload;
  if (!env?.op) return null;
  const doc = (x) => (typeof x === 'string' ? revive(JSON.parse(x)) : (x ?? null));
  return { op: env.op, before: doc(env.before), after: doc(env.after), committedAt: env.source?.ts_ms ?? null };
}
