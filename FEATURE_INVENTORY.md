# Feature inventory: current application → QuoteMaister 2.0

Every function of the current application (`main`, production commit `36838cd`) and where it stands in the `/v2`
preview (branch `redesign-v2`). Compiled on 11 December 2026 from the code: `lib/helpDocs.ts` (the in-app help),
component and API route headers, the helper and client link pages, and the screens under `app/v2`.

**Read this first.** The preview is a design with invented data. **No function of the current application works
in `/v2` with real data yet** — not estimates, not payments, not GPS, not links. The statuses below say how far the
*design* covers each function, not that it has been carried over. Under the Full Feature Parity rule in `AGENTS.md`
no current screen may be replaced until its rows here are `same` or carry the owner's recorded decision.

## Statuses

| Status | Meaning |
|---|---|
| `screen` | the preview has a screen or control for it, with sample data; no real data or logic behind it |
| `partial` | only part of the function is represented |
| `entry` | only a menu row, or a button that shows a notice |
| `absent` | nothing in the preview |
| `changed` | present, but works differently by design — needs the owner's decision |
| `server` | server-side or platform behaviour without its own screen; stays as it is |

## Summary

97 functions.

| Area | screen | partial | entry | absent | changed | server | Total |
|---|---:|---:|---:|---:|---:|---:|---:|
| Estimates | 7 | 4 | 2 | 8 | 1 | 0 | 22 |
| Payments and project money | 6 | 5 | 5 | 12 | 0 | 0 | 28 |
| Team and helpers | 7 | 5 | 1 | 3 | 0 | 2 | 18 |
| Clients, site survey, tools | 3 | 0 | 7 | 1 | 0 | 0 | 11 |
| Account, settings, platform | 0 | 0 | 6 | 5 | 2 | 5 | 18 |
| **All** | **23** | **14** | **21** | **29** | **3** | **7** | **97** |

In words: 23 functions have a screen in the preview, 14 are covered in part, 21 are only a menu row,
29 have nothing yet, 3 are deliberately different, 7 are server-side and stay as they are.

## Estimates

| ID | Function | Current application | v2 | Note |
|---|---|---|---|---|
| E01 | New estimate from a text description: AI splits the work into lines at the owner's own prices | Calculator; `api/parse-calculator-estimate` | `screen` | `/v2/estimates/new` — fixed sample result |
| E02 | Voice dictation of the scope (Ukrainian, English or mixed), server transcription fallback | Calculator; `api/transcribe` | `screen` | Voice mode is drawn; no microphone or API call |
| E03 | Change an estimate by voice or text (prices, quantities, add / remove lines, discount, deposit, "make the labor 5000"), with undo | `CalcEditBox`; `api/calc-edit` | `partial` | "Refine with AI" button shows a toast; no undo |
| E04 | Review "what did I forget" with one-tap "+ Add" | `api/calc-review` | `absent` |  |
| E05 | Learning from the owner's edits; list of remembered rules (edit / delete / add) | `LessonsPanel`; `api/lessons` | `absent` |  |
| E06 | Measurements from photos | `PhotoMeasurements`; `api/photo-measurements` | `entry` | Row in More; Photo mode in the request form |
| E07 | Optional items and Good / Better / Best tiers; the client chooses on the link | `TiersPanel`; `/q` `OptionsAccept`, `TierAccept` | `absent` |  |
| E08 | Manual line editing: quantity, unit, price, complexity, add / delete a line | Calculator | `screen` | Result screen; complexity is not shown |
| E09 | Save the estimate; list of saved estimates with status | Saved | `screen` | `/v2/estimates` with filters |
| E10 | Archive of old AI estimates | Saved | `absent` |  |
| E11 | Send the estimate to the client as a link, with a ready accompanying message | `api/client-message`; `/q/[token]` | `partial` | "Send" shows a toast |
| E12 | "Client viewed" tracking (not counted when the owner opens it); "Awaiting replies" on Home | `api/quote-view`; `AwaitingReplies` | `screen` | Status badge and a "Needs attention" row |
| E13 | Client accepts with a typed name | `/q` `AcceptBox`; `api/quote-accept` | `screen` | Client document page: name + consent switch |
| E14 | Deposit after acceptance: Zelle instructions; minimum job price | `ZelleBox`; `OwnerSettings` | `absent` |  |
| E15 | Move an accepted estimate into Payments (creates the project statement) | Calculator → Payments | `absent` | Implied by sample data only |
| E16 | Previous versions of an estimate the client has seen | `QuoteVersions` (database trigger) | `absent` |  |
| E17 | Estimate PDF | `lib/calcPdf.ts` | `screen` | "Preview PDF" sheet (HTML preview, no file) |
| E18 | Translate client-facing text to English | `api/translate` | `partial` | Separate "Document language"; work items are not translated |
| E19 | Own price list: edit rates, raise all by X % with rollback, find duplicates | Prices; `PriceEditor` | `entry` | Row "Templates & Price List" |
| E20 | Price history per kind of work (what was charged in each estimate, yearly average) | `PriceHistory` | `absent` |  |
| E21 | Regional price factor by ZIP / state | `RegionPrices` | `changed` | New Regional Price Calculator with a sample price book; no factor derived from the state (see pricing spec) |
| E22 | Materials in the estimate: material rates, customer-supplied materials, material fee | `lib/materials*.ts`, `customerSupplied.ts`, `matFee.ts` | `partial` | Only an "Include materials" switch |

