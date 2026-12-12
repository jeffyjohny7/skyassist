# Debezium connectors (CDC)

`docker compose up -d` registers both automatically (the `connect-init` job). Re-register any time:
`docker compose up connect-init`

| connector | reads | topics |
|---|---|---|
| `skyassist-postgres` | Postgres WAL via `pgoutput` (publication `skyassist_pub`, slot `skyassist_slot`) | `skyassist.public.flights`, `.seats`, `.bookings`, `.vouchers` |
| `skyassist-mongo` | MongoDB change stream (replica set `rs0`) | `skyassist.skyassist.bag_scans`, `.notifications` |

Check: `curl -s localhost:8083/connectors?expand=status`

Production notes: the database password here is a local-dev value. In production, give Debezium its own
replication-only user and inject the password through a Kafka Connect config provider or secrets manager,
never in the connector JSON (anyone who can read the Connect REST API can read connector configs).
