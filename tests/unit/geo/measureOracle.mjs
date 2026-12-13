// Independent oracle for Geometry Engine v2 — Stage C1 (validated measurements; plan: issue #36).
// Imports nothing from lib/: no production formula, parser or helper. Numbers are checked with exact arithmetic:
//   - every float64 is a dyadic rational, so polygon areas (shoelace) are computed EXACTLY with BigInt rationals;
//   - lengths are irrational in general: an independent BigInt integer square root at 2^-200 resolution;
//   - unit factors are the exact definitions (1 in = 0.0254 m).
// Tolerances (issue #36 §6): a float result is accepted when |result − exact| ≤ max(ABS, REL·|exact|).

// ---- exact rationals ---------------------------------------------------------------------------------------------
const babs = x => (x < 0n ? -x : x);
const gcd = (a, b) => { a = babs(a); b = babs(b); while (b) [a, b] = [b, a % b]; return a; };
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
