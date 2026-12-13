# bff (Backend for Frontend)

The **only** server the app talks to. GraphQL shaped around the three micro-frontends, passenger
sign-in with short-lived JWTs, a staff (OPS) role, Redis caching with single-flight, and circuit breakers.

| Screen (MFE) | Query / mutation |
|---|---|
| Flight Status | `myTrip { flight vouchers bags unreadNotifications }` (Postgres + MongoDB in one call) |
| Seat Rebooking | `alternatives`, `seatMap(flightNo)`, `holdSeat`, `confirmRebooking` |
| Baggage Tracker | `myBags`, `notifications`, `markNotificationsRead` |
| Sign-in | `signIn(pnr, lastName)` (rate limited: 5 tries / 15 min per PNR) |
| Staff | `opsSignIn`, `updateFlight`, `recordBagScan`, `redeemVoucher` |

Security rules: identity comes only from the verified token (never from arguments), services are
called with a service token, PNRs and tokens are masked in logs, GraphiQL is off in production.

```bash
npm install
npm run dev      # http://localhost:4000/graphql (GraphiQL in the browser)
npm test && npm run lint
```

## Live updates (step 4): `/live`

```
Postgres WAL / Mongo change stream ──Debezium──▶ Kafka topics ──▶ BFF (consumer group per instance) ──WebSocket──▶ phones
                                                                    └──▶ Redis cache invalidation
```

**Protocol.** Connect to `ws(s)://<bff>/live`, then send `{"type":"auth","token":"<JWT>"}` as the first message
(tokens never go in URLs). The server answers `ready`, then pushes:

| type | who receives it | when |
|---|---|---|
| `flight.updated` | passengers on that flight, ops | status, gate or departure time changed (`data.changed` lists which) |
| `seats.changed` | everyone (batched every 300 ms) | seats held, booked or released; only seat + status, never who holds it |
| `trip.changed` | that passenger | their booking moved to another flight (their socket now follows it) |
| `bag.scanned` | the bag's owner | a new scan on the bag timeline |
| `notification` | that passenger | an alert was created (delay, voucher, bag) |
| `error` | the caller | `INVALID_TOKEN`, `TOKEN_EXPIRED` (sign in again and reconnect) |

Close codes: `4401` sign-in problem, `1009` message too big, `1001` server restarting (reconnect).

**Rules that keep it safe and correct**
- Rooms come from the token only, so nobody can listen to another PNR.
- Each BFF instance uses its own consumer group (`bff-live-<host>`) so every instance sees every event.
- Events older than 60 s (e.g. replayed after a restart) fix the cache but don't alert phones.
- Kafka down: GraphQL keeps working, `/health` shows `"kafka":"retrying"`, the consumer reconnects by itself.

**Try it:** `node scripts/live-client.js K7Q2ZP Menon` (passenger) or `node scripts/live-client.js --ops`.

**Metrics:** `live_connections`, `live_messages_sent_total{type}`, `cdc_events_total{table,op}`,
`cdc_event_age_seconds` (database commit → BFF, the "how instant is instant" number).

## Alerts to staff (step 7): `/internal/alerts`

Prometheus evaluates `infra/prometheus/alerts.yml` → Alertmanager → `POST /internal/alerts` (bearer `ALERT_WEBHOOK_TOKEN`)
→ the BFF stores active alerts in Redis (`ops:alerts:active`) and publishes on `ops:alerts` → every BFF copy pushes
`ops.alert` to its staff sockets → red banner in the Departures console. Staff query `opsAlerts` on load.
If Redis is down, the receiving copy still pushes to its own staff.
