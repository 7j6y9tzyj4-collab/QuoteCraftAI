// AI credits — the business-independent core. No imports, no storage, no network, no product names: an application
// (QuoteMaister today, a cleaning-company app later) brings its own catalog of features and plans and uses these
// rules unchanged. Credits are whole numbers; money never appears here. The server side (reserving and settling
// credits, the real provider cost, the platform budget) is a separate layer — see ROADMAP › S05.

/** One paid AI action of an application, and how many credits it takes. */
export type AiFeature = { id: string; credits: number; expensive?: boolean; dailyMax?: number };
/** A plan's monthly allowance. Prices and the platform's AI budget belong to the application's catalog. */
export type AiPlan = { id: string; monthlyCredits: number };
export type AiCatalog = { version: string; features: AiFeature[]; plans: AiPlan[]; warnAt: number[] };
/** One recorded use: which feature, how many credits, and who in the company used it (the account owner or a team member). */
export type AiUse = { feature: string; credits: number; by: "owner" | "team"; at: string };

export type AiLevel = "ok" | "warn" | "high" | "blocked";
export type AiMeter = {
  allowance: number; used: number; extra: number;        // monthly credits, credits used this month, bought credits left
  allowanceLeft: number; remaining: number;              // remaining = allowance left + bought credits
  percent: number;                                       // share of the monthly allowance used, 0–100 (whole number, rounded down)
  level: AiLevel;
};

const whole = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

/** The month's meter. The monthly allowance is used first, bought credits after it. Levels follow the catalog's
 *  warning points (e.g. 80 and 95 %); "blocked" only when nothing is left — then only NEW paid AI requests stop. */
export function meter(allowance: number, used: number, extra = 0, warnAt: number[] = [80, 95]): AiMeter {
  const a = whole(allowance), u = whole(used), x = whole(extra);
  const allowanceLeft = Math.max(0, a - u);
  const remaining = allowanceLeft + x;
  const percent = a === 0 ? (u > 0 ? 100 : 0) : Math.min(100, Math.floor((u * 100) / a));
  const [w1, w2] = [...warnAt].sort((p, q) => p - q);
  const level: AiLevel = remaining <= 0 ? "blocked" : percent >= (w2 ?? 101) ? "high" : percent >= (w1 ?? 101) ? "warn" : "ok";
  return { allowance: a, used: u, extra: x, allowanceLeft, remaining, percent, level };
}

/** May a new paid request of this feature start? Unknown features never start; a request needs all its credits. */
export function canStart(m: AiMeter, f: AiFeature | undefined, usedToday = 0): { ok: true } | { ok: false; why: "unknown" | "no-credits" | "daily-max" } {
  if (!f || whole(f.credits) < 1) return { ok: false, why: "unknown" };
  if (f.dailyMax !== undefined && whole(usedToday) >= whole(f.dailyMax)) return { ok: false, why: "daily-max" };
  return m.remaining >= whole(f.credits) ? { ok: true } : { ok: false, why: "no-credits" };
}

/** Takes credits for a finished request: allowance first, then bought credits. Never goes below zero. */
export function spend(m: AiMeter, credits: number, warnAt: number[] = [80, 95]): AiMeter {
  const c = whole(credits), fromAllowance = Math.min(c, m.allowanceLeft), fromExtra = Math.min(c - fromAllowance, m.extra);
  return meter(m.allowance, m.used + fromAllowance, m.extra - fromExtra, warnAt);
}

/** Credits per feature and per person type, largest first. Unknown features are kept under their id, not dropped. */
export function breakdown(uses: AiUse[]) {
  const byFeature = new Map<string, { credits: number; count: number }>();
  let owner = 0, team = 0;
  for (const u of uses) {
    const c = whole(u.credits); const r = byFeature.get(u.feature) || { credits: 0, count: 0 };
    r.credits += c; r.count += 1; byFeature.set(u.feature, r);
    if (u.by === "team") team += c; else owner += c;
  }
  const features = [...byFeature.entries()].map(([feature, r]) => ({ feature, ...r })).sort((p, q) => q.credits - p.credits || p.feature.localeCompare(q.feature));
  return { features, owner, team, total: owner + team };
}

/** First moment of next month (UTC) — when the monthly allowance starts again. */
export function nextReset(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** Checks an application's catalog: unique ids, whole positive credits, plans with whole allowances, sorted warnings. */
export function checkCatalog(c: AiCatalog): string[] {
  const errs: string[] = [];
  if (!c.version) errs.push("version");
  const ids = new Set<string>();
  for (const f of c.features) {
    if (!/^[a-z0-9-]+$/.test(f.id) || ids.has(f.id)) errs.push(`feature ${f.id}`);
    ids.add(f.id);
    if (!Number.isInteger(f.credits) || f.credits < 1) errs.push(`credits ${f.id}`);
    if (f.dailyMax !== undefined && (!Number.isInteger(f.dailyMax) || f.dailyMax < 1)) errs.push(`dailyMax ${f.id}`);
  }
  for (const p of c.plans) if (!Number.isInteger(p.monthlyCredits) || p.monthlyCredits < 0) errs.push(`plan ${p.id}`);
  if (c.warnAt.some((w, i) => !(w > 0 && w < 100) || (i > 0 && w <= c.warnAt[i - 1]))) errs.push("warnAt");
  return errs;
}
