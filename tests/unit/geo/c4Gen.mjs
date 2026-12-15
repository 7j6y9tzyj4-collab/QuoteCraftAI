// Stage C4 — seeded generator of clean old-format rooms for the parallel comparison (owner, 14 December 2026; plan and
// decisions: issue #36). Unlike the Stage B generator (legacyGen.mjs: garbage on purpose), every room here is a room a
// person could have drawn in the current app: valid sizes written as text, openings on walls A–D, partitions inside
// the room. Each room keeps the numbers it was built from (`known`), so no comparison ever reads a size through the
// engine's own parser. Test code only: nothing here is imported by lib/ or app/.
import { rng } from "./legacyGen.mjs";

export function c4Generator(seed) {
  const R = rng(seed);
  const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  const pick = a => a[Math.floor(R() * a.length)];
  const chance = p => R() < p;
  const s16 = (lo, hi) => int(lo * 16, hi * 16) / 16;
  // sizes written the ways people type them; each text parses back to exactly the number
  const enc = n => {
    switch (int(0, 3)) {
      case 0: return String(n);
      case 1: { const ft = Math.floor(n / 12), rest = n - ft * 12, w = Math.floor(rest), f = Math.round((rest - w) * 16); return ft ? `${ft}' ${w}${f ? ` ${f}/16` : ""}` : `${w}${f ? ` ${f}/16` : ""}`; }
      case 2: { const w = Math.floor(n), f = Math.round((n - w) * 16); return f ? `${w} ${f}/16` : `${w}`; }
      default: return `${n}"`;
    }
  };
  let next = 0;
  function room() {
    const i = next++, L = s16(60, 240), W = s16(48, 200), H = chance(0.92) ? s16(84, 120) : null;
    const known = { L, W, H, kind: "rectangle" };
    const r = { id: `r${i}`, name: `Room ${i}`, length: enc(L), width: enc(W), height: H === null ? "" : enc(H), openings: [], photos: [], notes: "" };
    const shape = R();
    if (shape < 0.16) {                                                     // an L-shaped outline drawn to the sizes
      const cx = s16(L * 0.35, L * 0.75), cy = s16(W * 0.35, W * 0.75);
      r.outline = { pts: [[0, 0], [L, 0], [L, cy], [cx, cy], [cx, W], [0, W]] };
      known.kind = "outline";
    } else if (shape < 0.28) {                                              // niches and cut corners on a rectangle
      r.parts = [];
      const used = new Set();
      for (let k = int(1, 2); k > 0; k--) {
        if (chance(0.5)) {
          const wall = pick(["A", "B", "C", "D"].filter(w => !used.has(w))); if (!wall) break; used.add(wall);
          const len = wall === "A" || wall === "C" ? L : W;
          r.parts.push({ id: `n${i}-${k}`, name: "niche", kind: "add", length: enc(s16(12, Math.min(40, len / 3))), depth: enc(s16(4, 20)), wall, pos: pick(["start", "middle", "end"]) });
        } else {
          const wall = pick(["AB", "BC", "CD", "DA"].filter(w => !used.has(w[0]) && !used.has(w[1]) && !used.has(w))); if (!wall) break; used.add(wall);
          r.parts.push({ id: `c${i}-${k}`, name: "cut", kind: "cut", length: enc(s16(8, Math.min(30, L / 4))), depth: enc(s16(8, Math.min(30, W / 4))), wall });
        }
      }
      known.kind = "parts";
    }
    // doors and windows on walls A–D, spread along each wall so that they do not overlap (the migration asks about
    // overlapping openings and keeps none of them); a few on purpose: two on the same spot, one taller than the wall
    const hh = H ?? 96;
    const perWall = { A: [], B: [], C: [], D: [] };
    for (let k = int(0, 4); k > 0; k--) {
      const door = chance(0.5), wall = pick(["A", "B", "C", "D"]), w = s16(18, 40), h = door ? s16(60, Math.min(84, hh - 1)) : s16(20, 48);
      const o = { id: `o${i}-${k}`, name: door ? "Door" : "Window", w: enc(w), h: enc(h), count: chance(0.92) ? 1 : 2, wall, _w: w };
      if (!door) o.sill = s16(12, Math.max(12, hh - h - 6));
      if (chance(0.03)) o.h = enc(hh + s16(2, 12));                          // taller than the wall
      perWall[wall].push(o);
    }
    for (const [wall, ops] of Object.entries(perWall)) {
      const len = wall === "A" || wall === "C" ? L : W, need = ops.reduce((t, o) => t + o._w * o.count + 8 * o.count, 8);
      while (ops.length && ops.reduce((t, o) => t + o._w * o.count + 8 * o.count, 8) > len) ops.pop();
      let at = 8 + (len - Math.min(len, need)) * R() * 0.5;
      for (const o of ops) { const span = o._w * o.count + 8 * (o.count - 1); o.t = len - o._w > 0 ? Math.min(1, at / (len - o._w)) : 0; at += span + 8; delete o._w; r.openings.push(o); }
    }
    if (r.openings.length >= 2 && chance(0.08)) { const [a, b] = r.openings; b.wall = a.wall; b.t = a.t; }   // two on the same spot
    // partitions: only in plain rectangles (the outline and the parts keep their own corners)
    if (known.kind === "rectangle" && chance(0.45)) {
      r.walls = [];
      for (let k = int(1, 2); k > 0; k--) {
        const vertical = chance(0.5), along = vertical ? W : L, across = vertical ? L : W;
        const pos = s16(across * 0.2, across * 0.8), th = pick([3.5, 4, 4.5, 6, undefined]);
        const start = pick(["wall", "wall", "free", "near"]), end = pick(["wall", "free", "free"]);
        const a0 = start === "wall" ? 0 : start === "near" ? s16(0.5, 2) : s16(6, along * 0.3), a1 = end === "wall" ? along : s16(along * 0.5, along - 6);
        const p = vertical ? { id: `p${i}-${k}`, x1: pos, y1: a0, x2: pos, y2: a1 } : { id: `p${i}-${k}`, x1: a0, y1: pos, x2: a1, y2: pos };
        if (th !== undefined) p.th = th;
        const len = a1 - a0;
        if (chance(0.2)) p.h = pick([36, 42, 48]);
        else if (chance(0.25) && len > 40) p.door = { at: s16(2, len - 34), w: s16(24, 32), h: s16(70, Math.min(84, hh - 2)) };
        if (chance(0.08)) p.glass = pick(["panel", "door"]);
        else if (chance(0.06)) { p.float = pick([2, 3]); p.h = pick([18, 20]); delete p.door; }
        else if (chance(0.05) && !p.door && len > 30) p.niche = { at: s16(2, len - 20), w: s16(10, 16), h: s16(12, 24), y: s16(24, 40), side: pick([1, -1]) };
        r.walls.push(p);
      }
      if (r.walls.length === 2) {                                           // keep the two apart unless a T is wanted
        const [p, q] = r.walls;
        if ((p.x1 === p.x2) === (q.x1 === q.x2)) { if (p.x1 === p.x2 && Math.abs(p.x1 - q.x1) < 12) q.x1 = q.x2 = Math.min(L - 8, p.x1 + 20); if (p.y1 === p.y2 && Math.abs(p.y1 - q.y1) < 12) q.y1 = q.y2 = Math.min(W - 8, p.y1 + 20); }
        else if (!chance(0.3)) r.walls.pop();                                // crossing lines: mostly one partition only
      }
      known.partitions = r.walls.length;
    }
    if (chance(0.04)) r.ceiling = { cx: L / 2, cy: W / 2, tiers: [{ w: Math.min(40, L / 3), h: Math.min(30, W / 3), up: 4 }] };
    return { room: r, known, index: i };
  }
  return { room };
}
