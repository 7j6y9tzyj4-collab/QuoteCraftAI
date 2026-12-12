# QuoteMaister 2.0 — status of all 97 functions

Snapshot of 12 December 2026, after S01 (PR #26 in review). Built from `FEATURE_INVENTORY.md`; that file stays the
source of truth. Nothing below is connected to the server or to real data yet: **Backend Connected 0, Production
Ready 0.**

## Levels

| Level | Means |
|---|---|
| Demo Ready | works end to end on demo data, with its own unit test and browser check |
| UI Ready | the full 2.0 screen exists, with sample data |
| Partly designed | part of the function is on a 2.0 screen |
| Menu row only | a place is reserved (a row in a menu); the screen behind it is still to design |
| Not started | no place in 2.0 yet |
| Server only | no screen of its own; stays as it is in the current app |
| Backend Connected | reads and writes the existing server logic in the isolated test environment — **none yet** |
| Production Ready | all "Done when" conditions hold and the owner has approved real data — **none yet** |

## Totals

| Level | Functions |
|---|---:|
| Demo Ready | 29 |
| UI Ready | 24 |
| Partly designed | 14 |
| Menu row only | 23 |
| Not started | 0 |
| Server only | 7 |
| **All** | **97** |

## By area

| Area | Demo Ready | UI Ready | Partly designed | Menu row only | Not started | Server only | All |
|---|---:|---:|---:|---:|---:|---:|---:|
| Estimates | 8 | 6 | 4 | 4 | 0 | 0 | 22 |
| Payments and project money | 12 | 6 | 5 | 5 | 0 | 0 | 28 |
| Team and helpers | 3 | 7 | 5 | 1 | 0 | 2 | 18 |
| Clients, site survey, tools | 1 | 3 | 0 | 7 | 0 | 0 | 11 |
| Account, settings, platform | 5 | 2 | 0 | 6 | 0 | 5 | 18 |

## Every function

| ID | Function | Level |
|---|---|---|
| E01 | New estimate from a text description: AI splits the work into lines at the owner's own prices | UI Ready |
| E02 | Voice dictation of the scope (Ukrainian, English or mixed), server transcription fallback | UI Ready |
| E03 | Change an estimate by voice or text (prices, quantities, add / remove lines, discount, deposit, "make the labor 5000"), with undo | Partly designed |
| E04 | Review "what did I forget" with one-tap "+ Add" | Demo Ready |
| E05 | Learning from the owner's edits; list of remembered rules (edit / delete / add) | Demo Ready |
| E06 | Measurements from photos | Menu row only |
| E07 | Optional items and Good / Better / Best tiers; the client chooses on the link | Demo Ready |
| E08 | Manual line editing: quantity, unit, price, complexity, add / delete a line | Demo Ready |
| E09 | Save the estimate; list of saved estimates with status | UI Ready |
| E10 | Archive of old AI estimates | Demo Ready |
| E11 | Send the estimate to the client as a link, with a ready accompanying message | Partly designed |
| E12 | "Client viewed" tracking (not counted when the owner opens it); "Awaiting replies" on Home | UI Ready |
| E13 | Client accepts with a typed name | UI Ready |
| E14 | Deposit after acceptance: Zelle instructions; minimum job price | Demo Ready |
| E15 | Move an accepted estimate into Payments (creates the project statement) | Menu row only |
| E16 | Previous versions of an estimate the client has seen | Demo Ready |
| E17 | Estimate PDF | UI Ready |
| E18 | Translate client-facing text to English | Partly designed |
| E19 | Own price list: edit rates, raise all by X % with rollback, find duplicates | Menu row only |
| E20 | Price history per kind of work (what was charged in each estimate, yearly average) | Menu row only |
| E21 | Regional price factor by ZIP / state | Demo Ready |
| E22 | Materials in the estimate: material rates, customer-supplied materials, material fee | Partly designed |
| P01 | Project statement: labor + material receipts − client payments = balance | UI Ready |
| P02 | Record a client payment (amount, date, method) | UI Ready |
| P03 | Add a receipt from a photo (AI reads store, date, total); batch of several receipts | Partly designed |
| P04 | Receipts from Gmail automatically (one-time script set-up) | Demo Ready |
| P05 | Move a receipt to another project; AI assigns a batch across a client's projects | Demo Ready |
| P06 | Who paid for a receipt: business card or helper (to reimburse), read from the last 4 digits | Demo Ready |
| P07 | Materials: estimate → actual; bill the client by receipts or by the estimate | Demo Ready |
| P08 | Profit per project with a warning when helpers take over 75 % of the labor; hours budget | Partly designed |
| P09 | Change orders: create (also by voice), send a link, client approves, amount is added to labor | Partly designed |
| P10 | Invoice for the client as a link and PDF, always with current figures | UI Ready |
| P11 | Online payment by card or bank (Stripe), full or part; the webhook records the payment | Partly designed |
| P12 | Payment schedule by stages; payments close stages in order | Demo Ready |
| P13 | "Awaiting payment" on Home with a ready SMS | UI Ready |
| P14 | "How much to collect now" | Demo Ready |
| P15 | Punch list by voice; helper ticks items | Partly designed |
| P16 | Job sign-off: the client signs with a finger on a link | Demo Ready |
| P17 | Ask for a Google review (ready SMS, remembers the date) | Menu row only |
| P18 | Shopping list per project by voice, shared with the helper | Menu row only |
| P19 | Voice log: hours, payments and receipts without a photo, by voice | Demo Ready |
| P20 | Own expenses (tools, own materials) | Menu row only |
| P21 | Receipts for a month as one ZIP (photos by project + table + PDF) | Menu row only |
| P22 | Year report; CSV for the accountant / QuickBooks | Menu row only |
| P23 | Import purchases from a store export (Home Depot, Lowe's, Menards) | Demo Ready |
| P24 | "Where did I buy this?" — photo of leftover material → the receipt it was on | Demo Ready |
| P25 | Client decisions log (question → last answer → date) | Demo Ready |
| P26 | Project photos from the owner and helpers | UI Ready |
| P27 | Nearest stores to the job address | Demo Ready |
| P28 | Earned by labor this month | UI Ready |
| W01 | Personal link for a helper (create, switch off); helper never sees client prices | Menu row only |
| W02 | Helper portal: own projects, scope and materials translated to Ukrainian | UI Ready |
| W03 | Helper adds hours by hand | UI Ready |
| W04 | Start / finish work button (clock in / out) | UI Ready |
| W05 | Automatic arrival / departure by GPS geofence in the iPhone app; device binding; questions about gaps; offline events; replay protection | Partly designed |
| W06 | Helper sends a receipt: photo → AI reads → confirm / cancel; who paid | UI Ready |
| W07 | Helper sends job photos | UI Ready |
| W08 | Helper's shopping list (add by voice, tick, clear) | Demo Ready |
| W09 | Helper sees what he is owed and what was paid | UI Ready |
| W10 | Owner inbox: what helpers sent and is not yet applied; apply to the statement (claim → apply → save → finish) | Partly designed |
| W11 | Team per project: hours by day, rate, accrued / paid / owed, payouts | Partly designed |
| W12 | What I owe helpers across all projects (labor and receipts from their card) | Partly designed |
| W13 | Hours calendar: all projects by day / week / month, payouts, planned jobs from Google Calendar | Demo Ready |
| W14 | Jobs schedule: planned jobs, where work already happened, free days | Partly designed |
| W15 | Owner's own arrival / departure and one-tap hours (iPhone app) | Demo Ready |
| W16 | "As the helper sees it" preview | UI Ready |
| W17 | Push to the owner when a helper adds hours, a receipt or a photo | Server only |
| W18 | Evening check of shifts left open; weekly summary push | Server only |
| C01 | Clients list; card with phone and address; full history (estimates, statements, paid, owed) | UI Ready |
| C02 | Client field with suggestions; save a new client; clients matched by id, never by name | UI Ready |
| C03 | One link for all of a client's estimates and documents (client portal) | UI Ready |
| C04 | Switch a client link off or replace it with a new one | Demo Ready |
| C05 | Site survey: rooms, measurements, photos, notes → AI work plan | Menu row only |
| C06 | Room drawing by finger, sketch from sizes, floor plan of all rooms, edit the plan in words | Menu row only |
| C07 | 3D room, modern fixtures, photoreal render, 3D view on the client link | Menu row only |
| C08 | LiDAR scan from the iPhone (pairing code, upload, textured scan) | Menu row only |
| C09 | Meeting recorder → summary, scope, questions, tasks, message to the client | Menu row only |
| C10 | Live translator Ukrainian ⇄ English | Menu row only |
| C11 | Website leads (free inspection requests) | Menu row only |
| S01 | Sign-in: e-mail + password, e-mail link, Google, Apple (web and iPhone app with PKCE); Face ID password | Demo Ready |
| S02 | First-run set-up for a new contractor | Demo Ready |
| S03 | Company profile: name, signature name, contacts, license, logo, business cards, review link | Menu row only |
| S04 | Subscription: state, trial, checkout, manage (Stripe), promo codes | Menu row only |
| S05 | AI usage for the month; admin limits | Demo Ready |
| S06 | Interface language: Ukrainian, with automatic English | UI Ready |
| S07 | Look of the app (Apple / business style) | UI Ready |
| S08 | Push notifications on this phone (web push and iPhone app) | Menu row only |
| S09 | Backups: daily automatic copy; download everything as one file | Menu row only |
| S10 | Help for every function, search, "Ask" (AI answers from the help) | Menu row only |
| S11 | Send feedback or a problem; admin list | Demo Ready |
| S12 | "Update" button when a new version is out | Demo Ready |
| S13 | Privacy Policy and Terms pages | Menu row only |
| S14 | Admin tools: translate new interface strings, new-user notice | Server only |
| S15 | Another account on the same phone never sees the previous account's cached data | Server only |
| S16 | iPhone app shell: native sign-in, push, geofences, built-in LiDAR scanner | Server only |
| S17 | Saving with conflict protection (revision compare-and-swap, three-way merge) | Server only |
| S18 | "Home screen" icon for a helper / client link opens that link | Server only |

## Phase 1 — what is left (37 functions plus the cross-cutting items)

Phase 1 ends when every row has a 2.0 screen, ChatGPT's design review has no open P0 / P1 and the owner approves the screens (ROADMAP › Phase 1).

### Functions still to design

| ID | Function | Today | Planned screen | Protected area |
|---|---|---|---|---|
| E03 | Change an estimate by voice or text (prices, quantities, add / remove lines, discount, deposit, "make the labor 5000"), with undo | Partly designed | Estimate result › "Refine with AI" box with Undo | — |
| E06 | Measurements from photos | Menu row only | New estimate › Photo mode; More › Photo Measurements | — |
| E11 | Send the estimate to the client as a link, with a ready accompanying message | Partly designed | Estimate result › Send (sheet with the message and the link) | — |
| E15 | Move an accepted estimate into Payments (creates the project statement) | Menu row only | Estimate › "Create project" (offered after acceptance) | Financial formulas |
| E18 | Translate client-facing text to English | Partly designed | Document language on the estimate; automatic translation of work content, documents and messages | — |
| E19 | Own price list: edit rates, raise all by X % with rollback, find duplicates | Menu row only | More › Templates & Price List (edit, raise by %, roll back, duplicates) | Financial formulas |
| E20 | Price history per kind of work (what was charged in each estimate, yearly average) | Menu row only | More › Templates & Price List › item › History | — |
| E22 | Materials in the estimate: material rates, customer-supplied materials, material fee | Partly designed | New estimate › Materials (include, customer-supplied, fee); Price List › material rates | Financial formulas |
| P03 | Add a receipt from a photo (AI reads store, date, total); batch of several receipts | Partly designed | Home quick action "Receipt"; Project › Materials & Expenses › Add | — |
| P08 | Profit per project with a warning when helpers take over 75 % of the labor; hours budget | Partly designed | Project money card (warning state); Project › Labor & Hours › Hours budget | Financial formulas |
| P09 | Change orders: create (also by voice), send a link, client approves, amount is added to labor | Partly designed | Project › Change Orders (create, voice draft, send); Client › Document | Financial formulas |
| P11 | Online payment by card or bank (Stripe), full or part; the webhook records the payment | Partly designed | Client › Payments › Make a Payment; Project › Request payment | Stripe |
| P15 | Punch list by voice; helper ticks items | Partly designed | Project › Tasks & Notes; Worker › Jobs (checkboxes) | — |
| P17 | Ask for a Google review (ready SMS, remembers the date) | Menu row only | Project (when finished) › Ask for a review; More › Review Requests | — |
| P18 | Shopping list per project by voice, shared with the helper | Menu row only | Project › Shopping List | — |
| P20 | Own expenses (tools, own materials) | Menu row only | More › Receipts & Expenses › My expenses | — |
| P21 | Receipts for a month as one ZIP (photos by project + table + PDF) | Menu row only | More › Reports & Export › Receipts for a month | — |
| P22 | Year report; CSV for the accountant / QuickBooks | Menu row only | More › Reports & Export › Year report / CSV | Financial formulas |
| W01 | Personal link for a helper (create, switch off); helper never sees client prices | Menu row only | More › Team & Workers › helper › Link (create, switch off) | Personal links |
| W05 | Automatic arrival / departure by GPS geofence in the iPhone app; device binding; questions about gaps; offline events; replay protection | Partly designed | Worker › Home (GPS state); iPhone app | GPS |
| W10 | Owner inbox: what helpers sent and is not yet applied; apply to the statement (claim → apply → save → finish) | Partly designed | Home › Needs attention › "New from helper" → review and apply | Hours accounting |
| W11 | Team per project: hours by day, rate, accrued / paid / owed, payouts | Partly designed | Project › Labor & Hours; Finances › Team | Financial formulas |
| W12 | What I owe helpers across all projects (labor and receipts from their card) | Partly designed | Finances › Team | Financial formulas |
| W14 | Jobs schedule: planned jobs, where work already happened, free days | Partly designed | More › Schedule; Home › Today | — |
| C05 | Site survey: rooms, measurements, photos, notes → AI work plan | Menu row only | Project / Client › Site survey | — |
| C06 | Room drawing by finger, sketch from sizes, floor plan of all rooms, edit the plan in words | Menu row only | Site survey › Room plan editor | — |
| C07 | 3D room, modern fixtures, photoreal render, 3D view on the client link | Menu row only | Site survey › 3D view; Client › Document › 3D | — |
| C08 | LiDAR scan from the iPhone (pairing code, upload, textured scan) | Menu row only | Site survey › Scan with iPhone | API keys and secrets |
| C09 | Meeting recorder → summary, scope, questions, tasks, message to the client | Menu row only | Home quick action "Meeting"; More › Meeting Recorder | — |
| C10 | Live translator Ukrainian ⇄ English | Menu row only | More › Translator | — |
| C11 | Website leads (free inspection requests) | Menu row only | More › Website Leads | — |
| S03 | Company profile: name, signature name, contacts, license, logo, business cards, review link | Menu row only | More › Company Profile | — |
| S04 | Subscription: state, trial, checkout, manage (Stripe), promo codes | Menu row only | More › Subscription & Billing | Subscriptions |
| S08 | Push notifications on this phone (web push and iPhone app) | Menu row only | More › Notifications | Authorization |
| S09 | Backups: daily automatic copy; download everything as one file | Menu row only | More › Backups | — |
| S10 | Help for every function, search, "Ask" (AI answers from the help) | Menu row only | More › Help & Support (topics for the current screen, search, Ask) | — |
| S13 | Privacy Policy and Terms pages | Menu row only | More › Privacy Policy, Terms of Service | — |

### Cross-cutting items

1. Native Apple pass over every existing screen (master spec, section 4).
2. Regional price calculator: design the company price list and price history screens behind their rows.
3. Content translation shown in the design (document language, helper's scope, message to the client).
4. Real-device pass: VoiceOver, Dynamic Type, iPhone sizes, iPad, Mac.
5. ChatGPT review of the whole design; owner's approval of the screens (the Phase 1 gate).

### After Phase 1 (not part of it)

- Phase 2 infrastructure waiting for the owner: PR #3, #5, #6, branch protection, private repository.
- Phase 3–4: isolated test environment, read-only then actions — the "Backend Connected" level.
- Production-ready conditions already recorded: S01, S02, S05 (ROADMAP).
