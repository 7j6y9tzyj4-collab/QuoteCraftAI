// Seeded random old-format rooms and surveys for the Stage B migration tests (owner, 12 December 2026).
// Every size is written as text the way people type it (plain, decimal comma, feet and inches, fractions), from a
// number the generator knows: `val` gives that number back, so the oracle never uses the engine's parser. Garbage
// sizes, NaN, Infinity, repeated IDs, odd counts, oversized parts and partitions outside the room are all included.
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function generator(seed) {
  const R = rng(seed);
  const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  const pick = a => a[Math.floor(R() * a.length)];
  const chance = p => R() < p;
  const s16 = (lo, hi) => int(lo * 16, hi * 16) / 16;
  const vals = new Map();
  const val = x => (typeof x === "number" ? (Number.isFinite(x) && x > 0 && x <= 12000 ? x : null) : typeof x === "string" && vals.has(x) ? vals.get(x) : null);
  function enc(n) {
    const whole = Math.floor(n), frac = Math.round((n - whole) * 16);
    let s;
    switch (int(0, 4)) {
      case 0: s = String(n); break;
      case 1: s = String(n).replace(".", ","); break;
      case 2: { const ft = Math.floor(n / 12), rest = n - ft * 12, w = Math.floor(rest), f = Math.round((rest - w) * 16); s = ft ? `${ft}' ${w}${f ? ` ${f}/16` : ""}` : `${w}${f ? ` ${f}/16` : ""}`; break; }
      case 3: s = frac ? `${whole} ${frac}/16` : `${whole}`; break;
      default: s = `${n}"`; break;
    }
    vals.set(s, n);
    return s;
  }
  const garbage = () => pick(["", "abc", "-5", "0", null, undefined, "NaN", "1e9"]);
  const size = (lo, hi, pBad = 0.03) => (chance(pBad) ? garbage() : chance(0.1) ? s16(lo, hi) : enc(s16(lo, hi)));
  // IDs that are also names on Object.prototype: every dictionary keyed by saved IDs must stay safe
  const PROTO = ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty"];
  const NAMES = ["Двері", "Door", "Drzwi", "Puerta", "Вікно", "Window", "Okno", "Ventana", "Проріз", "Arch", "Двері-арка", "Shower glass", "", "Window door", "Przejście"];

  function room(i, ids) {
    const L = s16(48, 240), W = s16(48, 200), id = chance(0.03) ? pick([undefined, "", ids[0] ?? "dup"]) : `room-${i}`;
    const r = { id, name: `Room ${i}`, length: chance(0.03) ? garbage() : chance(0.1) ? L : enc(L), width: chance(0.03) ? garbage() : enc(W),
      height: chance(0.1) ? pick([undefined, "", "abc"]) : enc(s16(84, 120)), openings: [], photos: [], notes: "" };
    const kind = R();
    if (kind < 0.18) {                                     // a drawn outline matching length × width
      const x0 = chance(0.3) ? s16(-50, 50) : 0, y0 = chance(0.3) ? s16(-50, 50) : 0;
      let pts = [[0, 0], [L, 0], [L, W], [0, W]];
      if (chance(0.6)) { const cx = s16(L * 0.3, L * 0.7), cy = s16(W * 0.3, W * 0.7); pts = [[0, 0], [L, 0], [L, cy], [cx, cy], [cx, W], [0, W]]; }
      if (chance(0.15)) pts = pts.map(([x, y]) => [x, y]).reverse();
      pts = pts.map(([x, y]) => [x + x0, y + y0]);
      r.outline = { pts };
      if (chance(0.3)) r.outline.ids = pts.map((_, k) => (chance(0.1) ? "dupw" : `e${k}`));
      if (chance(0.4)) r.locks = pts.map((p, k) => { const q = pts[(k + 1) % pts.length]; return p[1] === q[1] ? "H" : p[0] === q[0] ? "V" : ""; });
      if (chance(0.1)) r.locks = pts.map(() => pick(["H", "V", ""]));
    } else if (kind < 0.25) {                              // an outline the app does not use: mismatch, 3 corners, damaged
      r.outline = pick([{ pts: [[0, 0], [L + 5, 0], [L + 5, W], [0, W]] }, { pts: [[0, 0], [L, 0], [0, W]] }, { pts: [[0, 0], [NaN, 0], [L, W], [0, W]] }, { pts: [[0, 0], [L, W], [L, 0], [0, W]] }, { pts: "x" }]);
    }
    if (chance(0.35)) {                                    // niches and cut corners
      r.parts = [];
      for (let k = int(1, 3); k > 0; k--) {
        const cut = chance(0.5), big = chance(0.15);
        const p = { id: chance(0.05) ? pick(["dup-part", ...PROTO]) : `p${i}-${k}`, name: cut ? "cut" : "niche", kind: chance(0.05) ? pick(["unexpected", undefined, "Cut", ""]) : cut ? "cut" : "add",
          length: big ? enc(s16(300, 400)) : size(6, 30), depth: big ? enc(s16(300, 400)) : size(4, 24) };
        if (chance(0.6)) p.wall = cut ? pick(["AB", "BC", "CD", "DA", "AB", "X"]) : pick(["A", "B", "C", "D", "Q"]);
        if (!cut && chance(0.7)) p.pos = pick(["start", "middle", "end", "end", "weird"]);
        r.parts.push(p);
      }
    }
    for (let k = int(0, 5); k > 0; k--) {
      const name = pick(NAMES), o = { id: chance(0.04) ? pick(["", "dup-op", undefined, ...PROTO]) : `o${i}-${k}`, name, w: size(18, 48), h: chance(0.05) ? enc(s16(130, 150)) : size(20, 90) };
      o.count = chance(0.8) ? pick([1, 1, 1, undefined, 2, 3]) : chance(0.7) ? pick([0, -1, 2.5, 1000, "2", NaN]) :
        pick([Infinity, -Infinity, "1e309", "-1e309", 2 ** 60, -(2 ** 60), "12345678901234567890", "abc", " 2", "2x", true, [2], { n: 2 }]);   // B6-3
      if (chance(0.15)) {                                  // PR #29 format (wallId + at), B6-2
        o.wallId = pick(["A", "B", "C", "D", "A", "w0", "w1", "w3", "e2", "Z", ""]);
        o.at = chance(0.05) ? pick([NaN, "10"]) : s16(0, 110);
      } else {
        if (chance(0.7)) o.wall = pick(["A", "B", "C", "D", "A", "Z"]);
        if (chance(0.5)) o.t = chance(0.03) ? NaN : int(0, 16) / 16;
      }
      if (chance(0.4)) o.sill = chance(0.05) ? pick([200, -10, NaN]) : s16(0, 60);
      if (chance(0.2)) o.swing = pick(["in", "out", "sideways"]);
      if (chance(0.2)) o.hinge = pick(["left", "right"]);
      r.openings.push(o);
    }
    if (chance(0.3)) {
      r.walls = [];
      for (let k = int(1, 2); k > 0; k--) {
        const inside = chance(0.85), x1 = inside ? s16(6, L - 6) : s16(-60, -10), y1 = inside ? s16(6, W - 6) : s16(-60, -10);
        const horizontal = chance(0.5), l = s16(12, Math.max(13, (horizontal ? L - x1 : W - y1) - 1));
        const p = { id: chance(0.05) ? pick(["dup-pt", ...PROTO]) : `w${i}-${k}`, x1, y1, x2: horizontal ? x1 + l : x1, y2: horizontal ? y1 : y1 + l };
        if (chance(0.6)) p.th = pick([3.5, 4.5, 6, 0, "x", 60]);
        if (chance(0.2)) p.h = pick([36, 42, 300, -1]);
        if (chance(0.2)) p.door = pick([{ at: 2, w: 24, h: 70 }, { at: 0, w: 500, h: 70 }, { at: "x" }]);
        if (chance(0.15)) p.niche = pick([{ at: 2, w: 10, h: 20, y: 30, side: 1 }, { at: 2, w: 10, h: 20, y: 30 }, { at: 2, w: 10, h: 20, y: -5, side: -1 }, { at: 1, w: 8, h: 12, y: 40, side: 1, shelves: 2 }]);
        if (chance(0.1)) p.glassTop = true;
        if (chance(0.1)) p.glass = pick(["panel", "door", "frosted"]);
        if (chance(0.05)) p.float = pick([2, -2]);
        r.walls.push(p);
      }
    }
    if (chance(0.5)) r.floorPos = chance(0.05) ? { x: "a", y: 0 } : { x: s16(-200, 400), y: s16(-100, 300) };
    if (chance(0.1)) r.fixtures = [{ id: "f1", type: "toilet", wall: "A", t: 0.5, w: 20, d: 28 }];
    if (chance(0.05)) r.ceiling = { cx: L / 2, cy: W / 2, tiers: [{ w: 40, h: 30, up: 4 }] };
    return r;
  }
  function survey(n = int(1, 4)) {
    const rooms = [];
    for (let i = 0; i < n; i++) rooms.push(room(i, rooms.map(r => r.id)));
    return { id: `s-${int(0, 1e6)}`, date: "12/12/2026", title: "Survey", rooms, notes: "", createdAt: "2026-12-12", updatedAt: "2026-12-12" };
  }
  return { R, int, pick, chance, val, survey, room };
}
