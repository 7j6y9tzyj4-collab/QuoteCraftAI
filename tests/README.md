# Tests

## Unit / concurrency (offline)
    npm run test:unit
- `cas_concurrency.test.mjs` — two devices save the same record concurrently; both edits survive, a stale write is rejected.
- `redact_merge.test.mjs` — log redaction removes tokens/JWT/keys/emails/phones; 3-way merge keeps both sides' edits.
- `safeFetch.test.mjs` — SSRF guard rejects http, IP literals, localhost, metadata IPs, credentials, non-443 ports, non-allow-listed hosts.

## Database (run against a Supabase branch or, read-only, inside a rolled-back transaction)
Each file is wrapped by the caller in `BEGIN; … ROLLBACK;` so nothing is kept:

    psql "$DB_URL" -v owner_user=<uuid> -v second_user=<uuid> \
      -c 'begin' -f tests/sql/p0_cas_and_shift.sql -f tests/sql/p1_stripe_links.sql -f tests/sql/tenant_isolation.sql -c 'rollback'

- `p0_cas_and_shift.sql` — project revision bump, CAS stale/fresh writes, client revision guard, atomic idempotent shift close.
- `p1_stripe_links.sql` — Stripe payment recorded exactly once; new shared links get a default expiry.
- `tenant_isolation.sql` — a second real account cannot read/modify the first account's rows, storage files or privileged RPCs, and cannot self-grant subscription/AI limits.
