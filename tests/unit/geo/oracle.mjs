// Independent position oracle for the geometry engines (Stage A, owner, 12 December 2026).
// It imports nothing from lib/: it computes where every element physically is with its own minimal code, so a bug in
// an engine's own diff cannot hide a movement from the tests.
//
//   geoFootprint(geo)        — canonical v2 rooms (lib/geo): walls, openings, partitions, room height.
//   legacyFootprint(room)    — the PR #29 / current-app room format (lib/geometry): rectangle walls A–D or the outline
//                              (ids from outline.ids, else w0, w1 …), placed openings (wallId + at) and old openings
//                              read as the room sketch draws them (wall letter or list place; t or an even spread;
//                              doors from the floor, windows at sill or 12" under the ceiling).
//   moved(before, after)     — IDs whose footprint differs; unlisted(before, after, ids) — the ones not in `ids`.

const TOL = 1e-6;
const near = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= TOL || (Number.isNaN(a) && Number.isNaN(b)) : a === b);
const along = (a, b, d) => { const l = Math.hypot(b.x - a.x, b.y - a.y); return { x: a.x + (b.x - a.x) / l * d, y: a.y + (b.y - a.y) / l * d }; };

export function geoFootprint(geo) {
  const m = new Map();
  m.set("room", { h: geo.height });
  for (const w of geo.walls) m.set(w.id, { k: "wall", ax: w.a.x, ay: w.a.y, bx: w.b.x, by: w.b.y, lock: w.lock ?? null });
  for (const o of geo.openings) {
    const w = geo.walls.find(x => x.id === o.wallId);
    const p = w ? along(w.a, w.b, o.offset) : { x: NaN, y: NaN }, q = w ? along(w.a, w.b, o.offset + o.width) : { x: NaN, y: NaN };
    // the segment as an unordered pair of points: which end is "start" does not matter physically
    const [s, e] = p.x < q.x - TOL || (Math.abs(p.x - q.x) <= TOL && p.y <= q.y) ? [p, q] : [q, p];
    m.set(o.id, { k: "opening", sx: s.x, sy: s.y, ex: e.x, ey: e.y, z0: o.sill, z1: o.sill + o.height, kind: o.kind, swing: o.swing ?? null, hinge: o.hinge ?? null, label: o.label ?? null });
  }
  for (const p of geo.partitions) m.set(p.id, { k: "partition", ax: p.a.x, ay: p.a.y, bx: p.b.x, by: p.b.y, t: p.thickness, h: Math.min(p.height ?? geo.height, geo.height),   // a missing height is full room height
 door: p.door ? JSON.stringify([along(p.a, p.b, p.door.offset), p.door.width, p.door.height]) : null, niche: p.niche ? JSON.stringify([along(p.a, p.b, p.niche.offset), p.niche.width, p.niche.height, p.niche.sill]) : null });
  return m;
}

// ---- the old format ----
const num = s => { const t = String(s ?? "").trim().replace(/,/g, "."); const m = t.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft)?\s*(\d+(?:\.\d+)?)?/); if (!m) return null; const v = /'|ft/.test(t) ? Number(m[1]) * 12 + Number(m[2] ?? 0) : Number(t); return Number.isFinite(v) && v > 0 ? v : null; };
function legacyWalls(room) {
  const L = num(room.length), W = num(room.width);
  if (!L || !W) return [];
  const o = room.outline?.pts;
  if (o && o.length >= 4) {
    const xs = o.map(p => p[0]), ys = o.map(p => p[1]);
    if (Math.abs(Math.max(...xs) - Math.min(...xs) - L) < 0.2 && Math.abs(Math.max(...ys) - Math.min(...ys) - W) < 0.2) {
      const ids = room.outline.ids && room.outline.ids.length === o.length ? room.outline.ids : o.map((_, i) => `w${i}`);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      return o.map((p, i) => { const q = o[(i + 1) % o.length]; const a = { x: p[0], y: p[1] }, b = { x: q[0], y: q[1] };
        const side = Math.abs(a.y - b.y) < 1e-3 ? (Math.abs(a.y - y0) < 1e-3 ? "A" : Math.abs(a.y - y1) < 1e-3 ? "C" : "") : Math.abs(a.x - b.x) < 1e-3 ? (Math.abs(a.x - x1) < 1e-3 ? "B" : Math.abs(a.x - x0) < 1e-3 ? "D" : "") : "";
        return { id: ids[i], a, b, side }; });
    }
  }
  const c = [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W }, { x: 0, y: W }];
  return ["A", "B", "C", "D"].map((id, i) => ({ id, a: c[i], b: c[(i + 1) % 4], side: id }));
}
export function legacyFootprint(room, floor = room.floorPos ?? { x: 0, y: 0 }) {
  const m = new Map(), walls = legacyWalls(room), H = num(room.height) ?? 96;
  const isDoor = o => /двер|door|проріз|opening|арк/i.test(o.name ?? "");
  const put = (id, w, start, width, o) => {
    const p = along(w.a, w.b, start), q = along(w.a, w.b, start + width), z0 = isDoor(o) ? 0 : typeof o.sill === "number" ? Math.max(0, Math.min(H - num(o.h), o.sill)) : Math.max(0, H - num(o.h) - 12);
    const [s, e] = p.x < q.x - TOL || (Math.abs(p.x - q.x) <= TOL && p.y <= q.y) ? [p, q] : [q, p];
    m.set(id, { k: "opening", sx: s.x + floor.x, sy: s.y + floor.y, ex: e.x + floor.x, ey: e.y + floor.y, z0, z1: z0 + Math.min(num(o.h), H) });
  };
  const legacyBySide = {};
  (room.openings ?? []).forEach((o, i) => {
    if (typeof o.wallId === "string" && typeof o.at === "number") { const w = walls.find(x => x.id === o.wallId); if (w) put(o.id, w, o.at, num(o.w), o); return; }
    const side = o.wall || "ABCD"[i % 4];
    (legacyBySide[side] ??= []).push(o);
  });
  for (const [side, list] of Object.entries(legacyBySide)) {
    const on = walls.filter(w => w.side === side); if (on.length !== 1) continue;
    const w = on[0], len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const total = list.reduce((s, o) => s + num(o.w) * (o.count > 0 ? o.count : 1), 0), gap = Math.max(0, (len - total) / (list.length + 1));
    let cur = gap;
    for (const o of list) { const ow = num(o.w), n = o.count > 0 ? o.count : 1;
      for (let c = 0; c < n; c++) { const start = typeof o.t === "number" && c === 0 ? Math.max(0, Math.min(len - ow, o.t * (len - ow))) : cur; put(c ? `${o.id}#${c}` : o.id, w, start, ow, o); cur = start + ow + gap; } }
  }
  for (const p of room.walls ?? []) m.set(p.id, { k: "partition", ax: p.x1 + floor.x, ay: p.y1 + floor.y, bx: p.x2 + floor.x, by: p.y2 + floor.y });
  return m;
}

export function moved(before, after) {
  const out = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(id), b = after.get(id);
    if (!a || !b) { out.push(id); continue; }
    if (Object.keys({ ...a, ...b }).some(k => !near(a[k], b[k]))) out.push(id);
  }
  return out.sort();
}
export const unlisted = (before, after, ids) => moved(before, after).filter(id => !ids.includes(id) && !ids.includes(id.split("#")[0]));
