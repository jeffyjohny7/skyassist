# agent-service (port 4103)

Three autonomous agents that react to **committed database changes** (Debezium CDC events on Kafka) and act
through the other services' APIs. Nobody calls them; the data changing is the trigger.

| agent | listens to | when | does |
|---|---|---|---|
| Disruption | `skyassist.public.flights` | a flight **crosses** a care level: ≥ 2 h delay, ≥ 4 h, cancelled | for every passenger on it: meal (and hotel) voucher, best open alternatives, one calm alert |
| Rebooking follow-up | `skyassist.public.bookings` | a new ACTIVE booking that replaced another (`rebooked_from`) | moves the checked bags to the new flight, confirms to the passenger |
| Bag watcher | `skyassist.skyassist.bag_scans` | a new scan | owner alert per stage; LOADED on a flight the passenger left → mismatch alert |

## Design rules
- **Rules decide, the LLM only words it.** Voucher amounts and eligibility are plain tested code (`policy.js`).
  With `OPENAI_API_KEY` (or `ANTHROPIC_API_KEY`) in the repo-root `.env`, an LLM phrases the alert, and its reply must name the flight and every voucher
  amount, stay under 280 characters and contain no links, or the template is used. Without a key: templates.
- **Data minimisation:** the LLM only sees a first name, flight number, times, voucher amounts and alternatives.
  Never a PNR, last name or email.
- **One shared consumer group** (`skyassist-agents`): each event goes to exactly one agent instance. Run more copies
  to scale out; Kafka spreads the partitions.
- **At-least-once + idempotent = effectively once.** A crash before the offset commit redelivers the event, so every
  action is safe to repeat: vouchers are `UNIQUE(booking_id, type)`, alerts carry a `dedupeKey`, retag is a set.
- **Agents catch up.** Unlike the BFF's live push, they never skip old events: if they were down, passengers still
  get their vouchers when they come back.
- **Failures:** retried with backoff (network/5xx); permanent failures and unreadable events go to the
  dead-letter topic `skyassist.agents.dlq` with the error in a header, and the stream keeps moving.

## Run / try
`npm run dev` from the repo root starts it with the other services. Then `npm run simulate` (repo root) plays a story:
bag loaded, gate change, 45 min delay (nothing), 2 h 30 (meal vouchers + alerts), 4 h 30 (hotel too).

`/health` shows Kafka status, last event time, dead-letter count and whether the LLM is on.
`/metrics`: `agent_events_total{topic,result}`, `agent_actions_total{agent,action,result}`,
`agent_message_source_total{source}`, `agent_handle_seconds{agent}`.
