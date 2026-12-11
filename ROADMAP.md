# QuoteMaister 2.0 — roadmap

Order of work and what stands between the phases. No dates: each phase starts when the owner approves it.
State as of 11 December 2026. See `QUOTEMAISTER_V2_MASTER_SPEC.md` for the rules and `FEATURE_INVENTORY.md` for the
function list.

## Done

- **Security audit of the current application**, eight review rounds, installed in production (commit `36838cd`).
- **Design preview** of the three portals under `/v2` with sample data, four languages, light and dark themes.
- **Review round 1** of the preview: data isolation by DTO, accessibility, CSV import, pricing engine rules.
- **AI collaboration**: Codex reviews every pull request automatically; shared rules merged into `redesign-v2`
  (`AGENTS.md`, `CLAUDE.md`, `SECURITY.md`).
- **CI on `redesign-v2`**: one run per change, secret scan (gitleaks), static-export isolation check.

## Phase 1 — agree the plan (now)

- Owner and ChatGPT review the master specification, the inventory and this roadmap.
- Owner decides the three `changed` items and what happens to each `absent` item (design a place, or drop).
- Owner reviews the screens (gallery / demo) and lists design changes.

Gate: the owner approves the three documents in the pull request.

## Phase 2 — infrastructure waiting for the owner (prepared, postponed)

| Item | Where |
|---|---|
| CI once per change + secret scan on `main` | PR #3 |
| Remove client names from the code; personal-data check in CI | PR #5 (after #3) |
| Vercel builds only `main` and `redesign-v2` | PR #6, PR #7 |
| Branch protection for `main` and `redesign-v2` | two ruleset files prepared for import |
| Repository to private | after protection; needs a test pull request afterwards |
| Separate, restricted GitHub identity for Claude | plan prepared; not started |

Gate: none of this blocks design work; it blocks connecting real data.

## Phase 3 — complete the design

- Fix found defects (PR #8: buttons lost their styles).
- Apply the design changes agreed in Phase 1.
- Give every `absent` and `entry` function that stays a designed place in 2.0, still with sample data.
- Real-device pass: VoiceOver, Dynamic Type, iPhone sizes.

Gate: the inventory has no `absent` row without a decision; ChatGPT review of the design has no open P0 / P1.

## Phase 4 — read-only connection to real data

One portal area at a time, behind a switch, old screens untouched. Server reads only, under RLS, through DTO
mappers. Two-account isolation tests.

Gate: the owner's approval per area (this touches Supabase — a protected area).

## Phase 5 — actions

Writes per area, reusing the current server routes and their protections. Suggested order, lowest risk first:
clients → estimates → project statements and payments records → helpers' hours and receipts → client approvals and
online payment. GPS, authorization and Stripe logic are reused, not rewritten.

Gate per area: parity checklist complete with proof; Codex clean; owner's approval.

## Phase 6 — device testing and switch-over

TestFlight build; checklist on real phones (owner, helper, client link); then, area by area, the new screen becomes
the default while the old one stays reachable. Rollback plan before each switch.

Gate: the owner's explicit approval for each switch and for every production deployment.

## Later, separately

- Stripe Connect for contractors' own client payments.
- A licensed market price source for the Regional Price Calculator.
- Localized PDFs, AI output and push text.

## Open questions

1. Hybrid pricing rule; whole-dollar rounding; per-trade labor rates.
2. Which `absent` functions stay in 2.0 (29 today) and where they live.
3. Four interface languages instead of Ukrainian + automatic English (inventory S06).
4. When the repository becomes private.
