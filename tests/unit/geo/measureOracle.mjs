// Independent oracle for Geometry Engine v2 — Stage C1 (validated measurements; plan: issue #36).
// Imports nothing from lib/: no production formula, parser or helper. Numbers are checked with exact arithmetic:
//   - every float64 is a dyadic rational, so polygon areas (shoelace) are computed EXACTLY with BigInt rationals;
//   - lengths are irrational in general: an independent BigInt integer square root at 2^-200 resolution;
//   - unit factors are the exact definitions (1 in = 0.0254 m).
// Tolerances (issue #36 §6): a float result is accepted when |result − exact| ≤ max(ABS, REL·|exact|).

// ---- exact rationals ---------------------------------------------------------------------------------------------
const babs = x => (x < 0n ? -x : x);
// binary GCD with a fast path for a power-of-two denominator (every float64 is dyadic): the common factor is then just
// the smaller power of two, found from the lowest set bits — Euclid on 600-bit numbers was most of the test time
const tz = x => { let k = 0n; if (x === 0n) return -1n; while ((x & 0xffffffffn) === 0n) { x >>= 32n; k += 32n; } while ((x & 1n) === 0n) { x >>= 1n; k += 1n; } return k; };
const gcd = (a, b) => {
  a = babs(a); b = babs(b);
  if (a === 0n) return b; if (b === 0n) return a;
  if ((b & (b - 1n)) === 0n) { const ka = tz(a), kb = tz(b); return 1n << (ka < kb ? ka : kb); }
  while (b) [a, b] = [b, a % b]; return a;
};
export class Q {
  constructor(n, d = 1n) { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; this.n = n / g; this.d = d / g; }
  static int(k) { return new Q(BigInt(k)); }
  /** The exact value of a float64 (every finite double is m·2^e). */
  static of(x) {
    if (!Number.isFinite(x)) throw new Error(`not finite: ${x}`);
    if (x === 0) return new Q(0n);
    const buf = new DataView(new ArrayBuffer(8)); buf.setFloat64(0, x);
    const hi = buf.getUint32(0), lo = buf.getUint32(4), sign = hi >>> 31 ? -1n : 1n, ex = (hi >>> 20) & 0x7ff;
    let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo), e;
    if (ex === 0) e = -1074; else { m |= 1n << 52n; e = ex - 1075; }
    return e >= 0 ? new Q(sign * m * (1n << BigInt(e))) : new Q(sign * m, 1n << BigInt(-e));
  }
  /** A decimal written as text, exactly ("0.000016387064"). */
  static dec(s) { const [i, f = ""] = s.split("."); return new Q(BigInt(i + f), 10n ** BigInt(f.length)); }
  add(o) { return new Q(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o) { return new Q(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o) { return new Q(this.n * o.n, this.d * o.d); }
  div(o) { return new Q(this.n * o.d, this.d * o.n); }
  abs() { return new Q(babs(this.n), this.d); }
  cmp(o) { const l = this.n * o.d, r = o.n * this.d; return l < r ? -1 : l > r ? 1 : 0; }
  num() { return Number(this.n * 10n ** 30n / this.d) / 1e30; }        // for messages only
}
export const ABS = { length: Q.dec("0.000000001"), area: Q.dec("0.000001"), volume: Q.dec("0.001") };
export const REL = Q.dec("0.000000000001");
/** |got − exact| ≤ max(abs, REL·|exact|) */
export function close(got, exact, abs) {
  if (typeof got !== "number" || !Number.isFinite(got)) return false;
  const err = Q.of(got).sub(exact).abs(), lim = exact.abs().mul(REL);
  return err.cmp(lim.cmp(abs) > 0 ? lim : abs) <= 0;
}

// ---- high-precision square root -------------------------------------------------------------------------------------
const SCALE = 200n;                                            // 2^-200 resolution
function isqrt(n) { if (n < 2n) return n; let x = BigInt(Math.floor(Math.sqrt(Number(n)))); if (x === 0n) x = 1n; for (;;) { const y = (x + n / x) >> 1n; if (babs(y - x) <= 1n) { let r = y < x ? y : x; while (r * r > n) r--; while ((r + 1n) * (r + 1n) <= n) r++; return r; } x = y; } }
/** √q to within 2^-200 (rounded down), as an exact rational. */
export function sqrtQ(q) { if (q.n === 0n) return new Q(0n); return new Q(isqrt(q.n * (1n << (2n * SCALE)) / q.d), 1n << SCALE); }

// ---- the room (data only) ------------------------------------------------------------------------------------------
const corners = geo => geo.walls.map(w => w.a);
/** Exact floor area: ½·|Σ (x_i·y_{i+1} − x_{i+1}·y_i)| over the loop corners. */
export function floorArea(geo) {
  const p = corners(geo).map(c => ({ x: Q.of(c.x), y: Q.of(c.y) }));
  let s = new Q(0n);
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s = s.add(a.x.mul(b.y)).sub(b.x.mul(a.y)); }
  return s.abs().div(Q.int(2));
}
/** A second, independent area method: sum of trapezoids under each edge (x_{i+1} − x_i)·(y_i + y_{i+1})/2. */
export function floorAreaTrapezoids(geo) {
  const p = corners(geo).map(c => ({ x: Q.of(c.x), y: Q.of(c.y) }));
  let s = new Q(0n);
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s = s.add(b.x.sub(a.x).mul(a.y.add(b.y))); }
  return s.abs().div(Q.int(2));
}
export function wallLength(w) { const dx = Q.of(w.b.x).sub(Q.of(w.a.x)), dy = Q.of(w.b.y).sub(Q.of(w.a.y)); return sqrtQ(dx.mul(dx).add(dy.mul(dy))); }
export const perimeter = geo => geo.walls.reduce((s, w) => s.add(wallLength(w)), new Q(0n));

