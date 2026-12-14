// QuoteMaister Geometry Engine v2 — Stage C3b.1 tests: the vertical faces of partitions, openings and hidden strips
// subtracted as one union, glass faces apart (owner, 13 December 2026; plan: issue #36).
// Every expected number comes from the independent face oracle (tests/unit/geo/faceOracle.mjs: Euclidean edge
// lengths of the oracle's measured pieces, inclusion–exclusion unions in exact rationals, its own contact test) on top
// of the C3a / C3a.1 / C3a.2 oracles, or is worked out by hand.
//   1. hand goldens   2. boundaries   3. order / ID independence   4. random rooms (≥ 5000)   5. migrated rooms
//   6. statuses from the record   7. mutants   8. report
import assert from "node:assert/strict";
import { measureRoom } from "../../lib/geo/measure/index.ts";
import { validate } from "../../lib/geo/check.ts";
import { migrateRoom } from "../../lib/geo/migrate/migrate.ts";
import { generator } from "./geo/legacyGen.mjs";
import { coverageEffects, outOfRange } from "./geo/measureOracle.mjs";
import { partitionOracle, junctionOracle, partitionCoverage } from "./geo/partitionOracle.mjs";
import { resolveOracle, certOf } from "./geo/junctionOracle.mjs";
import { faceOracle } from "./geo/faceOracle.mjs";
import { partitionFaces } from "../../lib/geo/measure/faces.ts";
import { junctionRooms } from "./geo/junctionGen.mjs";
import { tUnsureOf } from "./geo/tUnsure.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const NOW = "2026-12-13T19:00:00Z";
const cover = { kind: {}, code: {}, status: {}, mutants: {}, boundary: [] };
const hit = (bag, k, by = 1) => { bag[k] = (bag[k] ?? 0) + by; };
const roundTrip = x => JSON.parse(JSON.stringify(x));
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
const room = (pts, parts = [], H = 96) => ({ version: 2, height: H, walls: pts.map((a, i) => ({ id: `w${i}`, a: { x: a[0], y: a[1] }, b: { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] } })), openings: [], partitions: parts });
const R = [[0, 0], [120, 0], [120, 96], [0, 96]];
const part = (id, a, b, thickness = 4, extra = {}) => ({ id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness, ...extra });
const worst = (...s) => (s.includes("unavailable") ? "unavailable" : s.includes("provisional") ? "provisional" : "exact");
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const codes = q => q.reasons.map(r => r.code);

function oracleOf(geo, ctx = {}) {
  const O = geo.partitions.map(p => partitionOracle(geo, p)), pairs = [], amb = new Set();
  for (let i = 0; i < O.length; i++) for (let j = i + 1; j < O.length; j++) {
    if (O[i].problems.length || O[j].problems.length) continue;
    const k = junctionOracle(O[i], O[j]);
    if (k.ambiguous) { amb.add(i).add(j); continue; }
    if (k.kind !== "separated") pairs.push({ i, j, kind: k.kind });
  }
  const cert = certOf(geo, ctx), X = resolveOracle(geo, O, pairs, cert);
  return { O, amb, X, tU: tUnsureOf(X, cert) };
}
const qv = (v, q, label, x, st) => {
  if (q.status !== st) v.push(`${label}: status ${q.status} ≠ ${st} (${codes(q)})`);
  if (q.status === "unavailable" ? q.value !== null : typeof q.value !== "number") v.push(`${label}: value with status ${q.status}`);
  if (q.status !== "exact" && !q.reasons.length) v.push(`${label}: no reason`);
  if (q.status === "exact" && q.reasons.length) v.push(`${label}: exact with reasons`);
  if (q.value !== null && x !== null && x !== undefined && !near(q.value, x, 1e-9)) v.push(`${label}: ${q.value} ≠ ${x}`);
};

/** The full C3b.1 check. ctx as in the C3a tests: { base, height, tray, cov }. The effective footprint's own status is
 *  checked by the C3a.1 suite; here the faces rest on it. */
