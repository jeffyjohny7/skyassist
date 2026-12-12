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