// ---- units (exact definitions) -------------------------------------------------------------------------------------
export const U = {
  sqftPerSqin: new Q(1n, 144n), cuftPerCuin: new Q(1n, 1728n), ftPerIn: new Q(1n, 12n),
  mPerIn: Q.dec("0.0254"), sqmPerSqin: Q.dec("0.00064516"), cumPerCuin: Q.dec("0.000016387064"),
};

// ---- display rounding: half away from zero; a value within 1e-9 step of a tie counts as the tie --------------------
const TIE = Q.dec("0.000000001");
/** The expected displayed value (an exact rational multiple of `step`) for the float `x`. */
export function displayed(x, step) {
  const q = Q.of(x).div(step), sign = q.n < 0n ? -1n : 1n, a = q.abs();
  const fl = a.n / a.d, frac = a.sub(new Q(fl)), half = new Q(1n, 2n);
  const k = frac.sub(half).abs().cmp(TIE) <= 0 ? fl + 1n : frac.cmp(half) > 0 ? fl + 1n : fl;
  return new Q(sign * k).mul(step);
}

// ---- which C1 quantities a record's coverage affects (its own reading of the record data) --------------------------
const OK = new Set(["migrated", "adjusted"]);
/** → { shape: reasons[], height: reasons[], ceiling: reasons[] } — the coverage reasons each dependency carries. */
export function coverageEffects(record, legacyRoom) {
  const out = { shape: [], height: [], ceiling: [] };
  if (legacyRoom && legacyRoom.ceiling !== undefined && legacyRoom.ceiling !== null) out.ceiling.push("old fields");
  for (const e of record?.sources ?? []) {
    const k = e.ref.kind, bad = !OK.has(e.disposition);
    if ((k === "shape" || k === "part") && bad) out.shape.push(`${k}:${e.ref.occurrence}`);
    if (k === "collection" && e.ref.sub === "parts") out.shape.push("collection:parts");
    if (k === "height" && bad) out.height.push("height");
    if (k === "ceiling" || (k === "collection" && e.ref.sub === "ceiling")) out.ceiling.push(k === "ceiling" ? `ceiling${e.ref.sub ? ":" + e.ref.sub : ""}` : "collection:ceiling");
  }
  return out;
}
/** Expected status of each C1 quantity from: canonical validity, the record's state flags, and the coverage effects. */
export function expectedStatus({ invalid, outOfRange, flags = {}, effects = { shape: [], height: [], ceiling: [] } }) {
  const base = invalid || outOfRange ? "unavailable" : flags.damaged ? "unavailable" : flags.edited || flags.stale || flags.outdated ? "provisional" : "exact";
  const worst = (...s) => (s.includes("unavailable") ? "unavailable" : s.includes("provisional") ? "provisional" : "exact");
  if (base === "unavailable") return { height: base, perimeter: base, walls: base, grossFloor: base, grossCeiling: base, grossVolume: base };
  const shape = effects.shape.length ? "provisional" : "exact", height = effects.height.length ? "provisional" : "exact", ceil = effects.ceiling.length ? "unavailable" : "exact";
  return {
    height: worst(base, height), perimeter: worst(base, shape), walls: worst(base, shape), grossFloor: worst(base, shape),
    grossCeiling: worst(base, shape, ceil), grossVolume: worst(base, shape, height, ceil),
  };
}

