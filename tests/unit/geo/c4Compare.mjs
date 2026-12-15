// Stage C4 — the parallel comparison of the formulas in use with the Geometry Engine (owner, 14 December 2026; plan
// and decisions Q1–Q4: issue #36). Test code only: it reads both engines, changes neither.
//
// One synthetic old room goes two ways:
//   old  lib/geometry/measure.ts measureRoom (F1, the formulas every current screen, roomAreas and the AI room plan
//        use), called unchanged with the exact parser;
//   new  the same room through the Stage B migration (decisions answered with each question's first option — a
//        synthetic choice, documented in the report) and the Geometry Engine's measureRoom.
// Neither side is assumed right:
//   1. the new numbers are checked against the independent oracles on the migrated canonical room (C1–C3c oracles,
//      exact rationals). A mismatch is `new-suspect`: it blocks C4 and is reported, never classified away;
//   2. every difference old − new is split into named components, each with one class (legacy-error, semantics,
//      numeric, missing-parameter, unsupported-geometry). The old formula is restated term by term (and the restatement
//      is asserted equal to F1), so each component is a computed amount, not a guess. A residual left after the
//      components is `unexplained`: a failure.
// Units: sq in / in / cu in inside (old sq ft × 144, cu ft × 1728). Tolerances: docs/QM2-GEO-MEASURE.md §4.
import { measureRoom as measureNew } from "../../../lib/geo/measure/index.ts";
import { measureRoom as measureOld } from "../../../lib/geometry/measure.ts";
import { parseLength } from "../../../lib/geometry/units.ts";
import { roomAreas } from "../../../lib/survey.ts";
import { migrateRoom } from "../../../lib/geo/migrate/migrate.ts";
import { validate } from "../../../lib/geo/check.ts";
import { Q, floorArea, perimeter as perimeterQ, wallsAndOpenings, outOfRange } from "./measureOracle.mjs";
import { partitionOracle, junctionOracle } from "./partitionOracle.mjs";
import { resolveOracle, certOf } from "./junctionOracle.mjs";
import { roomOracle } from "./roomOracle.mjs";
import { surfaceOracle } from "./surfaceOracle.mjs";

export const CLASSES = ["legacy-error", "semantics", "numeric", "missing-parameter", "unsupported-geometry", "new-suspect"];
export const TOL = { in: 1e-9, sqin: 1e-6, cuin: 1e-3 };
export const REL = 1e-12;
export const close = (a, b, unit) => Math.abs(a - b) <= Math.max(TOL[unit], REL * Math.abs(b));
const UNIT_OF = { length: "in", area: "sqin", volume: "cuin" };
export const NOW = "2026-12-14T19:00:00Z";

// ---- reason codes of an unavailable / provisional new quantity → class ------------------------------------------
// unsupported-geometry: the engine declines by an approved rule (junctions, corners, inconsistent partition data);
// missing-parameter: the data lacks something (height, tray, niche depth, a decision, an element not in the model).
const UNSUPPORTED = new Set(["invalid-geometry", "out-of-range", "partition-end-corner", "partition-mitre", "partition-outside", "partition-float", "partition-height", "partition-door",
  "partition-junction", "partition-wall-face", "face-contact-unmodelled", "face-opening-outside", "contact-horizontal-unresolved", "junction-partner-unresolved"]);
const MISSING = new Set(["no-room", "no-record", "record-damaged", "record-edited", "record-stale", "record-outdated", "record-conflict", "shape-incomplete", "height-default", "tray-ceiling",
  "tray-wall-height", "opening-missing", "opening-partial", "sill-from-default-height", "partition-partial", "partition-feature", "glass-thickness-default", "partition-missing",
  "niche-depth-unknown", "known-incomplete", "upper-bound"]);
export function classOfCodes(codes) {
  // G2: a failed runtime check or an exception is not unsupported geometry — it may be an engine defect: a failure
  if (codes.some(c => c === "runtime-check" || c === "runtime-error")) return { cls: null, bad: codes.filter(c => c.startsWith("runtime-")) };
  const bad = codes.filter(c => !UNSUPPORTED.has(c) && !MISSING.has(c) && !c.startsWith("junction-"));
  if (bad.length) return { cls: null, bad };                          // planned-* or a code without a class: a failure
  return { cls: codes.some(c => UNSUPPORTED.has(c) || c.startsWith("junction-")) ? "unsupported-geometry" : "missing-parameter", bad: [] };
}
const codesOf = q => [...new Set(q.reasons.map(r => r.code))];
// codes saying the new value rests on an assumption or on what the migration could not carry over
const ASSUMED = new Set(["shape-incomplete", "height-default", "tray-wall-height", "opening-missing", "opening-partial", "sill-from-default-height", "partition-partial", "partition-feature", "partition-missing", "glass-thickness-default"]);
const assumed = q => q.status !== "exact" && codesOf(q).some(c => ASSUMED.has(c));

// ---- the migration path (Q1) ----------------------------------------------------------------------------------------
/** Old survey → Stage B. Returns the first and last status, the questions answered, and the migrated survey. */
export function migrate(survey, id, choose = q => q.options[0]) {
  const d = {}; let first = null, asked = 0;
  for (let i = 0; i < 40; i++) {
    const r = migrateRoom(survey, id, { decisions: d });
    first ??= r.status;
    if (r.status === "needs-decision") { for (const q of r.questions) if (!(q.id in d)) { d[q.id] = choose(q); asked++; } continue; }
    if (r.status !== "ready") return { first, last: r.status, asked, survey: null };
    const done = migrateRoom(survey, id, { decisions: d, confirm: { token: r.token, payload: { record: r.record, preview: r.preview } }, now: NOW });
    return { first, last: done.status === "ok" ? "ready" : done.status, asked, survey: done.survey ?? null };
  }
  return { first, last: "loop", asked, survey: null };
}

