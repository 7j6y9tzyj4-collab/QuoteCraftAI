// Stage C4 — eleven typical construction scenarios (owner, 14 December 2026; requirement 7, decision Q1: issue #36).
// Each scenario is given twice: as the old room (the current app's format, measured by F1 and migrated by Stage B) and
// as a canonical room written by hand (the direct golden, so a migration error and a measurement error can be told
// apart). Every expected number is worked out by hand below, with its arithmetic; the test asserts the engine, the
// migrated room and the old formula against them. Units: inches, sq in, cu in. Test code only.
const room = (pts, H, openings = [], partitions = [], ids) => ({
  version: 2, height: H,
  walls: pts.map((a, i) => ({ id: ids?.[i] ?? String.fromCharCode(65 + i), a: { x: a[0], y: a[1] }, b: { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] } })),
  openings, partitions,
});
const R = (L, W) => [[0, 0], [L, 0], [L, W], [0, W]];
const legacy = (x) => ({ id: "r", name: x.name ?? "Room", length: String(x.L), width: String(x.W), height: x.H === null ? "" : String(x.H), openings: [], photos: [], notes: "", ...x.extra });
const door = (id, wallId, offset, width = 32, height = 80) => ({ id, kind: "door", wallId, offset, width, height, sill: 0 });
const win = (id, wallId, offset, width, height, sill) => ({ id, kind: "window", wallId, offset, width, height, sill });
const part = (id, a, b, thickness, extra = {}) => ({ id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness, ...extra });

// Calculator needs (requirement 7): which engine quantity each calculator in use would read
export const CALCULATORS = [
  { id: "paint-walls", task: "paint_walls_sqft", unit: "sq ft", reads: ["exposed.wallsTotal", "partitionSurfaces.finish.total"] },
  { id: "paint-ceiling", task: "paint_ceiling_sqft", unit: "sq ft", reads: ["exposed.ceiling.exposed"] },
  { id: "flooring", task: "lvp_install_sqft", unit: "sq ft", reads: ["exposed.floor.exposed"] },
  { id: "floor-tile", task: "floor_tile_sqft", unit: "sq ft", reads: ["exposed.floor.exposed"] },
  { id: "wall-tile", task: "wall_tile_sqft", unit: "sq ft", reads: ["exposed.walls[]", "partitions[].faces / ends / top"] },
  { id: "drywall", task: "drywall_install_sqft", unit: "sq ft", reads: ["totals.wallsGross", "partitions[].faces"] },
  { id: "baseboard", task: "baseboard_install", unit: "lin ft", reads: [], missing: "a linear run along the walls less the door widths (and around partitions) — the engine measures no linear runs yet" },
  { id: "door-casing", task: "(trim)", unit: "lin ft", reads: [], missing: "the perimeter of each opening as a linear run — not measured" },
  { id: "shower-zone", task: "br_wall_tile_sqft / br_pan_mosaic_sqft", unit: "sq ft", reads: [], missing: "the shower / tub zone (pan, tiled shower walls): fixtures and zones are not in the model" },
];