## Payments and project money

| ID | Function | Current application | v2 | Note |
|---|---|---|---|---|
| P01 | Project statement: labor + material receipts − client payments = balance | `PaymentsScreen` | `screen` | Project details card and rows |
| P02 | Record a client payment (amount, date, method) | Payments | `screen` | "Add Payment or Expense" sheet, local only |
| P03 | Add a receipt from a photo (AI reads store, date, total); batch of several receipts | `api/parse-receipt`; `ReceiptBatch` | `partial` | Owner: quick action toast. Worker portal has the screen |
| P04 | Receipts from Gmail automatically (one-time script set-up) | `MailReceiptsSetup`; `api/receipts-mail` | `absent` |  |
| P05 | Move a receipt to another project; AI assigns a batch across a client's projects | `api/receipt-assign` | `absent` |  |
| P06 | Who paid for a receipt: business card or helper (to reimburse), read from the last 4 digits | Payments; company profile cards | `absent` |  |
| P07 | Materials: estimate → actual; bill the client by receipts or by the estimate | `MaterialsCompare` | `absent` |  |
| P08 | Profit per project with a warning when helpers take over 75 % of the labor; hours budget | `ProfitCard`; `HoursBudget` | `partial` | "Estimated project profit" card; no warning, no hours budget |
| P09 | Change orders: create (also by voice), send a link, client approves, amount is added to labor | `ChangeOrders`; `api/change-draft` | `partial` | Client side has the approval screen; owner side is a row in More |
| P10 | Invoice for the client as a link and PDF, always with current figures | `/q` `InvoiceView`; `lib/statementPdf.ts` | `screen` | Client Documents and document page |
| P11 | Online payment by card or bank (Stripe), full or part; the webhook records the payment | `api/pay`; `api/stripe-webhook` | `partial` | "Make a Payment" shows a toast |
| P12 | Payment schedule by stages; payments close stages in order | `PaymentSchedule` | `absent` |  |
| P13 | "Awaiting payment" on Home with a ready SMS | `PaymentsDue` | `screen` | Unpaid balances and a reminder row |
| P14 | "How much to collect now" | Payments | `absent` |  |
| P15 | Punch list by voice; helper ticks items | Payments; worker link | `partial` | "Tasks & Notes" row; worker task checkboxes |
| P16 | Job sign-off: the client signs with a finger on a link | `SignoffBox`; `/e/[token]`; `api/signoff-sign` | `absent` |  |
| P17 | Ask for a Google review (ready SMS, remembers the date) | `ReviewAsk` | `entry` | Row "Review Requests" |
| P18 | Shopping list per project by voice, shared with the helper | `ShopList`; `api/shop` | `entry` | Row "Shopping List & Materials" |
| P19 | Voice log: hours, payments and receipts without a photo, by voice | `VoiceLog`; `api/voice-log` | `absent` |  |
| P20 | Own expenses (tools, own materials) | Payments | `entry` | Row "Receipts & Expenses" |
| P21 | Receipts for a month as one ZIP (photos by project + table + PDF) | `MonthReceiptsButton` | `entry` | Row "Reports & Export" |
| P22 | Year report; CSV for the accountant / QuickBooks | `YearReport` | `entry` | Row "Reports & Export" |
| P23 | Import purchases from a store export (Home Depot, Lowe's, Menards) | `StoreImport` | `absent` |  |
| P24 | "Where did I buy this?" — photo of leftover material → the receipt it was on | `FindPurchase`; `api/find-purchase` | `absent` |  |
| P25 | Client decisions log (question → last answer → date) | `ClientDecisions` | `absent` |  |
| P26 | Project photos from the owner and helpers | `StatementPhotos` | `screen` | Project photos row; client Photos |
| P27 | Nearest stores to the job address | `StoreLinks` | `absent` |  |
| P28 | Earned by labor this month | `MonthEarnings` | `screen` | Finances |

## Team and helpers

| ID | Function | Current application | v2 | Note |
|---|---|---|---|---|
| W01 | Personal link for a helper (create, switch off); helper never sees client prices | `WorkerLinks`; `/w/[token]` | `entry` | Row "Team & Workers"; links themselves are not touched |
| W02 | Helper portal: own projects, scope and materials translated to Ukrainian | `WorkerPortal` | `screen` | `/v2/worker/jobs` |
| W03 | Helper adds hours by hand | `api/worker` `hours` | `screen` | "Add Hours" sheet, local only |
| W04 | Start / finish work button (clock in / out) | `api/worker` `clock_in`, `clock_out` | `screen` | Visual timer only |
| W05 | Automatic arrival / departure by GPS geofence in the iPhone app; device binding; questions about gaps; offline events; replay protection | `mobile/geo.ts`; `api/worker-geo` | `partial` | Only a "GPS verified" badge. Logic is a protected area and is not touched |
| W06 | Helper sends a receipt: photo → AI reads → confirm / cancel; who paid | `api/worker` `receipt_*` | `screen` | `/v2/worker/receipts` with statuses |
| W07 | Helper sends job photos | `api/worker` `photo` | `screen` | "Add photo" action |
| W08 | Helper's shopping list (add by voice, tick, clear) | `api/worker` `shop_*` | `absent` |  |
| W09 | Helper sees what he is owed and what was paid | Worker portal | `screen` | Hours: "Owed to you", paid status |
| W10 | Owner inbox: what helpers sent and is not yet applied; apply to the statement (claim → apply → save → finish) | `WorkerInbox`; `HelperFresh`; `lib/inboxApply.ts` | `partial` | "New from helper" row only |
| W11 | Team per project: hours by day, rate, accrued / paid / owed, payouts | `CrewPanel` | `partial` | "Labor & Hours" row; Finances → Team |
| W12 | What I owe helpers across all projects (labor and receipts from their card) | `CrewOwed` | `partial` | Finances → Team |
| W13 | Hours calendar: all projects by day / week / month, payouts, planned jobs from Google Calendar | `HoursCalendar`; `api/calendar-ics` | `absent` |  |
| W14 | Jobs schedule: planned jobs, where work already happened, free days | `JobsSchedule` | `partial` | "Today" on Home; "Schedule" row |
| W15 | Owner's own arrival / departure and one-tap hours (iPhone app) | `OnSiteCard`; `api/owner-geo` | `absent` |  |
| W16 | "As the helper sees it" preview | `WorkerPreviewRows` | `screen` | Row "Worker Portal" |
| W17 | Push to the owner when a helper adds hours, a receipt or a photo | `lib/push.ts` | `server` | Not shown in the preview |
| W18 | Evening check of shifts left open; weekly summary push | `api/cron/shifts`, `api/cron/weekly` | `server` |  |

## Clients, site survey, tools

| ID | Function | Current application | v2 | Note |
|---|---|---|---|---|
| C01 | Clients list; card with phone and address; full history (estimates, statements, paid, owed) | `ClientsScreen` | `screen` | `/v2/clients`, client profile |
| C02 | Client field with suggestions; save a new client; clients matched by id, never by name | `ClientPicker`; `lib/clients.ts` | `screen` | Select in the request form (sample clients) |
| C03 | One link for all of a client's estimates and documents (client portal) | `lib/clientPortal.ts`; `/q/[token]` | `screen` | `/v2/client` — new layout |
| C04 | Switch a client link off or replace it with a new one | `api/share-link` | `absent` |  |
| C05 | Site survey: rooms, measurements, photos, notes → AI work plan | `SurveyEditor`; `api/room-plan` | `entry` | Row "3D Scans & Room Plans" |
| C06 | Room drawing by finger, sketch from sizes, floor plan of all rooms, edit the plan in words | `RoomDraw`, `RoomSketch`, `FloorDraft`; `api/plan-edit` | `entry` | Same row |
| C07 | 3D room, modern fixtures, photoreal render, 3D view on the client link | `Room3D`, `Modern3D`; `api/render`; `/q` `Room3DView` | `entry` | Same row |
| C08 | LiDAR scan from the iPhone (pairing code, upload, textured scan) | `api/scan-*`; `TexturedScan` | `entry` | Same row |
| C09 | Meeting recorder → summary, scope, questions, tasks, message to the client | `MeetingRecorder`; `api/meeting` | `entry` | Row and quick action (toast) |
| C10 | Live translator Ukrainian ⇄ English | `/translate`; `api/realtime-session` | `entry` | Row "Translator" |
| C11 | Website leads (free inspection requests) | `SiteLeads`; `api/site-lead` | `entry` | Row "Website Leads" |

## Account, settings, platform

| ID | Function | Current application | v2 | Note |
|---|---|---|---|---|
| S01 | Sign-in: e-mail + password, e-mail link, Google, Apple (web and iPhone app with PKCE); Face ID password | `QuoteCraftApp`; `lib/nativeOAuth.ts` | `absent` | The preview has no sign-in. Authorization is a protected area |
| S02 | First-run set-up for a new contractor | `Onboarding` | `absent` |  |
| S03 | Company profile: name, signature name, contacts, license, logo, business cards, review link | `CompanyProfile` | `entry` | Row "Company Profile" |
| S04 | Subscription: state, trial, checkout, manage (Stripe), promo codes | `Subscription`; `api/billing` | `entry` | Row "Subscription & Billing" |
| S05 | AI usage for the month; admin limits | `AiUsage`; `api/ai-usage` | `absent` |  |
| S06 | Interface language: Ukrainian, with automatic English | `AutoTranslate`; `api/i18n` | `changed` | Four languages (en, uk, pl, es) from a dictionary in the code, separate per portal |
| S07 | Look of the app (Apple / business style) | `ViewSettings` | `changed` | Light / Dark / System |
| S08 | Push notifications on this phone (web push and iPhone app) | `PushSetup`; `api/push` | `entry` | Row and a switch; nothing is registered |
| S09 | Backups: daily automatic copy; download everything as one file | `api/cron/backup`; `BackupPanel` | `entry` | Row "Backups" |
| S10 | Help for every function, search, "Ask" (AI answers from the help) | `HelpPanel`; `api/help-ask` | `entry` | Row "Help & Support" |
| S11 | Send feedback or a problem; admin list | `api/feedback`; `FeedbackAdmin` | `absent` |  |
| S12 | "Update" button when a new version is out | `UpdateButton`; `api/version` | `absent` |  |
| S13 | Privacy Policy and Terms pages | `/privacy`, `/terms` | `entry` | Rows in More |
| S14 | Admin tools: translate new interface strings, new-user notice | `api/i18n-build`, `api/welcome` | `server` |  |
| S15 | Another account on the same phone never sees the previous account's cached data | `lib/cacheOwner.ts` | `server` | Must be kept when real data is connected |
| S16 | iPhone app shell: native sign-in, push, geofences, built-in LiDAR scanner | `mobile/` | `server` | Not changed by the redesign |
| S17 | Saving with conflict protection (revision compare-and-swap, three-way merge) | `lib/casCore.ts`, `merge3.ts`, `upsertMerged.ts` | `server` | Must be kept when real data is connected |
| S18 | "Home screen" icon for a helper / client link opens that link | `api/manifest` | `server` |  |

## Decisions the owner has to make

The `changed` rows:

- **E21** Regional price factor by ZIP / state → New Regional Price Calculator with a sample price book; no factor derived from the state (see pricing spec)
- **S06** Interface language: Ukrainian, with automatic English → Four languages (en, uk, pl, es) from a dictionary in the code, separate per portal
- **S07** Look of the app (Apple / business style) → Light / Dark / System

The `absent` rows: for each one, either design a place for it in 2.0 or record that it is dropped. Until then the
current screen that holds it stays.

## How this file is kept

- A pull request that adds or changes a `/v2` screen updates the affected rows in the same pull request.
- A row becomes `same` only with proof: a test, or a recorded check on a real device (rule 3 of Full Feature Parity).
- New functions added to the current application get a row here in the same pull request.
- Not verified in this pass: behaviour was read from code and help texts, not exercised on a device. A function
  missing from both the help and the component headers may be missing here; reviewers should report such gaps.
