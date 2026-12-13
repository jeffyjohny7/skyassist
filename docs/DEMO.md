# SkyAssist demo script (about 4 minutes)

**Setup before recording**

- Fresh data: `npm run seed`, then `npm run dev` and `npm run web`. Port 4000 set to Public.
- Laptop window 1: the app signed in as **staff** (Ops console).
- Laptop window 2 (incognito) or phone: the app signed in as **Asha**, PNR `K7Q2ZP`, last name `Menon`.
- Tab 3: Grafana on port 3000, dashboard "SkyAssist operations". Tab 4: the GitHub Actions run that failed on `oops.js`.
- Chaos is off (`npm run chaos off`). A second terminal is ready for `npm run chaos slow` and `npm run load`.

| Time | Show | Say |
|---|---|---|
| 0:00–0:20 | Title slide, then Asha's My flight screen: SA 101, on time | "This is SkyAssist. When a flight is delayed, passengers usually queue at a counter. Let's see what happens instead." |
| 0:20–0:45 | Ops console: tap **Delay 2 h 30** on SA 101. Switch to Asha | "Staff tap once. Postgres changes, Debezium sees it, Kafka carries it, and Asha's phone updates in about a second: new time, and a ₹800 meal voucher she never had to ask for." |
| 0:45–1:05 | Open the voucher QR and the agent's message | "The disruption agent issued that voucher by rule. The LLM only wrote the friendly message, and it never sees her PNR." |
| 1:05–1:50 | Asha: **See other flights** → SA 103 → pick a seat on the map → hold → confirm | "She sees real seats on the cabin map. The hold is atomic, so two people can't take the same seat. Confirm." |
| 1:50–2:15 | Asha: Bags tab | "The rebooking agent moved her checked bag to SA 103 and told her. Same tag, new flight." |
| 2:15–2:40 | Ops console: scan her bag as **Loaded**; redeem her voucher; try the same code again | "Staff scan the bag and it appears on her timeline live. The voucher redeems once; the second try is refused." |
| 2:40–3:20 | Terminal: `npm run chaos slow` and `npm run load`. Grafana: rebooking p95 turns red. Ops console: red banner | "Now I slow down the rebooking API on purpose. The p95 goes past half a second, the alert fires, and every staff screen shows this banner with a link to Grafana." |
| 3:20–3:45 | GitHub Actions: the failed Semgrep step `pnr-in-console-log` | "Security runs on every push. Here a file that logged a PNR reached CI, and our own Semgrep rule failed the build." |
| 3:45–4:00 | Architecture slide, then Results slide | "One app on three platforms, a real event stream, three agents that are safe to retry, and security and alerts built in. Thank you." |

**After recording**: `npm run chaos off`, stop the load script with Ctrl+C.

**If something lags**: a phone that was asleep catches up when the app comes back to the front. If the BFF port is busy, run `pkill -f "[s]rc/index.js"` and `npm run dev` again.
