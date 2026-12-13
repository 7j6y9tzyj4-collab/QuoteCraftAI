// Independent inventory oracle for the Stage B migration (owner, 12 December 2026; plan: issue #34 v3).
// It imports nothing from lib/ and never reads the migration's output to form its expectations: from the old room,
// the generator's own numbers (`val`) and the owner's answers it derives every source occurrence, copy and subfeature,
// the questions that must have been asked, each source's reason codes and disposition, its old geometry per view, its
// expected physical result, and the expected provenance of every piece of every wall. The drawing rules are a port of
// RoomSketch.tsx / roomGeom.ts / Room3D.tsx / FloorDraft.tsx (see docs/QM2-GEO-ORACLE-AUDIT.md); the dispositions and
// questions follow the spec in docs/QM2-GEO-MIGRATION.md.
const SIDES = ["A", "B", "C", "D"], CORNERS = ["AB", "BC", "CD", "DA"];
const OTOL = 1e-6, LIMIT = 50, MIN_PART = 6, DEFAULT_TH = 4.5;
export const CODES = {
  "outline-used": "migrated", "outline-chosen": "migrated", "outline-dropped": "partial", "outline-unused": "partial", "outline-out-of-range": "damaged", "ambiguous-wall": "skipped", "wall-chosen": "adjusted", "height-missing": "damaged",
  "part-survey-wall": "adjusted", "part-position-default": "adjusted", "part-clamped": "partial", "part-skipped": "skipped", "part-second-cut": "skipped",
  "part-no-wall": "skipped", "part-no-size": "damaged", "part-unknown-kind": "unsupported", "part-outline-chosen": "skipped", "part-damaged": "damaged",
  "kind-from-name": "adjusted", "kind-chosen": "adjusted", "kind-to-floor": "partial", "sill-default": "adjusted", "moved-to-A": "adjusted",
  "count-drawn": "adjusted", "height-as-drawn": "partial", "sill-as-drawn": "partial", "opening-skipped": "skipped", "copy-dropped": "skipped",
  "copies-summarized": "summarized", "not-on-wall": "skipped", "no-such-wall": "skipped", "overlap": "skipped", "place-unreadable": "damaged",
  "no-width": "damaged", "no-height-band": "damaged", "opening-damaged": "damaged", "count-damaged": "damaged", "id-renamed": "migrated",
  "thickness-default": "adjusted", "niche-side-default": "adjusted", "height-capped": "partial", "door-clamped": "partial", "door-height-capped": "partial",
  "door-dropped": "skipped", "niche-dropped": "skipped", "door-kept-float": "adjusted", "niche-kept-glass": "adjusted", "float-capped": "partial",
  "float-dropped": "partial", "glass-as-panel": "adjusted", "clipped": "partial", "feature-trimmed": "partial", "feature-omitted": "skipped",
  "partition-invalid": "skipped", "too-short": "skipped", "partition-skipped": "skipped", "partition-damaged": "damaged", "attribute-unsupported": "unsupported",
  "unsupported": "unsupported", "damaged-collection": "damaged",
};
const SEV = ["migrated", "adjusted", "partial", "summarized", "unsupported", "skipped", "damaged"];
export const disposition = codes => [...codes].reduce((d, c) => (SEV.indexOf(CODES[c]) > SEV.indexOf(d) ? CODES[c] : d), "migrated");
export const key = r => `${r.kind}/${r.occurrence}/${r.copy ?? ""}/${r.sub ?? ""}`;

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
const fin = v => typeof v === "number" && Number.isFinite(v);
const P = (x, y) => ({ x, y });
const add = (a, b, k = 1) => P(a.x + b.x * k, a.y + b.y * k);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;
const same = (a, b, t = 1e-6) => near(a.x, b.x, t) && near(a.y, b.y, t);
function onSeg(p, a, b, t = 1e-6) { const l = dist(a, b); if (l < 1e-12) return same(p, a, t); const u = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l); const q = add(a, P(b.x - a.x, b.y - a.y), u); return u >= -t / l && u <= 1 + t / l && dist(p, q) <= t; }
function inside(pts, p) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (onSeg(p, a, b)) return true;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
function area(pts) { let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.y - b.x * a.y; } return s / 2; }
function segsCross(a, b, c, d) {
  const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return onSeg(a, c, d) || onSeg(b, c, d) || onSeg(c, a, b) || onSeg(d, a, b);
}
/** A usable closed loop: 3+ corners, no zero wall, no wall doubling back, no contact between non-neighbours, area ≥ 1. */
export function validLoop(pts) {
  const n = pts.length;
  if (n < 3 || !pts.every(p => fin(p.x) && fin(p.y))) return false;
  for (let i = 0; i < n; i++) if (dist(pts[i], pts[(i + 1) % n]) <= 1e-6) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n], ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
    if (Math.abs(ux * vy - uy * vx) <= 1e-6 * Math.hypot(ux, uy) && ux * vx + uy * vy < 0) return false;
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { if (j === i + 1 || (i === 0 && j === n - 1)) continue; if (segsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return false; }
  return Math.abs(area(pts)) >= 1;
}