export const SCENARIOS = [
  {
    id: "S1", title: "rectangular room 12' × 10' × 8', one door, one window",
    legacy: legacy({ L: 144, W: 120, H: 96, extra: { openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.25 }, { id: "w", name: "Window", w: "36", h: "48", count: 1, wall: "C", t: 0.5, sill: 36 }] } }),
    canonical: room(R(144, 120), 96, [door("d", "A", 28), win("w", "C", 54, 36, 48, 36)]),
    hand: {
      grossFloor: [144 * 120, "144 × 120 = 17 280"],
      perimeter: [2 * (144 + 120), "2 × (144 + 120) = 528"],
      wallsGross: [528 * 96, "528 × 96 = 50 688"],
      openings: [32 * 80 + 36 * 48, "32 × 80 + 36 × 48 = 2 560 + 1 728 = 4 288"],
      exposedWalls: [50688 - 4288, "50 688 − 4 288 = 46 400"],
      exposedFloor: [17280, "no partitions: = gross"],
      grossVolume: [17280 * 96, "17 280 × 96 = 1 658 880"],
      netAir: [17280 * 96, "no partitions: = gross"],
      oldWallsNet: [46400, "F1: 50 688 − 4 288 (the same)"],
    },
    missing: [], consequence: "every quantity exact; the old formula and the engine agree",
  },
  {
    id: "S2", title: "bathroom 8' × 5' × 8', door 30 × 80, window 24 × 36",
    legacy: legacy({ L: 96, W: 60, H: 96, name: "Bathroom", extra: { openings: [{ id: "d", name: "Door", w: "30", h: "80", count: 1, wall: "A", t: 0.5 }, { id: "w", name: "Window", w: "24", h: "36", count: 1, wall: "C", t: 0.5, sill: 48 }] } }),
    canonical: room(R(96, 60), 96, [door("d", "A", 33, 30, 80), win("w", "C", 36, 24, 36, 48)]),
    hand: {
      grossFloor: [96 * 60, "96 × 60 = 5 760"],
      perimeter: [2 * (96 + 60), "2 × 156 = 312"],
      wallsGross: [312 * 96, "312 × 96 = 29 952"],
      openings: [30 * 80 + 24 * 36, "2 400 + 864 = 3 264"],
      exposedWalls: [29952 - 3264, "29 952 − 3 264 = 26 688"],
      exposedFloor: [5760, "= gross"],
      oldWallsNet: [26688, "F1: the same"],
    },
    text: "b1", missing: ["shower / tub zone (F5 computes it from the text; the drawn room has no fixtures)"],
    consequence: "room areas exact; the shower zone (tile walls, pan) is not in the engine — F5 stays the source for it until fixtures are modelled",
  },
  {
    id: "S3", title: "shower with a partition: 36\" wet wall from wall A, 4.5\" thick, full height",
    legacy: legacy({ L: 120, W: 60, H: 96, extra: { walls: [{ id: "p", x1: 36, y1: 0, x2: 36, y2: 36, th: 4.5 }] } }),
    canonical: room(R(120, 60), 96, [], [part("p", [36, 0], [36, 36], 4.5)]),
    hand: {
      grossFloor: [7200, "120 × 60 = 7 200"],
      partitionFinish: [2 * 36 * 96 + 4.5 * 96, "faces 2 × 36 × 96 = 6 912; free end 4.5 × 96 = 432; end on wall A hidden → 7 344"],
      exposedFloor: [7200 - 36 * 4.5, "7 200 − 36 × 4.5 = 7 038"],
      exposedWalls: [2 * 180 * 96 - 4.5 * 96, "room walls 2 × (120 + 60) × 96 = 34 560, less the end on A 4.5 × 96 = 432 → 34 128"],
      partitionVolume: [36 * 4.5 * 96, "36 × 4.5 × 96 = 15 552"],
      netAir: [7200 * 96 - 15552, "691 200 − 15 552 = 675 648"],
      oldInner: [2 * 36 * 96 - 4.5 * 96 + 4.5 * 96, "F1: 6 912 − 432 (end on the wall) + 432 (free end) = 6 912"],
      oldWallsNet: [34560 + 6912, "F1: 34 560 + 6 912 = 41 472"],
    },
    missing: ["curb and glass door: drawn only if modelled as partitions"], consequence: "the old walls net equals exposed walls + partition finish (34 128 + 7 344 = 41 472); the old inner walls put the wall contact on the partition (semantics)",
  },
  {
    id: "S4", title: "shower bench: slab 24\" × 12\", 3\" thick, top at 18\", free in the room",
    legacy: legacy({ L: 120, W: 60, H: 96, extra: { walls: [{ id: "b", x1: 48, y1: 30, x2: 72, y2: 30, th: 12, float: 3, h: 18 }] } }),
    canonical: room(R(120, 60), 96, [], [part("b", [48, 30], [72, 30], 12, { height: 18, float: 3 })]),
    hand: {
      partitionFinish: [2 * 24 * 3 + 2 * 12 * 3 + 2 * 24 * 12, "faces 2 × 24 × 3 = 144; ends 2 × 12 × 3 = 72; top and bottom 2 × 24 × 12 = 576 → 792"],
      exposedFloor: [7200, "a slab off the floor covers no floor: 7 200"],
      partitionVolume: [24 * 12 * 3, "24 × 12 × 3 = 864"],
      oldInner: [0, "F1 skips benches (float): 0"],
    },
    missing: ["a bench against a wall (face on the room wall): see the not-yet-computable list"], consequence: "the old formula has no bench surfaces at all (semantics: it measures walls); tile for a bench comes from the engine only",
  },
  {
    id: "S5", title: "glass partition: 40\" panel from wall A, 0.5\" glass",
    legacy: legacy({ L: 120, W: 96, H: 96, extra: { walls: [{ id: "g", x1: 60, y1: 0, x2: 60, y2: 40, th: 0.5, glass: "panel" }] } }),
    canonical: room(R(120, 96), 96, [], [part("g", [60, 0], [60, 40], 0.5, { glass: "panel" })]),
    hand: {
      partitionFinish: [0, "glass is never a finish surface: 0"],
      glassTotal: [2 * 40 * 96 + 0.5 * 96, "glass faces 2 × 40 × 96 = 7 680 + free edge 0.5 × 96 = 48 → 7 728 (glass, apart)"],
      exposedWalls: [2 * 216 * 96 - 0.5 * 96, "41 472 − 0.5 × 96 = 41 424 (the panel's edge covers wall A)"],
      oldInner: [0, "F1 skips glass: 0"],
      oldWallsNet: [41472, "F1: 41 472 (the wall area behind the glass edge stays in — legacy-error 48)"],
    },
    missing: [], consequence: "paint area differs from the old one by the glass edge on the wall (48 sq in)",
  },
  {
    id: "S6", title: "room with doors and windows: 15' × 12' × 9', 2 doors, 3 windows (one written as count 2)",
    legacy: legacy({ L: 180, W: 144, H: 108, extra: { openings: [
      { id: "d1", name: "Door", w: "36", h: "80", count: 1, wall: "A", t: 0.1 }, { id: "d2", name: "Door", w: "30", h: "80", count: 1, wall: "D", t: 0.5 },
      { id: "w1", name: "Window", w: "36", h: "48", count: 2, wall: "C", t: 0.2, sill: 36 }, { id: "w2", name: "Window", w: "24", h: "36", count: 1, wall: "B", t: 0.5, sill: 48 }] } }),
    canonical: null,
    hand: {
      wallsGross: [2 * (180 + 144) * 108, "2 × 324 × 108 = 69 984"],
      openings: [36 * 80 + 30 * 80 + 2 * 36 * 48 + 24 * 36, "2 880 + 2 400 + 3 456 + 864 = 9 600"],
      exposedWalls: [69984 - 9600, "69 984 − 9 600 = 60 384"],
      oldWallsNet: [60384, "F1: the same"],
    },
    missing: ["door / window casing as a linear run"], consequence: "agree; casing and baseboard (linear runs) are missing quantities",
  },
  {
    id: "S7", title: "L-shaped room (drawn outline): 15' × 12' with a 7' × 4' corner out",
    legacy: legacy({ L: 180, W: 144, H: 96, extra: { outline: { pts: [[0, 0], [180, 0], [180, 96], [96, 96], [96, 144], [0, 144]] } } }),
    canonical: room([[0, 0], [180, 0], [180, 96], [96, 96], [96, 144], [0, 144]], 96),
    hand: {
      grossFloor: [180 * 96 + 96 * 48, "180 × 96 + 96 × 48 = 17 280 + 4 608 = 21 888"],
      perimeter: [180 + 96 + 84 + 48 + 96 + 144, "180 + 96 + 84 + 48 + 96 + 144 = 648"],
      wallsGross: [648 * 96, "648 × 96 = 62 208"],
      grossVolume: [21888 * 96, "21 888 × 96 = 2 101 248"],
    },
    missing: [], consequence: "floor and walls agree; the old per-wall table (A–D of 180 × 144) is wrong for the L (legacy-error)",
  },
  {
    id: "S8", title: "two rooms with partitions (a survey)",
    survey: [legacy({ L: 120, W: 96, H: 96, extra: { id: "r1", walls: [{ id: "p1", x1: 60, y1: 0, x2: 60, y2: 50, th: 4 }] } }), legacy({ L: 144, W: 96, H: 96, extra: { id: "r2", walls: [{ id: "p2", x1: 0, y1: 48, x2: 70, y2: 48, th: 4 }] } })],
    hand: {
      partitionFinishR1: [2 * 50 * 96 + 4 * 96, "r1: faces 2 × 50 × 96 = 9 600 + free end 384 = 9 984"],
      partitionFinishR2: [2 * 70 * 96 + 4 * 96, "r2: faces 2 × 70 × 96 = 13 440 + free end 384 = 13 824"],
      totalFloor: [120 * 96 + 144 * 96, "11 520 + 13 824 = 25 344 (F1 measureRooms, gross)"],
      totalExposedFloor: [25344 - 50 * 4 - 70 * 4, "25 344 − 200 − 280 = 24 864"],
    },
    missing: [], consequence: "per room as S3; the survey totals are sums of rooms (measureRooms) — the engine has no survey total yet (each room measured alone)",
  },
  {
    id: "S9", title: "niches: a 30\" × 10\" niche in wall A; a partition with a niche (depth unknown)",
    legacy: legacy({ L: 120, W: 96, H: 96, extra: { parts: [{ id: "n", name: "niche", kind: "add", length: "30", depth: "10", wall: "A", pos: "middle" }] } }),
    canonical: null,
    second: legacy({ L: 120, W: 96, H: 96, extra: { walls: [{ id: "p", x1: 60, y1: 0, x2: 60, y2: 96, th: 6, niche: { at: 30, w: 14, h: 24, y: 36, side: 1 } }] } }),
    hand: {
      grossFloor: [120 * 96 + 30 * 10, "11 520 + 30 × 10 = 11 820"],
      perimeter: [2 * (120 + 96) + 2 * 10, "432 + 2 × 10 = 452"],
      wallsGross: [452 * 96, "452 × 96 = 43 392"],
      nicheFinish: [null, "partition niche: depth not in the model → finish total unavailable (never 0)"],
    },
    missing: ["niche depth inside a partition"], consequence: "room niche agrees; a partition niche makes the partition's finish total unavailable until its depth is known",
  },
  {
    id: "S10", title: "oblique angle: a 46.86\" diagonal wall cutting a corner",
    legacy: legacy({ L: 120, W: 96, H: 96, extra: { outline: { pts: [[0, 0], [120, 0], [120, 60], [90, 96], [0, 96]] } } }),
    canonical: room([[0, 0], [120, 0], [120, 60], [90, 96], [0, 96]], 96),
    hand: {
      grossFloor: [120 * 96 - (30 * 36) / 2, "11 520 − ½ × 30 × 36 = 11 520 − 540 = 10 980"],
      perimeter: [120 + 60 + Math.hypot(30, 36) + 90 + 96, "120 + 60 + √(30² + 36²) + 90 + 96 = 366 + 46.8615… = 412.8615…"],
    },
    missing: [], consequence: "agree (the old formula uses the outline's shoelace when the outline matches length × width)",
  },
  {
    id: "S11", title: "T, L and X junctions between partitions",
    canonical: null,
    variants: {
      T: { legacy: legacy({ L: 120, W: 96, H: 96, extra: { walls: [{ id: "P", x1: 60, y1: 0, x2: 60, y2: 96, th: 4 }, { id: "Br", x1: 0, y1: 48, x2: 58, y2: 48, th: 4 }] } }),
        canonical: room(R(120, 96), 96, [], [part("P", [60, 0], [60, 96], 4), part("Br", [0, 48], [58, 48], 4)]),
        hand: { partitionFinish: [2 * 96 * 96 - 4 * 96 + 2 * 58 * 96, "P: 2 × 96 × 96 − strip 4 × 96 = 18 048; B: 2 × 58 × 96 = 11 136 (both ends hidden) → 29 184"],
          oldInner: [(2 * 96 * 96 - 2 * 384) + (2 * 58 * 96 - 384 + 384), "F1: P 18 432 − 768 = 17 664; B 11 136 − 384 + 384 = 11 136 → 28 800"] } },
      L: { legacy: legacy({ L: 120, W: 96, H: 96, extra: { walls: [{ id: "P", x1: 60, y1: 0, x2: 60, y2: 50, th: 4 }, { id: "Q", x1: 60, y1: 50, x2: 120, y2: 50, th: 4 }] } }),
        canonical: room(R(120, 96), 96, [], [part("P", [60, 0], [60, 50], 4), part("Q", [60, 50], [120, 50], 4)]),
        hand: { partitionFinish: [(52 + 48) * 96 + (62 + 58) * 96, "mitred corner: P faces 52 + 48, Q faces 62 + 58 (centre ± 2) → (100 + 120) × 96 = 21 120"],
          oldInner: [9600 + 11520, "F1: P 9 600 − 384 + 384; Q 11 520 + 384 − 384 → 21 120 (two errors that cancel)"] } },
      X: { legacy: legacy({ L: 120, W: 96, H: 96, extra: { walls: [{ id: "P", x1: 60, y1: 0, x2: 60, y2: 96, th: 4 }, { id: "Q", x1: 0, y1: 48, x2: 120, y2: 48, th: 4, h: 48 }] } }),
        canonical: room(R(120, 96), 96, [], [part("P", [60, 0], [60, 96], 4), part("Q", [0, 48], [120, 48], 4, { height: 48 })]),
        hand: { partitionFinish: [(18432 - 2 * 4 * 48) + (2 * 2 * 58 * 48 + 2 * 58 * 4), "taller first: P 18 432 − 2 × 4 × 48 = 18 048; Q in two pieces: faces 2 × 2 × 58 × 48 = 11 136, tops 2 × 58 × 4 = 464 → 11 600; total 29 648"],
          oldInner: [(18432 - 768) + (2 * 120 * 48 + 120 * 4 - 2 * 4 * 48), "F1: P 17 664; Q 11 520 + 480 − 384 = 11 616 → 29 280"] } },
    },
    missing: ["equal-height X (tie) and uncertain T / L: unavailable by the approved rules"], consequence: "the old formula counts the hidden strips and the ends at a junction; the engine trims them",
  },
];

