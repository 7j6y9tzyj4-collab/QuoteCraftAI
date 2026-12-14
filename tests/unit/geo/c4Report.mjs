// Stage C4 — writes docs/QM2-GEO-C4-REPORT.md from a comparison run (owner, 14 December 2026; decision Q4: synthetic
// data only). Run: C4_WRITE_REPORT=1 npx tsx tests/unit/geo_stage_c4.test.mjs. Test code only.
import { CLASSES, TOL, CAUSES } from "./c4Compare.mjs";
import { CALCULATORS } from "./c4Scenarios.mjs";
import { FLAWS } from "./c4Text.mjs";

const fmt = x => (x === null || x === undefined ? "—" : typeof x === "number" ? (Number.isInteger(x) ? x.toLocaleString("en-US") : (+x.toFixed(4)).toLocaleString("en-US", { maximumFractionDigits: 4 })) : String(x));
const qv = q => (!q ? "—" : q.value === null ? `unavailable (${[...new Set(q.reasons.map(r => r.code))].join(", ")})` : `${fmt(q.value)}${q.status === "exact" ? "" : ` (${q.status}: ${[...new Set(q.reasons.map(r => r.code))].join(", ")})`}`);
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map(r => `| ${r.map(c => String(c).replace(/\|/g, "\\|").replace(/\n/g, " ")).join(" | ")} |`)].join("\n");
const COLS = ["agree", ...CLASSES.filter(c => c !== "new-suspect"), "mixed"];

