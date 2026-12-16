# QuoteMaister 2.0 — unified design checklist (PR #60)

Source of the design: `redesign-v2` @ `d7073af` (demo https://quotemaister-demo.vercel.app/v2/). Base: the working app.
Rules: presentation only — no change to business logic, formulas, data, API/SQL, auth, GPS, receipt scanning, Stripe.
Legend: [x] done · [~] unified by the global layer, own markup still old · [ ] not started.

## 1. Shared design system
- [x] Demo stylesheet generated 1:1 (`app/qm2-app.css`, `scripts/gen-qm2-app-css.mjs`)
- [x] Shared components `components/qm2/ui.tsx`: Row, Badge, Segmented, BackBar, Avatar
- [x] Global layer for every old screen (`app/qm2-theme.css`): type, cards, buttons, fields, messages, badges, tab bar
- [x] Demo top bar instead of the old header; «?» help and «New version» kept in it
- [x] Nested screens (schedule, hours, report, own expenses, survey, calculator): one iOS-style bar — «‹ Назад», centred title
- [x] Messages and toasts in the demo style
- [x] Confirmations and alerts: in-app dialog (`components/qm2/dialog.tsx`) replaces `confirm()` / `alert()` in the Apple theme; other themes and the helper / client pages keep the system ones
- [x] Option choice (Good / Better / Best) asked with the in-app dialog instead of a numbered system prompt
- [x] Long grey hints collapsed to two lines everywhere (tap to read); repeated section heading removed (crew)

## 2. Home
- [x] Finance card, quick actions, today, needs attention, helper entries, notifications bell
- [~] Finance detail panels, «On site» card, «Where did I buy this»

## 3. Projects
- [x] List, search, status filter, counters
- [x] Project page: money card, contact actions, Money / Work rows, add payment or expense
- [~] Own expenses, tools block (voice log, store import, month receipts)

## 4. Project sections
- [x] Receipts as a compact list (photo, store, amount, date, items, payment); a tap opens the same editing form — project receipts and own expenses
- [x] Materials: add / scan / batch buttons, compare with estimate, shopping list
- [x] Client payments, «collect now», payment schedule
- [x] Crew & hours, helper links, punch list, sign-off (GPS: look only)
- [x] Photos
- [x] Details: client, work lines, change orders, client decisions, hours budget, profit, review request, PDF / invoice actions
- [x] Duplicates removed: address / phone links under the client field (the page has Call / Directions), totals and PDF actions repeated under every section (now on the overview and Payments only)
- [x] Payments section: money card (balance, total, received, paid %), "Add payment", compact payment history (tap opens the edit strip), then Due now / Payment schedule / Detailed totals / Invoice and PDF as rows that open on tap. Totals and PDF actions now live only here; the overview has a row that leads to them.
- [x] Project page reorganised: money card + quick actions, then menu groups Finance / Work / Information / Documents / Settings. Every former overview block (work lines, change orders, hours budget, client decisions, details, site access, nearby stores, invoice and PDF, profit details, review, status, delete) is its own page with the shared back bar. Work lines are a compact list (tap to edit); change orders are compact cards (tap opens the full editor). Not yet checked with real change-order data.
- [x] Helpers table fits the phone width (name on its own line)

## 5. Estimates and calculator
- [x] Estimates list, search, archive
- [x] Calculator actions grouped into demo lists (Send to client / Documents / Project); duplicated «Save» removed while the unsaved bar is shown
- [x] New estimate (voice / text / photos), calculator, AI edit box, tiers, versions, materials, deposit, send to client, old AI estimate editor

## 6. Clients
- [x] List, search, counters
- [x] Client profile header: avatar, contact actions, totals, new estimate
- [x] Contact form, meetings recorder, site surveys (room draw, 3D), statements and estimates lists

## 7. Schedule and team
- [x] Jobs schedule, hours calendar, crew owed, payouts, helper links

## 8. Finances
- [x] Month earnings, year report, payments due, awaiting replies, exports

## 9. «More»
- [x] Menu structure (demo grouped lists), helper cabinet previews
- [x] «My prices»: one compact row per price, tap to edit; hints collapsed
- [x] Price history, company profile, payment terms, look & language, notifications, subscription, mail receipts, what the app learned, AI usage, backup, password & sign-out
- [~] Translator page (`/translate`)

## 10. Other interfaces
- [x] Helper cabinet (`/w/...`): home rebuilt on the demo helper screen (shift card with timer, money card, quick tiles, today, coming up, job picker); preview banner no longer overlaps the greeting; hints removed; emoji stripped. Per-job forms (hours, receipts, shopping list, GPS clock) keep their layout in the demo palette
- [x] Client pages (`/q/...`: estimate, invoice, sign-off, «Your projects», «Your estimates»): demo type, cards, list rows, buttons, palette; content unchanged — to be checked by the owner on a real link
- [~] Sign-in / sign-up (look only), onboarding
- [x] Pop-ups, confirmations, error and loading states, empty lists — one pass (in-app dialogs with focus kept inside; toasts and messages restyled)

## 11. Final check
- [x] 24 owner screens and sections walked automatically at iPhone width on sample data: no script errors, no sideways overflow (one error on «Subscription» comes from the offline test server)
- [ ] Owner's pass on real data on the iPhone
- [ ] No old look left, no needless duplicates, every function reachable
- [x] Data and money figures unchanged; unit tests and build green (checked on each block; last on the review-round-3 commit)
- [x] Client invoice (/q, kind=invoice): header, money card (Due now vs Balance due when a partial payment is set), Work / Materials / Payments received as rows that open, pending change orders, "How to pay" with a Copy button for Zelle, one date format. Same figures as before (d.totals / d.due).
- [x] Crew and hours (project): money card (owed to helpers, hours, earned, paid), quick actions (hours / payout / extra pay), compact worker list (tap: name, rate, breakdown), hours grouped by date with a worker filter, extra pay and payouts as separate compact lists, worker access as its own block. Punch list and sign-off moved to the project page "Punch list and handover". Same handlers and crewSummary figures.
- [x] Client estimate, change order, estimate bundle and client portal (/q): same layout as the invoice (header, money card, grouped cards, Zelle with Copy). Estimate and change order checked locally against a fake data server; bundle and portal not rendered locally. Sign-off and 3D pages keep the earlier palette-only pass.
- [x] Calculator line items: compact row (client-facing name, quantity, total, optional / own-rate / low-confidence marks); the full editor opens on tap; a single item added by hand opens straight away. Print shows the full item as before. English labels on this screen are intentionally unchanged (it prints as the estimate).
- [x] Calculator top: estimate options (multiplier, discount, deposit, purchasing %) and note templates fold into one row each. Materials and receipts (project): money card, receipts first, then Shopping list / Compare with estimate / Project estimate / Purchasing and delivery as rows that open on tap; the Cmd+V paste zone is hidden on touch screens.
- [x] Client card: under the header and "New estimate" — Projects and Estimates as compact lists (plus the one-link-for-all row), then Contacts and notes / Meetings / Site surveys / Earnings as rows that open on tap. Project photos page drops its duplicate heading. Projects/estimates lists not seen locally (test client has none linked).
- [x] "More" sub-pages: back bar on the page background with the form in one card (My prices still has the bar inside its card). Appearance: the Classic pill no longer shows as selected in the Apple theme; presets, home-block checkboxes and bottom-menu order are hidden in the Apple theme because they only drive the classic / business layouts.
- [x] Review round 3 (Codex): accepted change orders sync on any project page (ChangeOrders stays mounted), meeting recorder stays mounted while its section is hidden, client pages open their collapsed sections for printing, receipt opened from a notification stays open, estimate delete works on the current list, price rows open from the keyboard, dialog keeps Tab inside.
- [x] Schedule and hours calendar: shared back bar outside the card.
- Still [~] on purpose (look unified by the global layer, inner layout unchanged): home finance detail panels and "On site" card, own expenses and tools block, site survey / room draw / 3D, translator page, sign-in and onboarding, client sign-off page. English labels on the calculator stay because that screen prints as the estimate.