// ---- evaluation ------------------------------------------------------------------------------------------------------
import { measureRoom as measureNew } from "../../../lib/geo/measure/index.ts";
import { measureRoom as measureOld, measureRooms } from "../../../lib/geometry/measure.ts";
import { migrate, compareRoom } from "./c4Compare.mjs";

const ENGINE = {
  grossFloor: m => m.grossFloor, perimeter: m => m.perimeter, wallsGross: m => m.totals.wallsGross, openings: m => m.totals.openings.union,
  exposedWalls: m => m.exposed.wallsTotal, exposedFloor: m => m.exposed.floor.exposed, grossVolume: m => m.grossVolume, netAir: m => m.volume.netAir.total,
  partitionFinish: m => m.partitionSurfaces.finish.total, glassTotal: m => m.partitionSurfaces.glass.total, partitionVolume: m => m.partitions[0]?.volume,
};
const OLD = { oldInner: o => o.innerWallsSqft * 144, oldWallsNet: o => o.wallsNetSqft * 144 };
/** One scenario's (or variant's) numbers: hand, direct canonical, migrated, old — and the comparison records. */
export function evaluate(sc) {
  const out = { id: sc.id, title: sc.title, rows: [], records: [], suspects: [], unexplained: [], calculators: [] };
  const one = (tag, lg, canon, hand) => {
    const s = { id: "s", rooms: [lg] }, mg = migrate(s, lg.id), mm = mg.survey ? measureNew({ survey: mg.survey, roomId: lg.id }) : null;
    const md = canon ? measureNew({ geo: canon }) : null, o = measureOld(lg);
    for (const [k, [v, how]] of Object.entries(hand)) {
      const row = { tag, q: k, hand: v, how };
      if (ENGINE[k]) { row.direct = md ? ENGINE[k](md) : null; row.migrated = mm ? ENGINE[k](mm) : null; }
      if (OLD[k]) row.old = OLD[k](o);
      out.rows.push(row);
    }
    const c = compareRoom(lg, mg.survey, lg.id);
    out.records.push(...c.records.map(r => ({ ...r, tag }))); out.suspects.push(...c.suspects); out.unexplained.push(...c.unexplained);
    out.migration = { first: mg.first, last: mg.last, asked: mg.asked };
    if (mm) out.calculators.push({ tag, m: mm });
    return { mm, md, o };
  };
  if (sc.variants) for (const [k, v] of Object.entries(sc.variants)) one(k, v.legacy, v.canonical, v.hand);
  else if (sc.survey) {
    const s = { id: "s", rooms: sc.survey }, totals = measureRooms(sc.survey);
    let floor = 0, exposed = 0;
    sc.survey.forEach((lg, i) => {
      const mg = migrate(s, lg.id), m = measureNew({ survey: mg.survey, roomId: lg.id });
      floor += m.grossFloor.value; exposed += m.exposed.floor.exposed.value;
      const key = `partitionFinishR${i + 1}`;
      out.rows.push({ tag: lg.id, q: key, hand: sc.hand[key][0], how: sc.hand[key][1], migrated: m.partitionSurfaces.finish.total });
      const c = compareRoom(lg, mg.survey, lg.id); out.records.push(...c.records.map(r => ({ ...r, tag: lg.id }))); out.suspects.push(...c.suspects); out.unexplained.push(...c.unexplained);
      out.calculators.push({ tag: lg.id, m });
    });
    out.rows.push({ tag: "survey", q: "totalFloor", hand: sc.hand.totalFloor[0], how: sc.hand.totalFloor[1], old: totals.floorSqft * 144, migrated: { value: floor, status: "exact", reasons: [] } });
    out.rows.push({ tag: "survey", q: "totalExposedFloor", hand: sc.hand.totalExposedFloor[0], how: sc.hand.totalExposedFloor[1], migrated: { value: exposed, status: "exact", reasons: [] } });
  } else {
    const hand = { ...sc.hand }; delete hand.nicheFinish;
    one("room", sc.legacy, sc.canonical, hand);
    if (sc.second) {
      const s = { id: "s", rooms: [sc.second] }, mg = migrate(s, "r"), m = measureNew({ survey: mg.survey, roomId: "r" });
      out.rows.push({ tag: "partition niche", q: "nicheFinish", hand: null, how: sc.hand.nicheFinish[1], migrated: m.partitionSurfaces.finish.total });
      out.calculators.push({ tag: "partition niche", m });
    }
  }
  return out;
}
