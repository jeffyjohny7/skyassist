# SkyAssist: flight delay rebooking and baggage tracker

Agentic AI & Skills Hackathon, Technopark Trivandrum · Project #01 Airlines · built solo by Jeffy Joseph Johny.

When a flight is delayed, SkyAssist tells every passenger in about a second, issues meal and hotel vouchers
automatically, lets them rebook on a live seat map, and moves their checked bags to the new flight. Staff get
one console for the departures board, bag scans and voucher redemption, plus a red banner when the rebooking
API slows down.


## The three workflows

| Workflow | What happens |
|---|---|
| Instant rebooking | Delay pushed live → best open alternatives → pick a seat on the cabin map → 3-minute hold → confirm |
| Care vouchers | Delay ≥ 2 h: ₹800 meal voucher (valid 6 h). Delay ≥ 4 h or cancelled: ₹4,500 hotel voucher (valid 24 h). Signed QR, redeemable once |
| Live bag timeline | Check-in, security, loaded, arrived scans appear live; bags follow the passenger to the new flight |

## Architecture

```
Expo app (web · iOS · Android) ── shell + 4 micro-frontends
        │  GraphQL + WebSocket /live
        ▼
BFF (Node, GraphQL Yoga) ── Redis (cache, rate limits, pub/sub)
   │                 │
   ▼                 ▼
Booking service    Baggage service          Agent service (3 agents, LLM for wording)
  Postgres           MongoDB                       ▲
   │                 │                             │
   └──── Debezium CDC ────► Kafka topics ──────────┤
                               └──► BFF live push ─► phones

Prometheus ─► Alertmanager ─► BFF webhook ─► Redis pub/sub ─► staff banner · Grafana dashboard
```

## Handbook coverage

| # | Area | How SkyAssist does it | Where |
|---|---|---|---|
| 1 | Cross-platform FE | Expo SDK 58 + React Native Web; CI builds web, Android, iOS bundles | `frontend/` |
| 2 | MFE + BFF | Shell loads 4 MFEs by contract `{name,title,icon,roles,version,Component}`, error boundary each | `frontend/packages/mfe-*`, `services/bff` |
| 3 | BFF protocol | GraphQL for queries and mutations; WebSocket `/live` with rooms taken from the JWT | `services/bff/src/schema`, `src/live` |
| 4 | Caching | Redis cache-aside, versioned keys, single-flight (100 misses → 1 call), CDC invalidation | `services/bff/src/cache.js` |
| 5 | Polyglot persistence | Postgres: flights, seats, bookings, vouchers. MongoDB: bag scans, notifications | `services/booking-service`, `services/baggage-service` |
| 6 | Event streaming + CDC | Debezium (Postgres WAL, Mongo change streams) → Kafka → BFF live push + agents, DLQ | `infra/debezium`, `services/agent-service` |
| 7 | Code review + security | ESLint security, npm audit, Semgrep PNR rules (blocking), Gitleaks, Trivy, CodeQL, Dependabot, CODEOWNERS | `.github/`, `.semgrep/` |
| 8 | Observability | Prometheus metrics in every service, Grafana dashboard, 6 alert rules, alert banner for staff | `infra/prometheus`, `infra/grafana` |
| 9 | Deployment + scaling | Design: EKS + HPA/KEDA, RDS/Atlas/ElastiCache/MSK, CDN, canary releases, Terraform | slides |
| 10 | Legacy integration | Design: SOAP gateway (anti-corruption layer), cache, bulkhead, circuit breaker, queued writes, strangler fig | slides |

## Run it (GitHub Codespace, 4 cores)

```bash
cp .env.example .env          # add OPENAI_API_KEY if you want LLM wording (optional)
npm run setup                 # first time only
npm run infra                 # Postgres, MongoDB, Redis, Kafka, Debezium, Prometheus, Grafana
npm run seed                  # demo flights, passengers, bags
npm run dev                   # booking, baggage, BFF, agents
npm run web                   # new terminal: Expo web on port 8081 (run npm run setup:web once first)
```

In the Ports tab, set **4000** (BFF) to **Public**, then open **8081**.

| Port | What |
|---|---|
| 8081 | App (Expo web) |
| 4000 | BFF: GraphQL `/graphql`, live `/live`, `/health`, `/metrics` |
| 4101 / 4102 / 4103 | Booking, baggage, agent services (metrics) |
| 3000 | Grafana (dashboard "SkyAssist operations") |
| 9090 / 9093 | Prometheus / Alertmanager |
| 8083 | Kafka Connect (Debezium) |

### Demo logins

| Who | Sign in with |
|---|---|
| Asha Menon, SA 101 | PNR `K7Q2ZP`, last name `Menon` |
| Rahul Nair, SA 101 | PNR `M3X9LT`, last name `Nair` |
| Meera Pillai, SA 101 | PNR `P4D8WN`, last name `Pillai` |
| Arjun Das, SA 211 | PNR `T2R6BK`, last name `Das` |
| Airport staff | "Airport staff? Sign in here", then the `OPS_PASSWORD` from `.env` |

### Try the main flow

1. Sign in as staff in one window and as Asha in another (or on a phone).
2. Staff: **Delay 2 h 30** on SA 101. Asha's screen updates and a meal voucher appears.
3. Asha: **See other flights** → SA 103 → pick a seat → hold → confirm. Her bag moves to SA 103.
4. Staff: scan bag `SA101-0001` and redeem Asha's voucher code. A second redeem is refused.
5. Staff: **Delay 4 h 30** on a flight to see the hotel voucher.

### Handy commands

```bash
npm test                      # 61 unit tests across the 4 services
npm run lint
npm run simulate -- --fast    # replay a delay through the agents
npm run chaos slow            # add 800 ms to the rebooking routes (dev only)
npm run load                  # keep holding seats so the p95 alert fires
npm run chaos off
```

After a Codespace restart: the containers come back on their own; run `npm run dev` and `npm run web` again.

## Security notes

- PNRs travel in the `x-pnr` header, never in a URL, and are masked in logs. Semgrep blocks any change that breaks this.
- Live rooms come from the signed token only; a client can't subscribe to another passenger.
- Production refuses to start with the dev secrets from `.env.example`; the chaos switch is refused in production.
- Never commit `.env`. Gitleaks scans every push.
