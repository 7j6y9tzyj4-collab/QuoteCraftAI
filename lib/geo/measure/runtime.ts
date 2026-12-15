// QuoteMaister Geometry Engine v2 — production gate G2, part 1: runtime validation of every measurement (owner,
// 14 December 2026; plan: docs/QM2-GEO-G2-PLAN.md). G2-1 checks V1 (finite numbers), V2 (the status contract, known and
// atMost included), V3 (no invalid negatives — final values and the intermediate numbers the C3b.2 clamps hide) and V8
// (unavailable and provisional propagate through a declared dependency table), and guards the room boundary against
// exceptions. V4 / V5 (double count, unions) and V6 / V7 (spatial, volumes) are G2-2 and G2-3.
//
// The checks read the finished measurement only; they share no helper with the algorithm they check (no area, union or
// clipping code of the engine). A failed check never throws and never changes a correct quantity: the failing quantity
// and everything that depends on it, directly or transitively, become `unavailable` (`runtime-check`) with the
// invariant named; independent quantities stay. A failure in the room's base geometry (height, perimeter, floor, wall
// lengths) or an exception makes every quantity of the room unavailable (`runtime-error` for an exception).
// A value below zero by no more than the absolute tolerance of its unit is rounding: it is shown as 0, the raw value
// is kept in `checks.rounded`, and its status is never raised. No relative tolerance near zero (owner, Q1).
// Pure: no UI, storage, network or AI.
import type { MeasureReason, Quantity, Status, Unit } from "./quantity";

export type Invariant = "V1" | "V2" | "V3" | "V8" | "base" | "crash";
export type RuntimeFailure = { invariant: Invariant; path: string; detail: string };
export type RuntimeChecks = { passed: number; failed: RuntimeFailure[]; rounded: { path: string; raw: number; unit: Unit }[]; scope: "none" | "quantities" | "room" };

/** Absolute tolerances (docs/QM2-GEO-MEASURE.md §4, owner's Q1). */
export const ABS_TOL: Record<Unit, number> = { in: 1e-9, sqin: 1e-6, cuin: 1e-3 };
const RANK: Record<Status, number> = { exact: 0, provisional: 1, unavailable: 2 };

// ---- the quantity tree --------------------------------------------------------------------------------------------
const isQ = (x: unknown): x is Quantity => !!x && typeof x === "object" && "status" in x && "unit" in x && "reasons" in x && "value" in x;
/** Every quantity of a measurement with its path (array elements by id). A shared quantity keeps its first path. */
export function quantities(root: object): Map<Quantity, string> {
  const out = new Map<Quantity, string>();
  const walk = (x: unknown, path: string): void => {
    if (!x || typeof x !== "object") return;
    if (isQ(x)) { if (!out.has(x)) out.set(x, path); return; }
    if (Array.isArray(x)) { x.forEach((v, i) => walk(v, `${path}[${v && typeof v === "object" && "id" in v && typeof (v as { id: unknown }).id === "string" ? (v as { id: string }).id : i}]`)); return; }
    for (const [k, v] of Object.entries(x)) if (k !== "checks" && k !== "sources" && k !== "reasons") walk(v, path ? `${path}.${k}` : k);
  };
  walk(root, "");
  return out;
}
/** The path with ids and indices replaced by `*` — the form the dependency table and the coverage test use. */
export const pattern = (path: string): string => path.replace(/\[[^\]]*\]/g, "[*]");