function check(m, geo, ctx = {}, note = true) {
  const v = [];
  const base = ctx.base ?? "exact", hgt = ctx.height ?? "exact", tray = ctx.tray ?? "exact";
  const cov = ctx.cov ?? { per: new Map(), missing: false };
  if (m.partitions.length !== geo.partitions.length) return ["partitions: count"];
  const { O, X, amb, tU } = oracleOf(geo, ctx), H = geo.height;
  const sums = { false: { gross: 0, union: 0, net: 0, st: { gross: [], union: [], net: [] } }, true: { gross: 0, union: 0, net: 0, st: { gross: [], union: [], net: [] } } };
  m.partitions.forEach((pm, i) => {
    const p = geo.partitions[i], o = O[i], x = X.per[i], tag = `partition ${p.id}`, glass = p.glass !== undefined;
    if (pm.faces.length !== 2 || pm.faces[0].face !== 1 || pm.faces[1].face !== -1) { v.push(`${tag}: faces +1, −1`); return; }
    for (const f of pm.faces) { for (const k of ["gross", "union", "net"]) sums[f.glass].st[k].push(f[k].status); if (f.gross.value !== null) sums[f.glass].gross += f.gross.value; if (f.union.value !== null) sums[f.glass].union += f.union.value; if (f.net.value !== null) sums[f.glass].net += f.net.value; }
    if (pm.faces.some(f => f.glass !== glass)) v.push(`${tag}: glass flag`);
    // niche: the opening is known, its inner surfaces never (no depth in the model)
    if (!!p.niche !== !!pm.niche) v.push(`${tag}: niche presence`);
    if (p.niche && pm.niche) {
      const nst = o.problems.length ? "unavailable" : worst(base, cov.per.has(p.id) ? "provisional" : "exact");
      qv(v, pm.niche.opening, `${tag}.niche.opening`, nst === "unavailable" ? null : p.niche.width * p.niche.height, nst);
      if (pm.niche.inner.status !== "unavailable" || pm.niche.inner.value !== null || !codes(pm.niche.inner).includes("niche-depth-unknown")) v.push(`${tag}: niche inner must be unavailable (no depth)`);
    }
    if (amb.has(i)) { hit(cover.kind, "ambiguous (skipped)"); return; }
    const effSt = pm.effective.area.status, fo = effSt === "unavailable" ? null : faceOracle(geo, O, X, i);
    if (effSt !== "unavailable" && !fo) { v.push(`${tag}: effective area without pieces`); return; }
    const full = p.height === undefined || p.height >= H - 1e-6, topSt = full || p.float !== undefined ? worst(hgt, tray) : "exact";
    const others = [...x.unknownCodes].filter(c => c !== "junction-contact-face");
    // a side-by-side contact (C3a "face" pair) no face locates keeps both faces unavailable (safety net)
    const facePartners = fo ? [...X.pairs.entries()].filter(([key, w]) => w.kind === "face" && key.split("|").map(Number).includes(i)).map(([key]) => { const [a, b2] = key.split("|").map(Number); return geo.partitions[a === i ? b2 : a].id; }) : [];
    const lost = facePartners.filter(id => !fo.some(f => f.touching.includes(id)));
    if (lost.length) others.push("junction-contact-face");
    pm.faces.forEach((f, k) => {
      const w = fo?.[k], ft = `${tag} face ${f.face > 0 ? "+" : "−"}`;
      if (!w) { for (const q of ["gross", "union", "overlap", "net"]) qv(v, f[q], `${ft}.${q}`, null, "unavailable"); if (note) hit(cover.status, "face/unavailable (no footprint)"); return; }
      // C3b.2 Q1: the butting side of an uncertain snapped T loses every face; the main the face carrying its strip
      const trimU = tU.some(t => t.kind === "t" && t.butting === p.id), stripU = tU.some(t => t.main === p.id && pm.hidden.strips.some(s => s.face === f.face && s.by === t.butting))
        || pm.hidden.strips.some(s => s.face === f.face && !X.per[geo.partitions.findIndex(q => q.id === s.by)].pieces);   // C3b.2: a strip by a partner with no measured outline
      const gSt = worst(effSt, topSt, trimU ? "unavailable" : "exact");
      qv(v, f.gross, `${ft}.gross`, gSt === "unavailable" ? null : w.gross, gSt);
      const stripSt = pm.hidden.strips.filter(s => s.face === f.face).map(s => s.area.status);
      const sSt = worst(gSt, ...stripSt, others.length || w.contact || w.outside || stripU ? "unavailable" : "exact");
      qv(v, f.union, `${ft}.union`, sSt === "unavailable" ? null : w.union, sSt);
      qv(v, f.overlap, `${ft}.overlap`, sSt === "unavailable" ? null : w.overlap, sSt);
      qv(v, f.net, `${ft}.net`, sSt === "unavailable" ? null : w.net, sSt);
      const want = new Set([...(w.contact ? [w.contact] : []), ...(w.outside ? ["face-opening-outside"] : [])]);
      const got = new Set(codes(f.net).filter(c => ["partition-wall-face", "face-contact-unmodelled", "face-opening-outside"].includes(c)));
      if ([...want].sort().join() !== [...got].sort().join()) v.push(`${ft}: contact / outside codes ${[...got]} ≠ ${[...want]}`);
      // nominal and actual shown apart; nothing subtracted twice
      const ws = [...w.items].sort((a, b) => a.kind.localeCompare(b.kind) || String(a.by).localeCompare(String(b.by))), gs = [...f.items].sort((a, b) => a.kind.localeCompare(b.kind) || String(a.by).localeCompare(String(b.by)));
      if (ws.length !== gs.length) v.push(`${ft}: ${gs.length} items ≠ ${ws.length}`);
      else gs.forEach((it, t) => { if (it.kind !== ws[t].kind || it.by !== ws[t].by || !near(it.nominal, ws[t].nominal) || !near(it.inFace, ws[t].inFace, 1e-8)) v.push(`${ft}: item ${JSON.stringify(it)} ≠ ${JSON.stringify(ws[t])}`); });
      if (f.union.value !== null) {
        const sumIn = f.items.reduce((t, it) => t + it.inFace, 0);
        if (f.union.value > sumIn + 1e-7 || f.overlap.value < -1e-9 || !near(f.overlap.value, sumIn - f.union.value, 1e-7)) v.push(`${ft}: union / overlap identity`);
        if (f.items.some(it => it.inFace > it.nominal + 1e-7)) v.push(`${ft}: in-face larger than nominal`);
        if (!near(f.net.value, Math.max(0, f.gross.value - f.union.value), 1e-9) || f.net.value < 0) v.push(`${ft}: net ≠ gross − union`);
      }
      if (note) {
        hit(cover.status, `face/${f.net.status}`);
        for (const c of new Set(codes(f.net))) if (f.net.status !== "exact") hit(cover.code, c);
        if (w.items.length > 1) hit(cover.kind, "face with several subtractions");
        if (w.overlap > 1e-9) hit(cover.kind, "overlap subtracted once");
        if (x.pieces.length > 1) hit(cover.kind, "face of a split partition");
        if (x.trims.length) hit(cover.kind, "face of a trimmed partition");
        if (w.contact) hit(cover.kind, `contact ${w.contact}`);
        if (lost.length) hit(cover.kind, "contact kept on both faces (face not told)");
        if (w.outside) hit(cover.kind, "opening outside the face");
        if (glass) hit(cover.kind, "glass face");
      }
    });
  });
  // room sums: finish and glass kept apart, faces only — never presented as the full partition surface total
  const pf = m.partitionFaces;
  if (pf.scope !== "faces") v.push("partitionFaces scope");
  for (const gl of [false, true]) {
    const s = sums[gl], q = gl ? pf.glass : pf.finish;
    for (const k of ["gross", "union", "net"]) { const st = worst(base, cov.missing ? "provisional" : "exact", ...s.st[k]); if (q[k].status !== st && !(q[k].status === "unavailable" && st === "unavailable")) v.push(`${gl ? "glass" : "finish"}.${k}: status ${q[k].status} ≠ ${st}`); if (q[k].value !== null && !near(q[k].value, s[k], 1e-9)) v.push(`${gl ? "glass" : "finish"}.${k}: ${q[k].value} ≠ ${s[k]}`); }
  }
  if ("partitionSurfaces" in m.later) v.push("partitionSurfaces is measured since C3b.2, not planned");
  if (JSON.stringify(roundTrip(m)) !== JSON.stringify(m)) v.push("JSON round trip");
  return v;
}
const face = (m, id, k) => m.partitions.find(p => p.id === id).faces[k === 1 ? 0 : 1];
const vals = f => [f.gross.value, f.union.value, f.net.value, f.net.status];

