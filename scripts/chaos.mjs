#!/usr/bin/env node
/* eslint-disable no-console */
// Demo-only: slow down the booking service's rebooking routes, to show the "rebooking API slow" alert.
//   npm run chaos -- slow     800 ms extra on hold / rebook / alternatives / seat map
//   npm run chaos -- off      back to normal
// (The booking service refuses this in production.)
const BOOKING = process.env.BOOKING_URL ?? 'http://localhost:4101';
const TOKEN = process.env.SERVICE_TOKEN ?? 'dev-service-token-change-me';
const mode = process.argv[2] ?? 'status';
const latencyMs = { slow: 800, off: 0 }[mode];

const res = await fetch(`${BOOKING}/api/chaos`, {
  method: latencyMs === undefined ? 'GET' : 'PUT',
  headers: { 'content-type': 'application/json', 'x-service-token': TOKEN },
  body: latencyMs === undefined ? undefined : JSON.stringify({ latencyMs }),
}).catch(() => null);
if (!res?.ok) { console.error(`booking service not reachable or refused (${res?.status ?? 'no answer'})`); process.exit(1); }
const state = await res.json();
console.log(state.latencyMs ? `Rebooking routes now ${state.latencyMs} ms slower. Run "npm run load" to create traffic.` : 'Rebooking routes back to normal speed.');
