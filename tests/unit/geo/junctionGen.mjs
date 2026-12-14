// QuoteMaister Geometry Engine v2 — random rooms with partition junctions (T, butt, L, X, crossings, stacks), shared by
// the C3b tests. A copy of the C3a.1 / C3a.2 generator (kept there unchanged) with a seedable source.
import { rng } from "./legacyGen.mjs";

export function junctionRooms(seed) {
  const rnd = rng(seed);
  const s16 = (a, b) => Math.round((a + rnd() * (b - a)) * 16) / 16;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const room = (pts, parts = [], H = 96) => ({ version: 2, height: H, walls: pts.map((a, i) => ({ id: `w${i}`, a: { x: a[0], y: a[1] }, b: { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] } })), openings: [], partitions: parts });
  const part = (id, a, b, thickness = 4, extra = {}) => ({ id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness, ...extra });
  function randomRoom() {
    const Lx = s16(120, 300), Wy = s16(96, 240), H = pick([96, 96, 108, s16(84, 130)]);
    const g = room([[0, 0], [Lx, 0], [Lx, Wy], [0, Wy]], [], H), parts = [];
    // the main: across the room (vertical or horizontal) or free; sometimes glass, low, with a doorway
    const vertical = rnd() < 0.5, c = vertical ? s16(Lx * 0.3, Lx * 0.7) : s16(Wy * 0.3, Wy * 0.7), tp = pick([3.5, 4.5, 6, s16(2, 8)]);
    const across = rnd() < 0.7, lo = across ? 0 : s16(10, 40), hi = across ? (vertical ? Wy : Lx) : (vertical ? Wy : Lx) - s16(10, 40);
    const P0 = vertical ? part("main", [c, lo], [c, hi], tp) : part("main", [lo, c], [hi, c], tp);
    if (rnd() < 0.15) P0.height = s16(30, H);
    if (rnd() < 0.05) P0.glass = "panel";
    parts.push(P0);
    const uP = vertical ? [0, 1] : [1, 0], nP = vertical ? [-1, 0] : [0, 1], Lp = hi - lo;
    const k = 1 + Math.floor(rnd() * 3);
    for (let q = 0; q < k; q++) {
      const kind = pick(["t", "t", "t", "t", "butt", "l", "x", "free"]);
      const f = pick([s16(0.15, 0.85), s16(0.15, 0.85), s16(0, 0.08), s16(0.92, 1)]), X = [P0.a.x + uP[0] * Lp * f, P0.a.y + uP[1] * Lp * f];
      const deg = pick([90, 90, s16(20, 160), s16(2, 20)]), side = pick([1, -1]), r = deg * Math.PI / 180;
      const dir = [uP[0] * Math.cos(r) + nP[0] * side * Math.sin(r), uP[1] * Math.cos(r) + nP[1] * side * Math.sin(r)];      // from X away from P
      const tb = pick([0.5, 2, 3.5, 4.5, s16(1, 6)]), len = s16(12, 70), sinPhi = Math.abs(Math.sin(r));
      let a, b;
      if (kind === "t") { const depth = pick([s16(-1, 1), 0, s16(-1.2, -1), s16(1, 1.2)]) * (tp / 2) / sinPhi; b = [X[0] - dir[0] * depth, X[1] - dir[1] * depth]; a = [X[0] + dir[0] * len, X[1] + dir[1] * len]; }
      else if (kind === "butt") { const F = [X[0] + nP[0] * side * tp / 2, X[1] + nP[1] * side * tp / 2]; b = F; a = [F[0] + nP[0] * side * len, F[1] + nP[1] * side * len]; }
      else if (kind === "l") { const E = vertical ? [c, rnd() < 0.5 ? lo + 0.001 : hi] : [rnd() < 0.5 ? lo : hi, c]; a = E; b = [E[0] + dir[0] * len, E[1] + dir[1] * len]; if (across) continue; }
      else if (kind === "x") { a = [X[0] - dir[0] * len, X[1] - dir[1] * len]; b = [X[0] + dir[0] * len, X[1] + dir[1] * len]; }
      else { a = [s16(10, Lx - 10), s16(10, Wy - 10)]; b = [a[0] + s16(-50, 50), a[1] + s16(-50, 50)]; }
      if (rnd() < 0.5) [a, b] = [b, a];
      const B = part(`p${q}`, a, b, tb);
      if (rnd() < 0.25) B.height = s16(20, H);
      if (rnd() < 0.08) B.glass = "panel";
      if (rnd() < 0.12) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); B.door = { offset: s16(0, Math.max(0, l - 20)), width: Math.min(20, l), height: Math.min(70, B.height ?? H) }; }
      parts.push(B);
    }
    if (rnd() < 0.1) { const l = Lp; P0.door = { offset: s16(0, Math.max(0, l - 30)), width: 30, height: Math.min(80, P0.height ?? H) }; }
    // C3a.2: a free L corner at a random angle, thicknesses and heights; and a second main crossing a branch
    if (rnd() < 0.35) {
      const X = [s16(30, Lx - 30), s16(30, Wy - 30)], a0 = rnd() * 2 * Math.PI, opening = (pick([90, 90, s16(25, 155), s16(5, 175)]) * Math.PI) / 180;
      const l1 = s16(15, 60), l2 = s16(15, 60), t1 = pick([0.5, 3.5, 4.5, 6, s16(1, 8)]), t2 = rnd() < 0.5 ? t1 : pick([0.5, 3.5, 4.5, 6, s16(1, 8)]);
      const E1 = [X[0] + l1 * Math.cos(a0), X[1] + l1 * Math.sin(a0)], E2 = [X[0] + l2 * Math.cos(a0 + opening), X[1] + l2 * Math.sin(a0 + opening)];
      const A = rnd() < 0.5 ? part("la", E1, X, t1) : part("la", X, E1, t1), B = rnd() < 0.5 ? part("lb", X, E2, t2) : part("lb", E2, X, t2);
      const h = pick([undefined, undefined, s16(30, H)]); if (h !== undefined) { A.height = h; B.height = rnd() < 0.8 ? h : s16(20, H); }
      if (rnd() < 0.08) A.glass = "panel";
      if (rnd() < 0.1) { const l = Math.hypot(A.b.x - A.a.x, A.b.y - A.a.y); A.door = { offset: s16(0, Math.max(0, l - 12)), width: Math.min(12, l), height: Math.min(70, A.height ?? H) }; }
      parts.push(A, B);
    }
    if (rnd() < 0.15 && parts.length > 1) {
      const br = parts[1], mx = (br.a.x + br.b.x) / 2, my = (br.a.y + br.b.y) / 2, d = [br.b.x - br.a.x, br.b.y - br.a.y], l = Math.hypot(...d), ang = (s16(30, 150) * Math.PI) / 180;
      const u = [d[0] / l, d[1] / l], v = [u[0] * Math.cos(ang) - u[1] * Math.sin(ang), u[0] * Math.sin(ang) + u[1] * Math.cos(ang)], ll = s16(10, 40);
      parts.push({ ...part("x2", [mx - v[0] * ll, my - v[1] * ll], [mx + v[0] * ll, my + v[1] * ll], pick([4, 6, 8])), ...(rnd() < 0.5 ? {} : { height: s16(20, H) }) });
    }
    return { ...g, partitions: parts };
  }
  // C3b: niches, partitions along a wall, side-by-side pairs
  function withFaces() {
    const g = randomRoom();
    for (const p of g.partitions) {
      const l = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y), top = p.height ?? g.height;
      if (!p.niche && rnd() < 0.15 && l > 14 && !(p.float !== undefined)) p.niche = { offset: s16(1, l - 12), width: s16(4, 10), height: s16(6, Math.min(30, top - 2)), sill: s16(0, Math.max(0, top - 32)), side: pick([1, -1]) };
    }
    const Lx = g.walls[1].a.x, Wy = g.walls[2].a.y;
    if (rnd() < 0.08) { const t = pick([2, 4]), y0 = s16(10, Wy / 2); g.partitions.push(part("along", [t / 2, y0], [t / 2, y0 + s16(12, Wy / 2 - 5)], t)); }
    if (rnd() < 0.08) { const x = s16(20, Lx - 30), y0 = s16(10, Wy / 2); g.partitions.push(part("sb1", [x, y0], [x, y0 + 30], 4), part("sb2", [x + 4, y0 + 5], [x + 4, y0 + 25], 2)); }
    return g;
  }
  return { randomRoom: withFaces, rnd, s16, pick };
}
