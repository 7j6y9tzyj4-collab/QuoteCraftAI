// Stage C4 — the whole comparison run: random clean rooms, every Stage B generator room that migrates, the eleven
// scenarios, the text formulas and the material checks (owner, 14 December 2026; issue #36). Synthetic data only
// (decision Q4). Deterministic: fixed seeds, no clock. Test code only.
import { c4Generator } from "./c4Gen.mjs";
import { generator } from "./legacyGen.mjs";
import { compareRoom, migrate, causeOf, CLASSES } from "./c4Compare.mjs";
import { SCENARIOS, evaluate, CALCULATORS } from "./c4Scenarios.mjs";
import { routeFormula, ROOM_TEXTS, BATH_TEXTS, compareRoomText, compareBathText } from "./c4Text.mjs";
import { langBaseline } from "./c4Lang.mjs";
import { materialChecks, materialOf, FLOOR_RATIO } from "./c4Materials.mjs";
import { FORMULAS, CALL_SITES, scan, inventoryGaps, definitionLine } from "./c4Inventory.mjs";

export const SEEDS = { clean: 20261214, stageB: 20261213 };
const pop = () => ({ rooms: 0, compared: 0, records: {}, components: {}, causes: {}, migration: { first: {}, last: {} }, residualAssumed: 0 });
const hit = (bag, k, by = 1) => { bag[k] = (bag[k] ?? 0) + by; };
const short = q => q.replace(/^wall [A-D] net of openings$/, "walls A–D net of openings (each)");

function account(P, res, src, top, bad) {
  for (const r of res.records) {
    const q = short(r.q);
    hit(P.records[q] ??= {}, r.cls);
    for (const p of r.parts) {
      hit(P.components[q] ??= {}, p.cls);
      const c = causeOf(p);
      if (!c.ok) bad.push({ ...src, q: r.q, cause: p.cause, cls: p.cls, why: c.key ? "class differs from the cause registry" : "cause not in the registry" });
      const k = `${c.key}|${p.cls}`; hit(P.causes, k);
      if (c.key === "assumed") P.residualAssumed++;
      if (p.amount !== null && CLASSES.includes(p.cls)) {
        const list = (top[p.cls] ??= []);
        list.push({ ...src, q: r.q, cause: p.cause, amount: p.amount, unit: r.unit, old: r.old, new: r.new, status: r.status });
        list.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)); if (list.length > 5) list.length = 5;
      }
    }
  }
}

