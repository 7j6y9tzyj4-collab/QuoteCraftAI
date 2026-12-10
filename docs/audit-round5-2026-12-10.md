# QuoteMaister — audit round 5 (changes on top of 0b7640d)

Compare with **`0b7640dd03a160c430e9c6daf538f752d341068c`**. Production (`origin/main` cf21a4b) not changed; branch not merged.
**New migration `20261210200000_audit_round5.sql` is NOT applied to production** (as instructed). It was executed only inside a rolled-back transaction together with `tests/sql/round5.sql` (result: `ROUND5 SQL OK`; afterwards verified that the production schema is unchanged). The branch code depends on it — it must be applied before the merge.
GPS thresholds unchanged. No design change, no new features, no data deleted.

## 1. Unique reservation id (claim_id) — migration, `lib/inboxApply.ts`, `components/PaymentsScreen.tsx`
* `claim_inbox()` stamps every reserved row with a fresh `claim_id` (one per call) and returns it.
* `finish_inbox(claim_id, ids)` marks a row applied only if `claim_id` still matches (a process whose lease expired and whose rows were re-claimed can no longer finish) **and** `inbox_entry_stored()` finds the entry in the owner's `user_statements` in the same statement/transaction. Returns the ids actually finished.
* `release_inbox(claim_id, ids)` only releases the caller's own reservation.
* The app passes the claim id through; anything not finished is released and retried.
* SQL test: A claims → lease expires → B re-claims → A's release = 0 rows, A's finish = 0 rows; B finishes only rows whose entries are stored.

## 2. Unique identity for idempotency — `lib/inboxApply.ts`, `lib/statement.ts`
* Every entry created from a helper record carries `inbox: <worker_inbox.id>` (unique). `presentIn()` and the server check use only this field, never `payload.id`.
* Entry id: hours → row id; receipt/photo → helper's `payload.id` if free in that project, otherwise the row id (no duplicate ids in a project).
* Tests: two receipts with the same `payload.id` → both stored, distinct ids, amounts not mixed; re-run adds nothing; payload id already used by an existing receipt → entry gets the row id; SQL: row whose entry is not stored is never marked applied.

## 3. Legacy client portals — `lib/clientPortalRules.ts`, `lib/clientLinkPick.ts`, `lib/clientLink.ts`, `app/q/[token]/page.tsx`, `supabase/manual/pin_legacy_client_link.sql`
* No automatic matching by name in any case: a portal link without `clientId` shows the existing "This link is no longer valid" page; records are shown only when record.clientId = link.clientId.
* A portal link is created/reused only with a `clientId` (owner must pick the client in the project, existing picker).
* Manual, owner-confirmed migration: `supabase/manual/pin_legacy_client_link.sql` pins one old link to one client of the same account (checks kind, not already pinned, same owner); changes one row or nothing.
* Existing clients keep access: all 3 existing portal links were already pinned (round 4) — nothing to migrate today.

## 4. GPS event crash recovery — migration, `app/api/worker-geo/route.ts`
* `begin_geo_event()` → `new` | `retry` | `duplicate` | `busy`; the event row starts as `pending`.
* After the request has handled the event (any decision, including "ignored" and 422) → `finish_geo_event(ok=true)` → `processed`. Handled error → `finish_geo_event(ok=false)` removes the pending row so the phone's retry is processed at once.
* Server crash mid-way → row stays `pending`; a retry within 2 min gets `busy` (503, phone keeps the event); after 2 min it gets `retry` and processes it. Only `processed` events are treated as duplicates.
* SQL test covers new / busy / crash → retry / processed → duplicate / failed → re-processable.

## 5. bind_geo_device result checked — `lib/geoCheck.ts bindOutcome`, route
Processing continues only if the function returns exactly the caller's device hash; `NULL` (revoked / missing link) → 403 "link not available"; another hash → 403 "device mismatch". Unit-tested.

## 6. Push symmetry — migration (`claim_push_endpoint`)
One Expo token has one role:
* owner registration of a token that a helper link holds → `conflict_helper`, unless the request comes from the same physical phone (device hash = helper link's bound device); then the helper link loses the token (role switch on one phone);
* helper registration of a token any owner account holds → `owner_device` (same owner) / `conflict` (other owner) — unchanged;
* both paths use the same advisory lock. SQL test asserts the token ends up with exactly one holder.

## 7. Tests run
| Test | Result |
|---|---|
| `tests/unit/round4.test.mjs` (rounds 4+5) | 48 checks ✅ |
| `tests/unit/round3.test.mjs` | 40 checks ✅ |
| `safeFetch`, CAS concurrency, redact+merge3 | ✅ |
| `tests/sql/round5.sql` with the migration in a rolled-back transaction | `ROUND5 SQL OK` ✅ |
| typecheck web + iOS, ESLint | ✅ 0 errors (62 pre-existing warnings) |
| CI (GitHub Actions) on the final commit | see `COMMIT.txt` |
Not run this round: the HTTP suite on a preview — the preview uses the production database, which (by instruction) does not have the round-5 migration yet.

## Still open
* Apply `20261210200000_audit_round5.sql` (owner approval) → run `round5.sql` + HTTP suite on a preview → merge.
* Real-phone checks after merge; GPS thresholds after field testing; device pairing first-come (owner notified).
* Stripe Connect — separate phase.
