// QuoteMaister Geometry Engine v2 — Stage C3b.2 tests: ends, tops, bottoms, reveals, glass edges and totals of
// partitions (owner, 13 December 2026; plan and decisions Q1–Q4: issue #36).
// Every expected number comes from the independent 3D oracle (tests/unit/geo/surfaceOracle.mjs: solids minus doorway
// boxes, every boundary face enumerated, coverage by floor / ceiling / walls / other solids found geometrically, exact
// rationals) on top of the C3a / C3a.1 / C3a.2 oracles, or is worked out by hand.
//   1. hand goldens   2. boundaries   3. order / ID independence   4. random rooms (≥ 5000)   5. migrated rooms
//   6. statuses from the record   7. mutants   8. report
import assert from "node:assert/strict";
import { measureRoom } from "../../lib/geo/measure/index.ts";
import { validate } from "../../lib/geo/check.ts";
import { migrateRoom } from "../../lib/geo/migrate/migrate.ts";
import { generator } from "./geo/legacyGen.mjs";
import { coverageEffects, outOfRange } from "./geo/measureOracle.mjs";
import { partitionOracle, junctionOracle, partitionCoverage, convexOverlap } from "./geo/partitionOracle.mjs";
import { Q } from "./geo/measureOracle.mjs";
import { resolveOracle, certOf } from "./geo/junctionOracle.mjs";
import { surfaceOracle } from "./geo/surfaceOracle.mjs";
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
const near = (a, b, tol = 1e-7) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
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
  return { O, amb, X, cert, tU: tUnsureOf(X, cert), S: surfaceOracle(geo, O, X) };
}
const qv = (v, q, label, x, st) => {
  if (q.status !== st) v.push(`${label}: status ${q.status} ≠ ${st} (${codes(q)})`);
  if (q.status === "unavailable" ? q.value !== null : typeof q.value !== "number") v.push(`${label}: value with status ${q.status}`);
  if (q.status !== "exact" && !q.reasons.length) v.push(`${label}: no reason`);
  if (q.status === "exact" && q.reasons.length) v.push(`${label}: exact with reasons`);
  if (q.value !== null && x !== null && x !== undefined && !near(q.value, x)) v.push(`${label}: ${q.value} ≠ ${x}`);
};
const exposedOf = (c, k) => c[k]?.exposed ?? 0;
/** A partition with no measured outline touching a part: where the oracle finds it covering the part, the part must
 *  be unavailable; where it only touches (no area), the engine may be stricter (junction-partner-unresolved). */
const qvu = (v, q, label, x, st, cat, anyUnmeasured) => {
  if (cat && cat.by.unresolved > 1e-9) st = "unavailable";
  else if (anyUnmeasured && st !== "unavailable" && q.status === "unavailable" && codes(q).includes("junction-partner-unresolved")) { if (q.value !== null) v.push(`${label}: value with status unavailable`); return; }
  qv(v, q, label, st === "unavailable" ? null : x, st);
};

/** The full C3b.2 check. ctx as in the C3a tests: { base, height, tray, cov }. The faces (C3b.1) and the effective
 *  footprints (C3a.1) are checked by their own suites; here every other surface, the totals and the boundary. */
