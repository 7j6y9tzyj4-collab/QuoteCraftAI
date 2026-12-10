# Release candidate & safe migration plan — audit branch

**Release candidate:** branch `audit-fixes-2026-12-10`, commit recorded in `COMMIT.txt` of the RC archive.
**Production now:** `origin/main` cf21a4b; DB has the audit migrations up to round 4 (`audit_round4_inbox_push_links_gps`).
**To install:** `20261210200000_audit_round5.sql` → `20261210220000_audit_round6.sql` → `20261210230000_audit_round7.sql`, then merge the branch.
Nothing below is executed without the owner's explicit "yes".

## Why this order (DB first, code second)
- The **current production code** works on the migrated DB: `tests/sql/compat_prod_main.sql` (replays every write of cf21a4b) passes with all
  migrations applied; the 2-argument `reopen_shift` is kept for it.
- The **new code** needs the new functions (`begin_geo_event`, `finish_geo_event → boolean`, `claim_inbox` with `claim_id`, 3-argument
  `reopen_shift`). Deploying code before the migrations would make GPS events return 503 (phones keep them and retry) and pause the inbox — no data loss, but avoid it.

## Legacy records without clientId
`supabase/manual/list_legacy_records_without_client_id.sql` (read-only) lists them for manual review; nothing is pinned by name automatically.
On 2026-12-10: 1 estimate and 4 client links (+ the owner's own-expenses statement, which has no client by design).

## Steps (≈ 20 min, best in the evening when no helper is on site)
1. **Pre-checks (read-only):**
   - no helper has an open shift: `select count(*) from worker_shifts where end_at is null;` → 0 (if not 0, wait or close it in the app);
   - no break duplicates: `select token,from_at from worker_gaps group by 1,2 having count(*)>1;` → empty (was empty on 2026-12-10);
   - inbox not mid-processing: `select count(*) from worker_inbox where claimed_at > now()-interval '15 minutes';` → 0.
2. **Fresh backup** (done 2026-12-10 17:20 CT: logical export of all 37 public tables / 3,509 rows + schema + Storage manifest of 891 objects; Storage file bytes need the owner — see below): Supabase Dashboard → Database → Backups (download), plus schema copy `backup_<date>` as on 2026-12-10 (restore drill in `docs/rollback-plan.md`).
3. **Apply the three migrations in one transaction** (`begin; <5>; <6>; <7>; commit;` via `apply_migration` / SQL editor). Each file is idempotent where possible; if any statement fails the whole transaction rolls back — nothing half-applied.
4. **Post-checks (read-only):** `finish_geo_event` returns boolean; `reopen_shift(uuid,uuid,timestamptz)` and `(uuid,uuid)` exist; index `worker_gaps_one_per_break` exists;
   row counts of `user_statements`, `user_clients`, `user_calc_estimates`, `shared_quotes`, `worker_shifts`, `worker_inbox` equal the pre-check counts; Supabase security advisors: no new warnings.
5. **Production still on old code — smoke test 5 min:** open the app, Оплати, a client portal link, a helper link. (Proves compatibility on real data.)
6. **Merge** `audit-fixes-2026-12-10` → `main` (owner's approval). Vercel deploys; TestFlight build starts automatically.
7. **Run the HTTP security suite** (`tests/http/`) against production with the 🧪 test records, then delete the test records (owner approval).
8. **Practical test** — checklist `docs/TESTING-CHECKLIST-UK.md`.
9. **Later, when every helper has the new app:** set Vercel env `GEO_REQUIRE_DEVICE=1` (old GPS events off).

## Rollback
- Code: Vercel → Deployments → last cf21a4b deployment → Instant Rollback (seconds). The old code runs on the migrated DB (step 5 proves it).
- DB back to the exact round-4 state: `supabase/rollback/20261210_rounds5to7_to_round4.sql` — drops every object added by migrations 5–7 and
  restores the five changed functions **verbatim from production** (bodies captured with `pg_get_functiondef`); its last block compares the md5 of each
  restored function with production and aborts the transaction on any difference. Run only after the code rollback. Tested: on the local DB
  (round 4 → 5–7 → rollback → verified → compat test passes) and on production as a dry run (5–7 + rollback in one transaction → verified → aborted;
  production checked unchanged afterwards).
- Older full down script (all audit rounds): `supabase/rollback/20261210_audit_down.sql`.
- Data: restore per table from the backup (`docs/rollback-plan.md` §3).