export function runAll({ cleanRooms = 5000, stageBRooms = 5000 } = {}) {
  const P = { clean: pop(), stageB: pop(), scenarios: pop() }, top = {}, suspects = [], unexplained = [], bad = [], inputs = new Map();
  // 1. clean random rooms
  const G = c4Generator(SEEDS.clean);
  for (let i = 0; i < cleanRooms; i++) {
    const { room } = G.room(), s = { id: "s", rooms: [room] }, mg = migrate(s, room.id);
    P.clean.rooms++; hit(P.clean.migration.first, mg.first); hit(P.clean.migration.last, mg.last);
    if (!mg.survey) continue;
    const res = compareRoom(room, mg.survey, room.id), src = { pop: "clean", seed: SEEDS.clean, index: i, room: room.id };
    P.clean.compared++; inputs.set(`clean:${i}`, room);
    account(P.clean, res, src, top, bad);
    suspects.push(...res.suspects.map(x => ({ ...src, ...x }))); unexplained.push(...res.unexplained.map(x => ({ ...src, ...x })));
  }
  // 2. every room of the Stage B generator that migrates (garbage included on purpose)
  const L = generator(SEEDS.stageB);
  let survey = 0;
  while (P.stageB.rooms < stageBRooms) {
    const s0 = L.survey(); survey++;
    for (const r of s0.rooms) {
      if (P.stageB.rooms >= stageBRooms) break;
      if (!r || typeof r.id !== "string" || !r.id || s0.rooms.filter(x => x?.id === r.id).length > 1) { P.stageB.rooms++; hit(P.stageB.migration.first, "not migratable (no / repeated id)"); continue; }
      const mg = migrate(s0, r.id); P.stageB.rooms++; hit(P.stageB.migration.first, mg.first); hit(P.stageB.migration.last, mg.last);
      if (!mg.survey) continue;
      const res = compareRoom(r, mg.survey, r.id), src = { pop: "stageB", seed: SEEDS.stageB, index: survey - 1, room: r.id };
      P.stageB.compared++; inputs.set(`stageB:${survey - 1}:${r.id}`, r);
      account(P.stageB, res, src, top, bad);
      suspects.push(...res.suspects.map(x => ({ ...src, ...x }))); unexplained.push(...res.unexplained.map(x => ({ ...src, ...x })));
    }
  }
  // 3. scenarios
  const scenarios = SCENARIOS.map(sc => {
    const e = evaluate(sc);
    P.scenarios.rooms++; P.scenarios.compared++;
    account(P.scenarios, e, { pop: "scenarios", scenario: sc.id }, {}, bad);
    suspects.push(...e.suspects.map(x => ({ scenario: sc.id, ...x }))); unexplained.push(...e.unexplained.map(x => ({ scenario: sc.id, ...x })));
    return { sc, e };
  });
  // 4. text formulas
  const F6 = routeFormula("app/api/parse-calculator-estimate/route.ts"), F7 = routeFormula("app/api/parse-estimate/route.ts", "const INCH_UNIT_RE", /\nfunction applyVerifiedMeasurements\(/);
  const texts = [
    ...ROOM_TEXTS.flatMap(T => [...compareRoomText("F6 calculator", F6.fn, T), ...compareRoomText("F7 estimates", F7.fn, T)]),
    ...BATH_TEXTS.flatMap(T => compareBathText(T)),
  ];
  const lang = langBaseline(F6.fn, F7.fn);
  for (const t of texts) if (t.parts.some(p => p.cls === "unexplained")) unexplained.push({ text: t.text, formula: t.formula, q: t.q, parts: t.parts });
  // 5. materials
  const s1 = scenarios.find(x => x.sc.id === "S1").e.calculators[0].m;
  const materials = materialChecks([{ task: "paint_walls_sqft", scenario: "S1", engineSqin: s1.exposed.wallsTotal.value, oldSqft: 46400 / 144 }, { task: "floor_tile_sqft", scenario: "S1", engineSqin: s1.exposed.floor.exposed.value, oldSqft: 17280 / 144 }]);
  // 6. inventory
  const found = scan();
  const inventory = { formulas: FORMULAS.map(F => ({ ...F, def: undefined, line: definitionLine(F) })), sites: CALL_SITES.map(c => ({ ...c, lines: found.filter(o => o.file === c.file).map(o => `${o.symbol}:${o.line}`) })), gaps: inventoryGaps(found), routeLines: { F6: F6.line, F7: F7.line } };
  return { P, top, suspects, unexplained, bad, inputs, scenarios, texts, lang, materials, inventory, calculators: CALCULATORS, materialOf, FLOOR_RATIO };
}

/** The numbers the regression keeps (tests/unit/geo/c4Expected.json) and the report embeds. */
export function regressionData(run) {
  const p = x => ({ rooms: x.rooms, compared: x.compared, migration: x.migration, records: sortObj(x.records), components: sortObj(x.components), causes: sortObj(x.causes), residualAssumed: x.residualAssumed });
  return {
    clean: p(run.P.clean), stageB: p(run.P.stageB), scenarios: p(run.P.scenarios),
    texts: sortObj(Object.fromEntries(run.texts.map(t => [`${t.formula} ${t.text} ${t.q}`, t.cls]))),
    lang: sortObj(Object.fromEntries(run.lang.map(r => [`${r.lang} ${r.id} ${r.formula}`, r.outcome]))),
    suspects: run.suspects.length, unexplained: run.unexplained.length, unregistered: run.bad.length,
  };
}
function sortObj(o) { return Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) ? sortObj(o[k]) : o[k]])); }