/** Height or any corner beyond ±12 000" (the supported range), judged on the data. */
export const outOfRange = geo => !(Math.abs(geo.height) <= 12000) || geo.walls.some(w => [w.a.x, w.a.y, w.b.x, w.b.y].some(v => !(Math.abs(v) <= 12000)));

// ======================================================================================================================
// Stage C2 — walls and openings (still no lib/ imports). Rectangles live in each wall's own plane: along [0, ℓ],
// up [0, H]. ℓ of a diagonal wall is irrational: it is taken to 2^-200 (sqrtQ), far below every tolerance.
const ZERO = new Q(0n), maxQ = (a, b) => (a.cmp(b) >= 0 ? a : b), minQ = (a, b) => (a.cmp(b) <= 0 ? a : b);
/** Exact area of the union of axis-aligned rectangles [x0,x1]×[y0,y1] (rationals): slab sweep, merged intervals. */
export function unionArea(rects) {
  const rs = rects.filter(r => r.x1.cmp(r.x0) > 0 && r.y1.cmp(r.y0) > 0);
  const xs = [...new Map(rs.flatMap(r => [r.x0, r.x1]).map(q => [`${q.n}/${q.d}`, q])).values()].sort((a, b) => a.cmp(b));
  let area = ZERO;
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i], b = xs[i + 1];
    const iv = rs.filter(r => r.x0.cmp(a) <= 0 && r.x1.cmp(b) >= 0).map(r => [r.y0, r.y1]).sort((p, q) => p[0].cmp(q[0]));
    let len = ZERO, cur = null;
    for (const [y0, y1] of iv) { if (!cur || y0.cmp(cur[1]) > 0) { if (cur) len = len.add(cur[1].sub(cur[0])); cur = [y0, y1]; } else cur[1] = maxQ(cur[1], y1); }
    if (cur) len = len.add(cur[1].sub(cur[0]));
    area = area.add(b.sub(a).mul(len));
  }
  return area;
}
const rectOf = o => ({ x0: Q.of(o.offset), x1: Q.of(o.offset).add(Q.of(o.width)), y0: Q.of(o.sill), y1: Q.of(o.sill).add(Q.of(o.height)) });
const clipTo = (r, L, H) => ({ x0: maxQ(r.x0, ZERO), x1: minQ(r.x1, L), y0: maxQ(r.y0, ZERO), y1: minQ(r.y1, H) });
const rArea = r => (r.x1.cmp(r.x0) > 0 && r.y1.cmp(r.y0) > 0 ? r.x1.sub(r.x0).mul(r.y1.sub(r.y0)) : ZERO);
export const KINDS = ["door", "window", "passage"];
/** Exact expected numbers of C2 for a valid canonical room. */
export function wallsAndOpenings(geo) {
  const H = Q.of(geo.height), walls = [], tot = { gross: ZERO, nominal: ZERO, inWall: ZERO, union: ZERO, byKind: Object.fromEntries(KINDS.map(k => [k, { nominal: ZERO, union: ZERO }])) };
  const openings = geo.openings.map(o => ({ id: o.id, kind: o.kind, wallId: o.wallId, area: Q.of(o.width).mul(Q.of(o.height)) }));
  for (const w of geo.walls) {
    const L = wallLength(w), mine = geo.openings.filter(o => o.wallId === w.id);
    const rects = mine.map(o => clipTo(rectOf(o), L, H));
    const nominal = mine.reduce((s, o) => s.add(Q.of(o.width).mul(Q.of(o.height))), ZERO), inWall = rects.reduce((s, r) => s.add(rArea(r)), ZERO), union = unionArea(rects);
    const byKind = Object.fromEntries(KINDS.map(k => { const ks = mine.filter(o => o.kind === k); return [k, { nominal: ks.reduce((s, o) => s.add(Q.of(o.width).mul(Q.of(o.height))), ZERO), union: unionArea(ks.map(o => clipTo(rectOf(o), L, H))) }]; }));
    const kindsUnion = KINDS.reduce((s, k) => s.add(byKind[k].union), ZERO), gross = L.mul(H);
    const ids = [...mine].sort((a, b) => a.offset - b.offset || (a.id < b.id ? -1 : 1)).map(o => o.id);
    walls.push({ id: w.id, gross, nominal, inWall, union, protrusion: nominal.sub(inWall), overlap: inWall.sub(union), byKind, crossKind: kindsUnion.sub(union), net: gross.sub(union), ids });
    tot.gross = tot.gross.add(gross); tot.nominal = tot.nominal.add(nominal); tot.inWall = tot.inWall.add(inWall); tot.union = tot.union.add(union);
    for (const k of KINDS) { tot.byKind[k].nominal = tot.byKind[k].nominal.add(byKind[k].nominal); tot.byKind[k].union = tot.byKind[k].union.add(byKind[k].union); }
  }
  tot.protrusion = tot.nominal.sub(tot.inWall); tot.overlap = tot.inWall.sub(tot.union);
  tot.crossKind = KINDS.reduce((s, k) => s.add(tot.byKind[k].union), ZERO).sub(tot.union);
  tot.net = tot.gross.sub(tot.union);
  return { walls, openings, totals: tot };
}