// ---------------------------------------------------------------------------------------------------------------
// 1. Hand goldens.
{
  const gold = (label, g, ctx = {}) => { const m = measureRoom({ geo: deepFreeze(roundTrip(g)) }); eq(check(m, g, ctx), [], label); return m; };
  // a 48"-long, 42"-high partition from the wall: each face 48 × 42 = 2016 (the end on the wall has no face area)
  let m = gold("low", room(R, [part("P", [60, 0], [60, 48], 4, { height: 42 })]));
  eq(vals(face(m, "P", 1)), [2016, 0, 2016, "exact"], "low: + face 2016"); eq(vals(face(m, "P", -1)), [2016, 0, 2016, "exact"], "low: − face 2016");
  // full height wall to wall 96 × 96 = 9216 per face; doorway 30 × 80 = 2400 on both faces, niche 10 × 20 = 200 on + only
  m = gold("door + niche", room(R, [part("P", [60, 0], [60, 96], 4, { door: { offset: 10, width: 30, height: 80 }, niche: { offset: 50, width: 10, height: 20, sill: 30, side: 1 } })]));
  eq(vals(face(m, "P", 1)), [9216, 2600, 6616, "exact"], "door + niche: + face"); eq(vals(face(m, "P", -1)), [9216, 2400, 6816, "exact"], "door + niche: − face (no niche)");
  eq(m.partitions[0].niche.opening.value, 200, "niche opening 200"); eq(m.partitions[0].niche.inner.status, "unavailable", "niche inner unavailable");
  eq(m.partitionFaces.finish.net.value, 6616 + 6816, "finish net = both faces");
  // T: B butts P's + face (x 58…62 … P's face is at x 58 for side −? P runs +y: its + face (left normal −x) is at x 58)
  m = gold("T", room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48])]));
  const sP = m.partitions[0].faces.find(f => f.items.some(it => it.kind === "strip"));
  ok(!!sP && sP.items[0].inFace === 384 && sP.union.value === 384 && sP.net.value === 9216 - 384, "T: the main's face loses the 4 × 96 strip once");
  ok(m.partitions[0].faces.filter(f => f.items.length).length === 1, "T: strip on one face only");
  eq([face(m, "B", 1).gross.value, face(m, "B", -1).gross.value], [58 * 96, 58 * 96], "T: B trimmed to P's face: 58 × 96 each face");
  // L corner: A (20,20)→(20,80), B (20,80)→(80,80): outer faces 62 long, inner 58 → 5952 / 5568
  m = gold("L", room(R, [part("A", [20, 20], [20, 80]), part("B", [20, 80], [80, 80])]));
  eq([face(m, "A", 1).gross.value, face(m, "A", -1).gross.value].sort((a, b) => a - b), [5568, 5952], "L: A outer 62 × 96, inner 58 × 96");
  // X: A full height runs through, B 42" high is split: A's faces each lose a 4 × 42 = 168 strip; B's pieces 58 + 58 long
  m = gold("X", room(R, [part("A", [60, 0], [60, 96]), part("B", [0, 48], [120, 48], 4, { height: 42 })]));
  eq([face(m, "A", 1).union.value, face(m, "A", -1).union.value], [168, 168], "X: A loses 168 on each face");
  eq([face(m, "B", 1).gross.value, face(m, "B", -1).gross.value], [116 * 42, 116 * 42], "X: B's two pieces 2 × 58 × 42 per face");
  // a partition flush with a room wall: that face is not a finish surface the model knows → only that face unavailable
  m = gold("along wall", room(R, [part("P", [2, 10], [2, 80])]));
  const wf = m.partitions[0].faces.find(f => codes(f.net).includes("partition-wall-face")), of = m.partitions[0].faces.find(f => f !== wf);
  ok(!!wf && wf.net.status === "unavailable" && of.net.status === "exact" && of.net.value === 70 * 96, "along wall: one face unavailable, the other exact 70 × 96");
  ok(wf.gross.status === "exact", "along wall: the face's gross stays exact (only the dependent net is unknown)");
  // two partitions side by side touching along their length: the touching faces unavailable, the outer faces exact
  m = gold("side by side", room(R, [part("A", [20, 20], [20, 80]), part("B", [24, 30], [24, 70])]));
  eq(m.partitions.map(p => p.faces.map(f => f.net.status)), [["exact", "unavailable"], ["unavailable", "exact"]], "side by side: inner faces unavailable");
  // apart in height: a 40" partition next to a hanging one from 60": no contact
  m = gold("apart in height", room(R, [part("A", [20, 20], [20, 80], 4, { height: 40 }), part("B", [24, 30], [24, 70], 4, { height: 96, float: 36 })]));
  ok(m.partitions.every(p => p.faces.every(f => !codes(f.net).includes("face-contact-unmodelled"))), "apart in height: no contact");
  // glass: its faces are counted apart, never in the finish surfaces
  m = gold("glass", room(R, [part("G", [60, 0], [60, 48], 0.5, { glass: "panel" }), part("P", [0, 60], [40, 60])]));
  eq([m.partitionFaces.glass.gross.value, m.partitionFaces.finish.gross.value], [2 * 48 * 96, 2 * 40 * 96], "glass apart from finish");
  // default room height: full-height faces provisional, a low partition's faces exact
  m = gold("default height", room(R, [part("P", [60, 0], [60, 96]), part("Q", [0, 70], [40, 70], 4, { height: 40 })]));
  ok(face(m, "P", 1).gross.status === "exact", "geometry-only input: exact (statuses come from the record)");
  // Codex C3b.1-1: a butting partition whose doorway takes its whole contact is resolved (nothing hidden): not a contact
  m = gold("butt fully in a doorway", room(R, [part("M", [60, 0], [60, 96]), part("B", [0, 48], [58, 48], 4, { height: 40, door: { offset: 38, width: 20, height: 40 } })]));
  ok(m.partitions[0].faces.every(f => f.net.status === "exact" && f.net.value === 9216) && m.partitionFaces.finish.net.status === "exact", "butt fully in a doorway: M's faces exact 9216");
  // Codex C3b.1-2: nearly parallel faces of different lengths — the contact is found from both sides, never falsely exact
  m = gold("near-parallel contact", room(R, [part("A", [20, 10], [20, 86]), part("B", [23.9999995, 40], [24.0000005, 56])]));
  ok(face(m, "A", -1).net.status === "unavailable" && face(m, "B", 1).net.status === "unavailable", `near-parallel contact: both touching faces unavailable (${JSON.stringify(m.partitions.map(p => p.faces.map(f => f.net.status)))})`);
  ok(face(m, "A", 1).net.status === "exact" && face(m, "B", -1).net.status === "exact", "near-parallel contact: the outer faces exact");
  // doorway and a strip on the same face, apart: union = 2400 + 4 × 40 on that face, 2400 on the other
  m = gold("door and a strip", room(R, [part("P", [60, 0], [60, 96], 4, { door: { offset: 40, width: 30, height: 80 } }), part("B", [0, 10], [58, 10], 4, { height: 40 })]));
  eq(m.partitions[0].faces.map(f => f.union.value).sort((a, b) => a - b), [2400, 2560], "door and a strip: 2400 / 2560");
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Boundaries.
{
  const b = (label, g, test) => { const m = measureRoom({ geo: g }); eq(check(m, g), [], label); ok(test(m), label); cover.boundary.push(label); };
  const P = extra => [part("P", [60, 0], [60, 96], 4, extra)];
  b("door at the face's end (0)", room(R, P({ door: { offset: 0, width: 30, height: 80 } })), m => m.partitions[0].faces.every(f => f.net.status === "exact" && f.union.value === 2400));
  b("door at the far end (96)", room(R, P({ door: { offset: 66, width: 30, height: 80 } })), m => m.partitions[0].faces.every(f => f.net.status === "exact"));
  b("door full height", room(R, P({ door: { offset: 10, width: 30, height: 96 } })), m => m.partitions[0].faces.every(f => f.union.value === 2880));
  b("door taller than the partition clipped to its top", room(R, [part("P", [60, 0], [60, 96], 4, { height: 70, door: { offset: 10, width: 30, height: 70 } })]), m => m.partitions[0].faces.every(f => f.union.value === 2100));
  b("niche to the top", room(R, P({ niche: { offset: 20, width: 10, height: 16, sill: 80, side: -1 } })), m => face(m, "P", -1).union.value === 160 && face(m, "P", 1).union.value === 0);
  { const g = room(R, P({ niche: { offset: 20, width: 10, height: 16.000002, sill: 80, side: 1 } })), m = measureRoom({ geo: g });
    ok(validate(g).includes("P:niche-taller-than-partition") && m.status === "unavailable" && m.partitions.length === 0 && m.partitionFaces.finish.net.status === "unavailable", "niche 2e-6 above the top: refused by validation, never clipped"); cover.boundary.push("niche 2e-6 above the top: refused"); }
  // an opening outside the measured stretch of a face (defensive: C3a.1 / C3a.2 refuse doorways and niches at a cut, so
  // the engine is called directly with a piece shorter than the drawn partition): reported, never clipped
  { const pp = part("P", [60, 0], [60, 96], 4, { door: { offset: 50, width: 30, height: 80 } }), piece = [{ x: 62, y: 0 }, { x: 62, y: 60 }, { x: 58, y: 60 }, { x: 58, y: 0 }];
    const fs = partitionFaces(pp, [piece], 0, 96, [], [], []);
    ok(fs.every(f => f.outside && f.gross === 60 * 96 && f.items[0].nominal === 2400 && f.items[0].inFace === 10 * 80), "door past the piece's end: outside reported, nominal 2400 kept apart from 800 in the face");
    const fs2 = partitionFaces({ ...pp, door: { offset: 30.0000005, width: 30, height: 80 } }, [piece], 0, 96, [], [], []);
    ok(fs2.every(f => !f.outside), "5e-7 past the end: within the tolerance"); cover.boundary.push("opening outside a measured piece: reported"); }
  b("niche 5e-7 above the top: tolerance", room(R, P({ niche: { offset: 20, width: 10, height: 16.0000005, sill: 80, side: 1 } })), m => face(m, "P", 1).net.status === "exact");
  b("door overlapping the niche: union", room(R, P({ door: { offset: 10, width: 30, height: 80 }, niche: { offset: 30, width: 20, height: 20, sill: 30, side: 1 } })), m => face(m, "P", 1).union.value === 2400 + 200 && near(face(m, "P", 1).overlap.value, 200));
  b("niche on a split piece's cut zone", room(R, [part("A", [60, 0], [60, 96]), part("B", [0, 48], [120, 48], 4, { height: 42, niche: { offset: 56, width: 10, height: 10, sill: 10, side: 1 } })]), m => m.partitions[1].reasons.length > 0 || m.partitions[1].faces[0].net.status !== "exact");
  b("partition 1e-5 off a wall: no wall contact", room(R, [part("P", [2.00001, 10], [2.00001, 80])]), m => m.partitions[0].faces.every(f => !codes(f.net).includes("partition-wall-face")));
  b("partition exactly on a wall line", room(R, [part("P", [2, 10], [2, 80])]), m => m.partitions[0].faces.some(f => codes(f.net).includes("partition-wall-face")));
  b("touching only at a corner point: no contact", room(R, [part("A", [20, 20], [20, 50]), part("B", [24, 50], [24, 80])]), m => m.partitions.every(p => p.faces.every(f => !codes(f.net).includes("face-contact-unmodelled"))));
  b("oblique partition: face = edge length", room(R, [part("P", [10, 10], [70, 90], 4, { height: 50 })]), m => m.partitions[0].faces.every(f => near(f.gross.value, 100 * 50)));
  b("hanging partition (float): faces from its bottom", room(R, [part("P", [60, 0], [60, 96], 4, { height: 96, float: 30 })]), m => m.partitions[0].faces.every(f => f.gross.value === 96 * 30));
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Order / ID independence: reversed partitions, new IDs → the same faces for the same partition.
function permuted(g, r) {
  const ids = g.partitions.map((_, i) => `z${(i * 7 + 3) % 97}-${Math.floor(r() * 1e6)}`);
  return { ...g, partitions: g.partitions.map((p, i) => ({ ...p, id: ids[i] })).reverse() };
}
function sameFaces(m, m2, g) {
  const v = [], k = g.partitions.length;
  m.partitions.forEach((p, i) => {
    const q = m2.partitions[k - 1 - i];
    p.faces.forEach((f, t) => { const h = q.faces[t]; for (const key of ["gross", "union", "net"]) if (f[key].status !== h[key].status || (f[key].value === null) !== (h[key].value === null) || (f[key].value !== null && !near(f[key].value, h[key].value, 1e-9))) v.push(`${p.id} face ${f.face} ${key}`); });
  });
  return v;
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Random rooms (≥ 5000).
const G = junctionRooms(20261216);
const rs = { measured: 0, invalid: 0, partitions: 0, permuted: 0, migrated: 0, migratedParts: 0 };
const samples = [], msamples = [];
while (rs.measured < 5000) {
  const g = G.randomRoom();
  if (validate(g).length) { rs.invalid++; continue; }
  const frozen = deepFreeze(roundTrip(g)), m = measureRoom({ geo: frozen });
  const v = check(m, g);
  if (v.length) assert.fail(`random room ${JSON.stringify(g)}: ${v.slice(0, 6).join(", ")}`);
  n++; rs.measured++; rs.partitions += g.partitions.length;
  if (rs.measured % 5 === 0) {
    const g2 = permuted(g, G.rnd);
    if (!validate(g2).length) { const d = sameFaces(m, measureRoom({ geo: g2 }), g); if (d.length) assert.fail(`order / ID dependence ${JSON.stringify(g)}: ${d.slice(0, 3)}`); n++; rs.permuted++; }
  }
  if (samples.length < 600) samples.push({ g, m });
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Migrated rooms with partitions and 6. statuses from the record.
const legacy = (extra = {}) => ({ id: "r", name: "Room", length: "120", width: "96", height: "96", openings: [], photos: [], notes: "", ...extra });
function migrated(rooms, id = "r", choose = q => q.options[0]) {
  const s = { id: "s", rooms }, d = {};
  for (let i = 0; i < 40; i++) {
    const r = migrateRoom(s, id, { decisions: d });
    if (r.status === "needs-decision") { for (const q of r.questions) if (!(q.id in d)) d[q.id] = choose(q); continue; }
    if (r.status !== "ready") return null;
    return migrateRoom(s, id, { decisions: d, confirm: { token: r.token, payload: { record: r.record, preview: r.preview } }, now: NOW }).survey;
  }
  return null;
}
const recOf = (s, id = "r") => s.rooms.find(r => r.id === id).geo;
const ctxOf = (rec, lr, flags = {}) => { const eff = coverageEffects(rec, lr); return { base: flags.edited || flags.stale ? "provisional" : "exact", height: eff.height.length ? "provisional" : "exact", tray: eff.ceiling.length ? "provisional" : "exact", cov: partitionCoverage(rec, rec.geo) }; };
{
  const LG = generator(20261216);
  let seen = 0;
  while (rs.migratedParts < 1500 && seen < 60000) {
    const s0 = LG.survey();
    for (const r of s0.rooms) {
      seen++;
      if (!r || typeof r.id !== "string" || !r.id || s0.rooms.filter(x => x?.id === r.id).length > 1 || !r.walls) continue;
      const s = migrated(s0.rooms, r.id); if (!s) continue;
      const rec = recOf(s, r.id), g = rec.geo, m = measureRoom({ survey: s, roomId: r.id });
      if (validate(g).length || outOfRange(g)) continue;
      const ctx = ctxOf(rec, s.rooms.find(x => x.id === r.id)), v = check(m, g, ctx);
      if (v.length) assert.fail(`migrated room ${r.id}: ${v.slice(0, 6).join(", ")}`);
      if (msamples.length < 400 && m.partitions.some(p => p.faces.some(f => f.net.status === "provisional"))) msamples.push({ g, m, ctx });
      n++; rs.migrated++; rs.migratedParts += g.partitions.length;
    }
  }
  ok(rs.migratedParts >= 1000, `migrated partitions (${rs.migratedParts})`);
  // default room height → full-height faces provisional, a low partition's faces exact
  const dh = migrated([legacy({ height: "", walls: [{ id: "a", x1: 60, y1: 0, x2: 60, y2: 96, th: 4 }, { id: "b", x1: 0, y1: 70, x2: 40, y2: 70, th: 4, h: 40 }] })]);
  ok(!!dh, "default height: migrated");
  { const md = measureRoom({ survey: dh, roomId: "r" }); eq(check(md, recOf(dh).geo, ctxOf(recOf(dh), dh.rooms[0])), [], "default height");
    ok(md.partitions[0].faces.every(f => f.gross.status === "provisional" && codes(f.gross).includes("height-default")), "default height: full-height faces provisional");
    ok(md.partitions[1].faces.every(f => f.gross.status === "exact"), "default height: the 40\" partition's faces exact");
    ok(md.partitionFaces.finish.net.status === "provisional", "default height: finish total provisional, not exact"); }
  // a glass door the old app had (not migrated) is not a confirmed absence: the partition is provisional, so are its faces
  const gd = migrated([legacy({ walls: [{ id: "a", x1: 60, y1: 0, x2: 60, y2: 96, th: 4, glassTop: true }] })]);
  if (gd) { const mg = measureRoom({ survey: gd, roomId: "r" }); eq(check(mg, recOf(gd).geo, ctxOf(recOf(gd), gd.rooms[0])), [], "part not migrated");
    ok(mg.partitions[0].faces.every(f => f.net.status !== "exact"), "a part not migrated: faces never exact"); ok(mg.partitionFaces.finish.net.status !== "exact", "nor the total"); }
  // an edited record: everything provisional
  const ed = migrated([legacy({ walls: [{ id: "a", x1: 60, y1: 0, x2: 60, y2: 96, th: 4 }] })]);
  if (ed) { ed.rooms[0].geo.geo.partitions[0].thickness = 5; const me = measureRoom({ survey: ed, roomId: "r" }); eq(check(me, recOf(ed).geo, { ...ctxOf(recOf(ed), ed.rooms[0]), base: "provisional" }), [], "edited record"); ok(me.partitions[0].faces.every(f => f.gross.status === "provisional" && codes(f.gross).includes("record-edited")), "edited record: faces provisional (record-edited)"); }
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Mutants.
{
  const pick1 = (m, f) => m.partitions.find(f);
  const has = f => samples.filter(s => s.m.partitions.some(f));
  const doorP = p => p.faces.every(f => f.items.some(it => it.kind === "doorway") && f.net.value !== null);
  const nicheP = p => p.niche && p.faces.some(f => f.items.some(it => it.kind === "niche") && f.net.value !== null);
  const stripP = p => p.faces.some(f => f.items.some(it => it.kind === "strip") && f.net.value !== null);
  const overP = p => p.faces.some(f => f.overlap.value > 1e-6);
  const splitP = p => (p.effective.pieces?.length ?? 0) > 1 && p.faces[0].gross.value !== null;
  const glassS = samples.filter(s => s.m.partitions.some(p => p.glass && p.faces[0].gross.value !== null));
  const gold = ps => { const g = room(R, ps); return { g, m: measureRoom({ geo: g }) }; };
  const wallG = gold([part("P", [2, 10], [2, 80])]), oblG = gold([part("P", [10, 10], [70, 90], 4, { height: 50 })]);
  const sub = (f, by) => { f.union.value += by; f.net.value -= by; };
  const mutants = {
    "doorway on one face only": [has(doorP), m => { const f = pick1(m, doorP).faces[1]; const d = f.items.find(it => it.kind === "doorway"); f.items = f.items.filter(it => it !== d); sub(f, -d.inFace); }],
    "niche on both faces": [has(nicheP), m => { const p = pick1(m, nicheP), f = p.faces.find(x => !x.items.some(it => it.kind === "niche")); if (!f || f.net.value === null) return false; f.items.push({ kind: "niche", by: null, nominal: p.niche.opening.value, inFace: p.niche.opening.value }); sub(f, p.niche.opening.value); }],
    "strip on both faces": [has(stripP), m => { const p = pick1(m, stripP), f = p.faces.find(x => !x.items.some(it => it.kind === "strip")); if (!f || f.net.value === null) return false; const st = p.faces.flatMap(x => x.items).find(it => it.kind === "strip"); f.items.push({ ...st }); sub(f, st.inFace); }],
    "union replaced by the sum": [has(overP), m => { const f = pick1(m, overP).faces.find(x => x.overlap.value > 1e-6); sub(f, f.overlap.value); f.overlap.value = 0; }],
    "glass counted as finish": [glassS, m => { const p = pick1(m, x => x.glass && x.faces[0].gross.value !== null); m.partitionFaces.finish.gross.value += p.faces[0].gross.value; }],
    "glass flag dropped": [glassS, m => { pick1(m, x => x.glass).faces[0].glass = false; }],
    "niche inner surfaces valued": [has(p => !!p.niche), m => { const p = pick1(m, x => !!x.niche); p.niche.inner = { value: p.niche.opening.value, unit: "sqin", status: "exact", reasons: [], sources: [] }; }],
    "face of a split partition from its drawn length": [has(splitP), (m, g) => { const p = pick1(m, splitP), gp = g.partitions.find(x => x.id === p.id); p.faces[0].gross.value = Math.hypot(gp.b.x - gp.a.x, gp.b.y - gp.a.y) * (p.top.value - p.bottom.value); }],
    "oblique face measured as its 90° projection": [[oblG], m => { const f = m.partitions[0].faces[0]; f.gross.value = 60 * 50; f.net.value = 60 * 50; }],
    "wall face treated as finish": [[wallG], m => { const f = m.partitions[0].faces.find(x => codes(x.net).includes("partition-wall-face")); f.net = { ...f.net, value: f.gross.value, status: "exact", reasons: [] }; }],
    "faces-only figure presented as planned total": [samples, m => { m.later.partitionSurfaces = { ...m.partitionFaces.finish.net }; }],
    "uncertain face made exact": [msamples, m => { const f = pick1(m, p => p.faces.some(x => x.net.status === "provisional")).faces.find(x => x.net.status === "provisional"); f.net = { ...f.net, status: "exact", reasons: [] }; }],
    "contact on an untold face dropped": [has(p => p.faces.some(f => codes(f.net).includes("junction-contact-face"))), m => { const f = pick1(m, p => p.faces.some(x => codes(x.net).includes("junction-contact-face"))).faces.find(x => codes(x.net).includes("junction-contact-face")); f.net = { ...f.net, value: f.gross.value, status: "exact", reasons: [] }; }],
    "resolved butt in a doorway taken as a contact": [[gold([part("M", [60, 0], [60, 96]), part("B", [0, 48], [58, 48], 4, { height: 40, door: { offset: 38, width: 20, height: 40 } })])], m => { const f = m.partitions[0].faces[0]; f.net = { ...f.net, value: null, status: "unavailable", reasons: [{ code: "face-contact-unmodelled", text: "" }] }; }],
    "overlap not shown": [has(overP), m => { pick1(m, overP).faces.find(x => x.overlap.value > 1e-6).overlap.value = 0; }],
    "in-face area replaced by the nominal": [has(p => p.faces.some(f => f.items.some(it => it.nominal - it.inFace > 1e-6))), m => { const it = m.partitions.flatMap(p => p.faces.flatMap(f => f.items)).find(x => x.nominal - x.inFace > 1e-6); it.inFace = it.nominal; }],
  };
  for (const [name, [pool, mut]] of Object.entries(mutants)) {
    let tried = 0, caught = 0;
    for (const smp of pool.slice(0, 200)) {
      const m = roundTrip(smp.m);
      if (mut(m, smp.g) === false) continue;
      tried++;
      if (check(m, smp.g, smp.ctx ?? {}, false).length) caught++;
    }
    cover.mutants[name] = `${caught}/${tried}`;
    ok(tried > 0 && caught === tried, `mutant "${name}" caught ${caught}/${tried}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Report.
const fmt = o => Object.entries(o).sort().map(([k, v]) => `${k} ${v}`).join(", ");
console.log(`geo stage C3b.1: ${rs.measured} random rooms (${rs.partitions} partitions; ${rs.invalid} generated invalid skipped; ${rs.permuted} re-measured reversed / renamed); ${rs.migrated} migrated rooms (${rs.migratedParts} partitions)`);
console.log(`geo stage C3b.1: faces — ${fmt(cover.kind)}`);
console.log(`geo stage C3b.1: reasons on faces not exact — ${fmt(cover.code)}`);
console.log(`geo stage C3b.1: statuses — ${fmt(cover.status)}`);
console.log(`geo stage C3b.1: boundaries — ${cover.boundary.length}: ${cover.boundary.join("; ")}`);
console.log(`geo stage C3b.1: mutants — ${fmt(cover.mutants)}`);
console.log(`geo stage C3b.1: ${n} checks passed`);
