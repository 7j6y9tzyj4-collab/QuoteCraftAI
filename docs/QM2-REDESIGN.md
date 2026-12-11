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
- Regional Price Calculator: **illustrative numbers and a placeholder state index**, not market data. Add to Estimate is a toast.
- Import Homewyse CSV: reads the chosen file in the browser and previews rows; nothing is uploaded, mapped or saved.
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
