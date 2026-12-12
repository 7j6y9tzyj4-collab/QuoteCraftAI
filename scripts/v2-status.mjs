#!/usr/bin/env node
// Builds docs/QM2-STATUS.md from FEATURE_INVENTORY.md (the source of truth): every function's readiness level, totals,
// totals by area, and what is left in Phase 1. `node scripts/v2-status.mjs --write` rewrites the file; without
// --write it prints the result. tests/unit/v2_onboarding.test.mjs checks that the file is up to date.
import fs from "node:fs"; import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export function buildStatus(inv) {
  const today = {}, plan = {};
  for (const l of inv.split("\n")) {
    let m = /^\| ([A-Z]\d\d) \| ([^|]+) \| ([^|]*) \| `(\w+)` \|/.exec(l);
    if (m) { today[m[1]] = [m[2].trim(), m[4]]; continue; }
    m = /^\| ([A-Z]\d\d) \| ([^|]+) \| ([^|]*) \| ([^|]*) \| ([^|]*) \|$/.exec(l);
    if (m && today[m[1]]) plan[m[1]] = [m[2].trim(), m[3].trim()];
  }
  const demoLine = /\| Demo Ready \(\d+\) \| (.+) \|/.exec(inv)?.[1] || "";
  const demo = new Set(demoLine.match(/[A-Z]\d\d/g) || []);
  const area = { E: "Estimates", P: "Payments and project money", W: "Team and helpers", C: "Clients, site survey, tools", S: "Account, settings, platform" };
  const level = (i, st) => st === "server" ? "Server only" : demo.has(i) ? "Demo Ready" : (st === "screen" || st === "changed") ? "UI Ready" : st === "partial" ? "Partly designed" : st === "entry" ? "Menu row only" : "Not started";
  const order = ["Demo Ready", "UI Ready", "Partly designed", "Menu row only", "Not started", "Server only"];
  const ids = Object.keys(today).sort((a, b) => "EPWCS".indexOf(a[0]) - "EPWCS".indexOf(b[0]) || a.localeCompare(b));
  const cnt = Object.fromEntries(order.map(k => [k, 0])), by = {};
  for (const i of ids) { const lv = level(i, today[i][1]); cnt[lv]++; (by[area[i[0]]] ??= Object.fromEntries(order.map(k => [k, 0])))[lv]++; }
  const out = ["# QuoteMaister 2.0 — status of all 97 functions", "",
    "Generated from `FEATURE_INVENTORY.md` by `node scripts/v2-status.mjs --write`; that file stays the source of truth.",
    "Nothing below is connected to the server or to real data yet: **Backend Connected 0, Production Ready 0.**", "",
    "## Levels", "", "| Level | Means |", "|---|---|",
    "| Demo Ready | works end to end on demo data, with its own unit test and browser check |",
    "| UI Ready | the full 2.0 screen exists, with sample data |",
    "| Partly designed | part of the function is on a 2.0 screen |",
    "| Menu row only | a place is reserved (a row in a menu); the screen behind it is still to design |",
    "| Not started | no place in 2.0 yet |",
    "| Server only | no screen of its own; stays as it is in the current app |",
    "| Backend Connected | reads and writes the existing server logic in the isolated test environment — **none yet** |",
    "| Production Ready | all \"Done when\" conditions hold and the owner has approved real data — **none yet** |", "",
    "## Totals", "", "| Level | Functions |", "|---|---:|", ...order.map(k => `| ${k} | ${cnt[k]} |`), `| **All** | **${ids.length}** |`, "",
    "## By area", "", `| Area | ${order.join(" | ")} | All |`, `|---|${"---:|".repeat(order.length + 1)}`,
    ...Object.values(area).map(a => `| ${a} | ${order.map(k => by[a][k]).join(" | ")} | ${order.reduce((s, k) => s + by[a][k], 0)} |`), "",
    "## Every function", "", "| ID | Function | Level |", "|---|---|---|", ...ids.map(i => `| ${i} | ${today[i][0]} | ${level(i, today[i][1])} |`)];
  const rem = ids.filter(i => ["Partly designed", "Menu row only", "Not started"].includes(level(i, today[i][1])));
  out.push("", `## Phase 1 — what is left (${rem.length} functions plus the cross-cutting items)`, "",
    "Phase 1 ends when every row has a 2.0 screen, ChatGPT's design review has no open P0 / P1 and the owner approves the screens (ROADMAP › Phase 1).", "",
    "### Functions still to design", "", "| ID | Function | Today | Planned screen | Protected area |", "|---|---|---|---|---|",
    ...rem.map(i => { const p = plan[i] || ["—", "—"]; return `| ${i} | ${today[i][0]} | ${level(i, today[i][1])} | ${p[0]} | ${p[1] || "—"} |`; }), "",
    "### Cross-cutting items", "",
    "1. Native Apple pass over every existing screen (master spec, section 4).",
    "2. Regional price calculator: design the company price list and price history screens behind their rows.",
    "3. Content translation shown in the design (document language, helper's scope, message to the client).",
    "4. Real-device pass: VoiceOver, Dynamic Type, iPhone sizes, iPad, Mac.",
    "5. ChatGPT review of the whole design; owner's approval of the screens (the Phase 1 gate).", "",
    "### After Phase 1 (not part of it)", "",
    "- Phase 2 infrastructure waiting for the owner: PR #3, #5, #6, branch protection, private repository.",
    "- Phase 3–4: isolated test environment, read-only then actions — the \"Backend Connected\" level.",
    "- Production-ready conditions already recorded: S01, S02, S05 (ROADMAP).", "");
  return out.join("\n");
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const md = buildStatus(fs.readFileSync(path.join(root, "FEATURE_INVENTORY.md"), "utf8"));
  if (process.argv.includes("--write")) fs.writeFileSync(path.join(root, "docs/QM2-STATUS.md"), md); else process.stdout.write(md);
}