/** The record's opening coverage, read from its data: canonical opening ids that came partial / with a default sill,
 *  and whether any old opening (or copy) is not in the model. */
export function openingCoverage(record, legacyRoom) {
  const partial = new Set(), sillDefault = new Set();
  let missing = !!legacyRoom && (legacyRoom.openings === undefined || legacyRoom.openings === null);   // no list stored
  for (const e of record?.sources ?? []) {
    if (e.ref.kind === "collection" && e.ref.sub === "openings") { missing = true; continue; }   // the whole list unreadable
    if (e.ref.kind !== "opening") continue;
    const ids = (e.targets ?? []).filter(t => t.kind === "opening").map(t => t.id);
    if (e.disposition === "partial") ids.forEach(id => partial.add(id));
    if ((e.reasons ?? []).some(r => r.code === "sill-default")) ids.forEach(id => sillDefault.add(id));
    if (!["migrated", "adjusted", "partial"].includes(e.disposition)) missing = true;
  }
  return { partial, sillDefault, missing };
}
/** Expected C2 statuses from: the C1 base (validity, record state), loop, height, tray ceiling and opening coverage. */
export function expectedC2({ geo, invalid, outOfRange, flags = {}, effects = { shape: [], height: [], ceiling: [] }, cov = { partial: new Set(), sillDefault: new Set(), missing: false } }) {
  const worst = (...s) => (s.includes("unavailable") ? "unavailable" : s.includes("provisional") ? "provisional" : "exact");
  const base = invalid || outOfRange || flags.damaged ? "unavailable" : flags.edited || flags.stale || flags.outdated ? "provisional" : "exact";
  const shape = effects.shape.length ? "provisional" : "exact", hgt = effects.height.length ? "provisional" : "exact", tray = effects.ceiling.length ? "provisional" : "exact";
  const opening = Object.fromEntries((geo?.openings ?? []).map(o => [o.id, worst(base, cov.partial.has(o.id) ? "provisional" : "exact")]));
  const walls = Object.fromEntries((geo?.walls ?? []).map(w => {
    const mine = geo.openings.filter(o => o.wallId === w.id);
    const gross = worst(base, shape, hgt, tray);
    const ops = worst(base, cov.missing ? "provisional" : "exact", ...mine.map(o => opening[o.id]), mine.some(o => cov.sillDefault.has(o.id)) && hgt === "provisional" ? "provisional" : "exact");
    return [w.id, { gross, openings: ops, net: worst(gross, ops) }];
  }));
  const W = Object.values(walls);
  return { opening, walls, totals: { gross: worst(base, ...W.map(w => w.gross)), openings: worst(base, cov.missing ? "provisional" : "exact", ...W.map(w => w.openings)), net: worst(base, ...W.map(w => w.net), cov.missing ? "provisional" : "exact") } };
}
