// Stage C4 — what the material formulas (F8) do with a geometric quantity (owner, 14 December 2026; requirements 8
// and 9: issue #36). Read only: recipes, waste and pack rounding are checked, never changed. Test code only.
import { recipePacks, products } from "../../../lib/materials.ts";
import { buildShoppingList } from "../../../lib/shoppingList.ts";

export const TASKS = ["paint_walls_sqft", "paint_ceiling_sqft", "floor_tile_sqft", "wall_tile_sqft", "drywall_install_sqft", "lvp_install_sqft", "baseboard_install"];
// waste / coverage written in the recipes (lib/materials.ts), per task unit
export const PER_UNIT = {
  paint_walls_sqft: { pid: "paintEgg", per: 2 / 350 * 1.1, how: "2 coats / 350 sq ft per gal × 1.1" },
  paint_ceiling_sqft: { pid: "paintCeil", per: 2 / 400 * 1.1, how: "2 coats / 400 sq ft per gal × 1.1" },
  floor_tile_sqft: { pid: "tileFloor", per: 1.1, how: "1.1 sq ft of tile per sq ft (10 % waste)", finish: true },
  wall_tile_sqft: { pid: "tileSubway", per: 1.12, how: "1.12 sq ft per sq ft (12 % waste)", finish: true },
  drywall_install_sqft: { pid: "drywall", per: 1.1 / 32, how: "1.1 / 32 sheets per sq ft (4 × 8 sheet, 10 % waste)" },
  lvp_install_sqft: { pid: "lvp", per: 1.1, how: "1.1 sq ft per sq ft (10 % waste)", finish: true },
  baseboard_install: { pid: "baseboard", per: 1.1 / 8, how: "1.1 / 8 pieces per lin ft (8 ft pieces, 10 % waste)" },
};

/** The checks of requirement 8; returns rows { check, task, ok, detail }. */
export function materialChecks(examples) {
  const rows = [];
  for (const id of TASKS) {
    const a = recipePacks(id, 100), b = recipePacks(id, 333.25);
    const lin = a && b && Object.entries(a.install).concat(Object.entries(a.finish)).every(([pid, q]) => Math.abs((b.install[pid] ?? b.finish[pid]) - q * 3.3325) <= 1e-9 * Math.max(1, q));
    rows.push({ check: "fractional and linear in the quantity (no rounding inside recipePacks)", task: id, ok: !!lin, detail: "recipePacks(q) × 3.3325 = recipePacks(3.3325 q)" });
    const pu = PER_UNIT[id], got = recipePacks(id, 1)[pu.finish ? "finish" : "install"][pu.pid];
    rows.push({ check: "waste and coverage per task unit", task: id, ok: Math.abs(got - pu.per) <= 1e-12, detail: `${pu.pid}: ${got.toFixed(6)} per unit = ${pu.how}` });
  }
  // pack rounding in the shopping list: whole packs, up, at least one
  for (const q of [1, 99.99, 100, 322.2222, 0.5]) {
    const list = buildShoppingList([{ taskId: "paint_walls_sqft", name: "Paint walls", quantity: q }]);
    const row = list.stores.flatMap(s => s.rows).find(r => r.pid === "paintEgg");
    const need = recipePacks("paint_walls_sqft", q).install.paintEgg;
    rows.push({ check: "shopping list rounds up to whole packs (max(1, ceil(need − 1e-6)))", task: `paint_walls_sqft × ${q}`, ok: !!row && row.packs === Math.max(1, Math.ceil(need - 1e-6)) && Math.abs(row.need - need) < 0.01, detail: `need ${need.toFixed(4)} gal → ${row?.packs} gal` });
  }
  // units: the engine works in sq in; every recipe is per sq ft (or lin ft / each) — the value must be divided by 144
  for (const ex of examples) {
    const viaEngine = recipePacks(ex.task, ex.engineSqin / 144), viaOld = recipePacks(ex.task, ex.oldSqft);
    const pid = PER_UNIT[ex.task].pid, k = PER_UNIT[ex.task].finish ? "finish" : "install";
    rows.push({ check: "engine sq in ÷ 144 gives the old sq ft packs", task: `${ex.task} (${ex.scenario})`, ok: Math.abs(viaEngine[k][pid] - viaOld[k][pid]) <= 1e-9, detail: `${(ex.engineSqin / 144).toFixed(4)} sq ft → ${viaEngine[k][pid].toFixed(4)} ${products[pid].pack}; sq in passed as sq ft would be ×144` });
  }
  return rows;
}

/** Requirement 9: an exact area does not make an exact material quantity (waste, coverage, whole packs). */
export function materialOf(task, sqft) {
  const pu = PER_UNIT[task], need = recipePacks(task, sqft)[pu.finish ? "finish" : "install"][pu.pid];
  return { need, packs: Math.max(1, Math.ceil(need - 1e-6)), pack: products[pu.pid].pack, how: pu.how };
}
// paint_room_floor_sqft paints walls from the floor area: walls = floor × 384 / 144 (an 8' high 12' × 12' room)
export const FLOOR_RATIO = 384 / 144;