// ---- 1. the new numbers against the independent oracles ------------------------------------------------------------
function oracles(geo) {
  const O = geo.partitions.map(p => partitionOracle(geo, p)), pairs = []; let amb = false;
  for (let i = 0; i < O.length; i++) for (let j = i + 1; j < O.length; j++) {
    if (O[i].problems.length || O[j].problems.length) continue;
    const k = junctionOracle(O[i], O[j]);
    if (k.ambiguous) { amb = true; continue; }
    if (k.kind !== "separated") pairs.push({ i, j, kind: k.kind });
  }
  const X = resolveOracle(geo, O, pairs, certOf(geo, {}));
  return { O, X, amb, RO: roomOracle(geo, O, X), S: surfaceOracle(geo, O, X) };
}
const av = q => q && q.status !== "unavailable" && typeof q.value === "number";
/** Every available new quantity C4 compares, against its oracle. Returns [{ q, got, want }] mismatches and the oracle
 *  values (for the records). */
export function oracleCheck(m, geo) {
  const bad = [], want = {};
  if (validate(geo).length || outOfRange(geo)) return { bad, want, skipped: "invalid or out of range" };
  const H = Q.of(geo.height), A = floorArea(geo), Pm = perimeterQ(geo), C2 = wallsAndOpenings(geo);
  const put = (q, x, unit, label) => { want[label] = x; if (av(q) && !close(q.value, x, unit)) bad.push({ q: label, got: q.value, want: x }); };
  put(m.grossFloor, A.num(), "sqin", "grossFloor"); put(m.grossCeiling, A.num(), "sqin", "grossCeiling");
  put(m.perimeter, Pm.num(), "in", "perimeter"); put(m.grossVolume, A.mul(H).num(), "cuin", "grossVolume");
  put(m.totals.wallsGross, C2.totals.gross.num(), "sqin", "wallsGross"); put(m.totals.openings.union, C2.totals.union.num(), "sqin", "openingsUnion");
  put(m.totals.openings.nominal, C2.totals.nominal.num(), "sqin", "openingsNominal"); put(m.totals.wallsNetOfOpenings, C2.totals.net.num(), "sqin", "wallsNetOfOpenings");
  for (const w of m.walls) { const o = C2.walls.find(x => x.id === w.id); if (!o) { bad.push({ q: `wall ${w.id}`, got: "present", want: "absent" }); continue; } put(w.gross, o.gross.num(), "sqin", `wall ${w.id} gross`); put(w.netOfOpenings, o.net.num(), "sqin", `wall ${w.id} netOfOpenings`); }
  const { O, X, amb, RO, S } = oracles(geo);
  if (amb) return { bad, want, skipped: "ambiguous junction (C3a rule: values not compared)" };
  put(m.exposed.floor.exposed, RO.floor.exposed, "sqin", "exposedFloor"); put(m.exposed.ceiling.exposed, RO.ceiling.exposed, "sqin", "exposedCeiling");
  let wt = 0; for (const w of m.exposed.walls) { const o = RO.walls.find(x => x.id === w.id); wt += o.exposed; put(w.exposed, o.exposed, "sqin", `exposed wall ${w.id}`); }
  put(m.exposed.wallsTotal, wt, "sqin", "exposedWalls");
  put(m.volume.netAir.total, RO.air, "cuin", "netAir");
  let fin = 0;
  m.partitions.forEach((p, i) => {
    const s = S[i]; if (!s) return;
    const f = p.glass ? 0 : Object.values(s.cats).reduce((t, c) => t + c.exposed, 0); fin += f;
    put(p.surfaces.finish.total, f, "sqin", `partition ${p.id} finish`);
  });
  if (S.every(Boolean)) put(m.partitionSurfaces.finish.total, fin, "sqin", "partitionFinish");
  void O; void X;
  return { bad, want };
}

// ---- 2. the old formula restated term by term (asserted equal to F1) -----------------------------------------------
const okN = x => x !== null && x > 0;
/** Terms of F1's inner-wall sum, per old partition (legacy list order). Mirrors lib/geometry/measure.ts lines 52–66. */
export function oldTerms(r, parse = parseLength) {
  const L = parse(r.length), W = parse(r.width), H = parse(r.height), o = r.outline?.pts;
  const out = [];
  if (!okN(H)) return { terms: out, inner: 0 };
  const xs = o && o.length >= 4 ? o.map(p => p[0]) : [0, L || 0], ys = o && o.length >= 4 ? o.map(p => p[1]) : [0, W || 0];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let inner = 0;
  (r.walls || []).forEach((w, k) => {
    if (w.glass || w.float) { out.push({ k, skipped: w.glass ? "glass" : "float" }); return; }
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (len < 1) { out.push({ k, skipped: "short" }); return; }
    const th = w.th || 4.5, hh = Math.min(H, w.h && w.h > 0 ? w.h : H);
    const faces = 2 * len * hh, low = hh < H ? len * th : 0;
    const ends = [[w.x1, w.y1], [w.x2, w.y2]].map(([px, py]) => {
      const touch = Math.abs(px - x0) <= th || Math.abs(px - x1) <= th || Math.abs(py - y0) <= th || Math.abs(py - y1) <= th;
      return { touch, value: touch ? -th * hh : th * hh };
    });
    const door = w.door && w.door.w > 0 && w.door.h > 0 ? 2 * w.door.w * Math.min(w.door.h, hh) : 0;
    const a = faces + low + ends[0].value + ends[1].value - door;
    inner += Math.max(0, a) / 144;
    out.push({ k, len, th, hh, faces, low, ends, door, a, clamp: Math.max(0, a) - a });
  });
  return { terms: out, inner };
}