export function renderReport(run, data) {
  const L = [];
  const P = run.P;
  L.push("# QuoteMaister Geometry Engine — Stage C4: comparison with the formulas in use");
  L.push("");
  L.push("Generated from **synthetic data only** (owner's decision Q4, issue #36) by `tests/unit/geo/c4Report.mjs`. Regenerate with");
  L.push("`C4_WRITE_REPORT=1 npx tsx tests/unit/geo_stage_c4.test.mjs`. No real project was read. Nothing under `lib/` or `app/` was");
  L.push("changed: the formulas in use were called as they are (F6 / F7 are run from their routes' source text).");
  L.push("");
  L.push("## 1. Result");
  L.push("");
  L.push(table(["", "count"], [
    ["`new-suspect` (an engine number disagreeing with its independent oracle)", `**${data.suspects}**`],
    ["unexplained differences (a residual no named cause accounts for)", `**${data.unexplained}**`],
    ["components whose class differs from the cause registry", `**${data.unregistered}**`],
    ["clean random rooms compared (seed " + "`" + 20261214 + "`)", `${P.clean.compared} of ${P.clean.rooms}`],
    ["Stage B generator rooms compared (seed `20261213`, garbage on purpose)", `${P.stageB.compared} of ${P.stageB.rooms}`],
    ["scenarios", P.scenarios.compared],
  ]));
  L.push("");
  L.push("Every engine number C4 compares was first checked against the independent oracles (C1–C3c, exact rationals) on the migrated");
  L.push("canonical room; only then was the old number compared with it. Every difference old − new is split into named components;");
  L.push("each component has exactly one class, fixed by the cause registry (§5). The old formula is restated term by term and the");
  L.push("restatement is asserted equal to F1 on every room.");
  L.push("");
  L.push("Tolerances (docs/QM2-GEO-MEASURE.md §4): |a − b| ≤ max(abs, 1e-12 · |b|) with abs = " + `${TOL.in}" (length), ${TOL.sqin} sq in (area), ${TOL.cuin} cu in (volume).`);
  L.push("Display rounding is not a tolerance: `roomAreas` (F2) against F1 is its own class, `numeric` — 0.1 sq ft and the 1/10 000\" parse.");
  L.push("");
  // ---- migration counts
  L.push("## 2. Migration path (decision Q1)");
  L.push("");
  L.push("Old room → Stage B migration → Geometry Engine. A question was answered with its first option — a synthetic choice, so a");
  L.push("difference that rests on it is `missing-parameter`, never a verdict on either formula. The direct canonical goldens of §8 tell a");
  L.push("migration error from a measurement error.");
  L.push("");
  const mig = (x) => { const f = x.migration.first, l = x.migration.last; return [f.ready ?? 0, f["needs-decision"] ?? 0, (l.incomplete ?? 0) + (l.loop ?? 0), (f.invalid ?? 0) + (f["not migratable (no / repeated id)"] ?? 0), x.compared]; };
  L.push(table(["population", "ready at once", "needed decisions", "incomplete (not migrated)", "refused (invalid / no id)", "actually compared"], [["clean", ...mig(P.clean)], ["Stage B generator", ...mig(P.stageB)]]));
  L.push("");
  // ---- inventory
  L.push("## 3. Inventory of the formulas in use that depend on geometry (requirement 1)");
  L.push("");
  L.push(table(["#", "formula", "file:line", "what it computes", "engine counterpart"], run.inventory.formulas.map(F => [F.id, F.name, `\`${F.file}:${F.line}\``, F.computes, F.engine])));
  L.push("");
  L.push(`Every call outside the engine (comments excluded), as found in the code when this report was generated; the test fails if a call is not listed or a listed one is gone (${run.inventory.gaps.unlisted.length} unlisted, ${run.inventory.gaps.stale.length} stale):`);
  L.push("");
  L.push(table(["file", "formula", "role", "symbol:line"], run.inventory.sites.map(c => [`\`${c.file}\``, c.formula, c.role, c.lines.join(", ")])));
  L.push("");
  // ---- statistics
  L.push("## 4. Differences by quantity and class (requirements 2–6)");
  L.push("");
  L.push("Records (one per room and quantity): `agree` = no difference; a record with components of several classes is `mixed`.");
  L.push("Gross, net, exposed and finish quantities are separate rows.");
  L.push("");
  for (const [name, x] of [["Clean random rooms", P.clean], ["Stage B generator rooms", P.stageB], ["Scenarios", P.scenarios]]) {
    L.push(`### ${name}`);
    L.push("");
    const qs = Object.keys(x.records).sort();
    L.push(table(["quantity", ...COLS, "unexplained"], qs.map(q => [q, ...COLS.map(c => x.records[q][c] ?? 0), x.records[q].unexplained ?? 0])));
    L.push("");
    L.push(`Components (the parts the differences are split into): ${CLASSES.map(c => `${c} ${Object.values(x.components).reduce((t, b) => t + (b[c] ?? 0), 0)}`).join(", ")}. Of the missing-parameter components, ${x.residualAssumed} are a residual the engine itself marks as resting on an assumption or a decision (its reason codes), taken only after every named cause.`);
    L.push("");
  }
  // ---- cause registry
  L.push("## 5. Cause registry");
  L.push("");
  L.push("Each cause has one class; a component with another class fails the test. `—` = the class comes from the engine's reason codes");
  L.push("(unsupported-geometry for an approved refusal, missing-parameter for missing data) or is inherited from the floor / perimeter.");
  L.push("");
  const count = (key, pop) => Object.entries(pop.causes).filter(([k]) => k.startsWith(`${key}|`)).reduce((t, [, v]) => t + v, 0);
  L.push("A cause with 0 in every population cannot arise on the migration path today (for example overlapping openings: Stage B asks");
  L.push("about them and keeps none, so the old double count is never compared); it stays in the registry for the direct comparisons to come.");
  L.push("");
  L.push(table(["cause", "class", "clean", "Stage B", "scenarios", "pattern"], CAUSES.map(([key, re, cls]) => [key, cls ?? "—", count(key, P.clean), count(key, P.stageB), count(key, P.scenarios), `\`${re.source.replace(/\\/g, "")}\``])));
  L.push("");
  // ---- top
  L.push("## 6. Largest differences per class (reproducible)");
  L.push("");
  L.push("Source: `clean` = `c4Generator(seed).room()` called index + 1 times; `stageB` = `generator(seed).survey()` called index + 1 times, then the room id.");
  L.push("");
  for (const c of CLASSES.filter(x => x !== "new-suspect")) {
    const list = run.top[c] ?? [];
    if (!list.length) continue;
    L.push(`**${c}**`);
    L.push("");
    L.push(table(["source", "quantity", "cause", "amount", "old", "new (status)"], list.map(t => [`${t.pop} seed ${t.seed} #${t.index} ${t.room}`, t.q, t.cause, `${fmt(t.amount)} ${t.unit}`, fmt(t.old), `${fmt(t.new)} (${t.status})`])));
    const first = list[0], input = run.inputs.get(first.pop === "clean" ? `clean:${first.index}` : `stageB:${first.index}:${first.room}`);
    if (input) { L.push(""); L.push("<details><summary>input of the first row</summary>"); L.push(""); L.push("```json"); L.push(JSON.stringify(input)); L.push("```"); L.push(""); L.push("</details>"); }
    L.push("");
  }
  L.push(`\`new-suspect\`: **${data.suspects}**. Any would be listed here with its input and block C4 (decision Q2).`);
  L.push("");
  // ---- text formulas
  L.push("## 7. Free-text formulas F5 / F6 / F7 (decision Q3)");
  L.push("");
  L.push("Each text is built from known numbers and declares the flaw it exercises. The formula is first checked against its own documented");
  L.push("formula on those numbers (an undeclared mismatch fails), then against the engine on the same room drawn as a canonical room.");
  L.push(`F6 is \`calculateRoomAreas\` at \`app/api/parse-calculator-estimate/route.ts:${run.inventory.routeLines.F6}\`, F7 at \`app/api/parse-estimate/route.ts:${run.inventory.routeLines.F7}\`.`);
  L.push("");
  L.push(table(["formula", "text", "quantity", "formula's value", "compared with", "class", "cause"], run.texts.map(t => [t.formula, t.text, t.q, fmt(t.old), fmt(t.new), t.cls, t.parts.map(p => `${p.cause}${p.amount !== null && p.amount !== undefined ? ` (${fmt(p.amount)})` : ""}`).join("; ")])));
  L.push("");
  L.push("Flaws found (legacy-error): " + Object.entries(FLAWS).filter(([k]) => !["no-height", "no-depth"].includes(k)).map(([k, v]) => `**${k}** — ${v}`).join("; ") + ".");
  L.push("");
  // ---- scenarios
  L.push("## 8. Eleven construction scenarios (requirement 7)");
  L.push("");
  for (const { sc, e } of run.scenarios) {
    L.push(`### ${sc.id} — ${sc.title}`);
    L.push("");
    L.push(table(["", "quantity", "by hand", "engine: direct canonical", "engine: migrated", "old (F1)"], e.rows.map(r => [r.tag, r.q, `${fmt(r.hand)} — ${r.how}`, qv(r.direct), qv(r.migrated), fmt(r.old)])));
    L.push("");
    const diffs = e.records.filter(r => r.cls !== "agree" && !r.q.startsWith("roomAreas"));
    if (diffs.length) { L.push(table(["", "quantity", "old", "new", "class", "components"], diffs.map(r => [r.tag, r.q, fmt(r.old), `${fmt(r.new)} (${r.status})`, r.cls, r.parts.map(p => `${p.cls}: ${p.cause}${p.amount !== null && p.amount !== undefined ? ` (${fmt(p.amount)})` : ""}`).join("; ")]))); L.push(""); }
    L.push(table(["calculator", "task", "engine quantity", "value and status"], CALCULATORS.map(c => [c.id, `\`${c.task}\` (${c.unit})`, c.reads.join(" + ") || "—", c.missing ? `**missing quantity**: ${c.missing}` : e.calculators.map(x => `${x.tag}: ${calcValue(c, x.m)}`).join("; ")])));
    L.push("");
    L.push(`Missing parameters: ${sc.missing.length ? sc.missing.join("; ") : "none"}. Consequence for the estimate and purchasing: ${sc.consequence}.`);
    L.push("");
  }
  // ---- materials
  L.push("## 9. Material formulas (requirements 8, 9)");
  L.push("");
  L.push(table(["check", "task", "result", "detail"], run.materials.map(r => [r.check, r.task, r.ok ? "ok" : "**FAIL**", r.detail])));
  L.push("");
  const mo = run.materialOf("paint_walls_sqft", 46400 / 144);
  L.push(`An exact area is not an exact material quantity. S1's exposed walls are exact (46 400 sq in = 322.22 sq ft); the paint for them is`);
  L.push(`${mo.need.toFixed(4)} gal (${mo.how}) and the shopping list buys ${mo.packs} × ${mo.pack}. Waste, coverage and whole packs are decisions of the`);
  L.push("recipes, not of the geometry: a calculator must keep the area's status and say that the pack count is rounded.");
  L.push(`\`paint_room_floor_sqft\` paints walls from the floor area with a fixed ratio walls = floor × 384 / 144 = ${run.FLOOR_RATIO.toFixed(4)} (a 12' × 12' × 8' room);`);
  L.push(`for S1 the engine gives exposed walls / floor = ${(46400 / 17280).toFixed(4)}, for S7 (L-shape) ${(62208 / 21888).toFixed(4)} gross. A drawn room makes the ratio unnecessary (recommendation only).`);
  L.push("");
  // ---- readiness
  L.push("## 10. Integration readiness (requirement 13)");
  L.push("");
  L.push(table(["integration", "what the engine already gives", "what is missing", "blocking before integration", "ready?"], READINESS));
  L.push("");
  L.push("C08 is LiDAR / RoomPlan import. Estimate / AI Estimate is a separate direction, not C08.");
  L.push("");
  // ---- missing
  L.push("## 11. What the engine cannot compute yet (requirement 14 — nothing new implemented)");
  L.push("");
  L.push(table(["case", "engine today", "who needs it"], NOT_YET));
  L.push("");
  // ---- rules
  L.push("## 12. Rules for calculators and AI Estimate (requirements 10, 11 — a contract, no calculator changed)");
  L.push("");
  L.push(table(["status / value", "rule"], RULES));
  L.push("");
  // ---- blockers
  L.push("## 13. Blockers and risks");
  L.push("");
  L.push(table(["blocker", "closing condition"], BLOCKERS(data)));
  L.push("");
  L.push("<!-- c4-data");
  L.push(JSON.stringify(data));
  L.push("-->");
  L.push("");
  return L.join("\n");
}

