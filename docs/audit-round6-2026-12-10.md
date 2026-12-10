# Audit round 6 — fixes for ChatGPT's review of 419a3c9

Base: `419a3c9141bf05a58344d9abe85d34435ea5dc71`. Production (`origin/main` cf21a4b) unchanged.
Migration `20261210220000_audit_round6.sql` is **NOT applied** to production (nor is round 5's `20261210200000`).
Both were applied only to a throw-away local PostgreSQL 16 database (`tests/localdb/run.sh`, also the new CI job `sql`).

| # | Finding | Fix | Verified by |
|---|---|---|---|
| 1 P0 | `PaymentsScreen.tsx` auto-assigned `clientId` by name (`findClient`) on every save and when creating a statement from a quote | Removed the name-based pass in `persist()`. A statement from a quote takes only the estimate's own `clientId`. Estimates (`QuoteCraftApp.tsx`) now keep an explicit `calcClientId` set only by picking a client, adding one, or opening from a client card; it is saved in the draft, the saved estimate, the shared quote snapshot and the statement made from it. No name lookup at save time anywhere. Legacy records without `clientId` stay unpinned until `supabase/manual/pin_legacy_client_link.sql` is run deliberately. | `tests/unit/round6.test.mjs` (6 checks on this) |
| 2 P1 | `worker-geo`: `finish_geo_event` error only logged, success returned | `done()` returns **503** ("not confirmed, try again") if `finish_geo_event` fails, so the phone retries; the event stays pending and is taken over after 2 min. All `worker_shifts` / `worker_links` reads go through `must()` and throw on a DB error (no more `data ?? []` silently treated as "no shift"). `worker_gaps`: unique index `(token, from_at)` + `upsert … ignoreDuplicates`, gap notification only when a row was really inserted → reprocessing is idempotent. An offline event older than the currently open shift is ignored (cannot close a newer shift out of order). | `round6.test.mjs` (4 checks), `tests/sql/round6.sql` (duplicate gap → 1 row) |
| 3 P1 | `reopen_shift` deleted a `worker_inbox` hours row already stored in `user_statements` but not yet `applied_at` | `reopen_shift` now refuses when the hours row is applied, is claimed (lease < 15 min), **or `inbox_entry_stored()` is true**; the row is kept and the old shift stays closed. | `tests/sql/round6.sql`: saveCloud OK → crash before `finish_inbox` → lease expired → `reopen_shift` refused, row kept, shift closed → recovery `claim`+`finish` marks it applied exactly once; a never-stored row can still be reopened. **Negative control:** the same test on a DB without this migration fails with "reopen_shift deleted hours already stored in the account". |
| 4 P2 | `pin_legacy_client_link.sql` used psql variables inside `DO $$` (not substituted) | Variables are passed with `set_config('qm.client_id', :'client_id')` / `set_config('qm.token', :'token')` before the block and read with `current_setting()` inside. Same fix applied to every SQL test that used psql variables inside `DO`. | `tests/sql/manual_pin.sql` runs the real script with `-v`: pins a legacy link; refuses "already pinned" and "client belongs to another account". |
| 5 P2 | `claim_push_endpoint` removed the helper's Expo binding before all ownership checks passed | Rewritten as *all checks first, then writes*: a `conflict` / `conflict_helper` result returns before any row is touched; the helper binding is cleared only on the same device after every check passed. | `tests/sql/round6.sql`: owner claim conflict → helper binding and the other account's token unchanged; claim from another device → `conflict_helper`, nothing changed; same phone role switch → works. |

## Test results (this commit)
- `npm run test:unit`: all pass — round3 40, round4+5 48, safeFetch 38, round6 10, CAS + redact suites.
- `tests/localdb/run.sh` (all migrations on empty PG16 + seed): p0, p1, tenant isolation, compat with production main, round3, round5, round6, manual_pin — **ALL SQL TESTS PASSED**.
- `tsc --noEmit` web and mobile: clean. `npm run build`: success. ESLint: 0 errors (warnings only, all in pre-audit code).
- CI: new job `sql` (postgres:16 service) added beside `web` and `mobile`.

## Not changed
Design, features, GPS thresholds (kept until real-device testing), mobile app (no change → TestFlight build 14 still current), Stripe Connect (separate phase), production database and `main`.

## Rollback
`supabase/rollback/20261210_audit_down.sql` gained a round-6 section (drop index `worker_gaps_one_per_break`; re-run 20261210200000 to restore the round-5 bodies of `reopen_shift` / `claim_push_endpoint`).
