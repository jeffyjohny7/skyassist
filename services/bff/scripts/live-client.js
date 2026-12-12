#!/usr/bin/env node
/* eslint-disable no-console */
// Watch live pushes in your terminal (what the phone app will receive).
//   node scripts/live-client.js K7Q2ZP Menon     as a passenger: your flight, your bags, your alerts
//   node scripts/live-client.js --ops            as ops staff: every flight change
//   add --json to see the raw messages
import WebSocket from 'ws';

const BFF = process.env.BFF_URL ?? 'http://localhost:4000';
const args = process.argv.slice(2).filter((a) => a !== '--json');
const raw = process.argv.includes('--json');

if (!args.length) {
  console.log('usage: node scripts/live-client.js <PNR> <lastName>   |   node scripts/live-client.js --ops');
  process.exit(1);
}

async function gql(query, variables) {
  const res = await fetch(`${BFF}/graphql`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (body.errors) throw new Error(`${body.errors[0].extensions?.code}: ${body.errors[0].message}`);
  return body.data;
}

let token;
try {
  token = args[0] === '--ops'
    ? (await gql('mutation($p: String!) { opsSignIn(password: $p) { token } }', { p: process.env.OPS_PASSWORD ?? 'ops-demo-password' })).opsSignIn.token
    : (await gql('mutation($pnr: String!, $ln: String!) { signIn(pnr: $pnr, lastName: $ln) { token } }', { pnr: args[0], ln: args[1] ?? '' })).signIn.token;
} catch (err) {
  console.error(`sign-in failed: ${err.cause?.code === 'ECONNREFUSED' ? `is the BFF running at ${BFF}?` : err.message}`);
  process.exit(1);
}

const time = () => new Date().toLocaleTimeString('en-GB');
const describe = {
  ready: (d) => `connected as ${d.role}. Waiting for changes (Ctrl+C to stop)`,
  'flight.updated': (d) => `${d.flightNo}: ${d.status}, gate ${d.gate ?? '-'}, delay ${d.delayMinutes} min   (changed: ${d.changed.join(', ')})`,
  'seats.changed': (d) => `flight ${d.flightId}: ${d.seats.length} seat(s) ${d.seats.slice(0, 6).map((s) => `${s.seatNo}=${s.status}`).join(' ')}${d.seats.length > 6 ? ' ...' : ''}`,
  'trip.changed': (d) => `your booking moved: flight ${d.flightId}, seat ${d.seatNo}`,
  'bag.scanned': (d) => `bag ${d.tag}: ${d.stage} at ${d.airport}`,
  notification: (d) => `[${d.kind}] ${d.title}: ${d.body}`,
  error: (d) => `error: ${d.code}`,
  pong: () => 'pong',
};

const ws = new WebSocket(`${BFF.replace(/^http/, 'ws')}/live`);
ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
ws.on('message', (data) => {
  const msg = JSON.parse(data.toString());
  console.log(raw ? JSON.stringify(msg) : `${time()}  ${msg.type.padEnd(15)} ${describe[msg.type]?.(msg.data) ?? JSON.stringify(msg.data)}`);
});
ws.on('close', (code, reason) => {
  console.log(`${time()}  closed (${code}${reason.length ? `: ${reason}` : ''})`);
  process.exit(code === 1000 ? 0 : 1);
});
ws.on('error', (err) => console.error(`cannot connect to ${BFF}/live: ${err.message}`));