// ---------------------------------------------------------------------------------------------------------------
/** The full expectation for one room. `dec` uses the migration's question IDs (kind / occurrence / topic). */
// a saved count the views cannot read consistently (B6-3, B7-4): damaged. Numeric strings (" 2", "1e3") read as numbers.
const badCount = raw => {
  if (raw === undefined || raw === null) return false;
  if (typeof raw !== "number" && typeof raw !== "string") return true;                 // boolean, list, object
  if (typeof raw === "number" && !Number.isFinite(raw)) return true;                   // NaN, ±Infinity
  const n = +(raw || 1);                                                               // the sketch's count || 1 under ToNumber
  return !Number.isFinite(n) || Math.abs(n) > 9007199254740991;
};
const MAXL = 12000;                                          // the documented size limit (lib/geometry/units MAX_LENGTH)
const within = v => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= MAXL;
// what the old views compute from a field used with arithmetic / comparisons: ToNumber for numbers and strings, other types not numbers
const toNum = v => (v === undefined || v === null ? undefined : typeof v === "number" ? v : typeof v === "string" ? +v : "bad");
const fz = z => (Number.isFinite(z) ? z : null);         // a height band the 3D view cannot compute is not drawn
export function expect(room, dec, val, floorInfo, wallIds = []) {
  // a saved ID is kept only when it is a non-empty string used once among openings and partitions and not the room's
  // or a wall's ID; otherwise the placed element gets a new one and says so
  const savedIds = [...(Array.isArray(room.openings) ? room.openings : []), ...(Array.isArray(room.walls) ? room.walls : [])].map(x => (x && typeof x === "object" ? x.id : undefined)).filter(v => typeof v === "string" && v);
  const keeps = id => typeof id === "string" && !!id && savedIds.filter(v => v === id).length === 1 && id !== "room" && !wallIds.includes(id);
  const renamed = id => typeof id === "string" && !!id && !keeps(id);
  const Q = [], ask = (id, options) => { Q.push({ id, options }); const a = dec[id]; return typeof a === "string" && options.includes(a) ? a : null; };
  const pending = () => Q.some(q => !(typeof dec[q.id] === "string" && q.options.includes(dec[q.id])));
  const entries = new Map();
  const ent = (ref, savedId) => { const k = key(ref); if (!entries.has(k)) entries.set(k, { ref, savedId: typeof savedId === "string" && savedId ? savedId : null, codes: new Set(), old: null, expect: null }); return entries.get(k); };
  const code = (e, c) => e.codes.add(c);
  const L = val(room.length), W = val(room.width);
  if (!fin(L) || !fin(W)) return { status: "incomplete" };
  const lists = { openings: room.openings, walls: room.walls, parts: room.parts, fixtures: room.fixtures };
  for (const [name, v] of Object.entries(lists)) if (v !== undefined && v !== null && !Array.isArray(v)) code(ent({ kind: "collection", occurrence: 0, sub: name }), "damaged-collection");
  const arr = v => (Array.isArray(v) ? v : []);
  const Hs = val(room.height), H = fin(Hs) ? Hs : 96;
  const height = ent({ kind: "height", occurrence: 0 });
  height.old = { value: H }; if (!fin(Hs)) code(height, "height-missing");

  // ---- the shape (decided first: with the drawn outline the parts are not read at all)
  const partsIn = arr(room.parts);
  const outlineGiven = room.outline !== undefined && room.outline !== null;
  const raw = isObj(room.outline) ? room.outline.pts : undefined;
  const ptsFin = Array.isArray(raw) && raw.length >= 3 && raw.every(q => Array.isArray(q) && q.length >= 2 && fin(q[0]) && fin(q[1]));
  const ptsOk = ptsFin && raw.every(q => within(q[0]) && within(q[1]));
  const opts = ptsOk ? raw.map(q => P(q[0], q[1])) : [];
  const box = ptsOk ? (() => { const xs = opts.map(p => p.x), ys = opts.map(p => p.y); return Math.abs(Math.max(...xs) - Math.min(...xs) - L) < 0.2 && Math.abs(Math.max(...ys) - Math.min(...ys) - W) < 0.2; })() : false;
  const outlineValid = ptsOk && validLoop(opts);
  const counts = outlineValid && opts.length >= 4 && box;
  const floorPlanDrawsOutline = ptsOk && box;               // FloorDraft: 3+ corners, box within 0.2"
  const shapeE = ent({ kind: "shape", occurrence: 0 });
  if (ptsFin && !ptsOk) code(shapeE, "outline-out-of-range");
  let shape = "rectangle";
  if (outlineGiven) {
    if (counts && partsIn.length === 0) { shape = "outline"; code(shapeE, "outline-used"); }
    else {
      const a = ask("room/shape", outlineValid ? ["rectangle", "outline"] : ["rectangle"]);
      if (a === null) return { status: "questions", questions: Q };
      if (a === "outline") { shape = "outline"; code(shapeE, "outline-chosen"); }
      else code(shapeE, floorPlanDrawsOutline ? "outline-dropped" : "outline-unused");
    }
  }
  if (shape === "outline") partsIn.forEach((p0, i) => code(ent({ kind: "part", occurrence: i }, p0?.id), isObj(p0) ? "part-outline-chosen" : "part-damaged"));

  // ---- parts as the sketch reads them, after the answers
  const parts = [];
  if (shape === "rectangle") partsIn.forEach((p0, i) => {
    const e = ent({ kind: "part", occurrence: i }, p0?.id);
    if (!isObj(p0)) { code(e, "part-damaged"); return; }
    if (p0.kind !== "add" && p0.kind !== "cut") { code(e, "part-unknown-kind"); return; }
    const listKey = p0.kind === "cut" ? CORNERS[i % 4] : SIDES[i % 4], dropKey = p0.kind === "cut" ? "AB" : "A";
    const wall = typeof p0.wall === "string" ? p0.wall : typeof p0.wall === "number" && fin(p0.wall) ? String(p0.wall) : "";
    let k = wall || listKey;
    if (!wall && listKey !== dropKey) {
      const a = ask(`part/${i}/wall`, ["sketch", "survey", "skip"]);
      if (a === "survey") { k = dropKey; code(e, "part-survey-wall"); }
      if (a === "skip") { code(e, "part-skipped"); return; }
    }
    const pos = (typeof p0.pos === "string" && p0.pos) || "end";
    if (!["start", "middle", "end"].includes(pos)) code(e, "part-position-default");
    const a = val(p0.length) ?? 0, d = val(p0.depth) ?? 0;
    parts.push({ i, e, kind: p0.kind, key: k, a, d, pos });
  });
  // the sketch draws a part only with a size, on a real wall / corner, and only the first cut per corner
  const drawable = [], cutSeen = new Set();
  for (const p of parts) {
    const okKey = p.kind === "cut" ? CORNERS.includes(p.key) : SIDES.includes(p.key);
    if (!(p.a > 0 && p.d > 0)) { code(p.e, "part-no-size"); continue; }
    if (!okKey) { if (ask(`part/${p.i}/undrawn`, ["skip"])) code(p.e, "part-no-wall"); continue; }
    if (p.kind === "cut" && cutSeen.has(p.key)) { if (ask(`part/${p.i}/undrawn`, ["skip"])) code(p.e, "part-second-cut"); continue; }
    if (p.kind === "cut") cutSeen.add(p.key);
    drawable.push(p);
  }

  // ---- the walls with their provenance (directed pieces)
  const corner = [P(0, 0), P(L, 0), P(L, W), P(0, W)], dir = [P(1, 0), P(0, 1), P(-1, 0), P(0, -1)], nrm = [P(0, -1), P(1, 0), P(0, 1), P(-1, 0)], len = [L, W, L, W];
  let pieces = [];                                         // { a, b, ref }
  let used = drawable;
  if (shape === "rectangle") {
    const sizeLeft = new Set();
    for (;;) {                                             // clamped parts: ask, leave out, draw again
      const cut = [undefined, undefined, undefined, undefined], drawnSize = new Map();
      for (const p of used) if (p.kind === "cut") { const k = CORNERS.indexOf(p.key); cut[k] = { a: Math.min(p.a, len[k] - 1), d: Math.min(p.d, len[(k + 1) % 4] - 1), p }; drawnSize.set(p, cut[k]); }
      for (let k = 0; k < 4; k++) { const s0 = cut[(k + 3) % 4]?.d ?? 0, e0 = cut[k]?.a ?? 0, free = len[k] - s0 - e0; for (const p of used) if (p.kind === "add" && p.key === SIDES[k]) drawnSize.set(p, { a: Math.min(p.a, free), d: p.d }); }
      let out = null;
      for (const p of used) {
        const d = drawnSize.get(p);
        if (near(d.a, p.a) && near(d.d, p.d)) continue;
        const a = ask(`part/${p.i}/size`, ["as-drawn", "skip"]);
        if (a === "skip") { out = p; break; }
        if (a === "as-drawn") code(p.e, "part-clamped");
      }
      if (!out) break;
      code(out.e, "part-skipped"); used = used.filter(p => p !== out); sizeLeft.add(`part/${out.i}/size`);
      for (const p of used) p.e.codes.delete("part-clamped");
      for (let i = Q.length - 1; i >= 0; i--) if (Q[i].id.endsWith("/size") && !sizeLeft.has(Q[i].id)) Q.splice(i, 1);
    }
    const cut = [undefined, undefined, undefined, undefined];
    for (const p of used) if (p.kind === "cut") { const k = CORNERS.indexOf(p.key); cut[k] = { a: Math.min(p.a, len[k] - 1), d: Math.min(p.d, len[(k + 1) % 4] - 1), p }; }
    const pts = [];                                        // { p, ref } : the piece from this point to the next
    for (let k = 0; k < 4; k++) {
      const s0 = cut[(k + 3) % 4]?.d ?? 0, e0 = cut[k]?.a ?? 0, free = len[k] - s0 - e0;
      const side = { kind: "shape", occurrence: 0, sub: SIDES[k] };
      pts.push({ p: add(corner[k], dir[k], s0), ref: side });
      const bays = used.filter(p => p.kind === "add" && p.key === SIDES[k]).map(p => { const a = Math.min(p.a, free); return { p, a, t: p.pos === "start" ? s0 : p.pos === "middle" ? s0 + (free - a) / 2 : len[k] - e0 - a }; }).sort((x, y) => x.t - y.t);
      for (const b of bays) {
        const p1 = add(corner[k], dir[k], b.t), p2 = add(p1, nrm[k], b.p.d), p3 = add(p2, dir[k], b.a), p4 = add(p1, dir[k], b.a);
        const r = sub => ({ kind: "part", occurrence: b.p.i, sub });
        pts.push({ p: p1, ref: r("l") }, { p: p2, ref: r("b") }, { p: p3, ref: r("r") }, { p: p4, ref: side });
      }
      const endPt = add(corner[k], dir[k], len[k] - e0), c = cut[k], next = { kind: "shape", occurrence: 0, sub: SIDES[(k + 1) % 4] };
      if (c) { const q = add(endPt, dir[(k + 1) % 4], c.d), r = sub => ({ kind: "part", occurrence: c.p.i, sub }); pts.push({ p: endPt, ref: r("1") }, { p: q, ref: r("2") }, { p: add(q, dir[k], c.a), ref: next }); }
      else pts.push({ p: endPt, ref: next });
    }
    pieces = pts.map((x, i) => ({ a: x.p, b: pts[(i + 1) % pts.length].p, ref: x.ref })).filter(x => dist(x.a, x.b) > 1e-9);
  } else {
    pieces = opts.map((a, i) => ({ a, b: opts[(i + 1) % opts.length], ref: { kind: "shape", occurrence: 0, sub: `edge-${i}` } }));
  }
  // the loop's corners: rectangle pieces merged where they continue straight; an outline keeps every stored edge as
  // its own wall (each may carry a saved wall ID and lock)
  const corners = [];
  if (shape === "outline") corners.push(...opts);
  else for (let i = 0; i < pieces.length; i++) {
    const prev = pieces[(i - 1 + pieces.length) % pieces.length], cur = pieces[i];
    const ux = prev.b.x - prev.a.x, uy = prev.b.y - prev.a.y, vx = cur.b.x - cur.a.x, vy = cur.b.y - cur.a.y;
    if (!(Math.abs(ux * vy - uy * vx) < 1e-9 * Math.hypot(ux, uy) * Math.hypot(vx, vy) + 1e-12 && ux * vx + uy * vy > 0)) corners.push(cur.a);
  }
  const loopOk = validLoop(corners);
  if (pending()) return { status: "questions", questions: Q };
  if (!loopOk) return { status: "incomplete" };
  const onWalls = (a, b) => { let hit = 0; for (let i = 0; i < corners.length; i++) { const c = corners[i], d = corners[(i + 1) % corners.length]; if (onSeg(a, c, d) && onSeg(b, c, d)) hit++; } return hit === 1; };

  // ---- old geometry: the sketch's own drawing before any answer, and the floor plan's
  {
    const sk = [];
    partsIn.forEach((p0, i) => { if (!isObj(p0) || (p0.kind !== "add" && p0.kind !== "cut")) return; const a = val(p0.length) ?? 0, d = val(p0.depth) ?? 0; const w = typeof p0.wall === "string" ? p0.wall : typeof p0.wall === "number" && fin(p0.wall) ? String(p0.wall) : ""; if (a > 0 && d > 0) sk.push({ i, kind: p0.kind, key: w || (p0.kind === "cut" ? CORNERS[i % 4] : SIDES[i % 4]), a, d, pos: (typeof p0.pos === "string" && p0.pos) || "end" }); });
    const cut = [undefined, undefined, undefined, undefined];
    for (const p of sk) if (p.kind === "cut") { const k = CORNERS.indexOf(p.key); if (k >= 0 && !cut[k]) cut[k] = { a: Math.min(p.a, len[k] - 1), d: Math.min(p.d, len[(k + 1) % 4] - 1), p }; }
    const pts = [], own = [];
    for (let k = 0; k < 4; k++) {
      const s0 = cut[(k + 3) % 4]?.d ?? 0, e0 = cut[k]?.a ?? 0, free = len[k] - s0 - e0;
      pts.push(add(corner[k], dir[k], s0)); own.push(null);
      const bays = sk.filter(p => p.kind === "add" && p.key === SIDES[k]).map(p => { const a = Math.min(p.a, free); return { p, a, t: p.pos === "start" ? s0 : p.pos === "middle" ? s0 + (free - a) / 2 : len[k] - e0 - a }; }).sort((x, y) => x.t - y.t);
      for (const b of bays) { const p1 = add(corner[k], dir[k], b.t), p2 = add(p1, nrm[k], b.p.d); pts.push(p1, p2, add(p2, dir[k], b.a), add(p1, dir[k], b.a)); own.push(b.p.i, b.p.i, b.p.i, null); }
      const endPt = add(corner[k], dir[k], len[k] - e0), c = cut[k];
      if (c) { const q = add(endPt, dir[(k + 1) % 4], c.d); pts.push(endPt, q, add(q, dir[k], c.a)); own.push(c.p.i, c.p.i, null); } else { pts.push(endPt); own.push(null); }
    }
    for (const p of sk) { const idx = own.map((o, k) => (o === p.i ? k : -1)).filter(k => k >= 0); if (idx.length) ent({ kind: "part", occurrence: p.i }).old = { pts: [...idx.map(k => pts[k]), pts[(idx[idx.length - 1] + 1) % pts.length]] }; }
    const Lf = val(room.length) || 120, Wf = val(room.width) || 96;
    let fp = [P(0, 0), P(Lf, 0), P(Lf, Wf), P(0, Wf)];
    if (ptsOk) { const xs = opts.map(p => p.x), ys = opts.map(p => p.y); if (Math.abs(Math.max(...xs) - Math.min(...xs) - Lf) < 0.2 && Math.abs(Math.max(...ys) - Math.min(...ys) - Wf) < 0.2) fp = opts; }
    shapeE.old = { sketch: pts, floorPlan: fp };
  }

  // ---- doors and windows
  const opsIn = arr(room.openings);
  const ops = opsIn.map((o0, i) => {
    const o = isObj(o0) ? o0 : {};
    const placed = typeof o.wallId === "string" && fin(o.at);
    const wall = typeof o.wall === "string" ? o.wall : typeof o.wall === "number" && fin(o.wall) ? String(o.wall) : "";
    const drawnWall = placed ? "" : wall || SIDES[i % 4];
    const rc = o.count || 1, nNum = Number(rc), bad = badCount(o.count);
    return { o0, o, i, placed, wall, drawnWall, side: drawnWall, ow: val(o.w), oh: val(o.h), nNum, bad, N: bad ? 0 : nNum > 0 ? Math.ceil(nNum) : 0, name: typeof o.name === "string" ? o.name : typeof o.name === "number" && fin(o.name) ? String(o.name) : "", skip: false, keep: null };
  });
  // first-stage questions: wall and count
  for (const op of ops) {
    if (!isObj(op.o0) || op.bad) continue;
    if (!op.placed && !op.wall && op.i % 4 !== 0) {
      const a = ask(`opening/${op.i}/wall`, ["sketch", "wall-A", "skip"]);
      if (a === "wall-A") op.side = "A"; if (a === "skip") op.skip = "opening-skipped";
      if (a === null) op.pending = true;
    }
    if (op.skip) continue;                                   // nothing more is asked about a skipped opening
    const raw = op.o.count, ok = raw === undefined || raw === null || (Number.isInteger(raw) && raw >= 1 && raw <= LIMIT);
    op.keep = op.N;
    if (!ok) {
      const options = op.N >= 1 ? (op.N > 1 && op.N <= LIMIT ? ["drawn", "one", "skip"] : ["one", "skip"]) : ["skip"];
      const a = ask(`opening/${op.i}/count`, options);
      if (a === "one") { op.keep = 1; op.countOne = true; } else if (a === "skip") op.skip = "opening-skipped"; else if (a === "drawn") op.countDrawn = true; else { op.pending = true; op.keep = Math.min(op.N, 1); }
    }
  }
  const expanded = ops.reduce((s, op) => s + (op.skip || !isObj(op.o0) || op.bad ? 0 : op.keep ?? 0), 0);
  if (expanded > 300) return { status: "incomplete" };
  // PR #29 format (wallId + at): the saved place on that engine's walls — the stored outline (IDs: saved when non-empty,
  // unique and not "room", else w<k>) when it had 4+ corners matching the size, else the rectangle A–D
  const pr29Walls = (() => {
    if (!(ptsOk && opts.length >= 4 && box)) return [0, 1, 2, 3].map(k => ({ id: SIDES[k], a: corner[k], b: corner[(k + 1) % 4] }));
    const ids = isObj(room.outline) && Array.isArray(room.outline.ids) && room.outline.ids.length === opts.length ? room.outline.ids : null;
    const good = v => typeof v === "string" && v.length > 0;
    const taken = new Set((ids ?? []).filter(good));          // that engine's IDs: saved when unique ("room" too), else w<k>
    return opts.map((a, i) => {
      const sid = ids?.[i];
      let id;
      if (good(sid) && ids.filter(v => v === sid).length === 1) id = sid;
      else { let k = i; id = `w${k}`; while (taken.has(id)) id = `w${++k}`; taken.add(id); }
      return { id, saved: typeof sid === "string" ? sid : undefined, a, b: opts[(i + 1) % opts.length] };
    });
  })();
  const pr29Place = (op, edge) => {
    const w = edge !== undefined ? pr29Walls[edge] : pr29Walls.find(x => x.id === op.o.wallId);
    if (!w) { const c = pr29Walls.map((x, k) => (x.saved !== undefined && x.saved === op.o.wallId ? k : -1)).filter(k => k >= 0); return c.length > 1 ? { ambiguous: c } : "no-such-wall"; }
    if (op.ow === null) return "no-width";
    if (!within(op.o.at)) return "place-unreadable";
    if (typeof op.o.sill === "number" && !within(op.o.sill)) return "no-height-band";
    const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), u = P((w.b.x - w.a.x) / l, (w.b.y - w.a.y) / l), oh0 = op.oh ?? 0;
    const door = /двер|door|проріз|opening|арк/i.test(op.name), z0 = door ? 0 : typeof op.o.sill === "number" ? op.o.sill : H - oh0 - 12;
    return { a: add(w.a, u, op.o.at), b: add(w.a, u, op.o.at + op.ow), z0, z1: z0 + oh0, door };
  };
  // the sketch's spread: every opening on its drawn wall (also the ones left out), the moved one placed alone on A
  const band = (op) => {
    const oh0 = op.oh ?? 0, door = /двер|door|проріз|opening|арк/i.test(op.name), sill = op.o.sill;
    const z0 = door ? 0 : typeof sill === "number" ? Math.max(0, Math.min(H - oh0, sill)) : Math.max(0, Math.min(H - oh0, H - oh0 - 12));
    return { z0, z1: door ? Math.min(oh0 || 80, H) : Math.min(H, z0 + oh0), door };
  };
  const spread = (sideOf, emit) => {
    const out = new Map();
    for (let k = 0; k < 4; k++) {
      const list = ops.filter(op => sideOf(op) === SIDES[k]);
      if (!list.some(emit)) continue;
      const total = list.reduce((s, op) => s + (op.ow ?? 0) * op.nNum, 0), gap = Math.max(0, (len[k] - total) / (list.length + 1));
      let cur = gap, broken = false;
      for (const op of list) {
        const ow = op.ow ?? 0, n = op.nNum > 0 ? Math.min(Math.ceil(op.nNum), LIMIT) : 0;
        for (let c = 0; c < n; c++) {
          const fromT = typeof op.o.t === "number" && c === 0;
          if (fromT) broken = false;                       // the app's cursor restarts at a place given by t
          const start = fromT ? Math.max(0, Math.min(len[k] - ow, op.o.t * (len[k] - ow))) : cur;
          if (emit(op)) { if (!out.has(op)) out.set(op, []); out.get(op).push(broken || !within(start) || !within(start + ow) ? { c, unreadable: true } : { c, a: add(corner[k], dir[k], start), b: add(corner[k], dir[k], start + ow), ...band(op) }); }
          cur = start + ow + gap;
        }
        if (op.nNum > LIMIT) broken = true;
      }
    }
    return out;
  };
  const drawn = spread(op => op.drawnWall, () => true);
  const moved = new Map();
  for (const op of ops) if (op.side !== op.drawnWall) moved.set(op, spread(x => (x === op ? op.side : x.drawnWall), x => x === op).get(op) ?? []);
  const expOpenings = [];
  for (const op of ops) {
    const copyRef = c => ({ kind: "opening", occurrence: op.i, copy: c });
    const drawnCopies = drawn.get(op) ?? [];
    const conc = Math.min(op.N, LIMIT);
    const all = [];
    if (!isObj(op.o0)) { code(ent({ kind: "opening", occurrence: op.i }, null), "opening-damaged"); continue; }
    if (op.bad) { const e = ent({ kind: "opening", occurrence: op.i }, op.o.id); code(e, "count-damaged"); e.old = { unavailable: true }; continue; }
    if (op.N === 0) all.push(ent({ kind: "opening", occurrence: op.i }, op.o.id));
    const p29 = op.placed ? pr29Place(op) : null;
    for (let c = 0; c < conc; c++) { const e = ent(copyRef(c), op.o.id); if (op.placed) { e.old = c === 0 && p29 && p29.a ? { a: p29.a, b: p29.b, z0: fz(p29.z0), z1: fz(p29.z1) } : { unavailable: true }; all.push(e); continue; } e.old = drawnCopies[c] && !drawnCopies[c].unreadable ? { a: drawnCopies[c].a, b: drawnCopies[c].b, z0: fz(drawnCopies[c].z0), z1: fz(drawnCopies[c].z1) } : { unavailable: true }; all.push(e); }
    let summary = null;
    if (op.N > LIMIT) { summary = ent({ kind: "opening", occurrence: op.i, copy: LIMIT }, op.o.id); summary.range = [LIMIT, op.N - 1]; summary.old = { unavailable: true }; code(summary, "copies-summarized"); }
    const everyone = summary ? [...all, summary] : all;
    const codeAll = c => everyone.forEach(e => code(e, c));
    if (op.skip) { codeAll(op.skip); continue; }
    if (op.pending) continue;
    if (op.countDrawn) all.forEach(e => code(e, "count-drawn"));
    if (op.countOne) { all.slice(1).forEach(e => code(e, "copy-dropped")); }
    const keepN = op.countOne ? 1 : conc;
    if (!op.placed && !SIDES.includes(op.side)) { if (ask(`opening/${op.i}/place`, ["skip"])) codeAll("no-such-wall"); continue; }
    if (op.ow === null) { if (ask(`opening/${op.i}/width`, ["skip"])) codeAll("no-width"); continue; }
    let copies;
    if (op.placed) {
      let pl = p29;
      if (pl && typeof pl === "object" && pl.ambiguous) {
        const a = ask(`opening/${op.i}/place`, [...pl.ambiguous.map(k => `edge-${k}`), "skip"]);
        if (a === "skip") { codeAll("ambiguous-wall"); continue; }
        if (a === null) continue;
        pl = pr29Place(op, Number(a.slice(5)));
        all.slice(0, keepN).forEach(e => code(e, "wall-chosen"));
        if (all[0] && pl && pl.a) all[0].old = { a: pl.a, b: pl.b, z0: fz(pl.z0), z1: fz(pl.z1) };
      }
      if (pl === "no-such-wall") { if (ask(`opening/${op.i}/place`, ["skip"])) codeAll("no-such-wall"); continue; }
      if (pl === "place-unreadable") { if (ask(`opening/${op.i}/place`, ["skip"])) codeAll("place-unreadable"); continue; }
      if (pl === "no-height-band") { if (ask(`opening/${op.i}/height`, ["skip"])) codeAll("no-height-band"); continue; }
      copies = [pl];
    } else copies = (op.side === op.drawnWall ? drawnCopies : moved.get(op)).slice(0, keepN);
    if (copies.length < keepN || copies.some(c => c.unreadable)) { if (ask(`opening/${op.i}/place`, ["skip"])) codeAll("place-unreadable"); continue; }
    const { z0, z1, door } = copies[0], sill = op.o.sill;
    if (!fin(z0) || !fin(z1) || !(z1 > z0)) { if (ask(`opening/${op.i}/height`, ["skip"])) codeAll("no-height-band"); continue; }
    const mis = op.oh === null ? "height" : !near(z1 - z0, op.oh) ? "height" : !door && typeof sill === "number" && !near(z0, sill) ? "sill" : "";
    if (mis) {
      const a = ask(`opening/${op.i}/height`, ["as-drawn", "skip"]);
      if (a === "skip") { codeAll("opening-skipped"); continue; }
      if (a === null) continue;
      all.slice(0, keepN).forEach(e => code(e, mis === "height" ? "height-as-drawn" : "sill-as-drawn"));
    } else if (!door && typeof sill !== "number") all.slice(0, keepN).forEach(e => code(e, "sill-default"));
    // kind: a known name that agrees with the drawing, else asked
    const hits = ["door", "window", "passage"].filter(k => ({ door: /двер|door|drzwi|puerta/i, window: /вікн|window|okn[oa]|ventana/i, passage: /проріз|арк|opening|arch|przej[sś]ci|otw[oó]r|paso|pasaje|arco|abertura/i })[k].test(op.name));
    const drawnAs = door ? "floor" : "window";
    let kind = null;
    if (hits.length === 1 && (hits[0] === "window") === (drawnAs === "window") && !(hits[0] !== "window" && typeof sill === "number" && fin(sill) && sill > 0)) { kind = hits[0]; all.slice(0, keepN).forEach(e => code(e, "kind-from-name")); }
    else { const a = ask(`opening/${op.i}/kind`, ["door", "window", "passage"]); if (a === null) continue; kind = a; all.slice(0, keepN).forEach(e => code(e, "kind-chosen")); if (a !== "window" && z0 > 1e-6) all.slice(0, keepN).forEach(e => code(e, "kind-to-floor")); }
    if (op.side !== op.drawnWall) all.slice(0, keepN).forEach(e => code(e, "moved-to-A"));
    if (!copies.every(c => onWalls(c.a, c.b))) { if (ask(`opening/${op.i}/place`, ["skip"])) codeAll("not-on-wall"); continue; }
    const swing = op.o.swing === "in" || op.o.swing === "out" ? op.o.swing : null, hinge = op.o.hinge === "left" || op.o.hinge === "right" ? op.o.hinge : null;
    copies.forEach((c, n) => { const e = all[n]; if (n === 0 && renamed(op.o.id)) code(e, "id-renamed"); e.expect = { a: c.a, b: c.b, kind, z0: kind === "window" ? z0 : 0, z1: kind === "window" ? z1 : z1 - z0, width: op.ow, swing, hinge, label: op.name || null }; expOpenings.push({ op, e }); });
  }
  // overlap: an answered "skip" leaves the opening out and the others are checked again
  const left = new Set();
  for (;;) {
    const live = expOpenings.filter(x => x.e.expect && !x.op.overlapGone);
    const bad = new Set();
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const p = live[i].e.expect, q = live[j].e.expect;
      // same wall, overlapping along it and in height
      const wallOf = x => { for (let k = 0; k < corners.length; k++) { const c = corners[k], d = corners[(k + 1) % corners.length]; if (onSeg(x.a, c, d) && onSeg(x.b, c, d)) return k; } return -1; };
      const wp = wallOf(p), wq = wallOf(q); if (wp !== wq) continue;
      const c = corners[wp], d = corners[(wp + 1) % corners.length], l = dist(c, d), t = x => ((x.x - c.x) * (d.x - c.x) + (x.y - c.y) * (d.y - c.y)) / l;
      const [p0, p1] = [t(p.a), t(p.b)].sort((x, y) => x - y), [q0, q1] = [t(q.a), t(q.b)].sort((x, y) => x - y);
      if (p0 < q1 - 1e-6 && q0 < p1 - 1e-6 && p.z0 < q.z1 - 1e-6 && q.z0 < p.z1 - 1e-6) { bad.add(live[i].op); bad.add(live[j].op); }
    }
    // an opening that does not fit its wall's height (only PR #29 places are not clamped by the sketch) is asked the same way
    for (const x of live) { const e = x.e.expect; if (e.z0 < -OTOL || e.z1 > H + OTOL) bad.add(x.op); }
    let gone = null;
    for (const x of live) if (bad.has(x.op)) { const a = ask(`opening/${x.op.i}/overlap`, ["skip"]); if (a === "skip" && !gone) gone = x.op; }
    if (!gone) break;
    gone.overlapGone = true; left.add(`opening/${gone.i}/overlap`);
    for (let i = Q.length - 1; i >= 0; i--) if (Q[i].id.endsWith("/overlap") && !left.has(Q[i].id)) Q.splice(i, 1);
    for (const e of entries.values()) if (e.ref.kind === "opening" && e.ref.occurrence === gone.i) { e.codes.add("overlap"); e.expect = null; }
  }

  // ---- partitions
  arr(room.walls).forEach((w0, i) => {
    const e = ent({ kind: "partition", occurrence: i }, w0?.id);
    if (!isObj(w0)) { code(e, "partition-damaged"); return; }
    const w = w0;
    const subs = {};
    const sub = name => (subs[name] ??= ent({ kind: "partition", occurrence: i, sub: name }, w.id));
    if (w.door !== undefined && w.door !== null) sub("door");
    if (w.niche !== undefined && w.niche !== null) sub("niche");
    if (w.glassTop) code(sub("glassTop"), "attribute-unsupported");
    if (w.access) code(sub("access"), "attribute-unsupported");
    if (isObj(w.niche) && w.niche.shelves !== undefined) code(sub("shelves"), "attribute-unsupported");
    const whole = c => { code(e, c); for (const s of ["door", "niche"]) if (subs[s]) code(subs[s], c); };
    if (![w.x1, w.y1, w.x2, w.y2].every(within)) { whole("partition-damaged"); return; }
    const a = P(w.x1, w.y1), b = P(w.x2, w.y2), l = dist(a, b);
    const tN = w.th ? toNum(w.th) : undefined, hN = toNum(w.h);
    e.old = { a, b, th2d: tN === undefined ? DEFAULT_TH : within(tN) ? tN : null, h3d: hN === "bad" ? null : Math.min(H, typeof hN === "number" && hN > 0 ? hN : H), drawn3d: l >= 1 };
    let th = DEFAULT_TH;
    if (tN === undefined) code(e, "thickness-default"); else if (fin(tN) && tN > 0 && tN < 48) th = tN; else { whole("partition-damaged"); return; }
    if (hN === "bad") { whole("partition-damaged"); return; }
    const glass = w.glass === "panel" || w.glass === "door" ? w.glass : w.glass ? "panel" : null;
    if (w.glass && glass === "panel" && w.glass !== "panel") code(e, "glass-as-panel");
    let height = undefined;
    if (typeof hN === "number" && !(typeof w.h === "string" && w.h.trim() === "")) {
      if (fin(hN) && hN > 0 && hN <= H + 1e-6) height = hN;
      else { const ans = ask(`partition/${i}/height`, ["as-drawn", "skip"]); if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return; code(e, "height-capped"); height = hN > H ? H : undefined; }
    }
    const wh = height ?? H;
    let float = undefined;
    const fN = toNum(w.float);
    if (w.float !== undefined && w.float !== null && w.float !== 0 && w.float !== "") {
      if (fN === "bad") { whole("partition-damaged"); return; }
      if (fin(fN) && fN > 0) {
        if (fN > wh + 1e-6) { const ans = ask(`partition/${i}/float`, ["as-drawn", "skip"]); if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return; code(e, "float-capped"); float = wh; }
        else float = fN;
      } else { const ans = ask(`partition/${i}/float`, ["without-float", "skip"]); if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return; code(e, "float-dropped"); }
    }
    if (l < MIN_PART) { if (ask(`partition/${i}/short`, ["skip"])) whole("too-short"); return; }
    // the doorway: both views clamp it to the partition; glass hides it in both; float hides it in 3D only
    let door = null;
    if (subs.door) {
      const d = w.door, de = subs.door;
      const ok = isObj(d) && [d.at, d.w, d.h].every(within) && d.w > 0 && d.h > 0;
      if (!ok) { const ans = ask(`partition/${i}/door`, ["without-door", "skip"]); if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return; code(de, "door-dropped"); }
      else if (glass) { const ans = ask(`partition/${i}/door`, ["without-door", "skip"]); if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return; code(de, "door-dropped"); }
      else {
        const a0 = Math.max(0, Math.min(l, d.at)), a1 = Math.max(a0, Math.min(l, d.at + d.w)), dh = Math.min(wh, d.h);
        const clamped = !near(a0, d.at) || !near(a1 - a0, d.w), capped = !near(dh, d.h);
        const opts = float !== undefined ? ["keep-door", "without-door", "skip"] : (clamped || capped) ? (a1 - a0 > 1e-6 ? ["as-drawn", "without-door", "skip"] : ["without-door", "skip"]) : null;
        if (opts) {
          const ans = ask(`partition/${i}/door`, opts);
          if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return;
          if (ans === "without-door") code(de, "door-dropped");
          else { if (ans === "keep-door") code(de, "door-kept-float"); if (clamped) code(de, "door-clamped"); if (capped) code(de, "door-height-capped"); door = { offset: a0, width: a1 - a0, height: dh }; }
        } else door = { offset: d.at, width: d.w, height: d.h };
      }
    }
    let niche = null;
    if (subs.niche) {
      const n = w.niche, ne = subs.niche;
      const side = n?.side === -1 ? -1 : n?.side === 1 || n?.side === undefined || n?.side === null ? 1 : 0;
      const ok = isObj(n) && [n.at, n.w, n.h, n.y].every(within) && n.w > 0 && n.h > 0 && side !== 0;
      const fits = ok && n.at >= -1e-6 && n.at + n.w <= l + 1e-6 && n.y >= -1e-6 && n.y + n.h <= wh + 1e-6;
      if (!ok || !fits) { const ans = ask(`partition/${i}/niche`, ["without-niche", "skip"]); if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return; code(ne, "niche-dropped"); }
      else {
        if (n.side === undefined || n.side === null) code(ne, "niche-side-default");
        if (glass) { const ans = ask(`partition/${i}/niche`, ["keep-niche", "without-niche", "skip"]); if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return; if (ans === "without-niche") code(ne, "niche-dropped"); else { code(ne, "niche-kept-glass"); niche = { offset: n.at, width: n.w, height: n.h, sill: n.y, side }; } }
        else niche = { offset: n.at, width: n.w, height: n.h, sill: n.y, side };
      }
    }
    // clipping: the stretches of the stored segment inside the room, directed from its stored start
    let A = a, B = b;
    const ts = [0, 1], dx = b.x - a.x, dy = b.y - a.y;
    for (let k = 0; k < corners.length; k++) {
      const c = corners[k], d = corners[(k + 1) % corners.length], ex = d.x - c.x, ey = d.y - c.y, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) { if (Math.abs((c.x - a.x) * dy - (c.y - a.y) * dx) <= 1e-6 * l) for (const q of [c, d]) ts.push(((q.x - a.x) * dx + (q.y - a.y) * dy) / (l * l)); continue; }
      const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / den, u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / den;
      if (u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
    }
    const cuts = [...new Set(ts.filter(t => t >= 0 && t <= 1).map(t => Math.round(t * 1e12) / 1e12))].sort((x, y) => x - y);
    const runs = [];
    for (let k = 0; k + 1 < cuts.length; k++) { const t0 = cuts[k], t1 = cuts[k + 1]; if (t1 - t0 < 1e-12 || !inside(corners, add(a, P(dx, dy), (t0 + t1) / 2))) continue; const last = runs[runs.length - 1]; if (last && Math.abs(last[1] - t0) < 1e-12) last[1] = t1; else runs.push([t0, t1]); }
    if (!(runs.length === 1 && runs[0][0] === 0 && runs[0][1] === 1)) {
      const at = t => add(a, P(dx, dy), t), usable = runs.filter(r => dist(at(r[0]), at(r[1])) >= MIN_PART);   // as the model measures it
      let pick = null, options = ["skip"];
      if (usable.length) {
        const mid = usable.find(r => r[0] < 0.5 - 1e-12 && r[1] > 0.5 + 1e-12);
        if (mid) { pick = [mid]; options = ["fit", "skip"]; }
        else { const best = Math.max(...usable.map(r => r[1] - r[0])), top = usable.filter(r => Math.abs(r[1] - r[0] - best) < 1e-12); pick = top; options = top.length === 1 ? ["fit", "skip"] : [...top.map((_, k) => `run-${k}`), "skip"]; }
      }
      const ans = ask(`partition/${i}/fit`, options);
      if (ans === "skip") { whole("partition-skipped"); return; } if (ans === null) return;
      const run = ans === "fit" ? pick[0] : pick[Number(ans.slice(4))];
      A = add(a, P(dx, dy), run[0]); B = add(a, P(dx, dy), run[1]);
      code(e, "clipped");
      const shift = run[0] * l, nl = (run[1] - run[0]) * l;
      const fit = (f, s) => { if (!f) return f; const o = f.offset - shift, lo = Math.max(0, o), hi = Math.min(nl, o + f.width); if (hi - lo <= 1e-9) { code(subs[s], "feature-omitted"); return null; } if (!near(lo, o) || !near(hi - lo, f.width)) code(subs[s], "feature-trimmed"); return { ...f, offset: lo, width: hi - lo }; };
      door = fit(door, "door"); niche = fit(niche, "niche");
    }
    if (renamed(w.id)) code(e, "id-renamed");
    e.expect = { a: A, b: B, thickness: th, height, door, niche, glass, float, label: (typeof w.label === "string" && w.label) || null };
  });

  // ---- not in the model yet
  arr(room.fixtures).forEach((f, i) => code(ent({ kind: "fixture", occurrence: i }, f?.id), "unsupported"));
  if (room.ceiling !== undefined && room.ceiling !== null) {
    if (isObj(room.ceiling)) { code(ent({ kind: "ceiling", occurrence: 0 }), "unsupported"); arr(room.ceiling.tiers).forEach((_, k) => code(ent({ kind: "ceiling", occurrence: 0, sub: `tier-${k}` }), "unsupported")); }
    else if (room.ceiling) code(ent({ kind: "collection", occurrence: 0, sub: "ceiling" }), "damaged-collection");
  }
  for (const e of entries.values()) e.disposition = disposition(e.codes);
  const complete = [...entries.values()].every(e => e.disposition === "migrated" || e.disposition === "adjusted");
  return { status: pending() ? "questions" : "ready", questions: Q, shape, H, L, W, corners, pieces, entries, complete, floor: floorInfo };
}