/** The status contract of a quantity (docs/QM2-GEO-MEASURE.md): unavailable never carries a value (never 0); exact has
 *  no reasons; provisional / unavailable always say why; a known subtotal or an upper bound is never a quantity. */
export function statusViolation(q) {
  if (q.status === "unavailable" && q.value !== null) return "unavailable with a value";
  if (q.status !== "unavailable" && typeof q.value !== "number") return `${q.status} without a value`;
  if (q.status === "exact" && q.reasons.length) return "exact with reasons";
  if (q.status !== "exact" && !q.reasons.length) return `${q.status} without a reason`;
  if (q.status !== "unavailable" && q.reasons.some(x => x.code === "known-incomplete" || x.code === "upper-bound")) return "a known subtotal or an upper bound used as a quantity";
  return null;
}

// ---- 3. records ----------------------------------------------------------------------------------------------------
// A record: { q, unit, old, new, status, oracle, delta, parts: [{ cause, cls, amount }], residual, cls }
//   cls "agree" (no difference), one of CLASSES, "mixed" (several components) or "unexplained".
const sq = x => (x === null || x === undefined ? null : x * 144);
function rec(q, unit, old, nq, oracle, parts = []) {
  const nv = nq ? nq.value : null, status = nq ? nq.status : "absent";
  const r = { q, unit, old, new: nv, status, oracle: oracle ?? null, codes: nq ? codesOf(nq) : [], delta: null, parts: [], residual: 0, cls: "agree" };
  // statuses are compared, not only numbers (req. 5, 10, 11)
  const sv = nq ? statusViolation(nq) : null;
  if (sv) { r.parts = [{ cause: `status rule broken: ${sv}`, cls: "unexplained", amount: null }]; r.cls = "unexplained"; return r; }
  if (nq && nq.status === "unavailable") {
    const { cls, bad } = classOfCodes(r.codes);
    r.parts = [{ cause: `new value unavailable: ${r.codes.join(", ")}`, cls: cls ?? "unexplained", amount: null }];
    r.cls = cls ?? "unexplained"; if (bad.length) r.bad = bad;
    return r;
  }
  if (old === null || old === undefined || !Number.isFinite(old)) {
    const p = parts.filter(x => x.amount === null);
    if (p.length) { r.parts = p; r.cls = p.length === 1 ? p[0].cls : "mixed"; return r; }
    r.cls = "unexplained"; r.parts = [{ cause: "old gives no value; no cause found", cls: "unexplained", amount: null }]; return r;
  }
  r.delta = old - nv;
  if (parts.some(p => p.amount !== null && !Number.isFinite(p.amount))) { r.parts = [{ cause: "a component is not a finite number", cls: "unexplained", amount: null }]; r.cls = "unexplained"; return r; }
  const real = parts.filter(p => p.amount !== null && Math.abs(p.amount) > TOL[unit]);
  const sum = real.reduce((t, p) => t + p.amount, 0);
  r.residual = r.delta - sum;
  if (!close(old, nv, unit) || real.length) r.parts = real;
  if (!Number.isFinite(r.residual) || Math.abs(r.residual) > Math.max(TOL[unit], 1e-9 * Math.max(Math.abs(old), Math.abs(nv)))) {
    // what the engine itself flags as resting on an assumption explains the rest; nothing else may
    if (nq && assumed(nq) && Number.isFinite(r.residual)) r.parts.push({ cause: `new value rests on an assumption or a decision: ${r.codes.filter(c => ASSUMED.has(c)).join(", ")}`, cls: "missing-parameter", amount: r.residual });
    else r.parts.push({ cause: "no cause found", cls: "unexplained", amount: r.residual });
    r.residual = 0;
  }
  const cl = [...new Set(r.parts.map(p => p.cls))];
  r.cls = !r.parts.length ? "agree" : cl.length === 1 ? cl[0] : cl.includes("unexplained") ? "unexplained" : "mixed";
  return r;
}

/** Compare one old room with its migrated canonical room. `legacy` is the old Room as stored; `migrated` the survey
 *  Stage B returned (null when the migration did not finish). */
