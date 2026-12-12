# QuoteMaister 2.0 — Regional Pricing Engine (specification, draft for approval)

Status: **specification only**. The preview calculator (`lib/v2/pricing.ts`) implements the company-price formulas
below on a synthetic demo company price list (`DEMO_COMPANY_LIST`). It contains **no regional price book**: without a
verified market source (`MARKET_SOURCE` is `null`) the regional and hybrid modes return "unavailable" and no amount.
No real data source is connected and none may be connected before the
architecture and the licence of that source are approved by the owner (see `docs/QM2-PRICE-SOURCES-UK.md`).

## 1. Inputs

| Input | Source | Notes |
|---|---|---|
| Work item | price book | id, unit (sq ft / ln ft / hour / unit / fixed job) |
| **Labor norm** | price book | labor hours per unit of work (productivity norm), per item |
| **Regional labor rate** | regional dataset | $ per labor hour for the pricing region and trade |
| **Material cost** | price book × regional material index | $ per unit of work, before markup |
| **Material markup** | company settings | % on material cost only |
| **Equipment** | price book | $ per unit of work (rental, consumables, disposal) |
| **Overhead** | company settings (or the book's assumption in regional mode) | % of direct cost |
| **Target margin** | company settings (or the book's assumption) | % **of the price**, not a markup on cost |
| **Travel charge** | company settings | flat $ per quote, added after margin |
| **Minimum service charge** | company settings | floor for the whole quote |
| Quantity | user | > 0 |

## 2. Formula (all money in integer cents)

```
laborHours   = norm.laborHours × qty
labor        = round( laborHours × laborRate × (1 + laborAdj%) )
materials    = round( norm.materialCost × qty × materialIndex × (1 + markup%) )
equipment    = round( norm.equipmentCost × qty )
directCost   = labor + materials + equipment
overhead     = round( directCost × overhead% )
cost         = directCost + overhead
priced       = round( cost / (1 − margin%) )          # margin is a share of the price
profit       = priced − cost
travel       = round( travelCharge )
minimumAdj   = max( 0, minimumCharge − (priced + travel) )
total        = labor + materials + equipment + overhead + profit + travel + minimumAdj
```

- **Regional mode**: `laborRate`, `overhead%`, `margin%` come from the price book's region; `laborAdj = markup = travel
  = minimum = 0`. The result also carries a low–high range taken from the dataset's spread (never a fixed ± guess in
  production).
- **Company mode**: `laborRate` = the company hourly rate; markup, overhead, margin, travel and minimum come from
  company settings. The result is a quote, so it has no range.
- **Hybrid mode**: **not defined yet.** It must not be an arithmetic average of two prices. Candidate rules for the
  owner to choose from: (a) company price where the company price list has the item, regional price otherwise;
  (b) regional norms and material costs with company rates and margins (this is what company mode already does);
  (c) company price clamped into the regional low–high range with a warning. Until one is approved, hybrid shows the
  company price with the regional price next to it and applies no blending.

## 3. Components shown to the user

The breakdown is exactly the seven components of `total` (labor, materials, equipment, overhead, profit, travel,
minimum adjustment). Each is rounded once; the total is their sum, so the breakdown always adds up to the cent.
`directCost` and `laborHours` are informational.

## 4. Validation (before any arithmetic)

| Field | Rule |
|---|---|
| quantity | finite number, > 0, ≤ 1,000,000 |
| hourly rate, minimum charge, travel | finite, ≥ 0, ≤ $1,000,000 |
| markup, overhead | finite, 0…500 % |
| labor adjustment | finite, > −100 %, ≤ 500 % |
| target margin | finite, 0…80 % (100 % would divide by zero) |

An invalid input returns a list of `{ field, code }` errors and **no price**. The interface shows the message next to
the field (`aria-invalid`, `aria-describedby`) and never silently replaces a bad value with 0.

## 5. Rounding

- Engine money type: integer cents. Conversion from dollars: `round((x + ε) × 100)` (half up), once per component.
- No rounding of intermediate products; no re-rounding of the total; no floating-point sums of dollars.
- Display: `en-US`, USD, two decimals in breakdowns. Rounding a quote to whole dollars, if wanted, is a separate
  explicit step with its own "rounding" line — never hidden inside a component.

## 6. Regions

- The pricing region is resolved from the **ZIP code** through a licensed ZIP → region table
  (`resolveRegion({ zip })`). State and city are for display and as a labelled fallback only.
- A region record: `id`, `label`, `laborRate` (optionally per trade), `materialIndex`, `overhead%` and `margin%`
  assumptions, spread for low/high, `source`, `effective`.
- **Never** derive a factor from the name or code of a state. The preview has no region table at all: the address
  only fills the estimate header, and without a verified market source no regional amount is returned.
- Unresolved ZIP → the interface says so and offers company mode; it does not guess.

## 7. Price-book versioning

- A price book has `id`, `version`, `effective` date, `source`, `licence`, `sample` flag.
- Every computed line stores: book id + version, region id, the inputs used (norm, rates, settings) and the seven
  components. **A saved estimate is never recalculated** when a book or company settings change; recalculation is an
  explicit user action that creates a new revision.
- Books are immutable once published; a correction is a new version.
- Company settings are versioned the same way (snapshot on the estimate line).

## 8. Data sources and licences

No source is wired. Options and their licence constraints are in `docs/QM2-PRICE-SOURCES-UK.md`. A vendor's standard
commercial library must not be imported without permission; a user may import **their own** exported lists
(`lib/v2/csv.ts`: parser, column mapping, preview, duplicate detection, formula-injection-safe export).

## 9. Server-side requirements (when wired to real data)

- Price books and regional tables are read-only reference data; company settings and price lists belong to a tenant
  and are filtered by `tenantId` in SQL and RLS.
- The calculation runs on the server for anything that is saved or sent to a client; the browser result is a preview.
- Tests: the suite in `tests/unit/v2_round1.test.mjs` (components add up, margin semantics, minimum, validation,
  rounding, determinism) plus golden cases per approved book version.

## 10. Open decisions for the owner

1. The hybrid rule (section 2).
2. The first real data source and its licence.
3. Whether quotes are rounded to whole dollars.
4. Per-trade labor rates vs one rate per region.
