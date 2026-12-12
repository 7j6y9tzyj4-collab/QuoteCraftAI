# Feature inventory: current application → QuoteMaister 2.0

Every function of the current application (`main`, production commit `36838cd`), where it stands in the `/v2`
preview (branch `redesign-v2`), and the plan for it in 2.0. Compiled on 11 December 2026 from the code:
`lib/helpDocs.ts` (the in-app help), component and API route headers, the helper and client link pages, and the
screens under `app/v2`.

**Owner's decision, 11 December 2026: all 97 functions are kept.** None is removed without the owner's separate
permission. Every function that has no place in the preview yet gets one (table "Plan" in each section).

**Read this first.** The preview is a design with invented data. **No function of the current application works
in `/v2` with real data yet.** The status says how far the *design* covers a function, not that it has been carried
over. Under the Full Feature Parity rule in `AGENTS.md` no current screen is replaced until its rows are proven.

## Statuses

| Status | Meaning |
|---|---|
| `screen` | the preview has a screen or control for it, with sample data; no real data or logic behind it. **Every `screen` row still needs the real integration** (Phase 3–4 of `ROADMAP.md`); notes marked *Demo — needs real integration* say what is missing |
| `partial` | only part of the function is represented |
| `entry` | only a menu row, or a button that shows a notice |
| `absent` | nothing in the preview yet; its place in 2.0 is named in the plan table |
| `changed` | present, but works differently by design — approved by the owner |
| `server` | server-side or platform behaviour without its own screen; stays as it is |

## Tests

| Code | Meaning |
|---|---|
| U | unit test of the pure logic |
| A | API / integration test against the isolated test environment |
| I | tenant-isolation test with two independent accounts |
| L | link regression: existing helper, client and sign-off links still open |
| P | parity run: the new screen next to the current one on the same test data |
| D | check on a real iPhone |
| V | visual and accessibility check: both themes, four languages |

A row is done only when its "Done when" holds **and** every listed test is recorded as passed.

## Summary

97 functions.

| Area | screen | partial | entry | absent | changed | server | Total |
|---|---:|---:|---:|---:|---:|---:|---:|
| Estimates | 13 | 4 | 4 | 0 | 1 | 0 | 22 |
| Payments and project money | 18 | 5 | 5 | 0 | 0 | 0 | 28 |
| Team and helpers | 10 | 5 | 1 | 0 | 0 | 2 | 18 |
| Clients, site survey, tools | 6 | 0 | 5 | 0 | 0 | 0 | 11 |
| Account, settings, platform | 5 | 0 | 6 | 0 | 2 | 5 | 18 |
| **All** | **52** | **14** | **21** | **0** | **3** | **7** | **97** |

## Readiness (owner's decision, 12 December 2026)

The status above says how far the *design* covers a function. Readiness says how far it really works. Levels are
cumulative — a function at a level has passed every level before it.

| Level | Means | Proven by |
|---|---|---|
| **UI Ready** | the full screen exists in the 2.0 design (status `screen` or `changed`); `partial` and `entry` rows are not yet UI Ready | the screen in the preview, four languages, three appearances |
| **Demo Ready** | the screen works end to end on demo data with its own logic, its own unit test and a browser check | unit test + browser script, CI and Codex review of its PR |
| **Backend Connected** | the screen reads and writes through the existing server logic in the isolated test environment (never production data) | A / I tests from the "Tests" column |
| **Production Ready** | every "Done when" condition holds, parity with the current screen is proven, the owner has approved it for real data | P / D tests, owner's approval |

The 7 `server` rows have no screen of their own; they stay as they are in the current application and are not counted.

| | |
|---|---|
| Demo Ready (31) | Estimates: E04, E05, E07, E08, E10, E14, E16, E21. Money: P04, P05, P06, P07, P12, P14, P16, P19, P23, P24, P25, P27. Team: W08, W13, W15. Clients: C04, C05, C06. Account: S01, S02, S05, S11, S12. |
| Backend Connected | none yet |
| Production Ready | none yet |

| Area | Functions with a screen to build | UI Ready | Demo Ready | Backend Connected | Production Ready |
|---|---:|---:|---:|---:|---:|
| Estimates | 22 | 14 | 8 | 0 | 0 |
| Payments and project money | 28 | 18 | 12 | 0 | 0 |
| Team and helpers | 16 | 10 | 3 | 0 | 0 |
| Clients, site survey, tools | 11 | 6 | 3 | 0 | 0 |
| Account, settings, platform | 13 | 7 | 5 | 0 | 0 |
| **All** | **90** | **55** | **31** | **0** | **0** |

## Estimates

### Today

