# booking-service

Owns **flights, seats (live inventory), passengers, bookings and vouchers** in PostgreSQL.
Private: every `/api` call needs the `x-service-token` header. Only the BFF and the agent service call it.

| Method | Path | Who calls it | What it does |
|---|---|---|---|
| POST | `/api/auth/verify` | BFF (sign-in) | PNR + last name → passenger, or 401 |
| GET | `/api/me/booking` | BFF | Active booking + live flight (`x-pnr` header) |
| GET | `/api/flights/:no` | BFF | Flight with delay, gate, open seats |
| GET | `/api/flights/:no/alternatives` | BFF | Other open flights on the same route, with seat counts |
| GET | `/api/flights/:no/seats` | BFF | Seat map |
| POST | `/api/me/holds` | BFF | Hold a seat for 3 minutes (atomic; 409 if taken) |
| POST | `/api/me/rebook` | BFF | Confirm the held seat in one transaction |
| GET | `/api/me/vouchers` | BFF | Passenger's vouchers with signed QR codes |
| POST | `/api/vouchers/issue` | agent service | Issue a MEAL/HOTEL voucher (idempotent) |
| POST | `/api/vouchers/redeem` | voucher desk | Redeem a code exactly once |
| PATCH | `/api/flights/:no` | BFF (ops role) / simulator | Change status, delay minutes, gate |
| GET | `/health`, `/metrics` | platform | Health check, Prometheus metrics |

```bash
npm install
npm run seed     # migrations + fresh demo data (flights are always "today")
npm run dev      # http://localhost:4101
npm test && npm run lint
```