export function compareRoom(legacy, migrated, id = legacy.id, opts = {}) {
  const out = { records: [], suspects: [], unexplained: [], notes: [] };
  if (!migrated) return out;
  const roomRec = migrated.rooms.find(x => x.id === id), geo = roomRec.geo.geo;
  const m = measureNew({ survey: migrated, roomId: id });
  if (opts.mutate) opts.mutate(m, { legacy, geo });            // mutants only
  let o; try { o = measureOld(legacy); } catch (e) { o = null; out.notes.push(`old formula throws: ${e.message}`); }
  // 1. the new numbers against the oracles
  const chk = oracleCheck(m, geo);
  for (const b of chk.bad) out.suspects.push({ room: id, ...b });
  if (chk.skipped) out.notes.push(chk.skipped);
  if (!o) return out;
  const W = chk.want;
  const H = parseLength(legacy.height);
  const idMap = roomRec.geo.idMap ?? {};
  const oldT = oldTerms(legacy);
  if (Math.abs(oldT.inner - o.innerWallsSqft) > 1e-9 * Math.max(1, o.innerWallsSqft) && !(Number.isNaN(oldT.inner) && Number.isNaN(o.innerWallsSqft)))
    out.unexplained.push({ room: id, q: "restatement", got: oldT.inner, want: o.innerWallsSqft });
  const push = r => { r.room = id; out.records.push(r); if (r.cls === "unexplained" || r.bad) out.unexplained.push(r); };
  // ---- shape-driven components (floor, perimeter)
  const shapeParts = (oldV, nq, what) => {
    const parts = [];
    if (oldV === null && nq && av(nq)) parts.push({ cause: `old gives no ${what}: length or width unreadable`, cls: assumed(nq) ? "missing-parameter" : "legacy-error", amount: null });
    return parts;
  };
  const floorR = rec("floor (gross)", "sqin", sq(o.floorSqft), m.grossFloor, W.grossFloor, shapeParts(o.floorSqft, m.grossFloor, "floor"));
  push(floorR);
  const ceilParts = shapeParts(o.ceilingSqft, m.grossCeiling, "ceiling");
  push(rec("ceiling (gross)", "sqin", sq(o.ceilingSqft), m.grossCeiling, W.grossCeiling, ceilParts));
  const perimR = rec("perimeter", "in", o.perimeterIn, m.perimeter, W.perimeter, shapeParts(o.perimeterIn, m.perimeter, "perimeter"));
  push(perimR);
  // a partition thickness stored as text: F1 computes `w.th || 4.5` → text, and every wall total becomes NaN
  const nanParts = (legacy.walls || []).some(w => !w.glass && !w.float && typeof w.th === "string" && w.th !== "" && Number.isNaN(Number(w.th)))
    ? [{ cause: "a partition thickness stored as text: the old formula's wall totals become NaN (not a number); the engine uses the default thickness", cls: "legacy-error", amount: null }] : [];
  // an infinite count (Infinity, "1e309"): the old opening sum, and the walls net with it, are not finite
  const infParts = (legacy.openings || []).some(op => { const c = Number(op.count) || 1, w = parseLength(op.w), h = parseLength(op.h); return okN(w) && okN(h) && !Number.isFinite(w * h * c); })
    ? [{ cause: "an implausible count (infinite) multiplies an opening's area in the old sum: the old openings and walls net are not finite", cls: "legacy-error", amount: null }] : [];
  // heights: with no stored height the engine's height must say it is assumed
  if (!okN(H) && m.height.status === "exact") out.unexplained.push({ room: id, q: "height", cls: "unexplained", parts: [{ cause: "status rule broken: an assumed height measured as exact", cls: "unexplained", amount: null }] });
  const hParts = [];
  if (!okN(H) && av(m.height)) hParts.push({ cause: "no stored height: the old formula gives no wall area or volume; the engine assumes the default height (provisional)", cls: "missing-parameter", amount: null });
  // ---- room walls gross (old perimeter × H) vs Σ wall length × H
  const oldRoomGross = o.wallsGrossSqft === null ? null : sq(o.wallsGrossSqft - o.innerWallsSqft);
  const inherit = (r, scale, label) => (r.delta !== null ? r.parts.filter(p => p.amount !== null).map(p => ({ cause: `${label}: ${p.cause}`, cls: p.cls, amount: p.amount * scale })) : []);
  push(rec("room walls gross", "sqin", oldRoomGross, m.totals.wallsGross, W.wallsGross, [...nanParts, ...hParts, ...(okN(H) ? inherit(perimR, H, "perimeter × height") : [])]));
  // ---- the old field "walls gross" as it is (it adds the partitions' surfaces)
  push(rec("walls gross (old field)", "sqin", sq(o.wallsGrossSqft), m.totals.wallsGross, W.wallsGross,
    [...nanParts, ...hParts, ...(okN(H) ? inherit(perimR, H, "perimeter × height") : []), ...(okN(H) && o.innerWallsSqft ? [{ cause: "the old field adds the partitions' surfaces (inner walls) to the room walls", cls: "semantics", amount: sq(o.innerWallsSqft) }] : [])]));
  // ---- openings: Σ w × h × count vs the union on the walls
  const t = m.totals.openings, opParts = [];
  const nominalOld = sq(o.openingsSqft);
  if (av(t.nominal) && av(t.union)) {
    const ov = t.inWall.value - t.union.value, pr = t.nominal.value - t.inWall.value;
    if (ov > TOL.sqin) opParts.push({ cause: "overlapping openings: the old sum counts the shared area twice", cls: "legacy-error", amount: ov });
    if (pr > TOL.sqin) opParts.push({ cause: "opening area outside its wall (taller than the wall or past its end) counted", cls: "legacy-error", amount: pr });
    let miss = nominalOld - t.nominal.value;
    for (const op of legacy.openings || []) {
      const w = parseLength(op.w), h = parseLength(op.h), c = Number(op.count) || 1;
      if (!okN(w) || !okN(h) || (Number.isInteger(c) && c >= 1 && c <= 50)) continue;
      const extra = w * h * c - w * h;                               // the old area beyond one copy
      opParts.push({ cause: `opening ${String(op.id)}: an implausible count (${String(op.count)}) multiplies its area in the old sum`, cls: "legacy-error", amount: extra });
      miss -= extra;
    }
    if (Math.abs(miss) > Math.max(TOL.sqin, 1e-12 * Math.abs(nominalOld))) opParts.push(assumed(t.union) ? { cause: `openings the migration did not carry over as drawn (${codesOf(t.union).filter(c => ASSUMED.has(c)).join(", ")})`, cls: "missing-parameter", amount: miss } : { cause: "old and new nominal opening areas differ", cls: "unexplained", amount: miss });
  }
  const opR = rec("openings", "sqin", nominalOld, t.union, W.openingsUnion, [...infParts, ...opParts]);
  push(opR);
  // ---- per partition: old terms vs new surfaces
  const pParts = { inner: [], net: [] };
  const byCanon = new Map(m.partitions.map(p => [p.id, p]));
  let contactsOfPartitions = 0;
  for (const tm of oldT.terms) {
    const ids = idMap[`partition:${tm.k}`] ?? [], p = ids.length === 1 ? byCanon.get(ids[0]) : null;
    if (!p) { if (!tm.skipped) { pParts.inner.push({ cause: `old partition ${tm.k} not in the model`, cls: "missing-parameter", amount: tm.a !== undefined ? Math.max(0, tm.a) : 0 }); pParts.net.push({ cause: `old partition ${tm.k} not in the model`, cls: "missing-parameter", amount: Math.max(0, tm.a) }); } continue; }
    const s = p.surfaces, cont = { a: 0, b: 0 };
    for (const c of p.contacts) if (av(c.area)) cont[c.end] += c.area.value;
    contactsOfPartitions += cont.a + cont.b;
    if (tm.skipped === "glass") {
      if (cont.a + cont.b > TOL.sqin) pParts.net.push({ cause: `glass partition ${p.id}: its ends cover the room wall; the old formula skips glass and leaves that wall area in`, cls: "legacy-error", amount: cont.a + cont.b });
      continue;
    }
    if (tm.skipped === "float") {
      if (av(s.finish.total)) {
        pParts.inner.push({ cause: `bench / shelf slab ${p.id}: the old formula skips it; the engine measures its finish surfaces`, cls: "semantics", amount: -s.finish.total.value });
        pParts.net.push({ cause: `bench / shelf slab ${p.id}: skipped by the old formula (its surfaces, less the wall it covers)`, cls: "semantics", amount: -(s.finish.total.value - cont.a - cont.b) });
      }
      continue;
    }
    if (tm.skipped) continue;
    if (!av(s.finish.total)) continue;                          // the partition's total is unavailable: the room total is too
    const faceNet = p.faces.reduce((x, f) => x + f.net.value, 0), faceGross = p.faces.reduce((x, f) => x + f.gross.value, 0);
    const items = p.faces.flatMap(f => f.items), strip = items.filter(i => i.kind === "strip").reduce((x, i) => x + i.inFace, 0);
    const doorIn = items.filter(i => i.kind === "doorway").reduce((x, i) => x + i.inFace, 0), niche = items.filter(i => i.kind === "niche").reduce((x, i) => x + i.inFace, 0);
    const itemsUnion = faceGross - faceNet, itemsOverlap = strip + doorIn + niche - itemsUnion;
    const both = (cause, cls, amount) => { if (Math.abs(amount) > TOL.sqin) { pParts.inner.push({ cause, cls, amount }); pParts.net.push({ cause, cls, amount }); } };
    // faces: old 2·len·hh − door; new Σ (face gross − doorway ∪ niche ∪ strips)
    both(`partition ${p.id}: face length (old: centre-line length; new: the trimmed / mitred piece)`, "legacy-error", tm.faces - faceGross);
    both(`partition ${p.id}: doorway (old: 2 × width × height whatever the partition; new: the doorway inside the faces)`, "legacy-error", doorIn - tm.door);
    both(`partition ${p.id}: niche opening counted as face by the old formula`, "legacy-error", niche);
    both(`partition ${p.id}: face strips hidden by another partition counted by the old formula`, "legacy-error", strip);
    both(`partition ${p.id}: shared area of doorway / niche / hidden strips`, "legacy-error", -itemsOverlap);
    // ends
    for (const [e, k] of [["a", 0], ["b", 1]]) {
      const oe = tm.ends[k], ne = s.ends[e], c = cont[e];
      if (oe.touch && ne.kind === "wall") {
        both(`partition ${p.id} end ${e}: end on a wall — end hidden`, "agree", 0);
        pParts.inner.push({ cause: `partition ${p.id} end ${e}: the wall area behind an end on a wall — old: taken off the partition; new: taken off the room wall (exposed walls)`, cls: "semantics", amount: oe.value - ne.exposed.value });
        if (Math.abs(oe.value - (ne.exposed.value - c)) > TOL.sqin) pParts.net.push({ cause: `partition ${p.id} end ${e}: the covered wall area differs from thickness × height`, cls: "legacy-error", amount: oe.value - (ne.exposed.value - c) });
      } else if (oe.touch && ne.kind === "free") {
        both(`partition ${p.id} end ${e}: an end within its thickness of the room's outline but not on a wall — the old formula takes it for an end on a wall`, "legacy-error", oe.value - (ne.exposed.value - c));
        if (c > TOL.sqin) pParts.inner.push({ cause: `partition ${p.id} end ${e}: wall contact of an end near the outline (on the room wall in the engine)`, cls: "semantics", amount: -c });
      } else if (!oe.touch && ne.kind === "free") {
        const cut = av(ne.doorCut) ? ne.doorCut.value : 0;
        both(cut > TOL.sqin ? `partition ${p.id} end ${e}: a doorway reaching the end — the old formula counts the whole end` : `partition ${p.id} end ${e}: free end (old: thickness × height; new: the exposed end)`, "legacy-error", oe.value - ne.exposed.value);
        if (c > TOL.sqin) pParts.net.push({ cause: `partition ${p.id} end ${e}: wall contact at a free end`, cls: "legacy-error", amount: c });
      } else if (!oe.touch && ne.kind === "wall") {
        const msg = `partition ${p.id} end ${e}: an end on a wall that the old formula does not see as one (it lies beyond its thickness from the old outline — e.g. the partition ran past the wall and the migration ended it there): counted as a free end`;
        pParts.inner.push({ cause: msg, cls: "legacy-error", amount: oe.value - ne.exposed.value });
        pParts.net.push({ cause: msg, cls: "legacy-error", amount: oe.value - (ne.exposed.value - c) });
      } else {
        // trimmed / butt / mitre / corner: the end meets another partition (old: a free end or a wall end)
        both(`partition ${p.id} end ${e}: an end against another partition (${ne.kind}) — old counts it as ${oe.touch ? "an end on a wall" : "a free end"}`, "legacy-error", oe.value - ne.exposed.value);
        if (c > TOL.sqin) pParts.net.push({ cause: `partition ${p.id} end ${e}: wall contact at an end against another partition`, cls: "legacy-error", amount: c });
      }
    }
    // top, bottom, reveals, clamp
    both(`partition ${p.id}: top of a low partition (old: length × thickness; new: the exposed top, less what another partition covers or a doorway cuts)`, "legacy-error", tm.low - s.top.exposed.value);
    both(`partition ${p.id}: bottom surface (above the floor)`, "legacy-error", -s.bottom.exposed.value);
    both(`partition ${p.id}: doorway reveals (jambs and head): not in the old formula`, "semantics", -(s.jambs.value + s.head.value));
    both(`partition ${p.id}: the old formula clamps a negative partition total at 0`, "legacy-error", tm.clamp);
  }
  for (const k of ["inner", "net"]) pParts[k] = pParts[k].filter(x => x.cls !== "agree");
  // ---- inner walls vs partition finish
  push(rec("inner walls (partitions)", "sqin", okN(H) ? sq(o.innerWallsSqft) : null, m.partitionSurfaces.finish.total, W.partitionFinish, okN(H) ? [...nanParts, ...pParts.inner] : hParts));
  // ---- walls net (old field: room walls + partitions − openings) vs exposed walls + partition finish
  if (av(m.exposed.wallsTotal) && av(m.partitionSurfaces.finish.total)) {
    const nq = { value: m.exposed.wallsTotal.value + m.partitionSurfaces.finish.total.value, status: m.exposed.wallsTotal.status === "exact" && m.partitionSurfaces.finish.total.status === "exact" ? "exact" : "provisional", reasons: [...m.exposed.wallsTotal.reasons, ...m.partitionSurfaces.finish.total.reasons] };
    const parts = [...nanParts, ...infParts, ...hParts];
    if (okN(H) && Number.isFinite(o.wallsNetSqft)) {
      parts.push(...inherit(perimR, H, "perimeter × height"));
      parts.push(...opR.parts.filter(p => p.amount !== null).map(p => ({ ...p, amount: -p.amount })));
      let ovC = 0, cU = 0;
      for (const w of m.exposed.walls) { if (!av(w.covered)) continue; ovC += w.openings.value + w.contacts.value - w.covered.value; cU += w.contacts.value; }
      if (ovC > TOL.sqin) parts.push({ cause: "a partition end on a door or window: the old formula takes the shared area off twice", cls: "legacy-error", amount: -ovC });
      if (contactsOfPartitions - cU > TOL.sqin) parts.push({ cause: "two partitions covering the same wall area: taken off twice by the old formula", cls: "legacy-error", amount: -(contactsOfPartitions - cU) });
      parts.push(...pParts.net);
      const raw = (o.wallsGrossSqft ?? 0) - o.openingsSqft;
      if (raw < 0) parts.push({ cause: "the old formula clamps walls net at 0", cls: "legacy-error", amount: -raw * 144 });
    }
    push(rec("walls net (old field) vs exposed walls + partition finish", "sqin", Number.isFinite(o.openingsSqft) ? sq(o.wallsNetSqft) : null, nq, (W.exposedWalls ?? NaN) + (W.partitionFinish ?? NaN), parts));
  } else push(rec("walls net (old field) vs exposed walls + partition finish", "sqin", sq(o.wallsNetSqft), av(m.exposed.wallsTotal) ? m.partitionSurfaces.finish.total : m.exposed.wallsTotal, null, [...nanParts, ...infParts, ...hParts]));
  // ---- walls A–D (old wallsByWall: the four sides of the length × width rectangle). The engine's side k is every
  // canonical wall the migration made from side k (its provenance); niche and cut-corner walls belong to no side.
  const sideOf = new Map();
  for (const pv of roomRec.geo.provenance ?? []) for (const sp of pv.spans) if (sp.ref.kind === "shape" && typeof sp.ref.sub === "string") sideOf.set(pv.wallId, sp.ref.sub);
  for (const [k, ow] of Object.entries(o.wallsByWall)) {
    const ws = m.walls.filter(x => sideOf.get(x.id) === k);
    if (!ws.length) { push({ q: `wall ${k} net of openings`, unit: "sqin", old: sq(ow.netSqft), new: null, status: "absent", codes: [], delta: null, residual: 0, cls: "legacy-error", parts: [{ cause: "the old per-wall table assumes a length × width rectangle; for a drawn outline its walls A–D are not the room's walls (the model has no wall from this side)", cls: "legacy-error", amount: null }] }); continue; }
    const sum = f => ws.reduce((t, x) => t + f(x), 0), allAv = ws.every(x => av(x.netOfOpenings) && av(x.openings.nominal) && av(x.openings.union));
    const nq = allAv ? { value: sum(x => x.netOfOpenings.value), status: ws.every(x => x.netOfOpenings.status === "exact") ? "exact" : "provisional", reasons: ws.flatMap(x => x.netOfOpenings.reasons) } : ws.find(x => !av(x.netOfOpenings))?.netOfOpenings ?? ws[0].openings.union;
    const parts = [];
    if (allAv) {
      const gross = sum(x => x.gross.value), nominal = sum(x => x.openings.nominal.value), ov = sum(x => x.openings.inWall.value - x.openings.union.value), pr = sum(x => x.openings.nominal.value - x.openings.inWall.value);
      if (okN(H)) {
        const dL = ow.grossSqft * 144 - gross;
        if (Math.abs(dL) > TOL.sqin) parts.push(legacy.parts?.length || legacy.outline ? { cause: `wall ${k}: the old per-wall table uses the full side (length or width); a niche or cut corner on this side is ignored`, cls: "legacy-error", amount: dL } : assumed(nq) ? { cause: `wall ${k}: length or height assumed`, cls: "missing-parameter", amount: dL } : { cause: `wall ${k}: gross differs`, cls: "unexplained", amount: dL });
      }
      if (ov > TOL.sqin) parts.push({ cause: `wall ${k}: overlapping openings counted twice`, cls: "legacy-error", amount: -ov });
      if (pr > TOL.sqin) parts.push({ cause: `wall ${k}: opening area outside the wall counted`, cls: "legacy-error", amount: -pr });
      let miss = sq(ow.openingsSqft) - nominal;
      // an opening with no wall letter: the per-wall table puts it on A (`x.wall || "A"`), wherever the sketch draws it
      let nw = 0;
      (legacy.openings || []).forEach((op, i) => {
        if (op.wall) return;
        const w = parseLength(op.w), h = parseLength(op.h); if (!okN(w) || !okN(h)) return;
        if (k === "A") nw += w * h * (Number(op.count) || 1);
        for (const cid of idMap[`opening:${i}`] ?? []) { const co = geo.openings.find(x => x.id === cid); if (co && sideOf.get(co.wallId) === k) nw -= co.width * co.height; }
      });
      if (Math.abs(nw) > TOL.sqin) { parts.push({ cause: `wall ${k}: an opening with no wall letter — the old per-wall table puts it on wall A, the sketch (and the engine) on the wall it is drawn on`, cls: "legacy-error", amount: -nw }); miss -= nw; }
      if (Math.abs(miss) > TOL.sqin) parts.push(assumed(nq) || assumed(m.totals.openings.union) ? { cause: `wall ${k}: openings placed by a decision or not carried over`, cls: "missing-parameter", amount: -miss } : { cause: `wall ${k}: nominal openings differ`, cls: "unexplained", amount: -miss });
      const rawNet = ow.grossSqft - ow.openingsSqft;
      if (rawNet < 0) parts.push({ cause: `wall ${k}: the old formula clamps the net at 0`, cls: "legacy-error", amount: -rawNet * 144 });
    }
    push(rec(`wall ${k} net of openings`, "sqin", okN(H) && Number.isFinite(ow.openingsSqft) ? sq(ow.netSqft) : null, nq, ws.reduce((t, x) => t + (W[`wall ${x.id} netOfOpenings`] ?? NaN), 0), okN(H) ? [...infParts, ...parts] : hParts));
  }
  // ---- volume
  const vParts = [...(!okN(H) && av(m.grossVolume) ? [{ cause: "no stored height: no old volume; the engine assumes the default height (provisional)", cls: "missing-parameter", amount: null }] : [])];
  if (okN(H)) vParts.push(...inherit(floorR, H, "floor × height"));
  const volR = rec("volume (gross)", "cuin", o.volumeCuft === null ? null : o.volumeCuft * 1728, m.grossVolume, W.grossVolume, vParts);
  push(volR);
  // ---- exposed quantities against the old gross ones (requirement 2: compared separately)
  const covered = (c, side) => (av(c.covered) && c.covered.value > TOL.sqin ? [{ cause: `old ${side} = gross; the engine's exposed ${side} leaves out the partitions' footprint`, cls: "semantics", amount: c.covered.value }] : []);
  push(rec("floor vs exposed floor", "sqin", sq(o.floorSqft), m.exposed.floor.exposed, W.exposedFloor, [...floorR.parts.filter(p => p.amount !== null), ...covered(m.exposed.floor, "floor")]));
  push(rec("ceiling vs exposed ceiling", "sqin", sq(o.ceilingSqft), m.exposed.ceiling.exposed, W.exposedCeiling, [...floorR.parts.filter(p => p.amount !== null), ...covered(m.exposed.ceiling, "ceiling")]));
  const occ = m.volume.occupied;
  push(rec("volume vs net air", "cuin", o.volumeCuft === null ? null : o.volumeCuft * 1728, m.volume.netAir.total, W.netAir,
    [...volR.parts, ...(av(occ.finish.total) && av(occ.glass.total) && occ.finish.total.value + occ.glass.total.value > TOL.cuin ? [{ cause: "old volume = gross; net air leaves out the partitions' volume", cls: "semantics", amount: occ.finish.total.value + occ.glass.total.value }] : [])]));
  // ---- F2 (roomAreas): the same F1 numbers rounded for display — numeric only
  const ar = roomAreas(legacy);
  for (const [label, shown, exact] of [["roomAreas floor", ar.floorSqft, o.floorSqft], ["roomAreas walls", ar.wallsSqft, o.wallsNetSqft], ["roomAreas walls gross", ar.wallsGrossSqft, o.wallsGrossSqft], ["roomAreas openings", ar.openingsSqft, o.openingsSqft], ["roomAreas inner walls", ar.innerWallsSqft, o.innerWallsSqft], ["roomAreas perimeter (ft)", ar.perimeterFt, o.perimeterIn === null ? null : o.perimeterIn / 12]]) {
    const r = displayRecord(label, shown, exact); if (!r) continue;
    r.room = id; out.records.push(r); if (r.cls === "unexplained") out.unexplained.push(r);
  }
  return out;
}
/** roomAreas (F2) against F1: the 0.1 display step and the 1/10 000" parse are the only allowed differences. */
export function displayRecord(label, shown, exact) {
  if (shown === null || exact === null || Number.isNaN(exact)) return null;
  const d = shown - exact, allowance = 0.05 + 1e-3 + 1e-12 * Math.abs(exact);
  const r = { q: label, unit: "sqft", old: exact, new: shown, status: "display", delta: d, parts: [], cls: "agree" };
  if (Math.abs(d) > 1e-9) { r.parts = [{ cause: Math.abs(d) <= allowance ? "roomAreas rounds to 0.1 (and parses to 1/10 000\")" : "roomAreas differs from F1 by more than its rounding", cls: Math.abs(d) <= allowance ? "numeric" : "unexplained", amount: d }]; r.cls = r.parts[0].cls; }
  return r;
}

