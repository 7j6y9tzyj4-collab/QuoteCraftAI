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
| `appVersion` | `<app version>+<native build>-gps1` (`[0-9A-Za-z.+-]`, ≤ 20), e.g. `1.0.0+26-gps1` | ✔ | ✔ |
| `dist` | metres to the site (integer) | `with_fix` only | ✔ |
| `acc` | metres, horizontal accuracy | `with_fix` only | ✔ |
| `fixAt` | ms since epoch, **when the position was measured** | `with_fix` only | ✔ |
| `attempts` | integer, delivery attempts of this row so far | optional | optional |
| `supplement` | `true` | — | ✔ |

The server judges a position against the event time `at`: usable when `|at − fixAt| ≤ freshSec` and `acc ≤ maxAccM`, and `fixAt` not in the future.

## 4. Delivery flow
* **On wake (both modes):** first persist the event (without a position) in the queue, then request a position. If iOS ends the app while measuring, the event is still queued. Target the first fresh measurement within **30 s** of `firedAt` (iOS cannot guarantee it — record the actual delay and missing fixes in GPS health; a cached position from before the wake does not satisfy the latency target).
* **`two_step`:** the bare event is sent at once. The first position follows as a supplement (same `id`, `event`, `eid`). After an arrival, one independent second measurement after `dwellMinSec` (and no later than 10 min after the wake) — it must have a **newer** `fixAt`.
* **`with_fix` (off):** the event is held until its position is attached, then sent as one complete request with `dist`, `acc`, `fixAt`. No position within **60 s** of the wake (incl. after an app restart) → it is sent without one (the server leaves it for the owner's review). Never manufacture a position.
* **Timeline order (strict, per person):** an event and its *first* position share one place in the timeline (event `seq` = wake time; first position `seq` + 0.0005). The queue is delivered head-of-line in that order: a later event is never sent before an earlier event's first position has been sent or given up (60 s), and a row waiting for a retry (429/5xx/network/409 pending) blocks everything after it. Quarantined rows do not block. Second (dwell) measurements take the place of their own measurement time.
* **Rejected event:** a position or second measurement is never queued for an event that the server rejected (quarantined); a stray one is dropped. A position whose event the server reports missing (`primary_missing`) is retried; after **5 such answers** (counted separately — network errors, 429, 5xx and `primary_pending` never use up this limit) it is quarantined — it never blocks the line.
* **Unsupported server:** until the zone answer contains `mode` and `delivery` (GPS-1s deployed), nothing in the new format is sent; events stay queued (up to 26 h).
* **Persistence:** every row stays in the queue until explicitly confirmed; times are never replaced on replay.

## 4a. Person binding (P2)
Queue rows, settings, zones, second measurements and health are keyed by `who` = SHA-256 of the link token (the token itself is never stored in the queue). Only the signed-in person's rows are sent, with that person's token. Sign-out removes the token, not the queued events; they are sent when the same link signs in again.

## 5. Server answers and what the phone does (G1)

| Status | Body | Phone action |
|---|---|---|
| 2xx | JSON object with `ok:true` — `started`, `hours`, `ignored`, `awaiting`, `deferred`, `review`, `supplemented`, `orphanExit`, `rejoined`, `stale` | **Acknowledge.** All of these mean "processed" (held / review states are the server's business). |
| 2xx without a JSON `{ok:true}` (204, HTML, `null`, `{ok:false}`, broken JSON) | — | **Not a confirmation → retry** (bounded backoff, max age 26 h). |
| 409 | `code:"primary_missing"` (`error:"event not received yet"`) | **Retry later** — after the primary event is delivered. |
| 409 | `code:"primary_pending"` (`error:"event still being processed"`) | **Retry later.** |
| 409 | `code:"identity_mismatch"` (`error:"event identity mismatch"`) | **Quarantine** — never retry; keep for the GPS health report. |
| 409 without `code` (older server) | match the `error` text above | as above |
| 429, 5xx, network error / timeout | — | **Retry** with bounded backoff: 15 s, 30 s, 1, 2, 4, 8, 15, 30 min, then hourly. |
| 400, 403, 404, 422, 426 | `error` | **Quarantine** (a retry cannot succeed: bad link, other device, update required…). |

Rows older than 26 h are quarantined (the server ignores events older than a day). Quarantined rows are kept 7 days for the health report.

Retry triggers: every wake, every app foreground, an in-app timer for the next due row **or the end of a 60 s position wait** (also after an app restart, from the wake time) while the JS runs (iOS may suspend it), network coming back while the app runs (NetInfo — rows that waited only because of a network error become due at once; 429/5xx keep their backoff), and the background task (`expo-background-task`, iOS decides when, ≥ 15 min). One flush at a time; a trigger during a flush runs one more pass after it.

## 6. Old app queue (P3)
The previous app version kept a queue **with coordinates** in SecureStore. At the first start of the new version (module load, before any sign-in/out) it is bound to the link signed in at that moment (`qc_geo_queue_owner` = owner key), or marked `orphan` if nobody is signed in. Retries after a keychain read error reuse the link read at startup, never a later sign-in; after the first run an unbound queue becomes `orphan`. It is sent only under that same link, once, in the old format (the server converts it to a distance in memory), with a stable `eid` persisted before the first attempt; an item is removed only after an explicit `{ok:true}` (4xx that cannot succeed: removed and counted as `legacyDropped`; network/429/5xx/409/no confirmation: kept). A read error or broken JSON never deletes it. An orphan queue is never sent.

## 7. GPS health (daily, on the phone; sent with `action:"geo_status"` as `health` — stored by the server from GPS-5)
Events, sent, retries, quarantined, old-queue status (`legacy`: none / pending / orphan / other_person / unbound / unreadable), `legacyDropped`, fixes, missing fixes, slow fixes (> 30 s), total fix delay, last error, last successful send, battery at the first and latest check of the day, queued and quarantined rows, app version.

## 8. Shadow report and device tests
Compare start times for legacy and new decisions per visit. Report missing, delayed and over-30-second fixes separately. Test on device: immediate delivery, app suspended, no fix, offline replay (basement), both 409 cases, identity mismatch, kill switch (`GEO_V2_MODE=off` → `with_fix`).

## 9. Unconfirmed departures (server)
If a shift of the new app contains a departure that was never confirmed by a position (`exit_awaiting_fix`, `exit_needs_review`, `exit_superseded_by_return`) and the person later arrived again, the server closes the shift **without** automatic hours: a **0-hour** entry with the exact possible exit and return times lands in the project's work log (so the owner finds it even without a notification), and the owner is notified with the hours if worked throughout; the owner enters the hours. No break is invented and the break/rounding rules are unchanged.
* **Return** = the first *accepted* arrival (`started` / `rejoined` / `already on site`, also after a held arrival is resolved) on the **same project** after the departure. A rejected, still unconfirmed or other-project arrival is never the return.
* **Read errors:** a failed database read is never "no doubtful departures" — the request fails (500), nothing is closed or credited, and the phone retries with the same `eid` (the same position sent again is an idempotent retry, not a second measurement). A database without the GPS-1s columns (before the migration) keeps the old behaviour. No row limit is applied before filtering by project.
* **Reported mark:** the departures are marked as reported only after the notification was actually delivered; otherwise the morning/evening review job sends them (`exit_superseded_by_return` included) and marks them then — never twice.

## 10. Server reconciliation
The morning review job runs daily at 13:00 UTC and the evening job at 01:00 UTC (Vercel Hobby: daily jobs, within the hour). Both report unresolved events at least ten minutes old once. Only the evening job handles open shifts. Scheduling and push delivery are best effort.

## 11. GPS-9: a departure without opening the app (phone only; no server, SQL or rule change)
* **Background time** (`mobile/modules/qc-bg`): every geofence wake and second-measurement wake takes its **own** iOS background task before its first await and ends it once — `done`, `error`, or by iOS (`expired`). Ending one never shortens another. When iOS starts a terminated app for a zone event, a `launch` task covers the time until the JS code runs (≤ 20 s). A retry that becomes due within 20 s is sent while the task is held; attempts and backoff are unchanged. No continuous location tracking.
* **After a process restart** `expo-location` asks iOS for the state of every zone, so all zones are reported at once. What the phone knows by itself (state lost or unreadable, changed project list, an earlier "left") **never** drops a departure. A "left" may be dropped only when all of these hold: it comes within 10 min of a zone or process start; the **server** answered an earlier departure of that same zone id with "no open shift" (`hours`, `closedForReview`, `orphanExit`, `no open shift here`, `sibling exit…`, `already closed`); no arrival there since, under any zone id that shares a project with it (A → A,A2 → A; an answer that comes after such an arrival is not kept either); and a fresh, accurate position is more than 2 km (or 5 radii) from the site. Such an event is saved first and held for its position; without a usable one it is sent.
* **One position per burst**: wakes within 3 s share one measurement (memory only); each zone gets its own distance. The second measurement after an arrival never uses it.
* **Order** stays strict per person across all sites. Events of the same millisecond now get distinct places (step 0.001), so the second one cannot get between the first one and its position.
* **Diagnostics** (`diag` table, 7 days, ≤ 400 rows): app build, wake, saved, first request started, started requests, position received, confirmed, why the line waited; how each background task ended is kept by the native side (`UserDefaults`, last 60). Started requests are counted before `fetch`, apart from `attempts`. No coordinates, distances or token. Read it on the phone: tap the bottom line of the app → "Поділитися".
