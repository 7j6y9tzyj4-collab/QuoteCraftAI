# Audit round 7 — fixes for ChatGPT's review of 6b19f9c

Base: `6b19f9c2ae6f57e52c42d5cebd41dfd4032ecf08`. Production (`origin/main` cf21a4b) unchanged.
New migration `20261210230000_audit_round7.sql` — **not applied** to production. Rounds 5–7 migrations were run together
against the production database **only as a dry run** (one transaction aborted on purpose at the end; afterwards verified that no
function, index or column from them exists in production).

| # | Finding | Fix | Functional test |
|---|---|---|---|
| 1 | `ClientPicker` passed only a name | `ClientPicker` takes `valueId` and calls `onChange(name, id)`. The id comes from `resolvePick()`: the chosen id while the name is unchanged; otherwise a name only when it is unique. Two clients with the same name → no id; the picker shows a "Кілька клієнтів з таким ім'ям — вибери" chooser (one button per client with address/phone) and calls `onChange(c.name, c.id)`. "Save as new client" is not offered for a duplicated name. Both estimate pickers and the statement picker pass `valueId` and store the id from the callback. | `tests/unit/round7.test.mjs`: `resolvePick` on twins / explicit id / edited name; **ClientPicker is rendered** (react-dom/server): twins → chooser with both clients and no "save"; `valueId` → exactly the chosen twin |
| 2 | `clientHistory()` grouped money by name; `findClient()` fell back to a name when the id was not found | `findClient(clients, name, id)`: with an id → that client or `null` (never another client by name). `clientHistory(c, calcs, statements, clients)` uses `belongsTo()`: records with `clientId` match by id only; legacy records without `clientId` match by name **only if that name is unique** among clients (otherwise they belong to nobody until pinned). `ClientsScreen` passes the client list. | twins John Smith A/B: A sees only its $1,000 statement, B only its $50 statement and $5,000 estimate; ambiguous legacy record goes to nobody; a record pinned to a deleted client does not move to a same-name client; `findClient` with a deleted id → `null` |
| 3 | `onNewEstimate` set the name only | `setCalcClient(c.name); setCalcClientId(c.id)` | covered by `round6.test.mjs` source check (`setCalcClientId(c.id)` on every client-card entry point) |
| 4 | Stale offline **enter** could close a newer shift; reopen did not check the time | Route logic moved into pure `enterDecision()` / `exitDecision()` (`lib/geoCheck.ts`) and used by `worker-geo`. Enter: event at or before the open shift's start → ignored (never closes it); no open shift and the event is older than the helper's last recorded exit → ignored (no shift "in the past"); rejoin only if `at ≥ exit` and within 20 min. In SQL, new `reopen_shift(shift, token, p_at)`: refuses `p_at` null, `p_at < end_at`, `p_at − end_at ≥ 20 min`, or when another shift of the helper ended later. The 2-argument version (current production code) delegates with `now()`. | unit: 9 enter/exit order cases; `tests/sql/round7.sql`: return before exit → refused, shift stays closed, hours row kept; 25 min → refused; newer shift ended → refused; 10 min → reopened; null time → refused |
| 5 | `finish_geo_event` returned void | Returns `boolean`: `true` only when exactly one event row was updated (p_ok) / removed while pending (p_ok = false). The route acknowledges the phone only when `finishConfirmed(res)` — no error **and** `data === true`; otherwise 503 so the phone retries. | unit: only literal `true` confirms (false, null, undefined, "true", 1, {} and error+true all rejected); SQL: existing → true, missing → false, release of processed → false, release of pending → true |
| 6 | Text-only checks | All new tests call the real functions / render the real component / run the real SQL. **Negative control:** `round7.sql` on a DB without the round-7 migration fails. | — |

## Results (this commit)
- `npm run test:unit`: round3 40, round4+5 48, round6 10, **round7 39**, safeFetch 38, CAS, redact — all pass.
- `tests/localdb/run.sh` (empty PostgreSQL 16, all migrations in order): p0, p1, tenant isolation, compat with production main, round3, round5, round6, **round7**, manual_pin — ALL PASSED.
- `tsc` web + mobile: 0 errors. ESLint: 0 errors. `npm run build`: success.
- Production dry run of migrations 5 + 6 + 7: applied cleanly on the real schema and data (finish_geo_event → boolean, both reopen_shift versions present, data counts unchanged), then aborted; verified absent afterwards.

## Not changed
Design, features, GPS thresholds, mobile app code (TestFlight build 14 still current), Stripe Connect, production DB and `main`.
