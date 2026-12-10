# QuoteMaister payments for many contractors — design (audit items 14–15)

Status: **design only, not implemented.** Today all client payments (`/api/pay`) and the QuoteMaister subscription
go through one Stripe account (K&V House Renovation). That is fine for the owner alone, but it must change before
other contractors accept card payments through the app.

## 1. Two separate money flows
| Flow | Who pays whom | Stripe object | Account |
|---|---|---|---|
| Subscription | contractor → QuoteMaister | Checkout `mode=subscription`, Billing | **Platform account (QuoteMaister LLC)** |
| Job payment | homeowner → contractor | Checkout `mode=payment` on a **connected account** | **Contractor's own Stripe Express account** |

Rules:
- Never mix: subscription webhooks carry `metadata.kind=subscription` + `qm_uid`; job payments carry `metadata.kind=job` + `uid` + `alloc`.
- Separate webhook endpoints and secrets: `/api/stripe-webhook/platform` (subscriptions) and `/api/stripe-webhook/connect` (Connect events, `account` field present).
- Separate tables: `user_settings.sub_*` (subscription state), `stripe_payments` (job payments, + `account_id`).

## 2. Stripe Connect (Express)
- Onboarding: `POST /api/connect/onboard` → `accounts.create({type:"express", capabilities:{card_payments, transfers}})`,
  store `user_settings.stripe_account_id` (server-only column, protected by the same trigger as `sub_*`), redirect to an
  `account_links.create({type:"account_onboarding"})` URL. Show status from `accounts.retrieve` (`charges_enabled`).
- Job checkout: create the Checkout Session **on the connected account** (`Stripe-Account: acct_…` header, *direct charges*)
  so the contractor is the merchant of record, refunds/disputes are theirs, and the money never touches the platform balance.
  Optional platform fee: `payment_intent_data.application_fee_amount`.
- `/api/pay` refuses to create a session if the owner has no `charges_enabled` connected account (falls back to Zelle text).
- Webhook (`connect` endpoint): verify signature with the Connect secret; idempotency via `stripe_events`; amount check
  (`amount_total` vs `alloc`) and atomic `record_stripe_payment(...)` as already implemented; additionally require
  `event.account == user_settings.stripe_account_id` of `metadata.uid` (prevents one contractor's event crediting another).

## 3. Migration path
1. Create the platform Stripe account for QuoteMaister (separate legal entity/bank account recommended — ask the accountant).
2. Move the subscription product/price there; set `STRIPE_PLATFORM_SECRET_KEY`, `STRIPE_SUB_PRICE_ID`, platform webhook secret.
3. Enable Connect on the platform; implement onboarding + connected checkout; keep the current K&V key only as the
   owner's own connected account (`acct_…` of K&V), so the owner's flow keeps working.
4. Remove the single-account `STRIPE_SECRET_KEY` path from `/api/pay` once every contractor is on Connect.

## 4. Tests to add with the implementation
- Event for account A with `metadata.uid` of account B → rejected.
- Replayed event → no second payment (already covered by `stripe_events`).
- Amount mismatch → no payment, owner alerted (implemented).
- Subscription event on the Connect endpoint (or vice versa) → ignored.
