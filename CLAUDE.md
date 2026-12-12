# CLAUDE.md — QuoteMaister developer rules

Read `AGENTS.md` (shared rules) and `SECURITY.md` (protected areas) first. They apply in full.

## Workflow

1. Work on a branch; never commit to `main`. Open a pull request against the branch named in the task
   (the redesign work targets `redesign-v2`).
2. Before every push run the checks in `AGENTS.md` → "How to verify" and report the exact results. A check that was
   not run is reported as not run.
3. After a Codex review, classify every finding in the pull request:
   - **confirmed** — reproduce it, fix it, add or extend a test that fails without the fix;
   - **rejected** — explain why with a reference to the code;
   - **needs owner** — protected area, product decision or real data: do not change anything, ask.
4. Post one summary comment per round: `ai-round: N/3`, the table of findings and the check results.
5. Stop after round 3, or earlier when the review is clean. Then post the final report and wait for the owner.

## Project facts

- Commands: `npm run typecheck | lint | test:unit | build`. Run `npx next typegen` before typecheck.
- Before a commit: `python3 scripts/extract-ua.py` must not leave `/v2` strings in `lib/i18n/strings.json`
  (restore that file if it changed), and restore `tsconfig.tsbuildinfo` / `next-env.d.ts`.
- `mobile/` and `demo-site/` are not uploaded to Vercel (`.vercelignore`): web code must not import from them.
- `lib/oauthRules.ts` and `mobile/oauthRules.ts` are byte-identical copies; edit both.
- `/v2` strings need uk / pl / es translations in `lib/v2/dict.ts` and an id (`node scripts/v2-i18n-ids.mjs --write`).
- Interface text is Ukrainian in the current app; code comments and commit messages are English.
- Archives or logs shared outside the repository must not contain client names or the `_to_delete/` folder.

## Full Feature Parity

When a `/v2` screen is proposed as a replacement for a current one, add the parity checklist from `AGENTS.md` to the
pull request and do not remove or redirect the old screen until the owner has approved every `missing` / `changed`
item.

## Never

Merge (except into `redesign-v2` on the owner's direct command naming the pull request — `AGENTS.md`, rule 1a), deploy
to production, apply a migration to production, read production data, add a paid API or service, change a protected
area without the owner's explicit approval in the task. Never merge into `main`.