// ---- the dependency table (V8) --------------------------------------------------------------------------------------
type Q = Quantity;
type M = {
  height: Q; perimeter: Q; grossFloor: Q; grossCeiling: Q; grossVolume: Q;
  walls: { id: string; length: Q; gross: Q; netOfOpenings: Q; openings: Record<string, Q>; byKind: Record<string, Record<string, Q>>; crossKind: Q; contacts: { nominal: Q; union: Q; overlap: Q } }[];
  totals: { wallsGross: Q; openings: Record<string, Q>; byKind: Record<string, Record<string, Q>>; crossKind: Q; wallsNetOfOpenings: Q };
  partitions: { id: string; glass: boolean; volume: Q; faces: { glass: boolean; gross: Q; union: Q; overlap: Q; net: Q }[]; surfaces: {
    ends: Record<"a" | "b", { gross: Q; hidden: Q; doorCut: Q; exposed: Q }>; top: { gross: Q; doorCut: Q; contact: Q; exposed: Q }; bottom: { gross: Q; doorCut: Q; contact: Q; exposed: Q };
    jambs: Q; head: Q; cuts: Q; glassEdges: Q; finish: { total: Q; known: Q; unknown: unknown[] }; glass: { total: Q; known: Q; unknown: unknown[] };
    numbers: { ends: Record<"a" | "b", { internal: boolean; gross: number; hidden: number; doorCut: number }>; top: { gross: number; removed: number } | null; bottom: { gross: number; removed: number } | null } | null } }[];
  partitionFaces: { finish: { gross: Q; union: Q; net: Q }; glass: { gross: Q; union: Q; net: Q } };
  partitionSurfaces: { finish: { total: Q; known: Q; unknown: unknown[] }; glass: { total: Q; known: Q; unknown: unknown[] } };
  exposed: { floor: { gross: Q; covered: Q; exposed: Q }; ceiling: { gross: Q; covered: Q; exposed: Q }; walls: { id: string; gross: Q; openings: Q; contacts: Q; covered: Q; exposed: Q }[]; wallsTotal: Q };
  volume: { gross: Q; occupied: { finish: { total: Q; known: Q; unknown: unknown[] }; glass: { total: Q; known: Q; unknown: unknown[] } }; netAir: { total: Q; atMost: Q | null } };
};
/** Edges dependent ← its inputs, read from how the engine builds each quantity (lib/geo/measure/index.ts). A dependent
 *  can never be better than any input: not exact when an input is provisional, never a number when one is missing. */
