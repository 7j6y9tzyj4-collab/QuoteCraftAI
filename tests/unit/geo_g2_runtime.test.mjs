// QuoteMaister Geometry Engine v2 — production gate G2, part 1 (G2-1): runtime validation V1 (finite), V2 (status
// contract, known / atMost), V3 (no invalid negatives, incl. the intermediates the C3b.2 clamps hide), V8 (propagation
// through the dependency table) and the crash guard (owner, 14 December 2026; plan: docs/QM2-GEO-G2-PLAN.md).
//   1. no false alarms on every generated room   2. coverage of the dependency table   3. fault injection, single and
//   combined   4. scope of a failure   5. crash safety   6. JSON round trip, frozen inputs   7. mutants of the validator
//   8. C4 keeps runtime failures apart   9. timing report
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { measureRoom } from "../../lib/geo/measure/index.ts";
import { validate, crashed, uncovered, quantities, ABS_TOL } from "../../lib/geo/measure/runtime.ts";
import { c4Generator } from "./geo/c4Gen.mjs";
import { generator } from "./geo/legacyGen.mjs";
import { junctionRooms } from "./geo/junctionGen.mjs";
import { migrate, classOfCodes } from "./geo/c4Compare.mjs";
import { SCENARIOS } from "./geo/c4Scenarios.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const t0 = Date.now();
const show = x => JSON.stringify(x).slice(0, 1200);

// ---------------------------------------------------------------------------------------------------------------
// 1–2. No false alarms, full coverage: every room the generators make, every C4 scenario.
const rooms = [];          // { tag, input } for later sections
{
  const G = c4Generator(20261214);
  for (let i = 0; i < 2500; i++) { const { room } = G.room(), mg = migrate({ id: "s", rooms: [room] }, room.id); if (mg.survey) rooms.push({ tag: "clean", input: { survey: mg.survey, roomId: room.id } }); }
  const L = generator(20261213);
  for (let i = 0; i < 1200; i++) { const s0 = L.survey(); for (const r of s0.rooms) { if (!r || typeof r.id !== "string" || !r.id || s0.rooms.filter(x => x?.id === r.id).length > 1) continue; const mg = migrate(s0, r.id); if (mg.survey) rooms.push({ tag: "stageB", input: { survey: mg.survey, roomId: r.id } }); } }
  const J = junctionRooms(20261214);
  for (let i = 0; i < 2500; i++) rooms.push({ tag: "junction", input: { geo: J.randomRoom() } });
  for (const sc of SCENARIOS) for (const v of sc.variants ? Object.values(sc.variants) : [sc]) if (v.canonical) rooms.push({ tag: `scenario ${sc.id}`, input: { geo: v.canonical } });
}
const stats = { rooms: 0, failed: 0, rounded: 0, unsupported: 0, quantities: 0 }, unc = new Set(), falseAlarms = [];
for (const r of rooms) {
  const m = measureRoom(r.input);
  stats.rooms++; stats.rounded += m.checks.rounded.length;
  if (m.checks.failed.length) { stats.failed++; if (falseAlarms.length < 5) falseAlarms.push({ tag: r.tag, failed: m.checks.failed.slice(0, 3) }); }
  for (const u of uncovered(m)) unc.add(u);
  for (const q of quantities(m).keys()) { stats.quantities++; if (q.status === "unavailable" && !q.reasons.some(x => x.code.startsWith("runtime-"))) stats.unsupported++; }
}
ok(stats.failed === 0, `false alarms (runtime checks failing on valid generated rooms): ${show(falseAlarms)}`);
ok(stats.rooms >= 7000, `rooms checked (${stats.rooms})`);
eq([...unc], [], "every quantity is a dependent or a declared leaf of the dependency table");
// a correctly unavailable (unsupported / missing-data) quantity is not a runtime failure (owner, G2 req. 7)
ok(stats.unsupported > 0 && stats.failed === 0, "unavailable by the approved rules occurs and is not counted as a runtime failure");

