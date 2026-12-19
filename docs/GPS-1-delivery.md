# GPS-1 phone delivery contract

The server side (GPS-1s, PR #79) is live code; this contract is what the iPhone app (GPS-1) implements.
Implementation: `mobile/geo.ts` (Expo glue), `mobile/geoStore.ts` (SQLite queue), `mobile/geoProtocol.ts` (pure protocol logic, unit-tested).

**Never store or send raw phone coordinates.** A position is turned into a distance to the site immediately; only distance, accuracy and timestamps are queued and sent. Site coordinates (job addresses) come from the server and may be kept for the distance calculation.

## 1. Access (G3)
There is no separate sign-in for GPS. Both endpoints are authorised by the **worker link token** (`token`) — in the query string for `GET`, in the JSON body for `POST` — plus the bound device id (`device`, the server stores only its hash). No Supabase session is used.

## 2. Zones and mode — `GET /api/worker-geo?token=…&appVersion=…`
Without `appVersion` the server answers exactly as for the old app (`{regions}`, 120 m). With `appVersion`:

| Field | Meaning |
|---|---|
| `regions[]` | `{id, lat, lng, radius}` — site coordinates; `id` may join several project ids with `,` (one address). Register at most 20 (iOS limit per app). |
| `mode` | `off` · `shadow` · `live` |
| `delivery` | `two_step` (shadow/live) or `with_fix` (off). Unknown / missing → behave as `with_fix`. |
| `params` | `freshSec`, `maxAccM`, `radius`, `outer`, `dwellMinSec`, `dwellMaxSec` (in `off`: `freshSec 300`, `maxAccM 200`) |
| `legacyRadius`, `zonesDropped`, `domain` | information |

Refresh on app start, on every foreground, and after sign-in. Keep the last good answer for background wakes.

## 3. Event request — `POST /api/worker-geo` (G2)

| Field | Type / unit | Primary event | Position (`supplement:true`) |
|---|---|---|---|
| `token` | string | ✔ | ✔ |
| `device` | string, 16–64 `[A-Za-z0-9-]` | ✔ | ✔ |
| `id` | zone id exactly as received (`sid` or `sid1,sid2`) | ✔ | ✔ same as the event |
| `event` | `enter` \| `exit` | ✔ | ✔ same as the event |
| `eid` | 8–64 `[A-Za-z0-9-]`, unique per wake | ✔ | ✔ same as the event |
| `at` | ISO time **of the wake** (= `firedAt`) — never the sending time | ✔ | — |
| `firedAt` | ms since epoch, when iOS woke the app | ✔ | — |
| `live` | boolean — a real crossing (false for the start-up state check / "already on site") | ✔ | — |
| `appVersion` | `<app version>-gps1` (`[0-9A-Za-z.+-]`, ≤ 20) | ✔ | ✔ |
| `dist` | metres to the site (integer) | `with_fix` only | ✔ |
| `acc` | metres, horizontal accuracy | `with_fix` only | ✔ |
| `fixAt` | ms since epoch, **when the position was measured** | `with_fix` only | ✔ |
| `attempts` | integer, delivery attempts of this row so far | optional | optional |
| `supplement` | `true` | — | ✔ |

The server judges a position against the event time `at`: usable when `|at − fixAt| ≤ freshSec` and `acc ≤ maxAccM`, and `fixAt` not in the future.

## 4. Delivery flow
* **On wake:** persist the event first, then send it, then request a position immediately. Target the first fresh measurement within **30 s** of `firedAt` (iOS cannot guarantee it — record the actual delay and missing fixes in GPS health; a cached position from before the wake does not satisfy the latency target).
* **`two_step`:** send the bare event without waiting for GPS. Send the first position as a supplement (same `id`, `event`, `eid`). After an arrival, take one independent second measurement after `dwellMinSec` (and no later than 10 min after the wake) — it must have a **newer** `fixAt`.
* **`with_fix` (off / unknown server):** one complete request with `dist`, `acc`, `fixAt`. If no position is available, still send the event without them (the server leaves it for the owner's review). Never manufacture a position.
* **Order:** a position is sent only after its own event has been acknowledged.
* **Persistence:** every row stays in the queue until acknowledged; times are never replaced on replay.

## 5. Server answers and what the phone does (G1)

| Status | Body | Phone action |
|---|---|---|
| 2xx | `{ok:true, …}` — `started`, `hours`, `ignored`, `awaiting`, `deferred`, `review`, `supplemented`, `orphanExit`, `rejoined`, `stale` | **Acknowledge** — remove the row. All of these mean "processed" (held / review states are the server's business). |
| 409 | `code:"primary_missing"` (`error:"event not received yet"`) | **Retry later** — after the primary event is delivered. |
| 409 | `code:"primary_pending"` (`error:"event still being processed"`) | **Retry later.** |
| 409 | `code:"identity_mismatch"` (`error:"event identity mismatch"`) | **Quarantine** — never retry; keep for the GPS health report. |
| 409 without `code` (older server) | match the `error` text above | as above |
| 429, 5xx, network error / timeout | — | **Retry** with bounded backoff: 15 s, 30 s, 1, 2, 4, 8, 15, 30 min, then hourly. |
| 400, 403, 404, 422, 426 | `error` | **Quarantine** (a retry cannot succeed: bad link, other device, update required…). |

Rows older than 26 h are quarantined (the server ignores events older than a day). Quarantined rows are kept 7 days for the health report.

Retry triggers: every wake, every app foreground, and the background task (`expo-background-task`, iOS decides when, ≥ 15 min).

## 6. Old app queue
The previous app version kept a queue **with coordinates** in SecureStore. On first start the new version sends those events once in the old format (the server converts them to a distance in memory) and deletes the old queue.

## 7. GPS health (daily, on the phone; sent with `action:"geo_status"` as `health` — stored by the server from GPS-5)
Events, sent, retries, quarantined, fixes, missing fixes, slow fixes (> 30 s), total fix delay, last error, last successful send, battery at the first and latest check of the day, queued and quarantined rows, app version.

## 8. Shadow report and device tests
Compare start times for legacy and new decisions per visit. Report missing, delayed and over-30-second fixes separately. Test on device: immediate delivery, app suspended, no fix, offline replay (basement), both 409 cases, identity mismatch, kill switch (`GEO_V2_MODE=off` → `with_fix`).

## 9. Server reconciliation
The morning review job runs daily at 13:00 UTC and the evening job at 01:00 UTC (Vercel Hobby: daily jobs, within the hour). Both report unresolved events at least ten minutes old once. Only the evening job handles open shifts. Scheduling and push delivery are best effort.