export function dependencies(m: M): [Q, Q[]][] {
  const e: [Q, Q[]][] = [];
  const add = (d: Q | null | undefined, ...s: (Q | null | undefined)[]) => { if (d) e.push([d, s.filter((x): x is Q => !!x)]); };
  add(m.grossCeiling, m.grossFloor);
  add(m.grossVolume, m.grossFloor, m.height);
  for (const w of m.walls) { add(w.gross, w.length, m.height); add(w.netOfOpenings, w.gross, w.openings.union); }
  add(m.totals.wallsGross, ...m.walls.map(w => w.gross));
  for (const k of Object.keys(m.totals.openings)) add(m.totals.openings[k], ...m.walls.map(w => w.openings[k]));
  for (const k of Object.keys(m.totals.byKind)) for (const x of Object.keys(m.totals.byKind[k]!)) add(m.totals.byKind[k]![x], ...m.walls.map(w => w.byKind[k]![x]));
  add(m.totals.crossKind, ...m.walls.map(w => w.crossKind));
  add(m.totals.wallsNetOfOpenings, ...m.walls.map(w => w.gross), m.totals.openings.union);
  for (const p of m.partitions) {
    for (const f of p.faces) add(f.net, f.gross, f.union);
    const s = p.surfaces;
    for (const k of ["a", "b"] as const) add(s.ends[k].exposed, s.ends[k].gross);
    add(s.top.exposed, s.top.gross); add(s.bottom.exposed, s.bottom.gross);
    if (p.glass) add(s.glass.total, ...p.faces.map(f => f.net), s.glassEdges);
    else add(s.finish.total, ...p.faces.map(f => f.net), s.ends.a.exposed, s.ends.b.exposed, s.top.exposed, s.bottom.exposed, s.jambs, s.head);
  }
  for (const [k, glass] of [["finish", false], ["glass", true]] as const) {
    const fs = m.partitions.flatMap(p => p.faces.filter(f => f.glass === glass));
    add(m.partitionFaces[k].gross, ...fs.map(f => f.gross)); add(m.partitionFaces[k].union, ...fs.map(f => f.union)); add(m.partitionFaces[k].net, ...fs.map(f => f.net));
    add(m.partitionSurfaces[k].total, ...m.partitions.map(p => p.surfaces[k].total));
    add(m.volume.occupied[k].total, ...m.partitions.filter(p => p.glass === glass).map(p => p.volume));
  }
  for (const c of [m.exposed.floor, m.exposed.ceiling]) add(c.exposed, c.gross);
  for (const w of m.exposed.walls) { add(w.covered, w.openings); add(w.exposed, w.gross, w.openings, w.covered); }
  add(m.exposed.wallsTotal, ...m.exposed.walls.map(w => w.exposed));
  add(m.volume.netAir.total, m.volume.gross, m.volume.occupied.finish.total, m.volume.occupied.glass.total);
  add(m.volume.netAir.atMost, m.volume.gross);
  return e;
}
/** Quantities that depend only on the stored geometry (inputs), not on another quantity — the rest of the coverage. */
export const LEAVES = [
  "height", "perimeter", "grossFloor", "walls[*].length", "walls[*].openings.*", "walls[*].byKind.*.*", "walls[*].crossKind", "walls[*].contacts.*",
  "openings[*].area", "partitions[*].bottom", "partitions[*].top", "partitions[*].footprint.area", "partitions[*].contacts[*].area",
  "partitions[*].effective.area", "partitions[*].effective.volume", "partitions[*].hidden.strips[*].area", "partitions[*].faces[*].gross", "partitions[*].faces[*].union",
  "partitions[*].faces[*].overlap", "partitions[*].niche.opening", "partitions[*].niche.inner", "partitions[*].surfaces.ends.*.gross", "partitions[*].surfaces.ends.*.hidden",
  "partitions[*].surfaces.ends.*.doorCut", "partitions[*].surfaces.top.gross", "partitions[*].surfaces.top.doorCut", "partitions[*].surfaces.top.contact",
  "partitions[*].surfaces.bottom.gross", "partitions[*].surfaces.bottom.doorCut", "partitions[*].surfaces.bottom.contact", "partitions[*].surfaces.jambs", "partitions[*].surfaces.head",
  "partitions[*].surfaces.cuts", "partitions[*].surfaces.glassEdges", "partitions[*].surfaces.finish.known", "partitions[*].surfaces.glass.known", "partitions[*].surfaces.finish.total",
  "partitions[*].surfaces.glass.total", "partitions[*].volume", "cornerFills[*].area", "partitionSurfaces.*.known", "exposed.*.covered", "exposed.*.coveredFinish",
  "exposed.*.coveredGlass", "exposed.walls[*].contacts", "volume.occupied.*.known", "volume.occupied.*.total",
  "exposed.*.gross", "volume.gross",                  // the same quantities as grossFloor / grossCeiling / grossVolume (separate objects only when the room is not measured)
];
const matches = (pat: string, glob: string) => new RegExp(`^${glob.replace(/[.[\]]/g, m => `\\${m}`).replace(/\*/g, "[^.]*")}$`).test(pat);
/** Patterns of the quantities the table does not cover (neither a dependent nor a declared leaf): must be none. */
export function uncovered(m: object): string[] {
  const deps = new Set(dependencies(m as M).map(([d]) => d)), out = new Set<string>();
  for (const [q, path] of quantities(m)) { const p = pattern(path); if (!deps.has(q) && !LEAVES.some(l => matches(p, l))) out.add(p); }
  return [...out].sort();
}

// ---- the checks ------------------------------------------------------------------------------------------------------
const BASE = (m: M): Q[] => [m.height, m.perimeter, m.grossFloor, ...m.walls.map(w => w.length)];
const fmt = (x: number) => (Number.isFinite(x) ? String(+x.toPrecision(12)) : String(x));

/** V1, V2, V3, V8 on a finished measurement; returns it with the failures made unavailable and a `checks` summary.
 *  Mutates the measurement it is given (it was just built for this call). */
