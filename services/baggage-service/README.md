# baggage-service

Owns **bag scan events and passenger notifications** in MongoDB (document store: append-heavy events,
flexible shape, read as a timeline or feed). Each collection still has a JSON-schema validator.
Private: every `/api` call needs the `x-service-token` header.

| Method | Path | Who calls it | What it does |
|---|---|---|---|
| GET | `/api/me/bags` | BFF | Passenger's bags with a live scan timeline (`x-pnr` header) |
| POST | `/api/scans` | scanners / simulator | Record a scan: CHECK_IN, SECURITY, LOADED, ARRIVED (idempotent) |
| POST | `/api/bags/retag` | agent service | Move a passenger's bags to their new flight after rebooking |
| POST | `/api/notifications` | agent service | Create a notification (dedupeKey makes it idempotent) |
| GET | `/api/me/notifications` | BFF | Newest notifications first |
| POST | `/api/me/notifications/read` | BFF | Mark own notifications as read |
| GET | `/health`, `/metrics` | platform | Health check, Prometheus metrics |

```bash
npm install
npm run seed     # demo bags, scans, notifications
npm run dev      # http://localhost:4102
npm test && npm run lint
```