| ID | Function | Current application (what 2.0 depends on) | v2 | Note |
|---|---|---|---|---|
| E01 | New estimate from a text description: AI splits the work into lines at the owner's own prices | Calculator; `api/parse-calculator-estimate` | `screen` | `/v2/estimates/new` — fixed sample result |
| E02 | Voice dictation of the scope (Ukrainian, English or mixed), server transcription fallback | Calculator; `api/transcribe` | `screen` | Voice mode is drawn; no microphone or API call |
| E03 | Change an estimate by voice or text (prices, quantities, add / remove lines, discount, deposit, "make the labor 5000"), with undo | `CalcEditBox`; `api/calc-edit` | `partial` | "Refine with AI" button shows a toast; no undo |
| E04 | Review "what did I forget" with one-tap "+ Add" | `api/calc-review` | `screen` | "Check Estimate" on the estimate: fixed sample suggestions with "+ Add"; the AI review is not called |
| E05 | Learning from the owner's edits; list of remembered rules (edit / delete / add) | `LessonsPanel`; `api/lessons` | `screen` | `/v2/tools/remembered` (More and the estimate): sample rules, switch, edit, delete, add; nothing is saved or applied |
| E06 | Measurements from photos | `PhotoMeasurements`; `api/photo-measurements` | `entry` | Row in More; Photo mode in the request form |
| E07 | Optional items and Good / Better / Best tiers; the client chooses on the link | `TiersPanel`; `/q` `OptionsAccept`, `TierAccept` | `screen` | Owner: optional lines, three options with names and material multipliers, lines limited to options. Client document page: choose an option and any of the optional items; prices come from the server, the price of the choice follows the current rule for optional items (`quoteWithOptions`). Optional items are also offered together with Good / Better / Best (the current app offers one or the other; confirmed by the owner on 11 December 2026). An optional item is not offered on top of an option that already includes the same work (same name, ignoring case, spacing and punctuation), and the same work listed twice is offered once. Sample data; the choice is not saved or sent |
| E08 | Manual line editing: quantity, unit, price, complexity, add / delete a line | Calculator | `screen` | Estimate lines are the app's `CalcItem`: quantity, labor rate, material rate, complexity, optional; amounts from `lib/calcEngine.ts` |
| E09 | Save the estimate; list of saved estimates with status | Saved | `screen` | `/v2/estimates` with filters |
| E10 | Archive of old AI estimates | Saved | `screen` | "Archive" on the Estimates list: sample old estimates; opening one shows a notice |
| E11 | Send the estimate to the client as a link, with a ready accompanying message | `api/client-message`; `/q/[token]` | `partial` | "Send" shows a toast |
| E12 | "Client viewed" tracking (not counted when the owner opens it); "Awaiting replies" on Home | `api/quote-view`; `AwaitingReplies` | `screen` | Status badge and a "Needs attention" row |
| E13 | Client accepts with a typed name | `/q` `AcceptBox`; `api/quote-accept` | `screen` | Client document page: name + consent switch |
| E14 | Deposit after acceptance: Zelle instructions; minimum job price | `ZelleBox`; `OwnerSettings` | `screen` | Owner: deposit percentage and amount, Zelle and minimum job price rows. Client: deposit amount for the chosen option and the payment details after approval. Sample data; Company Profile itself is still a menu row (S03) |
| E15 | Move an accepted estimate into Payments (creates the project statement) | Calculator → Payments | `entry` | "Create Project" on an accepted estimate shows a notice only |
| E16 | Previous versions of an estimate the client has seen | `QuoteVersions` (database trigger) | `screen` | "Versions" on the estimate: sample history with dates, totals and notes |
| E17 | Estimate PDF | `lib/calcPdf.ts` | `screen` | "Preview PDF" sheet (HTML preview, no file) |
| E18 | Translate client-facing text to English | `api/translate` | `partial` | Separate "Document language"; work items are not translated |
| E19 | Own price list: edit rates, raise all by X % with rollback, find duplicates | Prices; `PriceEditor` | `entry` | Rows "Templates & Price List" and "Company Price List". The calculator runs on a synthetic demo company list; values can be typed over by hand on the screen, nothing is saved, no real price list is read |
| E20 | Price history per kind of work (what was charged in each estimate, yearly average) | `PriceHistory` | `entry` | Row "Price History" in the calculator; shows a notice only — no history data, real or invented |
| E21 | Regional price factor by ZIP / state | `RegionPrices` | `changed` | Approved by the owner on 11 Dec 2026. Demo only: no market price source is connected, so Regional and Hybrid show "No market price source connected" and give no amount; there is no regional price book or state / ZIP factor in the code. Company mode calculates from a synthetic demo company list (QM2-001) |
| E22 | Materials in the estimate: material rates, customer-supplied materials, material fee | `lib/materials*.ts`, `customerSupplied.ts`, `matFee.ts` | `partial` | Only an "Include materials" switch |

### Plan

| ID | Screen in 2.0 | Protected area | Done when | Tests |
|---|---|---|---|---|
| E01 | Estimates › New estimate (request → result) | — | the same description gives the same lines and totals as the current calculator on the test data | U A P |
| E02 | New estimate › Voice mode | — | dictation in Ukrainian, English and mixed fills the scope; the fallback transcription works when the browser has no speech API | A D P |
| E03 | Estimate result › "Refine with AI" box with Undo | — | each change kind (price, quantity, add, remove, option, discount, deposit, fixed labor) applies and can be undone | A P |
| E04 | Estimate result › "Check estimate" button → suggestions with "+ Add" | — | suggestions appear and "+ Add" inserts the line | A P |
| E05 | More › AI Assistant › "What the app remembers"; note under an AI edit | — | a habit edit is remembered, a one-off is not; rules can be edited, deleted, added and are applied to the next estimate | A P |
| E06 | New estimate › Photo mode; More › Photo Measurements | — | sizes from a photo fill quantities as today | A P |
| E07 | Estimate result › "Options & tiers" section; Client › Document: choose options or a tier | — | optional lines and three tiers can be set; the client's choice changes the total and is saved with the acceptance | A P L |
| E08 | Estimate result (rows) | — | every field of a line can be edited by hand, including complexity; totals follow | U P |
| E09 | Estimates (list with filters) | — | all saved estimates appear with the right status; open, duplicate, delete work | A P I |
| E10 | Estimates › filter "Archive" | — | old AI estimates are listed and open read-only | A P |
| E11 | Estimate result › Send (sheet with the message and the link) | — | the link opens for the client; the message text is generated; SMS / share work on a phone | A L D |
| E12 | Estimates list badges; Home › Needs attention | — | a client view sets "Viewed"; the owner's own view does not | A L |
| E13 | Client › Document › Approve | — | acceptance with a typed name is stored and the owner gets a push | A L D |
| E14 | More › Company Profile › Payments (Zelle, minimum job price); Client › Document after approval: deposit instructions | Financial formulas | the client sees the deposit instructions after accepting; the minimum price is applied in the calculator | A P L |
| E15 | Estimate › "Create project" (offered after acceptance) | Financial formulas | an accepted estimate becomes a project statement with the same labor and materials | A P |
| E16 | Estimate › Versions | — | every version the client saw is listed and opens | A P |
| E17 | Estimate result › Preview PDF › Download / Share | — | the PDF matches the current one line for line | U P |
| E18 | Document language on the estimate; automatic translation of work content, documents and messages | — | work items, change orders, notes and the client message are translated as today; a helper sees the scope in his language | A P |
| E19 | More › Templates & Price List (edit, raise by %, roll back, duplicates) | Financial formulas | own rates are edited by hand; raise-by-% can be rolled back; the calculator uses them | U A P |
| E20 | More › Templates & Price List › item › History | — | past prices per kind of work and the yearly average are shown from saved estimates | U P |
| E21 | More › Price Calculator | Financial formulas | regional mode works only from an approved, licensed source — no invented factor or price; company prices always work | U A |
| E22 | New estimate › Materials (include, customer-supplied, fee); Price List › material rates | Financial formulas | totals with and without materials, customer-supplied items and the fee match the current calculator | U P |

