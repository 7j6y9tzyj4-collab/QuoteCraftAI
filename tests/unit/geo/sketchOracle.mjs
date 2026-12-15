// Round 6 (issue #34 v3): superseded as the migration oracle by inventoryOracle.mjs; kept as the audited port of the
// sketch (its rule table is in docs/QM2-GEO-ORACLE-AUDIT.md). `sketch()` still uses the round-5 decision keys and is
// not called by the tests; `floorPlan()` is.
// Independent oracle for the Stage B migration (owner, 12 December 2026). It imports nothing from lib/ and does not
// use the engine's parser: sizes come from the generator's own numbers (`val`). It is a direct port of how the current
// app draws an old room — components/RoomSketch.tsx / lib/roomGeom.ts (rectangle, niches / cut corners, doors and
// windows with t / spread / count / sill) and components/FloorDraft.tsx (place on the floor plan) — plus the owner's
// answers as the migration spec defines them (docs/QM2-GEO-MIGRATION.md): a part or opening left out disappears
// without moving anything else, "survey" / "wall-A" put a part / opening on A (AB), "one" keeps the first copy.
const WALLS = ["A", "B", "C", "D"], CORNERS = ["AB", "BC", "CD", "DA"];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const validId = v => typeof v === "string" && v.length > 0;

/** The keys the migration spec gives old elements (saved ID, else a positional one; a repeat gets "@index"). */
export function keys(items, prefix, dedupeWith, taken = []) {
  const seen = new Set(taken);   // openings and partitions share one key space
  return (items || []).map((x, i) => {
    let k = validId(x?.id) ? x.id : `${prefix}-${i}`;
    if (dedupeWith === "@") { if (seen.has(k)) { k = `${k}@${i}`; while (seen.has(k)) k = `${k}'`; } }
    else { if (!validId(x?.id) || seen.has(k) || k === "room") k = `${prefix}-${i}`; while (seen.has(k)) k = `${k}'`; }
    seen.add(k);
    return k;
  });
}

