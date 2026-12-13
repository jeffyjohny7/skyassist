#!/usr/bin/env node
/* eslint-disable no-console */
// A crowd of passengers trying to grab seats, through the BFF like the real app.
//   npm run load                 90 s, 4 parallel "passengers"
//   npm run load -- 30 8         30 s, 8 in parallel
// Signs in as Rahul (M3X9LT) and keeps re-holding one open seat on SA 103 (holds are writes: never cached).
const BFF = process.env.BFF_URL ?? 'http://localhost:4000';
const seconds = Number(process.argv[2] ?? 90);
const workers = Number(process.argv[3] ?? 4);

async function gql(query, variables, token) {
  const res = await fetch(`${BFF}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (body.errors) throw new Error(body.errors[0].extensions?.code ?? body.errors[0].message);
  return body.data;
}

const { signIn } = await gql('mutation { signIn(pnr: "M3X9LT", lastName: "Nair") { token } }');
const token = signIn.token;
const { seatMap } = await gql('query($f: String!) { seatMap(flightNo: $f) { seats { seatNo status } } }', { f: 'SA 103' }, token);
const seat = seatMap.seats.find((s) => s.status === 'AVAILABLE')?.seatNo;
if (!seat) { console.error('No open seat on SA 103. Run "npm run seed" first.'); process.exit(1); }

const times = [];
let errors = 0;
const end = Date.now() + seconds * 1000;
const hold = 'mutation($f: String!, $s: String!) { holdSeat(flightNo: $f, seatNo: $s) { seatNo } }';
async function passenger() {
  while (Date.now() < end) {
    const t0 = performance.now();
    try { await gql(hold, { f: 'SA 103', s: seat }, token); times.push(performance.now() - t0); } catch { errors += 1; }
    await new Promise((r) => setTimeout(r, 150));
  }
}
const p95 = () => { const s = [...times].sort((a, b) => a - b); return s.length ? Math.round(s[Math.floor(s.length * 0.95)]) : 0; };
console.log(`Load: ${workers} passengers re-holding seat ${seat} on SA 103 for ${seconds} s. Watch Grafana and the staff console.`);
const ticker = setInterval(() => console.log(`  ${times.length} requests, p95 ${p95()} ms, ${errors} errors`), 10_000);
await Promise.all(Array.from({ length: workers }, passenger));
clearInterval(ticker);
console.log(`Done: ${times.length} requests, p95 ${p95()} ms, ${errors} errors.`);