export function validate<T extends object>(measurement: T): T & { checks: RuntimeChecks } {
  const m = measurement as unknown as M & { status: Status; reasons: MeasureReason[]; checks?: RuntimeChecks };
  const qs = quantities(m), failed: RuntimeFailure[] = [], rounded: RuntimeChecks["rounded"] = [];
  const bad = new Map<Q, RuntimeFailure>();
  let passed = 0;
  const fail = (q: Q, invariant: Invariant, detail: string) => { const f = { invariant, path: qs.get(q) ?? "?", detail }; failed.push(f); if (!bad.has(q)) bad.set(q, f); };
  // V1 finite, V2 status contract, V3 negatives — every quantity
  for (const [q, path] of qs) {
    const v = q.value, codes = q.reasons.map(r => r.code);
    if (v !== null && (typeof v !== "number" || !Number.isFinite(v))) { fail(q, "V1", `not a finite number: ${fmt(v as number)}`); continue; }
    if (q.status === "unavailable" && v !== null) { fail(q, "V2", `unavailable with a value (${fmt(v)})`); continue; }
    if (q.status !== "unavailable" && v === null) { fail(q, "V2", `${q.status} without a value`); continue; }
    if (q.status === "exact" && q.reasons.length) { fail(q, "V2", `exact with reasons (${codes.join(", ")})`); continue; }
    if (q.status !== "exact" && !q.reasons.length) { fail(q, "V2", `${q.status} without a reason`); continue; }
    if (v !== null && v < 0) {
      if (v >= -ABS_TOL[q.unit]) { rounded.push({ path, raw: v, unit: q.unit }); q.value = 0; }
      else { fail(q, "V3", `negative: ${fmt(v)} ${q.unit}`); continue; }
    }
    passed++;
  }
  // V2: known subtotals and upper bounds are never quantities; totals never carry their codes
  const totals: { total: Q; known: Q; unknown: unknown[] }[] = [
    m.partitionSurfaces.finish, m.partitionSurfaces.glass, m.volume.occupied.finish, m.volume.occupied.glass,
    ...m.partitions.flatMap(p => [p.surfaces.finish, p.surfaces.glass]),
  ];
  for (const t of totals) {
    if (t.total.status !== "unavailable" && t.total.reasons.some(r => r.code === "known-incomplete" || r.code === "upper-bound")) fail(t.total, "V2", "a total carrying a known-subtotal / upper-bound reason");
    else passed++;
    if (t.unknown.length && t.total.status !== "unavailable") fail(t.total, "V2", `a total with unknown parts (${t.unknown.length}) is not unavailable`);
    else passed++;
    if (t.unknown.length && t.known.status === "exact") fail(t.known, "V2", "a known subtotal with unknown parts is exact (provisional at best)");
    else passed++;
  }
  const am = m.volume.netAir.atMost;
  if (am) {
    if (am.status === "exact" || (am.status === "provisional" && !am.reasons.some(r => r.code === "upper-bound"))) fail(am, "V2", "an upper bound that does not say it is one");
    else passed++;
    if (m.volume.netAir.total.status !== "unavailable") fail(m.volume.netAir.total, "V2", "net air available beside an upper bound");
    else passed++;
  }
  // V3 on the intermediate numbers the C3b.2 clamps (Math.max(0, …)) would hide: faces, ends, top, bottom
  for (const p of m.partitions) {
    for (const f of p.faces) if (f.gross.value !== null && f.union.value !== null) { const raw = f.gross.value - f.union.value; if (raw < -ABS_TOL.sqin) fail(f.net, "V3", `face gross − union = ${fmt(raw)} sq in hidden by the clamp`); else passed++; }
    const n = p.surfaces.numbers;
    if (!n) continue;
    for (const k of ["a", "b"] as const) { const x = n.ends[k]; if (x.internal) continue; const raw = x.gross - x.hidden - x.doorCut; if (!Number.isFinite(raw)) fail(p.surfaces.ends[k].exposed, "V1", `end ${k}: intermediate not finite`); else if (raw < -ABS_TOL.sqin) fail(p.surfaces.ends[k].exposed, "V3", `end ${k}: gross − removed = ${fmt(raw)} sq in hidden by the clamp`); else passed++; }
    for (const [side, x] of [["top", n.top], ["bottom", n.bottom]] as const) { if (!x) continue; const raw = x.gross - x.removed; if (!Number.isFinite(raw)) fail(p.surfaces[side].exposed, "V1", `${side}: intermediate not finite`); else if (raw < -ABS_TOL.sqin) fail(p.surfaces[side].exposed, "V3", `${side}: gross − removed = ${fmt(raw)} sq in hidden by the clamp`); else passed++; }
  }
  // V8: a dependent is never better than any of its inputs (unavailable and provisional propagate)
  const edges = dependencies(m);
  for (const [d, ins] of edges) {
    const worstIn = ins.reduce((w, s) => Math.max(w, RANK[s.status]), 0);
    if (RANK[d.status] < worstIn) fail(d, "V8", `${d.status} although ${ins.filter(s => RANK[s.status] === worstIn).map(s => qs.get(s) ?? "?").slice(0, 3).join(", ")} ${worstIn === 2 ? "is unavailable" : "is provisional"}`);
    else passed++;
  }
  // consequences: base geometry → the whole room; otherwise the failed quantities and their dependents (transitively)
  let scope: RuntimeChecks["scope"] = failed.length ? "quantities" : "none";
  const base = new Set(BASE(m));
  if ([...bad.keys()].some(q => base.has(q))) { scope = "room"; for (const q of qs.keys()) bad.has(q) || bad.set(q, { invariant: "base", path: qs.get(q)!, detail: "the room's base geometry failed a runtime check" }); }
  else if (bad.size) {
    const users = new Map<Q, Q[]>();
    for (const [d, ins] of edges) for (const s of ins) { const u = users.get(s) ?? []; u.push(d); users.set(s, u); }
    const queue = [...bad.keys()];
    while (queue.length) { const s = queue.pop()!; for (const d of users.get(s) ?? []) if (!bad.has(d)) { bad.set(d, { invariant: bad.get(s)!.invariant, path: qs.get(d) ?? "?", detail: `depends on ${qs.get(s) ?? "?"}, which failed a runtime check` }); queue.push(d); } }
  }
  for (const [q, f] of bad) {
    q.value = null; q.status = "unavailable";
    if (!q.reasons.some(r => r.code === "runtime-check")) q.reasons = [...q.reasons, { code: "runtime-check", text: `runtime check ${f.invariant}: ${f.detail} (${f.path})` }];
  }
  if (bad.size) { m.status = "unavailable"; if (!m.reasons.some(r => r.code === "runtime-check")) m.reasons = [...m.reasons, { code: "runtime-check", text: `${failed.length} runtime check(s) failed` }]; }
  m.checks = { passed, failed, rounded, scope };
  return m as unknown as T & { checks: RuntimeChecks };
}

/** Every quantity of a measurement made unavailable after an exception (the room boundary): nothing escapes, other
 *  rooms are measured separately and are not affected. */
export function crashed<T extends object>(measurement: T, error: unknown): T & { checks: RuntimeChecks } {
  const m = measurement as unknown as { status: Status; reasons: MeasureReason[]; checks?: RuntimeChecks };
  const text = `the measurement stopped with an error and was not used: ${error instanceof Error ? error.message : String(error)}`;
  for (const q of quantities(m).keys()) { q.value = null; q.status = "unavailable"; q.reasons = [{ code: "runtime-error", text }]; }
  m.status = "unavailable"; m.reasons = [{ code: "runtime-error", text }];
  m.checks = { passed: 0, failed: [{ invariant: "crash", path: "", detail: text }], rounded: [], scope: "room" };
  return m as unknown as T & { checks: RuntimeChecks };
}
