#!/usr/bin/env node
/* eslint-disable no-console */
// Plays a disruption story against the running services, for demos and the video.
// Open the app (or `node services/bff/scripts/live-client.js K7Q2ZP Menon`) and run:
//   npm run simulate            the full story (about 30 s)
//   npm run simulate -- --fast  same story, 2 s between steps
const BOOKING = process.env.BOOKING_URL ?? 'http://localhost:4101';
const BAGGAGE = process.env.BAGGAGE_URL ?? 'http://localhost:4102';
const TOKEN = process.env.SERVICE_TOKEN ?? 'dev-service-token-change-me';
const pause = process.argv.includes('--fast') ? 2000 : 6000;

async function call(base, method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method, headers: { 'content-type': 'application/json', 'x-service-token': TOKEN }, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${data.error ?? ''}`);
  return data;
}
const flight = (no, change) => call(BOOKING, 'PATCH', `/api/flights/${encodeURIComponent(no)}`, change);
const scan = (tag, stage, airport, location) => call(BAGGAGE, 'POST', '/api/scans', { tag, stage, airport, location });
const wait = () => new Promise((r) => setTimeout(r, pause));

const story = [
  ['Bag SA101-0001 is loaded onto the aircraft', () => scan('SA101-0001', 'LOADED', 'COK', 'Bay 4')],
  ['SA 101 changes gate B4 -> B7', () => flight('SA 101', { gate: 'B7' })],
  ['SA 101 is delayed 45 min (no vouchers yet)', () => flight('SA 101', { status: 'DELAYED', delayMinutes: 45 })],
  ['SA 101 delay grows to 2 h 30 min -> agents issue meal vouchers + alerts', () => flight('SA 101', { status: 'DELAYED', delayMinutes: 150 })],
  ['SA 101 delay grows to 4 h 30 min -> hotel vouchers too', () => flight('SA 101', { status: 'DELAYED', delayMinutes: 270 })],
];

console.log(`SkyAssist demo: ${story.length} steps, ${pause / 1000} s apart. Watch the app.\n`);
for (const [i, [label, run]] of story.entries()) {
  process.stdout.write(`${i + 1}. ${label} ... `);
  try { await run(); console.log('done'); } catch (err) { console.log(`failed (${err.message})`); }
  if (i < story.length - 1) await wait();
}
console.log('\nNow rebook in the app: the rebooking agent moves the bags and confirms. Reset with `npm run seed`.');