function check(m, geo, ctx = {}, note = true) {
  const v = [];
  const base = ctx.base ?? "exact", hgt = ctx.height ?? "exact", tray = ctx.tray ?? "exact";
  const cov = ctx.cov ?? { per: new Map(), missing: false };
  if (m.partitions.length !== geo.partitions.length) return ["partitions: count"];
  const { O, X, amb, tU, S, cert } = oracleOf(geo, ctx), H = geo.height, idx = new Map(geo.partitions.map((p, i) => [p.id, i]));
  const own = id => worst(base, cov.per.has(id) ? "provisional" : "exact");
  const full = q => q.height === undefined || q.height >= H - 1e-6;
  const fullSt = q => (full(q) || q.float !== undefined ? worst(hgt, tray) : "exact");
  const room = { finish: { sum: 0, known: 0, unk: false, st: [] }, glass: { sum: 0, known: 0, unk: false, st: [] } };
  m.partitions.forEach((pm, i) => {
    const p = geo.partitions[i], o = O[i], tag = `partition ${p.id}`, glass = p.glass !== undefined, s = pm.surfaces;
    const tot = glass ? s.glass : s.finish, other = glass ? s.finish : s.glass;
    if (other.total.value !== 0 || other.total.status !== "exact") v.push(`${tag}: ${glass ? "finish" : "glass"} total must be 0 (kept apart)`);
    if (!glass && (s.glassEdges.value !== 0)) v.push(`${tag}: glass edges on a finish partition`);
    const R2 = room[glass ? "glass" : "finish"];
    R2.st.push(tot.total.status); R2.sum += tot.total.value ?? 0; R2.known += tot.known.value ?? 0; R2.unk ||= tot.unknown.length > 0;
    if (amb.has(i)) { hit(cover.kind, "ambiguous (skipped)"); return; }
    const effSt = pm.effective.area.status, sx = S[i];
    const parts = [s.ends.a.exposed, s.ends.b.exposed, s.top.exposed, s.bottom.exposed, s.jambs, s.head, s.cuts];
    if (effSt === "unavailable" || !sx) {
      parts.forEach((q, k) => { if (q.status !== "unavailable") v.push(`${tag}: part ${k} must be unavailable without a footprint`); });
      if (tot.total.status !== "unavailable") v.push(`${tag}: total must be unavailable`);
      if (note) hit(cover.status, "partition/unavailable (no footprint)");
      return;
    }
    const um = geo.partitions.some((q, k) => k !== i && !X.per[k].pieces);
    // Codex C3b.2-2: a niche reaching another surface opens into it by its unknown depth
    const nf = { a: false, b: false, top: false, bottom: false, jambs: false, head: false };
    if (p.niche) {
      const n0 = p.niche.offset, n1 = n0 + p.niche.width, m0 = p.niche.sill, m1 = m0 + p.niche.height, L = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y), sOf = q => ((q.x.num() - p.a.x) * (p.b.x - p.a.x) + (q.y.num() - p.a.y) * (p.b.y - p.a.y)) / L;
      const pcs = X.per[i].pieces, first = pcs[0], last = pcs[pcs.length - 1];
      for (const [e, q0, q1] of [["a", first[3], first[0]], ["b", last[1], last[2]]]) { const s0 = sOf(q0), s1 = sOf(q1); nf[e] = Math.min(n1, Math.max(s0, s1)) - Math.max(n0, Math.min(s0, s1)) >= -1e-6; }
      nf.top = o.z1 < H - 1e-6 && Math.abs(m1 - o.z1) <= 1e-6; nf.bottom = o.z0 > 1e-6 && Math.abs(m0 - o.z0) <= 1e-6;
      if (p.door) { const d0 = p.door.offset, d1 = d0 + p.door.width, hd = Math.min(p.door.height, o.z1); nf.jambs = s.jambs.value !== 0 && Math.min(m1, hd) - Math.max(m0, o.z0) >= -1e-6 && [d0, d1].some(x => x >= n0 - 1e-6 && x <= n1 + 1e-6); nf.head = p.door.height < o.z1 - 1e-6 && hd >= m0 - 1e-6 && hd <= m1 + 1e-6 && Math.min(n1, d1) - Math.max(n0, d0) >= -1e-6; }
    }
    const nU = k => (nf[k] ? "unavailable" : "exact");
    const c = sx.cats, trimU = tU.some(t => t.kind === "t" && t.butting === p.id);
    // an unresolved hidden contact not located on a face (C3b.1's safety net, checked by its suite) may lie on an end
    const endUnknown = [...X.per[i].unknownCodes].some(cd => cd !== "junction-contact-face") || pm.faces.some(f => codes(f.net).includes("junction-contact-face"));
    const gS = worst(effSt, fullSt(p));
    // ---- ends
    for (const e of ["a", "b"]) {
      const q = s.ends[e], cap = pm.caps[e], pk = cap.by && cap.kind !== "wall" ? idx.get(cap.by) : undefined, pp = pk !== undefined ? geo.partitions[pk] : null;
      const endU = tU.some(t => t.butting === p.id && t.main === cap.by && (cap.kind === "trimmed" || cap.kind === "butt"));
      const gone = ["trimmed", "butt", "mitre"].includes(cap.kind) && pk !== undefined && !X.per[pk].pieces;
      const st = worst(gS, trimU ? "unavailable" : "exact", pp ? own(pp.id) : "exact", cap.kind === "butt" && pp ? fullSt(pp) : "exact", endU || endUnknown || gone || nf[e] ? "unavailable" : "exact", cap.kind === "corner" ? "unavailable" : "exact");
      qvu(v, q.exposed, `${tag}.end ${e}`, exposedOf(c, `end-${e}`), st, c[`end-${e}`], um);
      if (q.internal !== (cap.kind === "mitre")) v.push(`${tag}.end ${e}: internal only at an L joint`);
      if (q.internal && q.exposed.value) v.push(`${tag}.end ${e}: an L joint exposed`);
      if (note) hit(cover.kind, `end ${cap.kind}${q.doorCut.value ? " (doorway cut)" : ""}`);
    }
    // X cut ends: internal — unless the through partition has no measured outline
    const throughGone = [...X.pairs.entries()].some(([key, w]) => w.kind === "x" && !w.code && w.butting === p.id && key.split("|").map(Number).includes(i) && !X.per[idx.get(w.main)].pieces);
    qv(v, s.cuts, `${tag}.cuts`, 0, worst(gS, throughGone ? "unavailable" : "exact"));
    if (c.cut && c.cut.exposed > 1e-6 && !throughGone) v.push(`${tag}: an X cut end exposed (${c.cut.exposed})`);
    // ---- top and bottom (existence by the room height; contacts by the oracle's coverage)
    const topExists = o.z1 < H - 1e-6, botExists = o.z0 > 1e-6;
    if (s.top.exists !== topExists || s.bottom.exists !== botExists) v.push(`${tag}: top / bottom existence ${s.top.exists}/${s.bottom.exists} ≠ ${topExists}/${botExists}`);
    const contactOwn = side => pm.junctions.filter(j => j.kind === "horizontal-contact").map(j => idx.get(j.with)).filter(k => Math.abs((side === "top" ? O[k].z0 - o.z1 : O[k].z1 - o.z0)) <= 1e-6);
    // a partition that failed (no footprint) touching this top / bottom: its drawn rectangle, its own interval
    const failedOn = side => geo.partitions.some((q, k) => {
      if (k === i || !O[k].problems.length) return false;
      const hq = q.height ?? H, z0q = q.float !== undefined ? hq - q.float : 0;
      if (!(side === "top" ? Math.abs(z0q - o.z1) <= 1e-6 : Math.abs(hq - o.z0) <= 1e-6)) return false;
      const dx = q.b.x - q.a.x, dy = q.b.y - q.a.y, l = Math.hypot(dx, dy); if (!(l > 1e-6) || !(q.thickness > 0)) return false;
      const nx = -dy / l * q.thickness / 2, ny = dx / l * q.thickness / 2;
      const r = [[q.a.x + nx, q.a.y + ny], [q.b.x + nx, q.b.y + ny], [q.b.x - nx, q.b.y - ny], [q.a.x - nx, q.a.y - ny]].map(([x, y]) => ({ x: Q.of(x), y: Q.of(y) }));
      return X.per[i].pieces.some(pc => convexOverlap(pc, r).area.num() > 1e-6);
    });
    const tK = contactOwn("top"), bK = contactOwn("bottom");
    const blindOf = (ks, side) => ks.some(k => !S[k]) || failedOn(side) ? "unavailable" : "exact";
    // Codex C3b.2-1: a contact (or a possible one) resting on a slab bottom measured down from an assumed room height
    const slabZ = k => (cert.bottom[k] ? worst(hgt, tray) : "exact");
    // Codex C3b.2-3: a partner's niche reaching the touching surface
    // — only where the niche's stretch of the partner (its full thickness) meets this footprint (Codex C3b.2-4)
    const pN = (k, side) => {
      const q = geo.partitions[k], n = q.niche;
      if (!n || !(side === "top" ? Math.abs(n.sill - O[k].z0) <= 1e-6 : Math.abs(n.sill + n.height - O[k].z1) <= 1e-6) || !X.per[k].pieces) return "exact";
      const dx = q.b.x - q.a.x, dy = q.b.y - q.a.y, l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l, T2 = q.thickness * 2;
      const rect = [[n.offset, -T2], [n.offset + n.width, -T2], [n.offset + n.width, T2], [n.offset, T2]].map(([a, b]) => ({ x: Q.of(q.a.x + ux * a - uy * b), y: Q.of(q.a.y + uy * a + ux * b) }));
      const hit2 = X.per[k].pieces.some(pk => { const r = convexOverlap(pk, rect).hull; return r.length >= 3 && X.per[i].pieces.some(pc => convexOverlap(pc, r).area.num() > 1e-6); });
      return hit2 ? "unavailable" : "exact";
    };
    const over = geo.partitions.map((q, k) => k !== i && cert.bottom[k] && O[k].corners && (X.per[k].pieces ?? [O[k].corners]).some(po => X.per[i].pieces.some(pc => convexOverlap(pc, po).area.num() > 1e-6)) ? slabZ(k) : "exact");
    const topSt = worst(gS, trimU ? "unavailable" : "exact", full(p) && tray !== "exact" ? "unavailable" : "exact", !full(p) ? hgt : "exact", ...tK.map(k => own(geo.partitions[k].id)), ...tK.map(slabZ), ...tK.map(k => pN(k, "top")), ...(topExists ? over : []), blindOf(tK, "top"), nU("top"));
    const botSt = worst(gS, trimU ? "unavailable" : "exact", ...bK.map(k => own(geo.partitions[k].id)), ...bK.map(slabZ), ...bK.map(k => pN(k, "bottom")), blindOf(bK, "bottom"), nU("bottom"));
    qvu(v, s.top.exposed, `${tag}.top`, topExists ? exposedOf(c, "top") : 0, topSt, topExists ? c.top : null, um);
    qvu(v, s.bottom.exposed, `${tag}.bottom`, botExists ? exposedOf(c, "bottom") : 0, botSt, botExists ? c.bottom : null, um);
    if (!topExists && c.top && c.top.by.ceiling + c.top.by.unresolved < c.top.total - 1e-6) v.push(`${tag}: no top, but the ceiling does not cover it`);
    if (!botExists && c.bottom && c.bottom.by.floor + c.bottom.by.unresolved < c.bottom.total - 1e-6) v.push(`${tag}: no bottom, but the floor does not cover it`);
    // ---- reveals
    qvu(v, s.jambs, `${tag}.jambs`, exposedOf(c, "jamb"), worst(gS, nU("jambs")), c.jamb, um);
    qvu(v, s.head, `${tag}.head`, exposedOf(c, "head"), worst(gS, nU("head")), c.head, um);
    if (c.jamb && c.jamb.by.unresolved <= 1e-9 && c.jamb.exposed < c.jamb.total - 1e-6) v.push(`${tag}: a jamb covered by something`);
    // ---- glass edges, totals, known
    if (glass) { const ge = [s.ends.a.exposed, s.ends.b.exposed, s.top.exposed, s.bottom.exposed]; qv(v, s.glassEdges, `${tag}.glassEdges`, ge.every(q => q.value !== null) ? ge.reduce((t, q) => t + q.value, 0) : null, worst(...ge.map(q => q.status))); }
    const all = [pm.faces[0].net, pm.faces[1].net, ...parts], unknown = all.filter(q => q.status === "unavailable").length + (p.niche ? 1 : 0);
    const totalSt = unknown ? "unavailable" : worst(...all.map(q => q.status));
    const oracleTotal = Object.values(c).reduce((t, x) => t + x.exposed, 0);
    qv(v, tot.total, `${tag}.total`, totalSt === "unavailable" ? null : oracleTotal, totalSt);
    const knownSum = all.filter(q => q.status !== "unavailable").reduce((t, q) => t + q.value, 0);
    qv(v, tot.known, `${tag}.known`, knownSum, unknown ? worst("provisional", ...all.filter(q => q.status !== "unavailable").map(q => q.status)) : totalSt);
    if (tot.unknown.length !== unknown) v.push(`${tag}: ${tot.unknown.length} unknown parts ≠ ${unknown}`);
    if (p.niche && !tot.unknown.some(u => u.part === "niche insides")) v.push(`${tag}: niche insides not listed as unknown`);
    // ---- the boundary: the oracle's solid after openings = the engine's; exposed + hidden = after (same categories)
    const b = s.numbers.boundary, oTotal = Object.values(c).reduce((t, x) => t + x.total, 0);
    if (!near(b.after, oTotal, 1e-7)) v.push(`${tag}: boundary after openings ${b.after} ≠ oracle ${oTotal}`);
    if (!near(b.exposed + b.hidden.floor + b.hidden.ceiling + b.hidden.wall + b.hidden.partition, b.after, 1e-9)) v.push(`${tag}: exposed + hidden ≠ after`);
    if (totalSt !== "unavailable") {
      const oc = k => Object.values(c).reduce((t, x) => t + x.by[k], 0);
      for (const k of ["floor", "ceiling", "wall", "partition"]) if (!near(b.hidden[k], oc(k), 1e-7)) v.push(`${tag}: hidden by ${k} ${b.hidden[k]} ≠ oracle ${oc(k)}`);
      if (note) hit(cover.kind, "boundary identity with categories");
    }
    if (note) {
      hit(cover.status, `total/${totalSt}`);
      for (const q of all) if (q.status !== "exact") for (const cd of new Set(codes(q))) hit(cover.code, cd);
      if (s.top.contact.value > 1e-9 || s.bottom.contact.value > 1e-9) hit(cover.kind, "horizontal contact");
      if (s.numbers.top && s.numbers.top.doorCut > 0 && s.numbers.top.contact > 0) hit(cover.kind, "doorway and contact on one surface");
      if (s.jambs.value > 0) hit(cover.kind, `jambs ${s.numbers.jambs.length}`);
      if (s.head.value > 0) hit(cover.kind, "head");
      if (tU.some(t => t.main === p.id || t.butting === p.id)) hit(cover.kind, "uncertain T");
      if (unknown) hit(cover.kind, "known subtotal beside an unavailable total");
    }
  });
  for (const [k, q] of Object.entries(m.partitionSurfaces)) {
    const r = room[k], st = r.st.includes("unavailable") ? "unavailable" : worst(base, cov.missing ? "provisional" : "exact", ...r.st);
    if (q.total.status !== st) v.push(`room ${k} total: ${q.total.status} ≠ ${st}`);
    if (q.total.value !== null && !near(q.total.value, r.sum)) v.push(`room ${k} total ${q.total.value} ≠ ${r.sum}`);
    if (!near(q.known.value ?? 0, r.known)) v.push(`room ${k} known ${q.known.value} ≠ ${r.known}`);
    if (r.unk && q.known.status === "exact") v.push(`room ${k}: a known subtotal with unknown parts must not be exact`);
  }
  if ("partitionSurfaces" in m.later) v.push("partitionSurfaces is measured, not planned");
  if (JSON.stringify(roundTrip(m)) !== JSON.stringify(m)) v.push("JSON round trip");
  return v;
}
const ps = (m, id) => m.partitions.find(p => p.id === id).surfaces;
const val = q => q.value;

