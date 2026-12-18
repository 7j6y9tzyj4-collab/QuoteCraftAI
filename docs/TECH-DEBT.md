# Technical debt

Known weaknesses that are deliberately not fixed in the PR that found them. Add new items at the end.

## 1. "My prices" saves the whole price list at once

`savePrices` in `components/QuoteCraftApp.tsx` upserts the complete `user_prices.prices_data` array with no version check.
If the price list is edited on two devices, the last save silently overwrites the other one.

The one-rate update from a price suggestion (PR #69) does not use this path: it re-reads the list and writes with
compare-and-swap on `updated_at` (`saveRate` in `lib/priceIntel.ts`). The price editor should move to the same approach
(per-row changes applied to the fresh stored rows, write only if unchanged since read).

Found: independent audit of PR #69, 2026-12-16. Not fixed there: out of scope, touches the main price editor.

## 2. No isolated test database for server integration tests

Unit tests run against fakes; the `sql` CI job checks migrations and policies. Nothing exercises the real
browser → Supabase path (REST filters, RLS, compare-and-swap writes) because the only database is production.

Needed: a separate Supabase project (or the local Supabase stack in CI) with the same migrations and throwaway
accounts, plus integration tests for writes — first of all the one-rate price update: success, stale rate,
concurrent save, RLS refusal for another account.

Found: independent audit of PR #69, 2026-12-16. Until then, a successful server-confirmed save of a price
suggestion is verified only by the owner on a preview build.