/** The room as the sketch draws it, after the owner's answers. */
export function sketch(room, val, dec = {}) {
  const L = val(room.length) || 0, W = val(room.width) || 0, H = val(room.height) || 96;
  const corner = [[0, 0], [L, 0], [L, W], [0, W]], dir = [[1, 0], [0, 1], [-1, 0], [0, -1]], nrm = [[0, -1], [1, 0], [0, 1], [-1, 0]], len = [L, W, L, W];
  // ---- parts (RoomSketch: wall by list place, pos end, a > 0 && d > 0, first cut per corner, sizes clamped)
  const pk = keys(room.parts, "part", "'");
  const parts = (room.parts || []).map((p, i) => {
    const q = p && typeof p === "object" ? p : {};
    const listWall = q.kind === "cut" ? CORNERS[i % 4] : WALLS[i % 4];
    let wall = (typeof q.wall === "string" && q.wall) || listWall;
    if (!q.wall && dec[`part:${pk[i]}:wall`] === "survey") wall = q.kind === "cut" ? "AB" : "A";
    const pos = (typeof q.pos === "string" && q.pos) || "end";
    // RoomSketch draws a cut only for kind "cut" and a niche only for kind "add": any other kind is drawn as nothing
    return { key: pk[i], kind: q.kind, a: val(q.length) || 0, d: val(q.depth) || 0, wall, pos,
      skipped: dec[`part:${pk[i]}:wall`] === "skip" || dec[`part:${pk[i]}:size`] === "skip" || dec[`part:${pk[i]}:undrawn`] === "skip" };
  }).filter(p => p.a > 0 && p.d > 0 && !p.skipped);
  const cut = {};
  for (const p of parts) if (p.kind === "cut") { const k = CORNERS.indexOf(p.wall); if (k >= 0 && !cut[k]) cut[k] = { a: Math.min(p.a, len[k] - 1), d: Math.min(p.d, len[(k + 1) % 4] - 1), key: p.key }; }
  const pts = [], drawnParts = new Set();
  for (let k = 0; k < 4; k++) {
    const startOff = cut[(k + 3) % 4]?.d || 0, endOff = cut[k]?.a || 0;
    pts.push(add(corner[k], dir[k], startOff));
    const alc = parts.filter(p => p.kind === "add" && p.wall === WALLS[k]).map(p => { const free = len[k] - startOff - endOff; const a = Math.min(p.a, free); const t = p.pos === "start" ? startOff : p.pos === "middle" ? startOff + (free - a) / 2 : len[k] - endOff - a; return { t, a, d: p.d, key: p.key }; }).sort((x, y) => x.t - y.t);
    for (const x of alc) { drawnParts.add(x.key); const p1 = add(corner[k], dir[k], x.t); pts.push(p1, add(p1, nrm[k], x.d), add(add(p1, nrm[k], x.d), dir[k], x.a), add(p1, dir[k], x.a)); }
    const endPt = add(corner[k], dir[k], len[k] - endOff); pts.push(endPt);
    const c = cut[k]; if (c) { drawnParts.add(c.key); const q = add(endPt, dir[(k + 1) % 4], c.d); pts.push(q, add(q, dir[k], c.a)); }
  }
  // ---- doors and windows (roomGeom: wall by list place, gap spread with `count || 1`, t for the first copy)
  const ok = keys(room.openings, "opening", "@");
  const ops = (room.openings || []).map((o0, i) => {
    const o = o0 && typeof o0 === "object" ? o0 : {};
    const drawnWall = o.wall || WALLS[i % 4];
    const wall = !o.wall && dec[`opening:${ok[i]}:wall`] === "wall-A" ? "A" : drawnWall;
    return { ...o, key: ok[i], drawnWall, wall, ow: val(o.w) || 0, oh: val(o.h) || 0 };
  });
  const segs = new Map();
  const layout = (sideOf, emit) => {
    for (let k = 0; k < 4; k++) {
      const list = ops.filter(o => sideOf(o) === WALLS[k]);
      if (!list.some(emit)) continue;
      const total = list.reduce((a, o) => a + o.ow * (o.count || 1), 0); const gap = Math.max(0, (len[k] - total) / (list.length + 1)); let cur = gap;
      for (const o of list) for (let c = 0; c < Math.min(o.count || 1, 51); c++) {
        const start = typeof o.t === "number" && c === 0 ? Math.max(0, Math.min(len[k] - o.ow, o.t * (len[k] - o.ow))) : cur;
        const door = /двер|door|проріз|opening|арк/i.test(o.name ?? "");
        const z0 = door ? 0 : typeof o.sill === "number" ? Math.max(0, Math.min(H - o.oh, o.sill)) : Math.max(0, Math.min(H - o.oh, H - o.oh - 12));
        const z1 = door ? Math.min(o.oh || 80, H) : Math.min(H, z0 + o.oh);
        if (emit(o)) { if (!segs.has(o.key)) segs.set(o.key, []); segs.get(o.key).push({ c, p: add(corner[k], dir[k], start), q: add(corner[k], dir[k], start + o.ow), z0, z1 }); }
        cur = start + o.ow + gap;
      }
    }
  };
  layout(o => o.drawnWall, o => o.wall === o.drawnWall);
  for (const m of ops.filter(o => o.wall !== o.drawnWall)) layout(o => (o === m ? m.wall : o.drawnWall), o => o === m);
  return { L, W, H, loop: pts.map(([x, y]) => ({ x, y })), drawnParts, segs, partsKeys: pk, openingKeys: ok };
}

/** Where each room is on the floor plan (FloorDraft: saved floorPos, else a row 36" after the rooms before it). */
export function floorPlan(rooms, val) {
  let x = 0; const out = [];
  for (const r0 of rooms) {
    const r = r0 && typeof r0 === "object" ? r0 : {};
    const L = val(r.length) || 120, W = val(r.width) || 96;
    let maxX = L; const o = r.outline?.pts;
    if (Array.isArray(o) && o.length >= 3 && o.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) {
      const xs = o.map(p => p[0]), ys = o.map(p => p[1]);
      if (Math.abs(Math.max(...xs) - Math.min(...xs) - L) < 0.2 && Math.abs(Math.max(...ys) - Math.min(...ys) - W) < 0.2) maxX = Math.max(...xs);
    }
    const fp = r.floorPos, saved = fp && Number.isFinite(fp.x) && Number.isFinite(fp.y) ? { x: fp.x, y: fp.y } : null;
    out.push(saved ?? { x, y: 0 });
    x = saved ? Math.max(x, saved.x + maxX + 36) : x + maxX + 36;
  }
  return out;
}

/** A closed polygon without repeated or straight-through corners. */
export function simplify(pts) {
  let out = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.hypot(p.x - q.x, p.y - q.y) > 1e-9; });
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
      if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) < 1e-9 && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) > 0) { out = out.filter((_, k) => k !== i); changed = true; break; }
    }
  }
  return out;
}
/** Are two closed polygons the same loop (any start corner, either direction)? */
export function sameLoop(a, b, tol = 1e-6) {
  if (a.length !== b.length) return false;
  const eq = (p, q) => Math.abs(p.x - q.x) <= tol && Math.abs(p.y - q.y) <= tol, n = a.length;
  for (const bb of [b, [...b].reverse()]) for (let s = 0; s < n; s++) if (a.every((p, i) => eq(p, bb[(i + s) % n]))) return true;
  return false;
}