// ---------------------------------------------------------------------------------------------------------------
// 1. Hand goldens.
{
  const gold = (label, g, ctx = {}) => { const m = measureRoom({ geo: deepFreeze(roundTrip(g)) }); eq(check(m, g, ctx), [], label); return m; };
  // low partition 4 × 48 × 42 from the wall: faces 2 × 2016, free end 4 × 42 = 168, top 4 × 48 = 192 → 4392
  let m = gold("low", room(R, [part("P", [60, 0], [60, 48], 4, { height: 42 })]));
  eq([val(ps(m, "P").ends.a.exposed), val(ps(m, "P").ends.b.exposed), val(ps(m, "P").top.exposed), val(ps(m, "P").finish.total)], [0, 168, 192, 4392], "low: wall end 0, free end 168, top 192, total 4392");
  // wall to wall, 80" high, doorway 30 wide × 70 high in the middle: 2 jambs 4 × 70, head 4 × 30, top 96 × 4
  m = gold("doorway in the middle", room(R, [part("P", [60, 0], [60, 96], 4, { height: 80, door: { offset: 30, width: 30, height: 70 } })]));
  eq([val(ps(m, "P").jambs), val(ps(m, "P").head), val(ps(m, "P").top.exposed), val(ps(m, "P").finish.total)], [560, 120, 384, 2 * (7680 - 2100) + 560 + 120 + 384], "doorway: jambs 560, head 120, top 384");
  // doorway reaching the free end: one jamb, the end only above the doorway (4 × 10), the head
  m = gold("doorway at a free end", room(R, [part("P", [60, 0], [60, 60], 4, { height: 80, door: { offset: 30, width: 30, height: 70 } })]));
  eq([val(ps(m, "P").jambs), val(ps(m, "P").ends.b.exposed), val(ps(m, "P").head)], [280, 40, 120], "doorway at a free end: 1 jamb, end 40, head 120");
  // Q3: full-height doorway at a free end: the real jamb, no end, no head; the top loses the footprint
  m = gold("full-height doorway at an end", room(R, [part("P", [60, 0], [60, 60], 4, { height: 80, door: { offset: 30, width: 30, height: 80 } })]));
  eq([val(ps(m, "P").jambs), val(ps(m, "P").ends.b.exposed), val(ps(m, "P").head), val(ps(m, "P").top.exposed)], [320, 0, 0, 120], "full-height doorway: jamb 320, end 0, head 0, top 120");
  // doorway at a wall end: only the far jamb
  m = gold("doorway at a wall end", room(R, [part("P", [60, 0], [60, 60], 4, { height: 80, door: { offset: 0, width: 30, height: 70 } })]));
  eq([val(ps(m, "P").jambs), val(ps(m, "P").ends.a.exposed)], [280, 0], "doorway at a wall end: one jamb");
  // snapped T: no branch end; strip on the main
  m = gold("T", room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48])]));
  eq([ps(m, "B").ends.b.kind, val(ps(m, "B").ends.b.exposed), val(ps(m, "P").finish.total), val(ps(m, "B").finish.total)], ["trimmed", 0, 18048, 11136], "T: branch end hidden, totals");
  // butt with a taller branch: the branch end exposed above the 40" main (4 × 56)
  m = gold("butt, taller branch", room(R, [part("P", [60, 0], [60, 96], 4, { height: 40 }), part("B", [0, 48], [58, 48])]));
  eq([ps(m, "B").ends.b.kind, val(ps(m, "B").ends.b.exposed)], ["butt", 224], "butt: end exposed above the main");
  // L: no surface at the joint, free ends 4 × 96
  m = gold("L", room(R, [part("A", [20, 20], [20, 80]), part("B", [20, 80], [80, 80])]));
  ok(ps(m, "A").ends.b.internal && val(ps(m, "A").ends.b.exposed) === 0 && val(ps(m, "A").ends.a.exposed) === 384, "L: joint internal, free end 384");
  // X: the split partition's top 2 × 58 × 4, its cut ends hidden
  m = gold("X", room(R, [part("A", [60, 0], [60, 96]), part("B", [0, 48], [120, 48], 4, { height: 42 })]));
  eq(val(ps(m, "B").top.exposed), 464, "X: split top 464");
  // bench + glass on it: the 60 × 0.5 contact hidden once on each surface; glass apart
  m = gold("bench + glass", room(R, [part("B", [0, 40], [60, 40], 12, { height: 18 }), part("G", [0, 40], [60, 40], 0.5, { height: 96, float: 78, glass: "panel" })]));
  eq([val(ps(m, "B").top.exposed), val(ps(m, "G").bottom.exposed), val(ps(m, "G").glassEdges), val(m.partitionSurfaces.glass.total)], [690, 0, 39, 9399], "bench + glass: 690, 0, glass edges 39, glass 9399");
  // two partitions resting on one bench: the contacts as a union
  m = gold("two on a bench", room(R, [part("B", [0, 40], [80, 40], 12, { height: 18 }), part("G1", [0, 37], [40, 37], 2, { height: 96, float: 78 }), part("G2", [20, 43], [80, 43], 2, { height: 50, float: 32 })]));
  eq([val(ps(m, "B").top.exposed), val(ps(m, "B").top.contact)], [960 - 200, 200], "two on a bench: each contact once (80 + 120)");
  // req. 1 / 2: a bench with a full-height doorway (a gap) and a wall resting on it: the contact is the material on both
  // sides only (50 × 4), the bench top loses its doorway (30 × 12) and the contact, once each; the wall's bottom is
  // exposed over the gap (30 × 4)
  m = gold("doorway gap under a resting wall", room(R, [part("B", [0, 40], [80, 40], 12, { height: 18, door: { offset: 20, width: 30, height: 18 } }), part("W", [0, 40], [80, 40], 4, { height: 96, float: 78 })]));
  eq([val(ps(m, "B").top.exposed), val(ps(m, "B").top.doorCut), val(ps(m, "B").top.contact), val(ps(m, "W").bottom.exposed)], [960 - 360 - 200, 360, 200, 120], "doorway gap: 400 / 360 / 200, wall bottom 120");
  // a doorway in a raised partition is refused by C3a: a bench under it never claims an exact top
  m = gold("raised partition with a doorway (refused) on a bench", room(R, [part("B", [0, 40], [80, 40], 12, { height: 18 }), part("W", [0, 40], [80, 40], 4, { height: 96, float: 78, door: { offset: 20, width: 30, height: 70 } })]));
  ok(ps(m, "B").top.exposed.status === "unavailable" && codes(ps(m, "B").top.exposed).includes("contact-horizontal-unresolved"), "a failed partition resting on a bench: the bench top unavailable");
  // hanging slab: bottom exposed
  m = gold("slab", room(R, [part("S", [60, 0], [60, 96], 4, { float: 20 })]));
  eq([ps(m, "S").bottom.exists, val(ps(m, "S").bottom.exposed)], [true, 384], "slab: bottom 384");
  // niche: total unavailable, known listed and provisional
  m = gold("niche", room(R, [part("P", [60, 0], [60, 96], 4, { niche: { offset: 20, width: 10, height: 20, sill: 30, side: 1 } })]));
  ok(ps(m, "P").finish.total.status === "unavailable" && ps(m, "P").finish.known.status === "provisional" && val(ps(m, "P").finish.known) === 18232 && codes(ps(m, "P").finish.known).includes("known-incomplete"), "niche: total unavailable, known 18232 provisional");
  // oblique free partition: square ends 4 × 50 each
  m = gold("oblique", room(R, [part("P", [10, 10], [70, 90], 4, { height: 50 })]));
  ok(near(val(ps(m, "P").ends.a.exposed), 200, 1e-12) && near(val(ps(m, "P").ends.b.exposed), 200, 1e-12), "oblique: ends 200 each");
  // Codex C3b.2-2: a niche reaching a free end opens into it by an unknown depth — the end is not known
  m = gold("niche at a free end", room(R, [part("P", [60, 20], [60, 96], 4, { niche: { offset: 0, width: 10, height: 20, sill: 30, side: 1 } })]));
  ok(ps(m, "P").ends.a.exposed.status === "unavailable" && codes(ps(m, "P").ends.a.exposed).includes("niche-depth-unknown") && ps(m, "P").ends.b.exposed.status === "exact", "niche at a free end: that end unavailable, the other exact");
  ok(!ps(m, "P").finish.known.value || ps(m, "P").finish.unknown.some(u => u.part === "end a"), "niche at a free end: the end listed as unknown, not in known");
  m = gold("niche to the top of a low partition", room(R, [part("P", [60, 0], [60, 48], 4, { height: 42, niche: { offset: 10, width: 10, height: 12, sill: 30, side: 1 } })]));
  ok(ps(m, "P").top.exposed.status === "unavailable" && ps(m, "P").ends.b.exposed.status === "exact", "niche to the top: top unavailable");
  // Codex C3b.2-3: a bench whose niche reaches its top, a slab resting on it: the slab's bottom is not known either
  m = gold("niche under a resting slab", room(R, [part("B", [0, 40], [80, 40], 4, { height: 40, niche: { offset: 10, width: 20, sill: 20, height: 20, side: 1 } }), part("S", [0, 40], [80, 40], 4, { height: 60, float: 20 })]));
  ok(ps(m, "B").top.exposed.status === "unavailable" && ps(m, "S").bottom.exposed.status === "unavailable" && codes(ps(m, "S").bottom.exposed).includes("niche-depth-unknown") && ps(m, "S").finish.total.status === "unavailable", "niche under a resting slab: both surfaces unavailable, the slab's total too");
  // Codex C3b.2-4: the niche away from the contact footprint does not touch it: the slab's bottom stays exact
  m = gold("niche away from a resting slab", room(R, [part("B", [20, 40], [100, 40], 4, { height: 40, niche: { offset: 10, width: 20, sill: 20, height: 20, side: 1 } }), part("S", [80, 40], [100, 40], 4, { height: 60, float: 20 })]));
  eq([ps(m, "S").bottom.exposed.status, val(ps(m, "S").bottom.exposed), ps(m, "S").finish.total.status, val(ps(m, "S").finish.total)], ["exact", 0, "exact", 1040], "niche away from the contact: slab bottom exact 0, total 1040");
  // req. 3: an oblique wall end with a doorway starting inside its mitre: the cut through the end is what lies in the doorway
  m = gold("doorway at an oblique wall end", room(R, [part("P", [0, 10], [60, 70], 4, { height: 50, door: { offset: 2, width: 20, height: 30 } })]));
  ok(ps(m, "P").jambs.value > 0 && ps(m, "P").ends.a.exposed.value === 0 || ps(m, "P").ends.a.exposed.value < 1e-9, "oblique wall end: hidden, jambs where material is");
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Boundaries.
{
  const b = (label, g, test, ctx = {}) => { const m = measureRoom({ geo: g }); eq(check(m, g, ctx), [], label); ok(test(m), label); cover.boundary.push(label); };
  b("top 1e-6 below the ceiling: at the ceiling", room(R, [part("P", [60, 0], [60, 96], 4, { height: 96 - 5e-7 })]), m => !ps(m, "P").top.exists);
  b("top 2e-6 below the ceiling: a top", room(R, [part("P", [60, 0], [60, 96], 4, { height: 96 - 2e-6 })]), m => ps(m, "P").top.exists);
  b("doorway as tall as the partition (no head)", room(R, [part("P", [60, 0], [60, 96], 4, { height: 80, door: { offset: 30, width: 30, height: 80 } })]), m => val(ps(m, "P").head) === 0 && val(ps(m, "P").top.exposed) === 384 - 120);
  b("doorway 2e-6 below the top (a head)", room(R, [part("P", [60, 0], [60, 96], 4, { height: 80, door: { offset: 30, width: 30, height: 80 - 2e-6 } })]), m => val(ps(m, "P").head) > 0);
  b("doorway 5e-7 short of a free end: reaches it (one jamb, end cut)", room(R, [part("P", [60, 0], [60, 60], 4, { height: 80, door: { offset: 30 - 5e-7, width: 30, height: 70 } })]), m => near(ps(m, "P").jambs.value, 280) && near(ps(m, "P").ends.b.exposed.value, 40));
  b("doorway 2e-6 short of a free end: a jamb there, the end whole", room(R, [part("P", [60, 0], [60, 60], 4, { height: 80, door: { offset: 30 - 2e-6, width: 30, height: 70 } })]), m => near(ps(m, "P").jambs.value, 560) && near(ps(m, "P").ends.b.exposed.value, 320));
  b("contact intervals touching", room(R, [part("B", [0, 40], [60, 40], 12, { height: 18 }), part("G", [0, 40], [60, 40], 2, { height: 96, float: 78 })]), m => ps(m, "B").top.contact.value > 0);
  b("contact intervals apart by 1e-3", room(R, [part("B", [0, 40], [60, 40], 12, { height: 18 }), part("G", [0, 40], [60, 40], 2, { height: 96, float: 77.999 })]), m => ps(m, "B").top.contact.value === 0);
  b("polygons touching only at an edge", room(R, [part("B", [0, 40], [60, 40], 12, { height: 18 }), part("G", [0, 47], [60, 47], 2, { height: 96, float: 78 })]), m => ps(m, "B").top.contact.value < 1e-9);
  b("float = height (bottom on the floor)", room(R, [part("P", [60, 0], [60, 96], 4, { height: 50, float: 50 })]), m => !ps(m, "P").bottom.exists);
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Order / ID independence.
function permuted(g, r) {
  const ids = g.partitions.map((_, i) => `z${(i * 7 + 3) % 97}-${Math.floor(r() * 1e6)}`);
  return { ...g, partitions: g.partitions.map((p, i) => ({ ...p, id: ids[i] })).reverse() };
}
function sameSurfaces(m, m2, g) {
  const v = [], k = g.partitions.length;
  m.partitions.forEach((p, i) => {
    const q = m2.partitions[k - 1 - i], A = p.surfaces, B = q.surfaces;
    const list = x => [x.ends.a.exposed, x.ends.b.exposed, x.top.exposed, x.bottom.exposed, x.jambs, x.head, x.finish.total, x.glass.total, x.finish.known];
    list(A).forEach((a, t) => { const c = list(B)[t]; if (a.status !== c.status || (a.value === null) !== (c.value === null) || (a.value !== null && !near(a.value, c.value, 1e-9))) v.push(`${p.id} part ${t}`); });
  });
  return v;
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Random rooms (≥ 5000): the C3b generator plus doorways near ends and full height, benches, stacks and slabs.
const G = junctionRooms(20261217);
function surfaceRoom() {
  const g = G.randomRoom(), H = g.height;
  for (const p of g.partitions) {
    const l = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y), top = p.height ?? H, z0 = p.float !== undefined ? top - p.float : 0;
    if (!p.door && !p.niche && G.rnd() < 0.2 && l > 6) {
      const w = Math.min(G.s16(4, 30), l), where = G.pick(["mid", "mid", "a", "b"]), off = where === "a" ? 0 : where === "b" ? l - w : G.s16(0, l - w);
      p.door = { offset: off, width: w, height: G.pick([top, Math.max(z0 + 1, G.s16(z0 + 10, top))]) };
    }
  }
  const Lx = g.walls[1].a.x, Wy = g.walls[2].a.y;
  if (G.rnd() < 0.2) {   // a bench, sometimes with something resting on it
    const y = G.s16(20, Wy - 20), x0 = G.s16(0, Lx / 3), x1 = G.s16(Lx / 2, Lx - 5), tb = G.s16(8, 16), hb = G.s16(14, 22);
    g.partitions.push(part("bench", [x0, y], [x1, y], tb, { height: hb }));
    const k = G.pick([0, 1, 1, 2]);
    for (let q = 0; q < k; q++) {
      const a = G.s16(x0, x1 - 10), b = G.s16(a + 5, x1), th = G.pick([0.5, 2, 4]), hp = G.pick([undefined, G.s16(hb + 20, H)]), top = hp ?? H;
      const r = part(`on${q}`, [a, y + G.s16(-tb / 2 + th / 2, tb / 2 - th / 2)], [b, y], th, { height: top, float: top - hb, ...(G.rnd() < 0.4 ? { glass: "panel" } : {}) });
      if (r.a.y !== r.b.y) r.b.y = r.a.y;
      if (G.rnd() < 0.25 && b - a > 8) r.door = { offset: G.s16(0, (b - a) / 2), width: G.s16(2, (b - a) / 2), height: G.s16(top - (top - hb) + 1, top) };
      g.partitions.push(r);
    }
  }
  if (G.rnd() < 0.1) { const x = G.s16(20, Lx - 20); g.partitions.push(part("slab", [x, G.s16(0, 20)], [x, G.s16(Wy / 2, Wy)], G.s16(3, 6), { float: G.s16(10, 30) })); }
  return g;
}
const rs = { measured: 0, invalid: 0, partitions: 0, permuted: 0, migrated: 0, migratedParts: 0 };
const samples = [], msamples = [];
while (rs.measured < 5000) {
  const g = surfaceRoom();
  if (validate(g).length) { rs.invalid++; continue; }
  const m = measureRoom({ geo: deepFreeze(roundTrip(g)) });
  const v = check(m, g);
  if (v.length) assert.fail(`random room ${JSON.stringify(g)}: ${v.slice(0, 6).join(", ")}`);
  n++; rs.measured++; rs.partitions += g.partitions.length;
  if (rs.measured % 5 === 0) {
    const g2 = permuted(g, G.rnd);
    if (!validate(g2).length) { const d = sameSurfaces(m, measureRoom({ geo: g2 }), g); if (d.length) assert.fail(`order / ID dependence ${JSON.stringify(g)}: ${d.slice(0, 3)}`); n++; rs.permuted++; }
  }
  if (samples.length < 800) samples.push({ g, m });
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Migrated rooms and 6. statuses from the record.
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
  const LG = generator(20261217);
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
      if (msamples.length < 400 && m.partitions.some(p => p.surfaces.finish.total.status === "provisional" || p.surfaces.finish.known.status === "provisional")) msamples.push({ g, m, ctx });
      n++; rs.migrated++; rs.migratedParts += g.partitions.length;
    }
  }
  ok(rs.migratedParts >= 1000, `migrated partitions (${rs.migratedParts})`);
  const mig = (walls, extra = {}) => { const sx = migrated([legacy({ walls, ...extra })]); ok(!!sx, "migrated"); const mx = measureRoom({ survey: sx, roomId: "r" }); const ctx = ctxOf(recOf(sx), sx.rooms[0]); eq(check(mx, recOf(sx).geo, ctx), [], "record case"); msamples.push({ g: recOf(sx).geo, m: mx, ctx }); return mx; };
  const w = (id, x1, y1, x2, y2, x = {}) => ({ id, x1, y1, x2, y2, th: 4, ...x });
  // Q1: default room height, a full-height main and a 90" butting branch (snapped T) → the T rests on the assumption
  const q1 = mig([w("a", 60, 0, 60, 96), w("b", 0, 48, 60, 48, { h: 90 })], { height: "" });
  const qa = q1.partitions[0], qb = q1.partitions[1];
  ok(qb.faces.every(f => codes(f.gross).includes("junction-t-uncertain")) && codes(qb.surfaces.ends.b.exposed).includes("junction-t-uncertain") && qb.surfaces.finish.total.status === "unavailable", "Q1: branch of an uncertain T — faces, end and total unavailable");
  ok(qa.faces.some(f => f.net.status === "unavailable" && codes(f.net).includes("junction-t-uncertain")) && qa.faces.some(f => f.net.status !== "unavailable"), "Q1: main — only the face with the strip unavailable");
  ok(q1.partitionSurfaces.finish.total.status === "unavailable" && q1.partitionSurfaces.finish.known.status !== "exact", "Q1 / req. 8: the room total unavailable, the known part not exact");
  // both full height under the default height: equal whatever the height → not uncertain
  const q1b = mig([w("a", 60, 0, 60, 96), w("b", 0, 48, 60, 48)], { height: "" });
  ok(q1b.partitions.every(p => !p.faces.some(f => codes(f.net).includes("junction-t-uncertain"))), "Q1: both full height — not uncertain");
  // Q2: a stored height under an assumed room height → top provisional
  const q2 = mig([w("a", 60, 0, 60, 48, { h: 40 })], { height: "" });
  ok(q2.partitions[0].surfaces.top.exposed.status === "provisional" && codes(q2.partitions[0].surfaces.top.exposed).includes("height-default"), "Q2: top provisional");
  // Codex C3b.2-1: a tray ceiling, a stored 40" bench and a slab (float 56, no height) resting on it: the slab's bottom
  // rests on the assumed room height, so the contact — the bench top and its total — is never exact
  const tr = migrated([legacy({ ceiling: { type: "tray" }, walls: [w("bench", 0, 40, 60, 40, { th: 12, h: 40 }), w("slab", 0, 40, 60, 40, { th: 4, float: 56 })] })]);
  ok(!!tr, "tray room with a bench and a slab: migrated");
  if (tr) { const mt = measureRoom({ survey: tr, roomId: "r" }), ctx = ctxOf(recOf(tr), tr.rooms[0]); eq(check(mt, recOf(tr).geo, ctx), [], "tray: bench + slab");
    const bt = mt.partitions.find(p => p.surfaces.top.exists && p.surfaces.top.contact.value !== null);
    ok(ctx.tray !== "exact" && !!bt && bt.surfaces.top.exposed.status !== "exact" && bt.surfaces.finish.total.status !== "exact", `tray: the bench top on an assumed contact is not exact (${bt && bt.surfaces.top.exposed.status})`);
    msamples.push({ g: recOf(tr).geo, m: mt, ctx }); }
  // req. 6: a part not migrated (glass door lost) → never a confirmed absence
  const gd = migrated([legacy({ walls: [w("a", 60, 0, 60, 96, { glassTop: true })] })]);
  if (gd) { const mg = measureRoom({ survey: gd, roomId: "r" }); eq(check(mg, recOf(gd).geo, ctxOf(recOf(gd), gd.rooms[0])), [], "part not migrated"); ok(mg.partitions[0].surfaces.finish.total.status !== "exact" && mg.partitionSurfaces.finish.total.status !== "exact", "a part not migrated: totals never exact"); }
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Mutants.
{
  const pick1 = (m, f) => m.partitions.find(f);
  const has = f => samples.filter(s => s.m.partitions.some(f));
  const av = q => q.value !== null;
  const gold = gs => { const g = room(R, gs); return { g, m: measureRoom({ geo: g }) }; };
  const wallEnd = gold([part("P", [60, 0], [60, 48], 4, { height: 42 })]), freeDoor = gold([part("P", [60, 0], [60, 60], 4, { height: 80, door: { offset: 30, width: 30, height: 70 } })]);
  const tee = gold([part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48])]), ell = gold([part("A", [20, 20], [20, 80]), part("B", [20, 80], [80, 80])]);
  const butt = gold([part("P", [60, 0], [60, 96], 4, { height: 40 }), part("B", [0, 48], [58, 48])]), obl = gold([part("P", [10, 10], [70, 90], 4, { height: 50 })]);
  const full = gold([part("P", [60, 0], [60, 96])]), slab = gold([part("S", [60, 0], [60, 96], 4, { float: 20 })]);
  const bench = gold([part("B", [0, 40], [60, 40], 12, { height: 18 }), part("G", [0, 40], [60, 40], 2, { height: 96, float: 78 })]);
  const benchDoor = gold([part("B", [0, 40], [80, 40], 12, { height: 18, door: { offset: 20, width: 30, height: 18 } }), part("W", [0, 40], [80, 40], 4, { height: 96, float: 78 })]);
  const fullDoor = gold([part("P", [60, 0], [60, 96], 4, { height: 80, door: { offset: 30, width: 30, height: 80 } })]);
  const niche = gold([part("P", [60, 0], [60, 96], 4, { niche: { offset: 20, width: 10, height: 20, sill: 30, side: 1 } })]);
  const set = (q, v2) => { q.value = v2; };
  const mutants = {
    "jamb at a free end": [[freeDoor], m => { set(m.partitions[0].surfaces.jambs, 560); }],
    "jamb at a wall end": [[gold([part("P", [60, 0], [60, 60], 4, { height: 80, door: { offset: 0, width: 30, height: 70 } })])], m => { set(m.partitions[0].surfaces.jambs, 560); }],
    "cap at a wall end": [[wallEnd], m => { set(m.partitions[0].surfaces.ends.a.exposed, 168); }],
    "cap at a trimmed end": [[tee], m => { set(m.partitions[1].surfaces.ends.b.exposed, 384); }],
    "cap at an L joint": [[ell], m => { set(m.partitions[0].surfaces.ends.b.exposed, 384); }],
    "cap width t on an oblique end": [[gold([part("P", [0, 10], [60, 70], 4, { height: 50 })])], m => { const e = m.partitions[0].surfaces.ends.b; set(e.exposed, 4 * 50 + 1); }],
    "butt end hidden over the full height": [[butt], m => { set(m.partitions[1].surfaces.ends.b.exposed, 0); }],
    "top of a full-height partition": [[full], m => { const t = m.partitions[0].surfaces.top; t.exists = true; set(t.exposed, 384); }],
    "bottom of a partition on the floor": [[full], m => { const t = m.partitions[0].surfaces.bottom; t.exists = true; set(t.exposed, 384); }],
    "slab bottom left out": [[slab], m => { set(m.partitions[0].surfaces.bottom.exposed, 0); }],
    "horizontal contact subtracted twice on one surface": [[bench], m => { const t = m.partitions[0].surfaces.top; set(t.exposed, t.exposed.value - t.contact.value); }],
    "horizontal contact subtracted from neither": [[bench], m => { const t = m.partitions[0].surfaces.top; set(t.exposed, t.gross.value); }],
    "contact over the doorway gap": [[benchDoor], m => { set(m.partitions[0].surfaces.top.exposed, 960 - 360 - 320); }],
    "doorway cut and contact overlap subtracted twice": [[benchDoor], m => { const t = m.partitions[0].surfaces.top; set(t.exposed, t.exposed.value - 120); }],
    "resting bottom hidden over the gap": [[benchDoor], m => { set(m.partitions[1].surfaces.bottom.exposed, 0); }],
    "head of a full-height doorway": [[fullDoor], m => { set(m.partitions[0].surfaces.head, 120); }],
    "top not reduced by a full-height doorway": [[fullDoor], m => { set(m.partitions[0].surfaces.top.exposed, 384); }],
    "opening added back to the total": [has(p => av(p.surfaces.finish.total) && p.faces.some(f => f.items.some(it => it.kind === "doorway"))), m => { const p = pick1(m, x => av(x.surfaces.finish.total) && x.faces.some(f => f.items.some(it => it.kind === "doorway"))); set(p.surfaces.finish.total, p.surfaces.finish.total.value + p.faces[0].items.find(it => it.kind === "doorway").inFace); }],
    "reveal counted on a face too": [has(p => p.surfaces.jambs.value > 0 && av(p.surfaces.finish.total)), m => { const p = pick1(m, x => x.surfaces.jambs.value > 0 && av(x.surfaces.finish.total)); set(p.surfaces.finish.total, p.surfaces.finish.total.value + p.surfaces.jambs.value); }],
    "glass edges in finish": [has(p => p.glass && av(p.surfaces.glassEdges) && p.surfaces.glassEdges.value > 0), m => { const p = pick1(m, x => x.glass && av(x.surfaces.glassEdges) && x.surfaces.glassEdges.value > 0); set(m.partitionSurfaces.finish.known, m.partitionSurfaces.finish.known.value + p.surfaces.glassEdges.value); }],
    "niche depth invented (total exact)": [[niche], m => { const t = m.partitions[0].surfaces.finish; t.total = { ...t.known, status: "exact", reasons: [] }; t.unknown = []; }],
    "known subtotal presented as exact": [[niche], m => { const t = m.partitions[0].surfaces.finish.known; t.status = "exact"; t.reasons = []; }],
    "contact on an assumed slab bottom exact": [msamples.filter(s => s.ctx.tray !== "exact" && s.m.partitions.some(p => p.surfaces.top.exists && p.surfaces.top.contact.value > 0 && p.surfaces.top.exposed.status === "provisional")), m => { const p = pick1(m, x => x.surfaces.top.exists && x.surfaces.top.contact.value > 0 && x.surfaces.top.exposed.status === "provisional"); p.surfaces.top.exposed = { ...p.surfaces.top.exposed, status: "exact", reasons: [] }; }],
    "resting bottom over a niche exact": [[gold([part("B", [0, 40], [80, 40], 4, { height: 40, niche: { offset: 10, width: 20, sill: 20, height: 20, side: 1 } }), part("S", [0, 40], [80, 40], 4, { height: 60, float: 20 })])], m => { const b = m.partitions[1].surfaces.bottom; b.exposed = { ...b.exposed, value: 0, status: "exact", reasons: [] }; }],
    "niche away from a contact taken as touching": [[gold([part("B", [20, 40], [100, 40], 4, { height: 40, niche: { offset: 10, width: 20, sill: 20, height: 20, side: 1 } }), part("S", [80, 40], [100, 40], 4, { height: 60, float: 20 })])], m => { const b = m.partitions[1].surfaces.bottom; b.exposed = { ...b.exposed, value: null, status: "unavailable", reasons: [{ code: "niche-depth-unknown", text: "" }] }; }],
    "niche at an end ignored": [[gold([part("P", [60, 20], [60, 96], 4, { niche: { offset: 0, width: 10, height: 20, sill: 30, side: 1 } })])], m => { const e = m.partitions[0].surfaces.ends.a; e.exposed = { ...e.exposed, value: 384, status: "exact", reasons: [] }; }],
    "tray top exact": [msamples.filter(s => s.ctx.tray !== "exact" && s.m.partitions.some(p => p.surfaces.top.exposed.status === "unavailable" && p.surfaces.top.exists === false)), m => { const p = pick1(m, x => x.surfaces.top.exposed.status === "unavailable" && x.surfaces.top.exists === false); p.surfaces.top.exposed = { ...p.surfaces.top.exposed, value: 0, status: "exact", reasons: [] }; }],
    "uncertain T exact": [msamples.filter(s => s.m.partitions.some(p => codes(p.surfaces.ends.a.exposed).concat(codes(p.surfaces.ends.b.exposed)).includes("junction-t-uncertain"))), m => { const p = pick1(m, x => codes(x.surfaces.ends.a.exposed).concat(codes(x.surfaces.ends.b.exposed)).includes("junction-t-uncertain")); const e = codes(p.surfaces.ends.a.exposed).includes("junction-t-uncertain") ? p.surfaces.ends.a : p.surfaces.ends.b; e.exposed = { ...e.exposed, value: 0, status: "exact", reasons: [] }; }],
    "room total exact over an unavailable partition": [has(p => p.surfaces.finish.total.status === "unavailable"), m => { const t = m.partitionSurfaces.finish.total; t.status = "exact"; t.reasons = []; t.value = m.partitionSurfaces.finish.known.value; }],
    "X cut end exposed": [has(p => (p.effective.pieces?.length ?? 0) > 1 && av(p.surfaces.finish.total)), m => { const p = pick1(m, x => (x.effective.pieces?.length ?? 0) > 1 && av(x.surfaces.finish.total)); set(p.surfaces.finish.total, p.surfaces.finish.total.value + 100); }],
    "90° end on an oblique partition": [[obl], m => { set(m.partitions[0].surfaces.ends.a.exposed, 4 * 50 * Math.SQRT2); }],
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
console.log(`geo stage C3b.2: ${rs.measured} random rooms (${rs.partitions} partitions; ${rs.invalid} generated invalid skipped; ${rs.permuted} re-measured reversed / renamed); ${rs.migrated} migrated rooms (${rs.migratedParts} partitions)`);
console.log(`geo stage C3b.2: surfaces — ${fmt(cover.kind)}`);
console.log(`geo stage C3b.2: reasons on parts not exact — ${fmt(cover.code)}`);
console.log(`geo stage C3b.2: statuses — ${fmt(cover.status)}`);
console.log(`geo stage C3b.2: boundaries — ${cover.boundary.length}: ${cover.boundary.join("; ")}`);
console.log(`geo stage C3b.2: mutants — ${fmt(cover.mutants)}`);
console.log(`geo stage C3b.2: ${n} checks passed`);