// ---------------------------------------------------------------------------------------------------------------
// 3. Fault injection: a measurement is corrupted, then validated again (validate reads only the finished measurement).
const P = (id, a, b, thickness, extra = {}) => ({ id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness, ...extra });
const rect = (L, W, H, openings = [], partitions = []) => ({ version: 2, height: H, walls: [[0, 0], [L, 0], [L, W], [0, W]].map((p, i, a) => ({ id: "ABCD"[i], a: { x: p[0], y: p[1] }, b: { x: a[(i + 1) % 4][0], y: a[(i + 1) % 4][1] } })), openings, partitions });
const ROOM = rect(144, 120, 96, [{ id: "d", kind: "door", wallId: "A", offset: 20, width: 32, height: 80, sill: 0 }, { id: "w", kind: "window", wallId: "C", offset: 40, width: 36, height: 48, sill: 36 }],
  [P("p", [60, 0], [60, 120], 4, { door: { offset: 75, width: 30, height: 80 } }), P("q", [0, 60], [58, 60], 4), P("lo", [100, 20], [130, 20], 4, { height: 42 })]);
const NICHE = rect(120, 96, 96, [], [P("n", [60, 0], [60, 96], 6, { niche: { offset: 30, width: 14, height: 24, sill: 36, side: 1 } })]);
const fresh = geo => { const m = measureRoom({ geo }); ok(m.checks.failed.length === 0, "fixture clean"); return m; };
const base = fresh(ROOM), nicheBase = fresh(NICHE);
ok(base.partitionSurfaces.finish.total.status === "exact" && nicheBase.volume.netAir.atMost !== null, "fixtures: an exact finish total; a niche room with an upper bound");
/** Clone (identities kept), corrupt, validate again. */
const inject = (m0, corrupt) => { const m = structuredClone(m0); delete m.checks; corrupt(m); return validate(m); };
const at = (m, path) => { for (const [q, p] of quantities(m)) if (p === path) return q; throw new Error(`no quantity at ${path}`); };
const un = q => q.status === "unavailable" && q.value === null && q.reasons.some(r => r.code === "runtime-check");
const same = (a, b) => a.status === b.status && a.value === b.value;
const FAULTS = {
  "V1 NaN": m => { m.walls[0].gross.value = NaN; },
  "V1 Infinity": m => { m.partitions[0].faces[0].gross.value = Infinity; },
  "V2 unavailable with a value": m => { m.grossCeiling.status = "unavailable"; m.grossCeiling.reasons = [{ code: "tray-ceiling", text: "x" }]; },
  "V2 exact with reasons": m => { m.walls[1].openings.union.reasons = [{ code: "opening-partial", text: "x" }]; },
  "V2 provisional without a reason": m => { m.walls[2].netOfOpenings.status = "provisional"; },
  "V2 total with a known-subtotal reason": m => { const t = m.partitionSurfaces.finish.total; t.status = "provisional"; t.reasons = [{ code: "known-incomplete", text: "x" }]; },
  "V2 total available with unknown parts": m => { m.partitions[0].surfaces.finish.unknown = [{ part: "x", reasons: [] }]; },
  "V3 negative": m => { m.exposed.walls[1].exposed.value = -5; },
  "V3 negative just beyond tolerance": m => { m.partitions[2].surfaces.top.exposed.value = -ABS_TOL.sqin * 1.001; },
  "V3 large magnitude, no relative tolerance": m => { m.totals.wallsNetOfOpenings.value = -2e-6; },
  "V3 face clamp hides gross < union": m => { m.partitions[1].faces[0].union.value = m.partitions[1].faces[0].gross.value + 10; },
  "V3 end clamp hides gross < removed": m => { m.partitions[1].surfaces.numbers.ends.b.hidden += 1000; },
  "V3 top clamp hides gross < removed": m => { m.partitions[2].surfaces.numbers.top.removed = m.partitions[2].surfaces.numbers.top.gross + 5; },
  "V8 unavailable not propagated": m => { const u = m.walls[0].openings.union; u.status = "unavailable"; u.value = null; u.reasons = [{ code: "opening-missing", text: "x" }]; },
  "V8 provisional raised to exact": m => { const g = m.walls[3].gross; g.status = "provisional"; g.reasons = [{ code: "height-default", text: "x" }]; },
};
const FAULTS_NICHE = {
  "V2 known subtotal exact with unknown parts": m => { const k = m.partitionSurfaces.finish.known; k.status = "exact"; k.reasons = []; },
  "V2 upper bound not saying so": m => { const a = m.volume.netAir.atMost; a.status = "exact"; a.reasons = []; },
  "V2 net air beside an upper bound": m => { const t = m.volume.netAir.total; t.status = "provisional"; t.value = 1; t.reasons = [{ code: "height-default", text: "x" }]; },
};
const caughtBy = {};
const runFault = (name, corrupt, m0) => { const m = inject(m0, corrupt); caughtBy[name] = m.checks.failed.map(f => f.invariant); return m; };
for (const [name, corrupt] of Object.entries(FAULTS)) {
  const m = runFault(name, corrupt, base);
  ok(m.checks.failed.length > 0, `${name}: caught`);
  ok(m.checks.failed[0].invariant === name.slice(0, 2) && m.checks.failed.every(f => f.invariant === name.slice(0, 2) || f.invariant === "V8"), `${name}: as ${name.slice(0, 2)}, plus only V8 consequences (${show(m.checks.failed)})`);
  ok(un(at(m, m.checks.failed[0].path)), `${name}: the failing quantity is unavailable with runtime-check`);
  ok(same(at(m, "grossFloor"), base.grossFloor) && same(at(m, "perimeter"), base.perimeter), `${name}: independent base quantities untouched`);
  ok(m.checks.scope === "quantities", `${name}: scope is the quantities, not the room`);
}
for (const [name, corrupt] of Object.entries(FAULTS_NICHE)) {
  const m = runFault(name, corrupt, nicheBase);
  ok(m.checks.failed.some(f => f.invariant === "V2"), `${name}: caught as V2 (${show(m.checks.failed)})`);
}
// propagation, direct and transitive; independent quantities stay
{
  const m = inject(base, FAULTS["V1 NaN"]);              // walls[A].gross
  for (const p of ["walls[A].gross", "walls[A].netOfOpenings", "totals.wallsGross", "totals.wallsNetOfOpenings", "exposed.walls[A].exposed", "exposed.wallsTotal"]) ok(un(at(m, p)), `wall A gross NaN → ${p} unavailable`);
  for (const p of ["walls[B].gross", "walls[B].netOfOpenings", "exposed.walls[B].exposed", "partitionSurfaces.finish.total", "grossVolume", "volume.netAir.total"]) ok(same(at(m, p), at(base, p)), `wall A gross NaN → ${p} unchanged`);
  const f = inject(base, FAULTS["V1 Infinity"]);          // partitions[p].faces[0].gross
  for (const p of ["partitions[p].faces[0].net", "partitions[p].surfaces.finish.total", "partitionSurfaces.finish.total", "partitionFaces.finish.gross", "partitionFaces.finish.net"]) ok(un(at(f, p)), `face gross ∞ → ${p} unavailable (transitive)`);
  for (const p of ["partitions[q].surfaces.finish.total", "exposed.wallsTotal", "grossFloor"]) ok(same(at(f, p), at(base, p)), `face gross ∞ → ${p} unchanged`);
  const v = inject(base, FAULTS["V8 unavailable not propagated"]);
  ok(v.checks.failed.some(x => x.invariant === "V8" && x.path === "walls[A].netOfOpenings"), "V8: an exact net beside an unavailable union is caught");
  ok(un(at(v, "totals.wallsNetOfOpenings")) && un(at(v, "exposed.wallsTotal")), "V8: then propagated transitively");
  const pr = inject(base, FAULTS["V8 provisional raised to exact"]);
  ok(pr.checks.failed.some(x => x.invariant === "V8" && x.path === "walls[D].netOfOpenings"), "V8: exact built on a provisional input is caught");
}
// rounding (owner Q1): within the absolute tolerance → 0, raw kept, status never raised; exactly at the tolerance too
for (const [unit, path, mk] of [["sqin", "exposed.walls[B].exposed", m => m.exposed.walls[1].exposed], ["in", "walls[A].length", m => m.walls[0].length], ["cuin", "volume.netAir.total", m => m.volume.netAir.total]]) {
  for (const raw of [-ABS_TOL[unit] / 3, -ABS_TOL[unit]]) {
    const m = inject(base, x => { const q = mk(x); q.value = raw; if (unit === "cuin") { q.status = "provisional"; q.reasons = [{ code: "height-default", text: "x" }]; } });
    ok(m.checks.failed.length === 0 && m.checks.rounded.some(r => r.path === path && r.raw === raw && r.unit === unit), `${unit} ${raw}: rounded, raw kept (${show(m.checks)})`);
    ok(at(m, path).value === 0, `${unit} ${raw}: shown as 0`);
    if (unit === "cuin") ok(at(m, path).status === "provisional", "rounding never raises a status");
  }
}
// combined faults: each set fails, an untouched part stays
{
  const m = inject(base, x => { FAULTS["V1 NaN"](x); FAULTS["V3 top clamp hides gross < removed"](x); FAULTS["V2 exact with reasons"](x); });
  eq([...new Set(m.checks.failed.map(f => f.invariant))].sort(), ["V1", "V2", "V3"], "combined: three invariants");
  ok(un(at(m, "walls[A].gross")) && un(at(m, "partitions[lo].surfaces.top.exposed")) && un(at(m, "walls[B].openings.union")), "combined: every corrupted quantity unavailable");
  ok(same(at(m, "partitions[q].surfaces.finish.total"), at(base, "partitions[q].surfaces.finish.total")) && same(at(m, "grossFloor"), base.grossFloor), "combined: independent parts stay");
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Scope: a failure in the base geometry (or an unknown impact) makes the whole room unavailable.
for (const [name, corrupt] of [["floor", m => { m.grossFloor.value = NaN; }], ["height", m => { m.height.value = -1; }], ["perimeter", m => { m.perimeter.value = Infinity; }], ["wall length", m => { m.walls[2].length.value = -3; }]]) {
  const m = inject(base, corrupt);
  ok(m.checks.scope === "room" && [...quantities(m).keys()].every(q => q.status === "unavailable" && q.value === null), `base ${name} broken → every quantity of the room unavailable`);
  ok(m.status === "unavailable" && m.reasons.some(r => r.code === "runtime-check"), `base ${name}: the room says why`);
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Crash safety: an exception inside the measurement never escapes; other rooms are unaffected.
{
  const boom = new Proxy(structuredClone(ROOM), { get(t, k) { if (k === "partitions") throw new Error("boom"); return t[k]; } });
  let m, threw = false;
  try { m = measureRoom({ geo: boom }); } catch { threw = true; }
  ok(!threw, "measureRoom never throws");
  ok(m.checks.scope === "room" && m.checks.failed[0].invariant === "crash" && [...quantities(m).keys()].every(q => q.status === "unavailable" && q.value === null && q.reasons[0].code === "runtime-error"), `an exception → the room unavailable with runtime-error (${show(m.checks)})`);
  const after = measureRoom({ geo: ROOM });
  ok(after.checks.failed.length === 0 && after.grossFloor.value === base.grossFloor.value, "the next room is measured normally");
  const c = crashed(structuredClone(base), new Error("x"));
  ok([...quantities(c).keys()].every(q => q.value === null), "crashed(): no value survives");
}

// ---------------------------------------------------------------------------------------------------------------
// 6. JSON round trip and frozen inputs.
{
  const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
  for (const r of rooms.filter((_, i) => i % 37 === 0)) {
    const a = measureRoom(r.input), b = measureRoom(deepFreeze(structuredClone(r.input)));
    eq(JSON.stringify(b), JSON.stringify(a), `frozen input: same measurement (${r.tag})`);
    const back = JSON.parse(JSON.stringify(a)); delete back.checks;
    const again = validate(back);
    eq(again.checks.failed, [], `JSON round trip: still valid (${r.tag})`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Mutants of the validator: switching off any one check must let at least one fault through.
{
  const SRC = readFileSync(new URL("../../lib/geo/measure/runtime.ts", import.meta.url), "utf8");
  const dir = mkdtempSync(join(tmpdir(), "g2-mut-"));
  writeFileSync(join(dir, "quantity.ts"), readFileSync(new URL("../../lib/geo/measure/quantity.ts", import.meta.url), "utf8"));
  const MUT = {
    "V1 off": ['if (v !== null && (typeof v !== "number" || !Number.isFinite(v))) { fail(q, "V1"', 'if (false) { fail(q, "V1"'],
    "V2 unavailable-with-value off": ['if (q.status === "unavailable" && v !== null) {', "if (false) {"],
    "V2 exact-with-reasons off": ['if (q.status === "exact" && q.reasons.length) {', "if (false) {"],
    "V2 reasonless off": ['if (q.status !== "exact" && !q.reasons.length) {', "if (false) {"],
    "V2 total codes off": ['if (t.total.status !== "unavailable" && t.total.reasons.some(', "if (false && t.total.reasons.some("],
    "V2 unknown parts off": ["if (t.unknown.length && t.total.status !== \"unavailable\")", "if (false)"],
    "V3 off": ["else { fail(q, \"V3\", `negative:", "else { passed++; void (`negative:"],
    "V3 tolerance relative": ["if (v >= -ABS_TOL[q.unit]) {", "if (v >= -Math.max(ABS_TOL[q.unit], 1e-12 * 1e9)) {"],
    "V3 face clamp off": ["if (raw < -ABS_TOL.sqin) fail(f.net", "if (false) fail(f.net"],
    "V3 end clamp off": ["else if (raw < -ABS_TOL.sqin) fail(p.surfaces.ends[k].exposed", "else if (false) fail(p.surfaces.ends[k].exposed"],
    "V3 top clamp off": ["else if (raw < -ABS_TOL.sqin) fail(p.surfaces[side].exposed", "else if (false) fail(p.surfaces[side].exposed"],
    "V8 off": ["if (RANK[d.status] < worstIn) fail(d, \"V8\"", "if (false) fail(d, \"V8\""],
    "propagation off": ["while (queue.length) {", "while (false) {"],
    "rounding raises status": ["rounded.push({ path, raw: v, unit: q.unit }); q.value = 0;", "rounded.push({ path, raw: v, unit: q.unit }); q.value = 0; q.status = \"exact\"; q.reasons = [];"],
    "base scope off": ["if ([...bad.keys()].some(q => base.has(q))) {", "if (false) {"],
  };
  const results = {};
  for (const [name, [from, to]] of Object.entries(MUT)) {
    ok(SRC.includes(from), `mutant ${name}: anchor present`);
    const file = join(dir, `runtime-${Object.keys(results).length}.ts`);
    writeFileSync(file, SRC.replace(from, to));
    const mod = await import(pathToFileURL(file).href);
    // the same battery of faults, against the mutant
    let caught = false;
    const battery = [...Object.entries(FAULTS).map(([k, f]) => [k, f, base]), ...Object.entries(FAULTS_NICHE).map(([k, f]) => [k, f, nicheBase]),
      ["base", m => { m.grossFloor.value = NaN; }, base], ["round", m => { const q = m.volume.netAir.total; q.value = -ABS_TOL.cuin / 2; q.status = "provisional"; q.reasons = [{ code: "height-default", text: "x" }]; }, base]];
    for (const [fname, corrupt, m0] of battery) {
      const ref = inject(m0, corrupt), mm = structuredClone(m0); delete mm.checks; corrupt(mm); const got = mod.validate(mm);
      const differs = JSON.stringify(got.checks.failed.map(f => [f.invariant, f.path])) !== JSON.stringify(ref.checks.failed.map(f => [f.invariant, f.path])) || got.checks.scope !== ref.checks.scope
        || [...quantities(got).entries()].some(([q, p]) => { const r = at(ref, p); return r.status !== q.status || r.value !== q.value; });
      if (differs) { caught = true; results[name] = fname; break; }
    }
    ok(caught, `mutant not caught: ${name}`);
  }
  rmSync(dir, { recursive: true, force: true });
  ok(Object.keys(results).length === Object.keys(MUT).length, "every mutant caught");
}

// ---------------------------------------------------------------------------------------------------------------
// 8. C4 keeps runtime failures apart from unsupported geometry (owner, G2 req. 6).
ok(classOfCodes(["runtime-check"]).cls === null && classOfCodes(["partition-end-corner", "runtime-error"]).cls === null, "runtime-check / runtime-error are failures in C4, never unsupported-geometry");
ok(classOfCodes(["partition-end-corner"]).cls === "unsupported-geometry", "an approved refusal stays unsupported-geometry");

// ---------------------------------------------------------------------------------------------------------------
// 9. Timing of the validation alone (report; the budget is G2-3's acceptance): median, p95, max, room sizes.
{
  const times = [], sizes = [];
  for (const r of rooms.filter((_, i) => i % 3 === 0)) {
    const m = measureRoom(r.input), c = structuredClone(m); delete c.checks;
    const s = performance.now(); validate(c); times.push(performance.now() - s);
    sizes.push(quantities(m).size);
  }
  times.sort((a, b) => a - b); sizes.sort((a, b) => a - b);
  const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  console.log(`G2-1 validation time per room (ms): median ${q(times, 0.5).toFixed(3)}, p95 ${q(times, 0.95).toFixed(3)}, max ${times[times.length - 1].toFixed(3)} over ${times.length} rooms; quantities per room median ${q(sizes, 0.5)}, max ${sizes[sizes.length - 1]}; node ${process.version} ${process.platform}/${process.arch}`);
  ok(times.length > 1000, "timing sample");
}

console.log(`geo G2-1 runtime validation: ${n} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s — ${stats.rooms} rooms, 0 false alarms, ${stats.rounded} roundings, ${stats.unsupported} quantities unavailable by the approved rules (not failures); ${Object.keys(FAULTS).length + Object.keys(FAULTS_NICHE).length} faults caught; every mutant caught`);
