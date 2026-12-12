# SkyAssist app (web, iOS, Android from one codebase)

Expo (React Native + react-native-web). A **shell** composes four **micro-frontends**, each its own package with its own owner:

| package | screen | who sees it | talks to (via the BFF) |
|---|---|---|---|
| `@skyassist/mfe-flight-status` | My flight: route, gate, delay, voucher QR codes, bag summary | passengers | `myTrip` (Postgres + MongoDB in one query) |
| `@skyassist/mfe-seat-rebooking` | Rebook: alternative flights, live cabin seat map, 3-minute hold, confirm | passengers | `alternatives`, `seatMap`, `holdSeat`, `confirmRebooking` |
| `@skyassist/mfe-baggage-tracker` | Bags: scan timeline per bag, alerts | passengers | `myBags`, `notifications` |
| `@skyassist/mfe-ops` | Departures board, one-tap delay / gate / cancel, bag scanner, voucher redemption, live event feed | airport staff | `flights`, `updateFlight`, `recordBagScan`, `redeemVoucher` |

Shared packages: `@skyassist/ui` (design tokens + components, incl. the SVG seat map) and `@skyassist/core`
(GraphQL client, session, one live WebSocket, navigation bus).

**MFE contract** (all the shell knows): `{ name, title, icon, roles, version, Component }`.
The shell filters MFEs by the signed-in role, wraps each in an error boundary (one crashing MFE never takes down
the app), and MFEs open each other only through `navigate('<name>')`. They never import each other.

## Run (Codespace)

```bash
cd frontend
npm install          # first time only (a few minutes)
npm run web          # Expo web on port 8081
```

Open port **8081** from the Ports tab. The app finds the BFF by itself (`…-8081.app.github.dev` → `…-4000.app.github.dev`).
Set port **4000** to **Public** while you use the app: a page on another port can't send GitHub's login cookie for
a private port. Data stays protected by the sign-in token.

Sign in as a passenger with `K7Q2ZP` / `Menon` (or `M3X9LT` / `Nair`), or tap "Airport staff?" with `ops-demo-password`.
Demo tip: staff console in a laptop window, passenger on your phone's browser, and change things from the console.

Native: `npm start` and scan the QR with Expo Go (phone on the same network as the computer running Metro), with
`EXPO_PUBLIC_BFF_URL` set to a BFF address the phone can reach.

## Design system (`packages/ui/src/tokens.js`)

Soft lavender-mist → peach-blush canvas, white glass cards, **ink** (#14161B) for text and primary actions, and one
**signal orange** (#FF6B3D) reserved for what needs attention: delays, your seat, live changes. Type is **Inter**
with tabular digits for times, prices and the hold countdown. Every colour and size comes from the tokens file.

## Live updates

`LiveProvider` keeps one WebSocket to `/live` (token sent as the first message, never in the URL) and reconnects
with exponential backoff and jitter. Screens subscribe with `useLiveEvent('flight.updated', fn)`:
- My flight: gate/status/time update in place and the changed box flashes orange; toasts for gate changes, delays and cancellations
- Rebook: seats taken by others turn grey instantly; if your selected seat goes, you're told to pick another
- Bags: a new scan moves the timeline; alerts appear without refreshing
- Ops: every event is listed in the live feed (proof the CDC pipeline is flowing)