## Payments and project money

### Today

| ID | Function | Current application (what 2.0 depends on) | v2 | Note |
|---|---|---|---|---|
| P01 | Project statement: labor + material receipts − client payments = balance | `PaymentsScreen` | `screen` | Project details card and rows |
| P02 | Record a client payment (amount, date, method) | Payments | `screen` | "Add Payment or Expense" sheet, local only |
| P03 | Add a receipt from a photo (AI reads store, date, total); batch of several receipts | `api/parse-receipt`; `ReceiptBatch` | `partial` | Owner: quick action toast. Worker portal has the screen |
| P04 | Receipts from Gmail automatically (one-time script set-up) | `MailReceiptsSetup`; `api/receipts-mail` | `screen` | More › Receipts & Expenses › Receipts from e-mail: the set-up steps and a sample of found receipts; one already in a project is shown as such (`findDuplicate`), a new one goes by Job Name (`matchStatementByName`). *Demo — needs real integration:* the Apps Script, its key and the mail check in the owner's Google account |
| P05 | Move a receipt to another project; AI assigns a batch across a client's projects | `api/receipt-assign` | `screen` | Project › Materials & Expenses: tap a receipt → Move to project (refused when the target already has it); More › Receipts & Expenses: assign a batch across a client's projects with a reason per receipt, duplicates skipped. *Demo — needs real integration:* the AI assignment (`api/receipt-assign`) and saving |
| P06 | Who paid for a receipt: business card or helper (to reimburse), read from the last 4 digits | Payments; company profile cards | `screen` | Project › Materials & Expenses: each receipt shows "Business card ··4417", "{helper} — to reimburse" or "Ask who paid" by the application's `payerFor`; the helper's receipts appear under "To reimburse" (`crewSummary`). *Demo — needs real integration:* sample cards, the Company Profile card list and saving the answer |
| P07 | Materials: estimate → actual; bill the client by receipts or by the estimate | `MaterialsCompare` | `screen` | Project › Materials & Expenses: estimate vs receipts, billing mode (by receipts / by estimate / included), client total by `statementTotals`. *Demo — needs real integration:* the materials amount comes from the sample, not from the linked estimate; changes live in memory |
| P08 | Profit per project with a warning when helpers take over 75 % of the labor; hours budget | `ProfitCard`; `HoursBudget` | `partial` | "Estimated project profit" card; no warning, no hours budget |
| P09 | Change orders: create (also by voice), send a link, client approves, amount is added to labor | `ChangeOrders`; `api/change-draft` | `partial` | Client side has the approval screen; owner side is a row in More |
| P10 | Invoice for the client as a link and PDF, always with current figures | `/q` `InvoiceView`; `lib/statementPdf.ts` | `screen` | Client Documents and document page |
| P11 | Online payment by card or bank (Stripe), full or part; the webhook records the payment | `api/pay`; `api/stripe-webhook` | `partial` | "Make a Payment" shows a toast |
| P12 | Payment schedule by stages; payments close stages in order | `PaymentSchedule` | `screen` | Project › Payments: stages, next payment, overdue, schedule vs contract; payments close stages in order (copy of `scheduleStatus`, compared with the original by test). *Demo — needs real integration:* editing stages and the templates; the client's Payments view |
| P13 | "Awaiting payment" on Home with a ready SMS | `PaymentsDue` | `screen` | Unpaid balances and a reminder row |
| P14 | "How much to collect now" | Payments | `screen` | Project › Payments top card and the Payments row: "Collect now" by `dueNowOf`; recording a payment warns about a possible duplicate (same amount, same day). *Demo — needs real integration:* the "Request payment" action and Finances › Unpaid |
| P15 | Punch list by voice; helper ticks items | Payments; worker link | `partial` | "Tasks & Notes" row; worker task checkboxes |
| P16 | Job sign-off: the client signs with a finger on a link | `SignoffBox`; `/e/[token]`; `api/signoff-sign` | `screen` | Project › Job sign-off (punch list, create link, status); Client › Job sign-off: signature with a finger, name, consent; a sent sign-off can be signed once, open items are kept. *Demo — needs real integration:* the link and token (`lib/signoffLink.ts`), saving the signature and the copy for the contractor |
| P17 | Ask for a Google review (ready SMS, remembers the date) | `ReviewAsk` | `entry` | Row "Review Requests" |
| P18 | Shopping list per project by voice, shared with the helper | `ShopList`; `api/shop` | `entry` | Row "Shopping List & Materials" |
| P19 | Voice log: hours, payments and receipts without a photo, by voice | `VoiceLog`; `api/voice-log` | `screen` | More › Receipts & Expenses › Voice log: a sample recording becomes hours, a payment and a receipt for the owner to check; an entry that would duplicate an existing one starts switched off. *Demo — needs real integration:* recording, speech-to-text and `api/voice-log` |
| P20 | Own expenses (tools, own materials) | Payments | `entry` | Row "Receipts & Expenses" |
| P21 | Receipts for a month as one ZIP (photos by project + table + PDF) | `MonthReceiptsButton` | `entry` | Row "Reports & Export" |
| P22 | Year report; CSV for the accountant / QuickBooks | `YearReport` | `entry` | Row "Reports & Export" |
| P23 | Import purchases from a store export (Home Depot, Lowe's, Menards) | `StoreImport` | `screen` | More › Receipts & Expenses › Import purchases: Home Depot, Lowe's, Menards, Floor & Decor, other store; CSV and Excel read by the application's own `lib/storeImport.ts`; tax column or percentage; duplicates skipped, checked again at save; project by Job Name. *Demo — needs real integration:* saving to the projects |
| P24 | "Where did I buy this?" — photo of leftover material → the receipt it was on | `FindPurchase`; `api/find-purchase` | `screen` | More › Receipts & Expenses › Where did I buy this?: search by name or product code over every project's receipts. *Demo — needs real integration:* reading the product from a photo (`api/find-purchase`) |
| P25 | Client decisions log (question → last answer → date) | `ClientDecisions` | `screen` | Project › Client decisions: question → last answer → date, old answers kept in the history (the current screen's rule). *Demo — needs real integration:* saving |
| P26 | Project photos from the owner and helpers | `StatementPhotos` | `screen` | Project photos row; client Photos |
| P27 | Nearest stores to the job address | `StoreLinks` | `screen` | Project › Nearest stores: the current list (Home Depot, Menards, Lowe's, Sherwin-Williams, Floor & Decor) and its map search near the job address. Works as it is; *needs real integration* only for the project's real address |
| P28 | Earned by labor this month | `MonthEarnings` | `screen` | Finances |

### Plan

| ID | Screen in 2.0 | Protected area | Done when | Tests |
|---|---|---|---|---|
| P01 | Projects › Project (money card and rows) | Financial formulas | balance = labor + receipts − payments equals the current statement on the test data, to the cent | U A P I |
| P02 | Project › Add Payment or Expense | Financial formulas | a payment is saved once (no duplicate on retry) and changes the balance | A P |
| P03 | Home quick action "Receipt"; Project › Materials & Expenses › Add | — | a photo is read, can be corrected and is saved; a batch of several works | A D P |
| P04 | More › Integrations & Sync › Receipts from e-mail | API keys and secrets | set-up steps are shown; mailed receipts arrive and wait for confirmation when unsure | A P |
| P05 | Receipt › Move to project; batch assignment review | Financial formulas | a receipt moves with its photo; both balances change | A P |
| P06 | Receipt row "Paid by"; More › Company Profile › Business cards | Financial formulas | card digits decide business / helper; a helper-paid receipt is added to what he is owed | U A P |
| P07 | Project › Materials & Expenses › "Estimate → actual" card with the billing mode | Financial formulas | both billing modes give the same client total as today | U P |
| P08 | Project money card (warning state); Project › Labor & Hours › Hours budget | Financial formulas | profit and the 75 % warning match the current card | U P |
| P09 | Project › Change Orders (create, voice draft, send); Client › Document | Financial formulas | an approved change order adds its amount to labor once | A P L |
| P10 | Client › Documents › Invoice; Project › Estimates & Invoices › Send invoice | Financial formulas | the invoice shows current figures; the PDF matches | A P L |
| P11 | Client › Payments › Make a Payment; Project › Request payment | Stripe | test-mode payment is recorded once with the right amount | A L |
| P12 | Project › Payments › Schedule; Client › Payments (stages) | Financial formulas | payments close stages in order exactly as today | U P |
| P13 | Home › Needs attention; Finances › Unpaid | — | the same projects and sums as the current block; SMS opens with the text | A P D |
| P14 | Project › Payments (top card); Finances › Unpaid | Financial formulas | the suggested amount equals the current one | U P |
| P15 | Project › Tasks & Notes; Worker › Jobs (checkboxes) | — | items added by voice appear for the helper; his ticks reach the owner with a push | A P L |
| P16 | Project › Tasks & Notes › "Send for sign-off"; Client › Documents › Sign-off | Personal links | the client signs with a finger; the signature, name and time are stored; old sign-off links open | A L D |
| P17 | Project (when finished) › Ask for a review; More › Review Requests | — | the message is prepared with the review link; the date is remembered | A P D |
| P18 | Project › Shopping List | — | voice input splits into items; the helper sees the same list | A P L |
| P19 | Home quick action "Voice" | Financial formulas | a spoken hours / payment / receipt entry is shown for confirmation and saved to the right project | A P D |
| P20 | More › Receipts & Expenses › My expenses | — | own expenses are saved and appear in the year report | A P |
| P21 | More › Reports & Export › Receipts for a month | — | the ZIP has the same files as today | A P |
| P22 | More › Reports & Export › Year report / CSV | Financial formulas | figures and the CSV equal the current report | U P |
| P23 | More › Receipts & Expenses › Import from a store | — | a store export file becomes receipts by project; duplicates are skipped | U A P |
| P24 | More › Receipts & Expenses › "Where did I buy this?" | — | a photo finds the receipt as today | A P |
| P25 | Project › Tasks & Notes › Decisions; Client profile › Notes | — | question, last answer and date are kept per project | A P |
| P26 | Project › Project Photos; Client › Photos | — | owner and helper photos appear; the client sees only shared ones | A I L |
| P27 | Project › Route menu › Stores nearby; Worker › Job | — | opens the map search near the job address | D |
| P28 | Finances (top card) | Financial formulas | the month figure equals the current card | U P |

## Team and helpers

### Today

| ID | Function | Current application (what 2.0 depends on) | v2 | Note |
|---|---|---|---|---|
| W01 | Personal link for a helper (create, switch off); helper never sees client prices | `WorkerLinks`; `/w/[token]` | `entry` | Row "Team & Workers"; links themselves are not touched |
| W02 | Helper portal: own projects, scope and materials translated to Ukrainian | `WorkerPortal` | `screen` | `/v2/worker/jobs` |
| W03 | Helper adds hours by hand | `api/worker` `hours` | `screen` | "Add Hours" sheet, local only |
| W04 | Start / finish work button (clock in / out) | `api/worker` `clock_in`, `clock_out` | `screen` | Visual timer only |
| W05 | Automatic arrival / departure by GPS geofence in the iPhone app; device binding; questions about gaps; offline events; replay protection | `mobile/geo.ts`; `api/worker-geo` | `partial` | Only a "GPS verified" badge. Logic is a protected area and is not touched |
| W06 | Helper sends a receipt: photo → AI reads → confirm / cancel; who paid | `api/worker` `receipt_*` | `screen` | `/v2/worker/receipts` with statuses |
| W07 | Helper sends job photos | `api/worker` `photo` | `screen` | "Add photo" action |
| W08 | Helper's shopping list (add by voice, tick, clear) | `api/worker` `shop_*` | `screen` | Worker › Jobs › job › Shopping list and Project › Shopping list (owner): items of the helper's own projects only (DTO: id, text, done, by — no cost or supplier), tick, add several at once, clear bought, link to add a receipt; an open item is not added twice; a decimal comma ("2,5 kg") is kept. The helper's and the owner's screens share the list for the visit. *Demo — needs real integration:* saving (`shop_items`), the push to the owner, voice → AI split (`lib/shop.ts`) behind `splitShopText` |
| W09 | Helper sees what he is owed and what was paid | Worker portal | `screen` | Hours: "Owed to you", paid status |
| W10 | Owner inbox: what helpers sent and is not yet applied; apply to the statement (claim → apply → save → finish) | `WorkerInbox`; `HelperFresh`; `lib/inboxApply.ts` | `partial` | "New from helper" row only |
| W11 | Team per project: hours by day, rate, accrued / paid / owed, payouts | `CrewPanel` | `partial` | "Labor & Hours" row; Finances → Team |
| W12 | What I owe helpers across all projects (labor and receipts from their card) | `CrewOwed` | `partial` | Finances → Team |
| W13 | Hours calendar: all projects by day / week / month, payouts, planned jobs from Google Calendar | `HoursCalendar`; `api/calendar-ics` | `screen` | Finances › Team › Hours calendar and More › Schedule: week / month grid of all projects, hours per day, payouts, planned jobs; totals per person (cost = hours × rate, as the current calendar). Adding hours or a payout writes into the project's statement, so Team, the project's labor cost and the finance views show it at once; duplicates need a second tap. *Demo — needs real integration:* the jobs from Google Calendar (`api/calendar-ics`) and saving |
| W14 | Jobs schedule: planned jobs, where work already happened, free days | `JobsSchedule` | `partial` | "Today" on Home; "Schedule" row |
| W15 | Owner's own arrival / departure and one-tap hours (iPhone app) | `OnSiteCard`; `api/owner-geo` | `screen` | Home › On site: who, which job, arrival, departure, time on site and the GPS status (sample sessions); the current card's rules (shown while on site or after 20+ minutes; quarter-hour suggestion, editable). Recording asks for confirmation, a recorded session cannot be recorded again, the same hours already in the calendar need a second confirmation; hours go into the project's statement, so the calendar, Team, pay and the project's figures agree (the owner's own hours cost nothing). *Demo — needs real integration:* arrival / departure from the iPhone app's geofences (`OnSiteCard`, `api/owner-geo`) — GPS code, geofences, background tracking and iOS permissions are not touched |
| W16 | "As the helper sees it" preview | `WorkerPreviewRows` | `screen` | Row "Worker Portal" |
| W17 | Push to the owner when a helper adds hours, a receipt or a photo | `lib/push.ts` | `server` | Not shown in the preview |
| W18 | Evening check of shifts left open; weekly summary push | `api/cron/shifts`, `api/cron/weekly` | `server` |  |

### Plan

| ID | Screen in 2.0 | Protected area | Done when | Tests |
|---|---|---|---|---|
| W01 | More › Team & Workers › helper › Link (create, switch off) | Personal links | existing helper links keep opening; a switched-off link stops; no client price reaches the helper page | A I L |
| W02 | Worker › Jobs | Tenant isolation | the helper sees only assigned projects, with scope in his language | A I L |
| W03 | Worker › Hours › Add Hours | Hours accounting | manual hours reach the owner's inbox once | A L |
| W04 | Worker › Home (Start / Finish work) | Hours accounting | a shift opens and closes once even on repeated taps; hours are recorded in one transaction | A L D |
| W05 | Worker › Home (GPS state); iPhone app | GPS | arrival / departure events behave exactly as today, including offline and replay cases | A D |
| W06 | Worker › Receipts | — | photo → read → confirm / cancel; who paid is kept | A L D |
| W07 | Worker › Home › Add photo; Worker › Job | — | photos reach the project | A L D |
| W08 | Worker › Jobs › job › Shopping list | — | the helper adds by voice, ticks and clears; the owner gets a push | A L D |
| W09 | Worker › Hours (owed, paid) | Financial formulas | sums equal what the owner's team screen shows for him, and nothing about others | A I |
| W10 | Home › Needs attention › "New from helper" → review and apply | Hours accounting | each entry is applied exactly once, also after a lost connection or a closed app | A P |
| W11 | Project › Labor & Hours; Finances › Team | Financial formulas | hours by day, rate, accrued / paid / owed equal the current panel | U P |
| W12 | Finances › Team | Financial formulas | owed for labor and for receipts equals the current block | U P |
| W13 | Finances › Team › Calendar; More › Schedule | — | the calendar shows the same hours, payouts and planned jobs | A P |
| W14 | More › Schedule; Home › Today | — | planned jobs and free days as today | A P |
| W15 | Home › "On site" card (iPhone app) | GPS | the owner's arrival / departure is shown and hours are added with one tap | A D |
| W16 | More › Worker Portal (preview) | — | opens the helper view without sending a link | A |
| W17 | no screen — More › Notifications lists the kinds | — | the same pushes arrive as today | A D |
| W18 | no screen | — | the scheduled jobs keep running unchanged | A |

## Clients, site survey, tools

### Today

| ID | Function | Current application (what 2.0 depends on) | v2 | Note |
|---|---|---|---|---|
| C01 | Clients list; card with phone and address; full history (estimates, statements, paid, owed) | `ClientsScreen` | `screen` | `/v2/clients`, client profile |
| C02 | Client field with suggestions; save a new client; clients matched by id, never by name | `ClientPicker`; `lib/clients.ts` | `screen` | Select in the request form (sample clients) |
| C03 | One link for all of a client's estimates and documents (client portal) | `lib/clientPortal.ts`; `/q/[token]` | `screen` | `/v2/client` — new layout |
| C04 | Switch a client link off or replace it with a new one | `api/share-link` | `screen` | Client profile › Client link: a clear status (works / switched off / replaced / expired) and the end date; copy; New link (the old one stops at once) and Switch off, each after a confirmation that can be cancelled; earlier links with a "Try" check that shows the old address no longer opens; Create link when none works. Same opening rule as the current server (not switched off and not past its end date — `app/q/[token]`, `api/quote-view`, `api/quote-accept`, `api/pay`) and the same replace as `api/share-link` (new link for 365 days, the old one switched off at the same moment) — compared by test (`lib/v2/clientLinks.ts`). *Demo — needs real integration:* calls to `api/share-link`, real tokens, extending the end date (the server already has it), links of helpers. |
| C05 | Site survey: rooms, measurements, photos, notes → AI work plan | `SurveyEditor`; `api/room-plan` | `screen` | More › 3D Scans & Room Plans › Site survey (`/v2/tools/survey`): rooms (add, choose, delete after a confirmation), sizes in feet and inches with fractions, doors and windows on walls A–D, the exact areas (floor, walls without doors and windows, ceiling, perimeter), up to 24 JPEG / PNG / WebP photos kept on the device, notes, and a work plan in the RoomPlan shape with quantities from the areas, missing sizes, photos and notes as questions. Shape and areas are the current `lib/survey.ts` (reused unchanged, compared by test); the photo limits are those of `api/room-plan`. *Demo — needs real integration:* the AI plan through `api/room-plan` (1 AI credit), saving surveys, photo upload, the link from a project or client, the plan to estimate step. |
| C06 | Room drawing by finger, sketch from sizes, floor plan of all rooms, edit the plan in words | `RoomDraw`, `RoomSketch`, `FloorDraft`; `api/plan-edit` | `screen` | More › 3D Scans & Room Plans › Room plan (`/v2/tools/plan`): one room or the floor plan, drawn to scale with wall lengths and walls A–D; draw by finger (one closed line → straight walls at 90°, type the lengths, the rest is solved, cut corners kept); set any wall's exact length; add doors, windows, partitions and niches on a chosen wall; move rooms on the floor plan; pinch / wheel / button zoom, pan, fit; undo (50 steps); edit in words (demo phrases in four languages). The geometry is the current app's: `lib/outline.ts` (RoomDraw) and `lib/floorGeo.ts` — FloorDraft's helpers moved there unchanged, so both screens share one implementation. One survey for C05, C06 and the new estimate (`lib/v2/surveyStore.ts`): sizes are entered once; the estimate starts from the current `surveyToPrompt`. **Still to bring over — kept, not dropped (owner, 12 Dec 2026):** RoomSketch's wall elevations (unfolded walls), tile layout, fixtures (toilet, vanity, tub, shower and the rest), 45° corners, dragging corners and H / V wall locks on the floor plan, and RoomSketch's resize that keeps openings in place. *Demo — needs real integration:* saving with the survey, AI edits through `api/plan-edit` (1 credit). Geometry never depends on the starting wall or drawing direction (tests for rectangles and L-shapes from every corner, both directions). |
| C07 | 3D room, modern fixtures, photoreal render, 3D view on the client link | `Room3D`, `Modern3D`; `api/render`; `/q` `Room3DView` | `entry` | Same row |
| C08 | LiDAR scan from the iPhone (pairing code, upload, textured scan) | `api/scan-*`; `TexturedScan` | `entry` | Same row |
| C09 | Meeting recorder → summary, scope, questions, tasks, message to the client | `MeetingRecorder`; `api/meeting` | `entry` | Row and quick action (toast) |
| C10 | Live translator Ukrainian ⇄ English | `/translate`; `api/realtime-session` | `entry` | Row "Translator" |
| C11 | Website leads (free inspection requests) | `SiteLeads`; `api/site-lead` | `entry` | Row "Website Leads" |

### Plan

| ID | Screen in 2.0 | Protected area | Done when | Tests |
|---|---|---|---|---|
| C01 | Clients; Client profile | — | list, card and history equal the current screen | A P I |
| C02 | Client field in every form (suggestions, "Save client") | Tenant isolation | two clients with the same name stay separate; nothing is matched by name | U A I |
| C03 | Client portal (`/v2/client`) behind the existing link | Personal links | an existing client link opens the new portal with only that client's documents | A I L |
| C04 | Client profile › Client link (switch off, new link) | Personal links | through `api/share-link` without changing it: the old link stops at once, the new one works, a confirmation before both; owner of the client only (two-account test) | A L I |
| C05 | More › 3D Scans & Room Plans › Site survey; later also from Project / Client | — | rooms, sizes, photos and notes are saved and produce the work plan through `api/room-plan` (1 AI credit) with the current `lib/survey.ts` areas; photos uploaded as today; the plan opens an estimate | A P D |
| C06 | More › 3D Scans & Room Plans › Room plan; Site survey › "Draw or adjust on the plan" | — | everything RoomDraw, RoomSketch and FloorDraft do today works here on the saved survey (drawing with 45° corners, wall elevations, tiles, fixtures, corner dragging and wall locks), edits in words through `api/plan-edit`; sizes flow to 3D, scan and estimate without retyping | P D |
| C07 | Site survey › 3D view; Client › Document › 3D | — | the model opens for the owner and on the client link | P L D |
| C08 | Site survey › Scan with iPhone | API keys and secrets | pairing code, upload and the textured scan work as today | A D |
| C09 | Home quick action "Meeting"; More › Meeting Recorder | — | a recording gives summary, scope, questions, tasks and a client message | A P D |
| C10 | More › Translator | — | live two-way translation starts and stops as today | A D |
| C11 | More › Website Leads | — | new requests appear and can be turned into a client | A P |

## Account, settings, platform

### Today

| ID | Function | Current application (what 2.0 depends on) | v2 | Note |
|---|---|---|---|---|
| S01 | Sign-in: e-mail + password, e-mail link, Google, Apple (web and iPhone app with PKCE); Face ID password | `QuoteCraftApp`; `lib/nativeOAuth.ts` | `screen` | More › Sign-in screen (`/v2/sign-in`, full screen, no tab bar): e-mail + password with show / hide and password-manager fields, Forgot password, Sign in with Apple, Continue with Google, e-mail link (existing accounts only, a minute between links with a countdown), new company account (e-mail confirmation, then the first-run set-up S02 opens). Errors next to the field, a busy state on the working button, one action at a time. The asks and answers follow the current sign-in in `QuoteCraftApp` (compared by test); a wrong e-mail or password and a password reset never tell which e-mails exist. *Demo — needs real integration:* the existing sign-in (Supabase, PKCE in the iPhone app, tokens) connected unchanged — authorization is a protected area; ROADMAP › S01. |
| S02 | First-run set-up for a new contractor | `Onboarding` | `screen` | More › Set-up assistant (`/v2/welcome`): language and appearance → company (name and first name required, phone, city; cleaned by the current `cleanCompany`) → payments and prices (Zelle optional, labor rate 20–300, minimum price never below 0; defaults 95 and 300, as now) → plan (the proposed Starter / Professional / Business, labelled "not final", free trial placeholder; "Decide later") → done (first estimate). The draft is kept in this browser per demo account and restored after a reload; finishing or skipping clears it and the set-up never opens by itself again. More › New demo account starts empty and the set-up opens by itself once per browser session (no redirect loop); the sample company is never redirected. The rate is marked "not used by the price calculator or estimates yet". The current app also rescales the labor price list to the hourly rate; that formula is not copied. *Demo — needs real integration:* the production-ready conditions in the plan table. |
| S03 | Company profile: name, signature name, contacts, license, logo, business cards, review link | `CompanyProfile` | `entry` | Row "Company Profile" |
| S04 | Subscription: state, trial, checkout, manage (Stripe), promo codes | `Subscription`; `api/billing` | `entry` | Row "Subscription & Billing" |
| S05 | AI usage for the month; admin limits | `AiUsage`; `api/ai-usage` | `screen` | More › AI usage (`/v2/tools/ai-usage`): this month's credits left, used of the monthly allowance, when they start again; warnings at 80 % and 95 %; at 100 % only new paid AI requests stop (sample action shows it), the rest of the app keeps working; credits by feature and by who (owner / team, helpers counted to the company); what uses more than one credit and daily maximums; the three plans. Users see credits only, never dollars. Buy credits and bigger plan are off. Business-independent core `lib/aiCredits/core.ts` (for reuse in a later separate app); QuoteMaister's catalog `lib/v2/aiUsage.ts` lists every feature the current server meters (kept in step by test). Plans, weights and limits preliminary (owner, 12 Dec 2026). *Demo — needs real integration:* the production-ready conditions in ROADMAP › S05. |
| S06 | Interface language: Ukrainian, with automatic English | `AutoTranslate`; `api/i18n` | `changed` | Approved by the owner on 11 Dec 2026; automatic translation of work content, documents and messages is kept |
| S07 | Look of the app (Apple / business style) | `ViewSettings` | `changed` | Approved by the owner on 11 Dec 2026: Light / Dark / System, native Apple style |
| S08 | Push notifications on this phone (web push and iPhone app) | `PushSetup`; `api/push` | `entry` | Row and a switch; nothing is registered |
| S09 | Backups: daily automatic copy; download everything as one file | `api/cron/backup`; `BackupPanel` | `entry` | Row "Backups" |
| S10 | Help for every function, search, "Ask" (AI answers from the help) | `HelpPanel`; `api/help-ask` | `entry` | Row "Help & Support" |
| S11 | Send feedback or a problem; admin list | `api/feedback`; `FeedbackAdmin` | `screen` | More › Help & Support: a problem, an idea or something else; the current endpoint's limits (3–3000 characters, screen name 30) and a payload it accepts unchanged (`{ text, screen }`, the kind as a tag at the start of the text); the same message is not sent twice. *Demo — needs real integration:* sending to `api/feedback`; the admin's list is in ROADMAP › Super Admin |
| S12 | "Update" button when a new version is out | `UpdateButton`; `api/version` | `screen` | "New version" banner in every portal and More › About QuoteMaister (version, build, check for updates, what's new, Reload), with the current button's rule (first version seen = running; a later different answer = new; offline changes nothing; in the iPhone app only when new). *Demo — needs real integration:* the check against `api/version` (every 5 minutes and when the app opens); the preview's sample server can publish the next version |
| S13 | Privacy Policy and Terms pages | `/privacy`, `/terms` | `entry` | Rows in More |
| S14 | Admin tools: translate new interface strings, new-user notice | `api/i18n-build`, `api/welcome` | `server` |  |
| S15 | Another account on the same phone never sees the previous account's cached data | `lib/cacheOwner.ts` | `server` | Must be kept when real data is connected |
| S16 | iPhone app shell: native sign-in, push, geofences, built-in LiDAR scanner | `mobile/` | `server` | Not changed by the redesign |
| S17 | Saving with conflict protection (revision compare-and-swap, three-way merge) | `lib/casCore.ts`, `merge3.ts`, `upsertMerged.ts` | `server` | Must be kept when real data is connected |
| S18 | "Home screen" icon for a helper / client link opens that link | `api/manifest` | `server` |  |

### Plan

| ID | Screen in 2.0 | Protected area | Done when | Tests |
|---|---|---|---|---|
| S01 | Sign-in screen in the 2.0 style (logic reused unchanged) | Authorization | the existing sign-in connected unchanged (no new auth code); e-mail + password, e-mail link, Google and Apple sign in on the web and in the iPhone app (PKCE build); official Apple / Google buttons; password reset and new account work; all conditions in ROADMAP › S01 | A D |
| S02 | First-run flow after sign-in | Financial formulas; Authorization (sign-up) | **Production ready only when all hold (owner, 12 Dec 2026):** 1) company settings are saved on the server; 2) one source of the company's financial parameters (rate, minimum price, markup…); 3) S02, the price calculator, the price list and estimates read that same source — no separate copies; 4) the price list is rescaled only after the user confirms, with a preview of the changes; 5) one shared module for the financial formulas, no duplicates; 6) prices the user set by hand in the price list are protected from rescaling; 7) estimates created earlier keep their historical prices; 8) the set-up opens by itself after a real user signs up. A new account then reaches its first estimate without help | U A I P D |
| S03 | More › Company Profile | — | every field is saved and appears on documents | A P |
| S04 | More › Subscription & Billing | Subscriptions | state, trial, checkout, manage and promo code work in test mode | A |
| S05 | More › AI usage (credits); limits, real cost in dollars, tokens, models and profit per company and plan in Super Admin | Admin rights; AI cost control (`lib/aiGuard.ts`) | all 13 production-ready conditions in ROADMAP › S05 hold; the month's credits are shown; at 100 % only new paid AI requests stop | U A I D |
| S06 | More › Language (per portal) | — | all four languages are complete; work content, documents and messages are still translated automatically | U V |
| S07 | More › Appearance | — | Light, Dark and System work on every screen | V D |
| S08 | More › Notifications | Authorization | web push and iPhone push register for the signed-in account only | A D |
| S09 | More › Backups | — | the daily copy runs; the download contains everything | A |
| S10 | More › Help & Support (topics for the current screen, search, Ask) | — | every function has a help topic in four languages | A V |
| S11 | More › Help & Support › Send feedback; list in Super Admin | Admin rights | feedback is stored and the admin is notified | A I |
| S12 | Banner "New version" on Home; More › About | — | the banner appears after a release and reloads the app | A D |
| S13 | More › Privacy Policy, Terms of Service | — | both pages open without sign-in | A |
| S14 | Super Admin | Admin rights | admin tools work only for admin accounts | A I |
| S15 | no screen | Tenant isolation | after another account signs in on the same phone, none of the previous account's data is shown or synced | A D |
| S16 | no screen (iPhone app) | App Store / TestFlight | sign-in, push, geofences and the scanner work in a TestFlight build with the new screens | D |
| S17 | no screen | — | two devices saving at once lose nothing | A |
| S18 | no screen | — | "Add to Home Screen" on a link opens that link | D L |

## Dependencies

The column "Current application" names the component, library or API route each function depends on. 2.0 reuses
them; it does not reimplement calculations or server checks. Rows that touch a protected area (`SECURITY.md`) need
the owner's explicit approval before any change in that area:

- Financial formulas: 21 rows
- Personal links: 4 rows
- Tenant isolation: 3 rows
- Hours accounting: 3 rows
- Admin rights: 3 rows
- API keys and secrets: 2 rows
- GPS: 2 rows
- Authorization: 2 rows
- Stripe: 1 rows
- Subscriptions: 1 rows
- App Store / TestFlight: 1 rows

## Decisions (owner, 11 December 2026)

1. All functions are kept; the 29 that were absent have a named place in 2.0 (their `v2` status stays `absent`
   until the screen is drawn).
2. **S06** Four interface languages (English, Ukrainian, Polish, Spanish) — approved. Automatic translation of
   work content, documents and messages (E18) is kept.
3. **S07** Light / Dark / System — approved. The interface follows native Apple conventions as closely as possible.
4. **E21** The new Regional Price Calculator — approved, with conditions: no invented regional factors or prices;
   the contractor's own prices (E19), price history (E20) and manual editing (E08) are kept.
   Done in the preview (QM2-001): the invented sample price book is removed. Until a licensed source is approved,
   the regional and hybrid modes show that no source is connected and give no amount; the calculator works from
   the company's own prices (a synthetic demo list in the preview).

## How this file is kept

- A pull request that adds or changes a `/v2` screen updates the affected rows in the same pull request.
- A row becomes `same` only with proof: the listed tests recorded as passed (rule 3 of Full Feature Parity).
- The "Readiness" table moves a function up a level only with the proof named for that level, in the pull request that
  earns it. Counts are recomputed from the rows, never edited by hand.
- New functions added to the current application get a row here in the same pull request.
- Not verified in this pass: behaviour was read from code and help texts, not exercised on a device. A function
  missing from both the help and the component headers may be missing here; reviewers should report such gaps.