// ---- 4. the cause registry: every cause has exactly one class (a cause with another class is a failure) ------------
export const CAUSES = [
  ["old-nan", /thickness stored as text/, "legacy-error"],
  ["no-old-shape", /^old gives no (floor|ceiling|perimeter): length or width unreadable$/, null],
  ["no-height", /^no stored height/, "missing-parameter"],
  ["inner-in-gross", /^the old field adds the partitions' surfaces/, "semantics"],
  ["opening-overlap", /overlapping openings/, "legacy-error"],
  ["opening-outside", /opening area outside/, "legacy-error"],
  ["opening-count", /an implausible count/, "legacy-error"],
  ["opening-carried", /openings (the migration did not carry over|placed by a decision)/, "missing-parameter"],
  ["opening-no-wall", /an opening with no wall letter/, "legacy-error"],
  ["partition-missing", /^old partition \d+ not in the model$/, "missing-parameter"],
  ["glass-contact", /^glass partition .*: its ends cover the room wall/, "legacy-error"],
  ["bench", /^bench \/ shelf slab/, "semantics"],
  ["face-length", /: face length/, "legacy-error"],
  ["door-clipped", /: doorway \(old: 2 × width/, "legacy-error"],
  ["niche-opening", /niche opening counted as face/, "legacy-error"],
  ["strips", /face strips hidden by another partition/, "legacy-error"],
  ["items-overlap", /shared area of doorway/, "legacy-error"],
  ["end-contact-semantics", /the wall area behind an end on a wall — old: taken off the partition/, "semantics"],
  ["end-contact-size", /the covered wall area differs from thickness × height/, "legacy-error"],
  ["end-near", /an end within its thickness of the room's outline but not on a wall/, "legacy-error"],
  ["end-door", /a doorway reaching the end/, "legacy-error"],
  ["end-free", /: free end \(old: thickness × height/, "legacy-error"],
  ["end-unseen", /an end on a wall that the old formula does not see as one/, "legacy-error"],
  ["end-junction", /an end against another partition/, "legacy-error"],
  ["contact-near", /wall contact of an end near the outline/, "semantics"],
  ["contact-junction", /wall contact at an end against another partition/, "legacy-error"],
  ["contact-free", /wall contact at a free end/, "legacy-error"],
  ["low-top", /top of a low partition/, "legacy-error"],
  ["bottom", /bottom surface \(above the floor\)/, "legacy-error"],
  ["reveals", /doorway reveals/, "semantics"],
  ["partition-clamp", /clamps a negative partition total/, "legacy-error"],
  ["contact-opening", /a partition end on a door or window/, "legacy-error"],
  ["contact-twice", /two partitions covering the same wall area/, "legacy-error"],
  ["net-clamp", /clamps (walls net|the net) at 0/, "legacy-error"],
  ["side-full", /the old per-wall table uses the full side/, "legacy-error"],
  ["side-outline", /the old per-wall table assumes a length × width rectangle/, "legacy-error"],
  ["side-assumed", /length or height assumed/, "missing-parameter"],
  ["exposed-floor", /old (floor|ceiling) = gross; the engine's exposed/, "semantics"],
  ["net-air", /old volume = gross; net air leaves out/, "semantics"],
  ["assumed", /^new value rests on an assumption or a decision/, "missing-parameter"],
  ["unavailable", /^new value unavailable: /, null],
  ["display", /^roomAreas rounds to 0\.1/, "numeric"],
];
/** The registry key of a cause, and whether its class is the registered one. */
export function causeOf(p) {
  const cause = p.cause.replace(/^(perimeter|floor) × height: /, "");
  const hit = CAUSES.find(([, re]) => re.test(p.cause) && !/^(perimeter|floor) × height: /.test(p.cause)) ?? CAUSES.find(([, re]) => re.test(cause));
  if (!hit) return { key: null, ok: false };
  const [key, , cls] = hit;
  if (cls === null) return { key, ok: ["legacy-error", "missing-parameter", "unsupported-geometry", "semantics"].includes(p.cls) };   // class decided by data (codes / status)
  return { key, ok: p.cls === cls };
}
export { UNIT_OF };