function calcValue(c, m) {
  const pick = { "paint-walls": [m.exposed.wallsTotal, m.partitionSurfaces.finish.total], "paint-ceiling": [m.exposed.ceiling.exposed], flooring: [m.exposed.floor.exposed], "floor-tile": [m.exposed.floor.exposed], "wall-tile": [m.exposed.wallsTotal], drywall: [m.totals.wallsGross] }[c.id] ?? [];
  return pick.map(qv).join(" + ");
}

const READINESS = [
  ["C05 Survey", "every room quantity with status; the migration keeps the old room unchanged beside `geo`", "the screens still read F2 (roomAreas); survey totals (the engine measures one room at a time)", "the three production gates; real-data validation with the owner's permission", "no — integration not started (not in C4)"],
  ["C06 Floor Plan", "walls[], openings, partitions with pieces, exposed walls / floor", "rooms placed on one floor (floorPos) are not measured together; linear runs", "as C05", "partly — geometry yes, plan-level quantities no"],
  ["C07 3D", "partition pieces (T / L / X trimmed), jambs and head, volumes", "fixtures, ceiling shapes (tray: unavailable), wall thickness of room openings", "as C05", "partly"],
  ["C08 LiDAR / RoomPlan", "a canonical room is the target format; statuses say what is unconfirmed", "an importer (RoomPlan → RoomGeo) with its own confidence → status; non-rectangular heights, sloped ceilings", "the importer and its validation do not exist yet", "no"],
  ["Material calculators", "exact / provisional / unavailable areas (sq in; ÷ 144 for the recipes)", "linear runs (baseboard, casing, trim), shower zone, tile edges, glass edges as length", "the status rules of §12 in each calculator; unit conversion at the boundary", "no — contract only"],
  ["AI Estimate", "quantities with status and reasons", "a prompt contract that carries the status (never `unavailable` as 0, never known / atMost as quantities)", "AI prompts are not changed in C4; a separate, approved stage", "no"],
];
const NOT_YET = [
  ["baseboard / shoe moulding: perimeter less door widths, around partitions", "not measured (no linear runs)", "baseboard_install (lin ft)"],
  ["door / window casing, tile edge trim, glass edges as a length", "not measured", "trim calculators"],
  ["shower / tub zone: pan, tiled shower walls, floor outside the pan", "no fixtures or zones in the model", "F5 bathroom package (br_*)"],
  ["a partition niche's inner surfaces", "unavailable: niche depth not in the model", "tile / paint of niches"],
  ["tray or other non-flat ceilings", "ceiling, room volume and net air unavailable", "ceiling paint, heating"],
  ["equal-height X junctions; uncertain T / L", "unavailable by the approved rules", "every partition quantity there"],
  ["a partition face lying on a room wall; a bench against a wall", "the partition's finish total unavailable (partition-wall-face)", "tile of benches, ledges"],
  ["a partition end at a room corner; a partition outside the room", "unavailable / the room invalid", "—"],
  ["reveals of room doors and windows (no wall thickness)", "not measured", "drywall returns, paint of reveals"],
  ["several rooms of a survey together (shared walls, floor plan totals)", "each room measured alone", "survey totals, C06"],
];
const RULES = [
  ["`exact`", "may be used as is (it says the model is measured correctly, not that the room was measured correctly on site)"],
  ["`provisional`", "shown and used only with its reasons visible and after the owner's explicit confirmation; never silently in a final estimate or a purchase"],
  ["`unavailable`", "never 0; the calculator asks for the missing value or leaves the line out with the reason — the estimate stays marked incomplete rather than silently omitting a cost"],
  ["`known` subtotal, `atMost`", "information only: never a quantity for purchasing or a final estimate; labelled incomplete / upper bound"],
  ["units", "the engine is in inches, sq in, cu in: ÷ 144 (sq ft) or ÷ 1728 (cu ft) at the calculator boundary; display rounding only for showing"],
  ["materials", "waste, coverage and whole packs come from the recipe; an exact area gives a rounded material quantity"],
  ["AI Estimate", "receives quantities with status and reasons; is told that unavailable, known and atMost are not quantities; its output keeps the status of the quantities it used"],
];
const BLOCKERS = data => [
  ["production gate 1: T ownership (which partition owns a T when heights are unconfirmed)", "owner decision and implementation (open)"],
  ["production gate 2: runtime spatial / double-count checks", "implemented and verified (open)"],
  ["production gate 3: independent audit of the Geometry Core, the Migration Engine, every oracle (C1–C3c, the C4 classification) and the C3b.2 `Math.max(0, …)`", "audit done and findings closed (open)"],
  ["branch protection ruleset (`.github/rulesets/v2-geometry-engine.json`)", "activated by the owner and verified (not active)"],
  [`new-suspect differences: ${data.suspects}`, "0 (C4 blocks otherwise)"],
  ["missing quantities (§11)", "each implemented or accepted as out of scope by the owner"],
  ["validation on real projects", "only with the owner's separate permission"],
  ["CI unit job time (23 m 36 s of 30 on the C3c merge commit)", "measured again on the C4 pull request; no test reduced without the owner's approval"],
];
