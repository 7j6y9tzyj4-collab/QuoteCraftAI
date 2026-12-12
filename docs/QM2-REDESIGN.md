# QuoteMaister 2.0 — redesign preview (branch `redesign-v2`)

Design preview of the three portals with sample data. Nothing here is wired to production: no Supabase client, no API
route, no SQL, no change to OAuth/PKCE, GPS, Stripe, financial formulas, sync, worker links or client links.
`main` is untouched; do not merge without the owner's approval and an independent audit.

## Where things are
| Path | What |
|---|---|
| `app/v2/(owner)/…` | Owner Portal: Home, Projects, Project Details, Estimates, AI Estimate (request + result), Clients, Client Profile, Payments & Finances, More & Settings, Regional Price Calculator |
| `app/v2/worker/…` | Worker Portal: Home, Jobs, Hours, Receipts, More |
| `app/v2/client/…` | Client Portal: Overview, Documents, public document page (estimate / invoice / change order with approval), Payments, Photos |
| `components/v2/` | Shell (tabs / sidebar, appearance, language), UI kit, owner + client components |
| `lib/v2/demo.ts`, `demo2.ts` | Fictional sample data and simple sums (the app's own formulas are not used or changed) |
| `lib/v2/i18n.ts`, `dict.ts` | Central i18n: English source text → Українська, Polski, Español (US) |
| `app/v2/v2.css` | Design system, scoped under `.qm2` |
| `demo-site/` | Isolated static export of `/v2` (no env vars, no API routes) for hosting without a login |
| `tests/unit/v2_i18n.test.mjs`, `scripts/v2-i18n-keys.mjs` | i18n completeness + isolation test |

## Design system
Accent `#007AFF`; light bg `#F5F5F7`; dark bg `#000`; finance cards `#111827`; cards `#FFF` / `#1C1C1E`; radii 16–20 px; Apple
system font; Lucide icons; Light / Dark / System; 44 pt targets; safe areas; bottom tab bar on iPhone, sidebar from 900 px (iPad
landscape, Mac). Money is always USD (en-US format) and US units stay, whatever the language.

## Languages
`en`, `uk`, `pl`, `es` — each portal stores its own choice (`qm2-lang-owner|worker|client`), `?lang=xx` selects one from a link.
AI Estimate has a separate **Document language**; the PDF preview labels follow it. Names, addresses, company names and saved
user text are never translated. The current app's other languages are not affected.

## Demo functions NOT connected to real business logic
- AI Estimate: fixed sample result; Refine with AI, voice input, Send, Save Draft show a toast only.
- Document language: translates document labels only; translating work items needs the server AI (API change — to be agreed).
- Regional Price Calculator: **no market price source is connected.** Regional and Hybrid show "No market price source connected" and give no amount; there is no regional price book and no factor derived from the state or ZIP. My Prices calculates from a synthetic demo company price list whose values can be typed over on the screen; nothing is saved. Formulas follow `docs/QM2-PRICING-ENGINE-SPEC.md`. With a future verified source, Hybrid shows the company price next to the source's price and applies no blending rule. Add to Estimate is a toast, and is disabled when there is no price.
- Import Homewyse CSV: a real CSV parser (`lib/v2/csv.ts`) reads the chosen file in the browser, suggests a column mapping, validates rows and flags duplicates; nothing is uploaded or saved.
- Worker Portal: shift timer is a visual counter; Finish work, Add Hours, receipts photo are local only. GPS, geofencing, device
  binding, offline sync, push, tokens and personal links are not touched.
- Client Portal: Make a Payment, Approve and Sign, Download PDF show a toast; Stripe, tokens and client links are not touched.
- Quick actions (Receipt, Hours, Payment, Meeting, Invoice), Reports & Export, Team settle-up, notifications: toasts.
- Server-side localisation of push notifications, document templates, invoices and PDFs is **not** implemented (needs API work).

## Access without a Vercel login
The existing project's Deployment Protection is left on. `demo-site/` builds a static copy with no secrets that can be deployed
as a separate Vercel project (see `demo-site/README.md`). Creating that project needs the owner's approval.

## Finance wording
"Gross profit" = received minus recorded job expenses; the card says overhead and taxes are not included. Project card:
"Estimated project profit — contract minus recorded expenses". No "net profit" label anywhere. Progress bars appear only where a
task list exists (done / total); no invented percentages.

## Review round 1 (after commit ac360ca)

**Data isolation.** The Worker and Client portals no longer import the demo data. Their layouts are Server Components
that call `getWorkerPortalData(ctx)` / `getClientPortalData(ctx)` (`lib/v2/portalData.ts`); those run an access check
(`tenantId` + assignment for a worker, `tenantId` + ownership for a client) and build DTOs field by field
(`lib/v2/dto.ts`: `WorkerProjectDTO`, `ClientProjectDTO`). The browser receives only the DTO, through a context
(`useWorkerData`, `useClientData`). A field that is not in the DTO is not in the HTML or JavaScript of the page.
`scripts/v2-export-check.mjs` verifies this on the built static export; `tests/unit/v2_round1.test.mjs` verifies the
mappers and the import rules.

With real data the same two steps stay on the server: the context comes from the verified session or portal link, the
SQL query filters by tenant and assignment under RLS, and rows still pass through the mappers.

**Demo company.** The public demo uses an invented company (Lakeview Home Renovation), invented people, 555-01xx phone
numbers and example.com addresses.

**Photos.** `lib/v2/photoUrls.ts` + `components/v2/usePhotoUrls.ts`: adding photos never revokes earlier previews;
a URL is revoked once, on remove / clear / leaving the screen.

**Accessibility.** Text colours meet WCAG AA 4.5:1 in both themes (checked by a unit test on the CSS tokens); blue as
text and blue as a button background are separate tokens. Small controls have 44 × 44 hit areas. Tab labels are 11px
and wrap instead of being cut off. Sheets trap focus, close on Escape and return focus to the opener. Form fields show
a visible focus ring. **Not verified here:** VoiceOver on a real iPhone and iOS Dynamic Type — these need a device.

**i18n.** `<html lang>` is restored when a portal unmounts. Every string has a permanent id
(`lib/v2/i18n-ids.json`, `scripts/v2-i18n-ids.mjs`) so wording can change later without breaking translations; today
the English text is still the lookup key. `plural()` (Intl.PluralRules) is available for counted text; the current
counted strings are worded count-neutrally ("Rows: 12"). Each portal keeps its own language. User data (names,
addresses, notes, document lines) is never machine-translated.
**Not localized yet (needs API work and a separate approval):** PDF documents, AI estimate output, push notification
text. The language screens say so.

## Estimate block (inventory E04, E05, E07, E08, E10, E14, E15, E16)

The estimate editor (`components/v2/owner/EstimateEditor.tsx`) works on the application's own line type (`CalcItem`)
and shows amounts computed by the application's own functions, imported unchanged: `computeCalcLine`
(`lib/calcEngine.ts`) for a line, `tierSummary` (`lib/tiers.ts`) for totals, the three options and the deposit. The
preview contains no estimate formula of its own; `tests/unit/v2_estimate.test.mjs` checks this.

The import rule of the preview was narrowed to an explicit list for this: besides `lib/v2` and `components/v2`, a
preview file may import only `lib/calcEngine`, `lib/tiers`, `lib/calcTypes`, `lib/types`. The test also proves these
four modules are pure (no Supabase, network, environment or storage) and import only each other.

Demo only: lines, suggestions, rules, versions and archived estimates are sample data of an invented company; Refine
with AI, Send, Save Draft, Create Project and opening an archived estimate show a notice; nothing is saved.

## Client side of an estimate (inventory E07, E14)

On the client document page an estimate can carry a choice: Good / Better / Best, optional items, the final price and
the deposit, and after approval the payment details meant for the client.

- **Server.** `toClientEstimateChoice(ctx, estimate)` in `lib/v2/portalData.ts` first checks that the estimate belongs
  to the session's company **and** client (`canClientSeeEstimate`), then builds the DTO with the application's own
  functions (`tierSummary`, `computeCalcTotals`, `computeCalcLine`, `inTier`), imported unchanged — the same figures
  the current application stores for its client link (`buildQuoteSnapshot`): each option's lines, total and deposit,
  and one price for **every** optional item the contractor offered. The work is linear in the number of lines; there
  is no table of combinations and no limit on optional items. With real data the source will be the stored snapshot
  itself.
- **DTO** (`lib/v2/dto.ts`): options `{ name, lines, addOns, total, deposit }`; lines `{ name, amount }`; add-ons
  `{ id, name, amount }`; `range { low, high }` of the options' base prices; `depositPct`; `payTo`. No quantities,
  rates, complexity, material multipliers, costs, margin, profit, wages or private notes; add-on ids are the client's
  own, not internal line ids.
- **Price of the choice.** `priceOfChoice()` in `lib/v2/dto.ts` is the current application's rule for optional items,
  unchanged (`quoteWithOptions` in `lib/sharedQuote.ts`, `app/q/[token]/OptionsAccept.tsx`): base total plus the
  chosen optional items, to the cent; deposit = the estimate's percentage of that total. The unit test compares it
  with the application's own function on every combination of the sample estimates and on 300 random choices of 42
  optional items. In the application the server prices the choice again on acceptance.
- **New in 2.0, confirmed by the owner (11 December 2026).** The current application offers optional items only on
  estimates without Good / Better / Best. Here they are also offered on top of a chosen option, by the same rule and
  at the same price in every option. An optional item limited to some options is offered only in those.
- **No duplicate work.** An optional item is not offered on top of an option that already includes the same work
  (`workKey()` in `lib/v2/portalData.ts`: the name without case, spacing or punctuation), and the same work listed
  twice is offered once, at the first listing's price. The rule only decides what is offered; it changes no price.
  An id the server did not offer for that option adds nothing (`priceOfChoice` ignores it).
- **Temporary copy of the rule.** `priceOfChoice` copies three lines of `quoteWithOptions`; the owner approved this as
  temporary, guarded by the comparison test. Moving the rule into one shared module is in `ROADMAP.md`, "Technical
  debt".
- **Page** (`app/v2/client/doc/page.tsx`): no formula of its own. No option is pre-selected; approval is possible
  only after a choice; after approval the choice is locked and the deposit instructions appear.
- **Documents list.** Before approval an estimate with options shows the range of the options' base prices; after
  approval it shows the approved amount with the chosen optional items (`lib/v2/clientDocs.ts`). In the preview the
  approval lives in memory for the visit only.
- **Tests:** `tests/unit/v2_client_estimate.test.mjs` (fields, nothing internal, amounts equal the application's,
  access by company / client / role, another client's estimate under the same document id); the static export check
  verifies that the built client pages contain none of the internal fields.

Demo only: the choice and the approval stay on the screen; nothing is saved or sent; online payment is not touched.

## Project money, first part (inventory P06, P07, P12, P14)

Owner approval, 11 December 2026: the preview reuses `lib/statement.ts` and `lib/receiptBatch.ts` unchanged
(`lib/changeOrder.ts` is their only transitive dependency, a type). The isolation test holds all three to the same
rules as the estimate files: no Supabase, network, environment, storage or globals, and imports only from each other.

- **Data.** `lib/v2/projectMoney.ts` turns a sample project into the application's `Statement` (labor = the
  contract, materials receipts, payments, schedule, "collect now" request, crew) and reads every figure back from
  `statementTotals`, `dueNowOf`, `payerFor` and `crewSummary`. The sample contract is a turnkey price, so materials
  start as "included" and the project card shows the same contract, received and remaining amounts as before.
- **Access.** `getProjectMoney()` answers only an owner of the same company; a helper, a client, another company or
  an empty company id gets `null`. The helper and client portals do not import the module.
- **Payments sheet (P12, P14).** "Collect now" card; the schedule with paid / partly paid / overdue stages and the
  next payment; schedule total against the contract; payments received; recording a payment in memory. The same
  amount on the same day is a possible duplicate and needs a second tap.
- **Materials sheet (P06, P07).** Estimate vs receipts with the percentage used; how materials are billed (by
  receipts / by estimate / included), each mode explained with the application's own totals; each receipt shows who
  paid; helper-paid receipts are listed under "To reimburse"; a receipt paid with an unknown card asks who paid.
- **Copies.** `scheduleStatus` and the materials figures are copied from two screen components (see `ROADMAP.md`,
  "Technical debt"); the unit test compares them with the originals.
- **Tests:** `tests/unit/v2_project_money.test.mjs`.

## Project money, second part (inventory P04, P05, P16, P19, P23, P24, P25, P27)

Owner approval, 11 December 2026: `lib/storeImport.ts` is reused unchanged. It imports two functions of the npm
package `fflate` (unzipping an Excel file in memory); the isolation test allows exactly that package and those two
names for that module, and nothing else.

- **One store for the visit** (`lib/v2/moneyStore.ts`): the owner's projects as `getProjectMoney()` gives them, so a
  receipt imported, moved or dictated on one screen shows up in the project on another. In memory only.
- **Import purchases (P23).** The same stores, file types, default tax and file-name rule as the current import; the
  file is read in the browser by `readTable` / `parseStoreExport` and placed by `placeRows`. New protection: every
  receipt is checked again against every project at the moment of saving, so a double tap or the same file twice
  never adds a second copy. Sample files for Home Depot (comma, tax column), Lowe's and Menards (semicolon, no tax).
- **Move (P05).** Tap a receipt → Move to project; refused when the target already has it. Batch assignment across
  a client's projects: suggestions with reasons, confirmed by the owner, duplicates skipped.
- **Where did I buy this? (P24).** Search by name or product code over every project's receipts; the photo step
  (AI) is not in the preview.
- **Client decisions (P25).** The current screen's rule: a changed answer keeps the old one with its date.
- **Nearest stores (P27).** The current list and map search.
- **Voice log (P19).** A sample recording becomes entries to check; a would-be duplicate starts switched off.
- **Receipts from e-mail (P04).** Set-up steps and a sample of found receipts; no script, key or connection.
- **Job sign-off (P16).** Owner: punch list, create link, status. Client: a Server Component page with the access
  check passes only the client's own sign-off to the browser; signature with a finger, name and consent; a sent
  sign-off can be signed once. The client's screen imports no owner data.
- **Finance views follow the visit** (`liveProjects()` in `lib/v2/projectMoney.ts`): Home, Projects, the client
  profile and Payments & Finances read the visit's statements — payments, receipts as `statementTotals` counts them
  (a deposit is not an expense, a return is negative), recorded helper hours at the helper's rate, and the sample's
  other expenses. At the start the figures equal the sample exactly.
- **Tests:** `tests/unit/v2_receipts.test.mjs`.

## Team: hours calendar (inventory W13)

- `lib/v2/hoursCalendar.ts` (owner-only) lists the sample GPS shifts, the hours and payouts recorded in the visit's
  statements and the planned jobs (today's schedule, upcoming project starts) by day. Totals per person follow the
  current calendar (`components/HoursCalendar.tsx`): cost = hours × rate.
- Adding hours or a payout writes into the project's statement, as the current calendar does; a helper not in that
  project's crew joins it with his rate. `liveWorkerTotals` counts the visit's payouts, so Team, the calendar, the
  project's labor cost (`crewSummary`) and the finance views show the same hours and pay. A payout pays what was
  already counted: expenses do not change.
- Validation: hours 0–24 and a positive amount, read from the text on screen; a real date. The same hours for the same
  person, day and project, or the same payout on the same day, needs a second tap.
- Week / month grid, previous / next, filter by worker; switching the view keeps the selected day in the grid.
- **Tests:** `tests/unit/v2_team_calendar.test.mjs`.

## Team: the helper's shopping list (inventory W08)

Owner approval, 11 December 2026: `lib/v2/dto.ts` and `lib/v2/portalData.ts` are changed only for this list.

- **DTO.** `WorkerPortalData.shopping` is built on the server by `toWorkerShopLists()` from the helper's own jobs
  (already limited by `toWorkerProject`) and the items of the session's company. Each item carries `id`, `text`,
  `done`, `by` only; the source record's office fields (estimated cost, supplier note) are never copied. A client,
  another company or an empty company id gets no lists.
- **Shared list for the visit** (`lib/v2/shopStore.ts`): text, ticked, who added — no money — so the helper's and the
  owner's screens show the same list. An item already open is not added again (same words, any case or punctuation).
- **Splitting** (`splitShopText`): one item per line, comma or semicolon; a decimal comma between digits stays. In the
  app the dictated text is split by AI on the server (`lib/shop.ts`); the function keeps the same shape so the AI can
  replace it.
- **Screens.** Worker › Jobs: a "Shopping list" row on each job opens the list (tick, add, clear bought, add a receipt).
  Owner › Project › Shopping list: the same component.
- **Tests:** `tests/unit/v2_worker_shopping.test.mjs`; `v2-export-check` keeps unassigned projects' items and office
  fields out of the helper's pages and the list out of the client's.

## Team: "On site" card (inventory W15)

Owner approval, 11 December 2026: sample data only; the GPS code, geofences, background tracking and iOS permissions
are not changed or imported.

- `lib/v2/onSite.ts`: sample sessions (owner and helper) with arrival, departure and GPS status, and the current
  card's rules (`components/OnSiteCard.tsx`, compared by test): shown while on site or after a stay of 20+ minutes;
  suggested hours = time on site rounded to a quarter, at least 0.25; an edited value is rounded to a quarter, 0.25–16 h.
- Recording: the button opens a confirmation; on Confirm the hours go through `hoursCalendar.addHours` (source
  "site") into the project's statement and the session leaves the card, so it cannot be recorded twice. The same
  hours for the same person, day and project already in the calendar need a second confirmation.
- The owner appears in a crew as himself (`self`): his hours are listed in the calendar but cost nothing, as in the
  current application's `crewSummary`. A helper's hours add to Team, pay, the project's labor cost and the finances.
- **Tests:** `tests/unit/v2_onsite.test.mjs`.

## Account: new version (inventory S12)

- `lib/v2/appVersion.ts` keeps the current Update button's rule (`components/UpdateButton.tsx`, compared by test):
  the first version seen is the running one; a later different answer means a new version; an empty answer
  (offline) changes nothing; in the iPhone app the button shows only when a new version is out.
- `components/v2/UpdateBanner.tsx` sits in the shell of every portal and appears only for a new version; Reload
  restarts the app. More › About QuoteMaister shows the version and build, "Check for updates", what's new and Reload.
- The preview makes no network call: its sample server can publish the next version from About ("Demo").
- **Tests:** `tests/unit/v2_app_update.test.mjs`.

## Account: feedback (inventory S11)

- `lib/v2/feedback.ts`: three kinds (something is not working / an idea / something else). The payload is exactly what
  the current `api/feedback` accepts — `{ text, screen }` with 3–3000 characters of text and 30 of screen name
  (compared with the endpoint by test); the kind travels as a tag (`[Problem]`, `[Idea]`, `[Other]`) at the start of
  the text, so neither the endpoint nor the admin's list needs a change.
- More › Help & Support: kind, message, "include the screen I was on", characters left, Send; sent messages are listed
  for the visit. The same text is not sent twice (a double tap). Nothing is sent from the preview.
- The admin's list of messages is recorded in ROADMAP › Super Admin.
- **Tests:** `tests/unit/v2_feedback.test.mjs`.

## Account: first-run set-up (inventory S02)

- `lib/v2/onboarding.ts` keeps the current `components/Onboarding.tsx` steps and rules (compared by test): company
  name and the owner's first name are required; Zelle is optional; the labor rate stays in 20–300; the minimum job
  price is never below 0; defaults 95 and 300. Company fields go through the current `cleanCompany` (`lib/company.ts`,
  added to the reused list — pure, not a protected area).
- `/v2/welcome` (More › Set-up assistant): five short steps with dots — language and appearance, company, payments and
  prices, plan, done. "Skip, set up later" on the first step; "Decide later" on the plan step.
- Plans are the owner's proposal from ROADMAP (Starter 19.99, Professional 39.99, Business 69.99 a month), labelled
  "not final"; the free trial length is a placeholder. No payment, no saving, no network.
- The current app rescales the labor price list to the hourly rate when it saves; that financial formula is not copied.
  The payments step says plainly that the rate is not used by the price calculator or estimates yet.
- Draft and demo accounts (`lib/v2/setupStore.ts`): the draft is kept in this browser under a key that names the demo
  account, restored after a reload (step and values), and cleared when the set-up is finished or skipped. A broken,
  foreign-version or 30-day-old draft is dropped. The sample company counts as set up. More › New demo account starts
  an empty account (earlier new demo accounts are forgotten); "Back to the sample company" clears it.
- Opening by itself (`components/v2/owner/SetupGuard.tsx`, owner portal only): a new demo account that has neither
  finished nor skipped is sent to `/v2/welcome` — never from the set-up page itself and at most once per browser
  session, so leaving with a tab does not bounce back (no loop). Manual launch from More always works.
- Production-ready conditions: ROADMAP › "S02 first-run set-up — production-ready conditions".
- **Tests:** `tests/unit/v2_onboarding.test.mjs`.

## Account: AI usage (inventory S05)

- `lib/aiCredits/core.ts`: the business-independent credits rules — the month's meter (monthly allowance first, bought
  credits after; whole credits, never negative), warning levels from the catalog (80 % and 95 %), "blocked" only when
  nothing is left, `canStart` (a request needs all its credits; unknown features never start; daily maximum),
  `spend`, a breakdown by feature and by owner / team, the reset date (1st of the month, UTC) and a catalog check. No
  imports, no money, no server: a later separate app brings its own catalog.
- `lib/v2/aiUsage.ts`: QuoteMaister's catalog — one entry for each feature the current server meters with `aiGuard`
  (compared by test, so a new paid AI route cannot be forgotten), preliminary credits (most actions 1, meetings 2,
  picture of the room 5, live translator 12) and the owner's preliminary plans. The AI budget in dollars stays in the
  catalog for the platform admin and is never shown to users.
- More › AI usage: credits left, used of the allowance, when they start again; warnings at 80 % / 95 %; at 100 % a
  sample AI action is paused while the rest of the app keeps working; by who (helpers counted to the company) and by
  feature; what costs more than one credit; plans; buy credits and bigger plan are off. Four sample states.
- Production-ready conditions: ROADMAP › "S05 AI usage — production-ready conditions". `lib/aiGuard.ts` is unchanged.
- **Tests:** `tests/unit/v2_ai_usage.test.mjs`.

## Clients: client link (inventory C04)

- `lib/v2/clientLinks.ts` follows the current server without touching it: a link opens only while it is not switched
  off and not past its end date — the filter used by `app/q/[token]`, `api/quote-view`, `api/quote-accept` and
  `api/pay` (compared by test); "replace" works like `api/share-link` rotate: a new link for the same client for 365
  days, the old one switched off at the same moment (any other working link of that client too, so only the new one
  opens); switching off again keeps the first time; another client's link cannot be touched.
- Client profile › Client link: status (works / switched off / replaced / expired) and end date; copy; New link and
  Switch off, each after a confirmation that can be cancelled; earlier links with a "Try" check; Create link when none
  works. Owner portal only.
- Demo: sample tokens start with `demo-`, the address is a placeholder (`quotemaister.example`) that opens nothing,
  links are kept for this visit only; no server call.
- **Tests:** `tests/unit/v2_client_links.test.mjs`.

## Account: sign-in (inventory S01)

- `/v2/sign-in` (More › Sign-in screen): full screen, no tab bar (`Shell` has a `bare` mode). E-mail + password with
  show / hide, Forgot password, Sign in with Apple, Continue with Google, e-mail link, new company account; language
  menu at the top. Errors next to the field (`aria-invalid`, announced), a busy state on the working button, the
  other buttons off meanwhile — one action at a time.
- `lib/v2/signInDemo.ts` plays the answers of the current sign-in in `QuoteCraftApp` (compared by test): both fields
  needed, a closed account, the e-mail link only for existing accounts and a minute between links (countdown),
  password reset and a new account that confirms its e-mail. A wrong e-mail or password, a reset and a new account
  give the same answer for every e-mail. Demo account `owner@example.com`, fictional.
- A new company account continues to the first-run set-up (a new demo account; S02 opens by itself). Signing in goes
  to Home as the sample company.
- The real sign-in (Supabase, PKCE in the iPhone app, tokens) is not imported or changed (test).
- Production-ready conditions: ROADMAP › "S01 sign-in — production-ready conditions".
- **Tests:** `tests/unit/v2_sign_in.test.mjs`.

## Tools: site survey (inventory C05)

- More › 3D Scans & Room Plans is now a small hub: Site survey works; Room plan, 3D view and Scan with iPhone are shown
  as "coming next" (not links) until their own pull requests.
- `/v2/tools/survey`: rooms, sizes in feet and inches with fractions (the current `parseInches` / `fmtInches`),
  doors and windows on walls A–D with the current default sizes, the exact areas from the current `roomAreas`
  (`lib/survey.ts`, reused unchanged; added to the reused list with a type-only exception for `lib/tiles`), photos,
  notes and the work plan. A size, door or window change drops the old plan; deleting a room asks first.
- Photos: JPEG / PNG / WebP, up to 24 per room — the limits of `api/room-plan`; local previews (`blob:`) released when
  removed, never uploaded.
- `lib/v2/survey.ts` builds a sample plan in the RoomPlan shape, quantities from the exact areas, missing sizes,
  photos and notes as questions, no prices (as the server). In the app AI writes it (`api/room-plan`, 1 credit, shown).
- **Tests:** `tests/unit/v2_site_survey.test.mjs`.

## Tools: room plan (inventory C06)

- `/v2/tools/plan` (More › 3D Scans & Room Plans › Room plan; also "Draw or adjust on the plan" in the survey): Room
  and Floor plan views drawn to scale in SVG — wall lengths, walls A–D, doors (orange), windows (blue), partitions,
  niches (dashed). Pinch, wheel and buttons zoom; drag the empty space to pan; fit to screen. Undo keeps 50 steps.
- Draw by finger: one closed line on a canvas → `strokeToEdges` (lib/outline.ts) → type the lengths → `solve` fills
  the rest → saved as RoomDraw saves it (main rectangle, cut corners, outline). Save stays off until the shape closes.
- Wall lengths use `setEdgeLen` / `toPatch`, the floor layout and moving rooms use `roomGeo` — FloorDraft's helpers,
  moved unchanged into `lib/floorGeo.ts` (FloorDraft imports them; a test checks they exist only there).
- `lib/v2/surveyStore.ts`: one survey for this visit shared by the survey, the plan and the new estimate; a change to
  the shape, doors, windows, niches or partitions clears the room's work plan. "Create estimate from the plan" opens
  the estimate with the current `surveyToPrompt` text.
- Edit in words (demo): length, width, door, window, partition, niche in English, Ukrainian, Polish and Spanish; in the
  app `api/plan-edit` does it with AI (1 credit, shown).
- **Tests:** `tests/unit/v2_room_plan.test.mjs`.
