// tsx tests/unit/v2_team_calendar.test.mjs — QuoteMaister 2.0 hours calendar (W13): the calendar, the Team section, the
// project's labor cost and the finance views show the same hours and pay; added hours and payouts are validated,
// duplicates are flagged, and the calendar stays owner-only.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

const HC = await import("../../lib/v2/hoursCalendar.ts");
const PM = await import("../../lib/v2/projectMoney.ts");
const MS = await import("../../lib/v2/moneyStore.ts");
const D = await import("../../lib/v2/demo.ts");
const D2 = await import("../../lib/v2/demo2.ts");
const ST = await import("../../lib/statement.ts");
const r2 = x => Math.round(x * 100) / 100;
const fresh = () => { MS.moneyStore.reset(); return MS.moneyStore.snapshot(); };
const DEC = HC.monthDays("2026-12-10");

// ---------- 1. days ----------
t(DEC.length === 31 && DEC[0] === "2026-12-01" && DEC[30] === "2026-12-31", "December has 31 days");
t(HC.monthDays("2028-02-03").length === 29 && HC.monthDays("2027-02-03").length === 28, "leap years");
t(HC.mondayOf("2026-12-13") === "2026-12-07" && HC.mondayOf("2026-12-07") === "2026-12-07" && HC.weekDays("2026-12-10").join() === "2026-12-07,2026-12-08,2026-12-09,2026-12-10,2026-12-11,2026-12-12,2026-12-13", "weeks start on Monday");
t(HC.addDays("2026-12-31", 1) === "2027-01-01" && HC.addMonths("2026-12-10", 1) === "2027-01-01" && HC.addMonths("2026-01-31", 1) === "2026-02-01", "moving across months and years");

// ---------- 2. at the start the calendar equals the Team section ----------
{
  const all = fresh(), e = HC.calendarEntries(all);
  for (const w of D2.workers) {
    const p = HC.periodTotals(e, DEC, w.id).rows[0], tt = PM.liveWorkerTotals(all, w.id);
    t(p.hours === tt.hours && p.cost === tt.accrued && p.paid === tt.paid, `December totals equal Team for ${w.id}: ${p.hours} h, ${p.cost}, paid ${p.paid}`);
  }
  const wk = HC.periodTotals(e, HC.weekDays("2026-12-10"));
  t(wk.hours === r2(D2.workers.reduce((a, w) => a + D2.workerTotals(w.id).week, 0)), "this week's hours equal the Team section's week");
  t(e.filter(x => x.kind === "job").map(x => x.date).sort().join() === ["2026-12-10", "2026-12-10", "2026-12-16", "2027-01-06"].join(), "planned jobs: today's schedule and the upcoming project starts");
}

// ---------- 3. hours added in the calendar reach every view ----------
{
  const all = fresh();
  for (const bad of [[0], [-2], [24.5], ["x"], [NaN]]) t(HC.addHours(all, "p-master", "w-mark", "2026-12-11", bad[0]) === null, "invalid hours are refused: " + bad[0]);
  t(HC.addHours(all, "p-master", "w-mark", "", 8) === null && HC.addHours(all, "p-master", "w-nobody", "2026-12-11", 8) === null && HC.addHours(all, "p-other", "w-mark", "2026-12-11", 8) === null, "an empty date, an unknown worker or a project outside the list is refused");
  const next = HC.addHours(all, "p-master", "w-mark", "12/11/2026", 7.5);
  const m0 = PM.liveWorkerTotals(all, "w-mark"), m1 = PM.liveWorkerTotals(next, "w-mark");
  t(m1.hours === r2(m0.hours + 7.5) && m1.accrued === r2(m0.accrued + 225) && m1.owed === r2(m0.owed + 225) && m1.paid === m0.paid, "Team: +7.5 h, +$225 accrued and owed");
  const master = D.projects.find(p => p.id === "p-master"), other = master.expenses.filter(x => x.category !== "Materials");
  t(PM.projectExpenses(next["p-master"], other) === r2(PM.projectExpenses(all["p-master"], other) + 225) && ST.crewSummary(next["p-master"]).cost === 225, "project card: labor cost +$225 (crewSummary)");
  t(D.finance("month", PM.liveProjects(next)).exp === r2(D.finance("month").exp + 225), "finance views: December expenses +$225");
  t(HC.periodTotals(HC.calendarEntries(next), ["2026-12-11"], "w-mark").hours === 7.5 && HC.calendarEntries(next).find(x => x.kind === "logged").date === "2026-12-11", "the calendar shows it on Dec 11 (date normalised)");
  t(PM.loggedHours(next["p-master"]).rows[0].hours === 7.5 && HC.entrySource(PM.loggedHours(next["p-master"]).rows[0].id) === "calendar", "the project's Labor & Hours lists it as a calendar entry");
  const luis = HC.addHours(all, "p-stairs", "w-luis", "2026-12-16", 6);
  t(luis["p-stairs"].crew.some(c => c.id === "w-luis" && c.rate === 34) && ST.crewSummary(luis["p-stairs"]).cost === 204, "a helper not in the project's crew joins it with his rate (as the current calendar)");
  const twice = HC.addHours(HC.addHours(all, "p-master", "w-mark", "2026-12-11", 2), "p-master", "w-mark", "2026-12-11", 2);
  const ids = twice["p-master"].workLog.map(w => w.id);
  t(ids.length === 2 && ids[0] !== ids[1], "every entry gets its own id");
}

// ---------- 4. payouts lower what is owed, and are not an expense ----------
{
  const all = fresh();
  for (const bad of [0, -5, NaN]) t(HC.addPayout(all, "p-master", "w-mark", "2026-12-11", bad) === null, "an invalid payout is refused: " + bad);
  t(HC.addPayout(all, "p-master", "w-nobody", "2026-12-11", 100) === null && HC.addPayout(all, "p-master", "w-mark", "", 100) === null, "an unknown worker or an empty date is refused");
  const next = HC.addPayout(all, "p-master", "w-mark", "2026-12-11", 400.25);
  const m0 = PM.liveWorkerTotals(all, "w-mark"), m1 = PM.liveWorkerTotals(next, "w-mark");
  t(m1.owed === r2(m0.owed - 400.25) && m1.paid === r2(m0.paid + 400.25) && m1.accrued === m0.accrued && m1.hours === m0.hours, "Team: owed −$400.25, paid +$400.25, accrued unchanged");
  const master = D.projects.find(p => p.id === "p-master"), other = master.expenses.filter(x => x.category !== "Materials");
  t(PM.projectExpenses(next["p-master"], other) === PM.projectExpenses(all["p-master"], other) && D.finance("month", PM.liveProjects(next)).exp === D.finance("month").exp, "a payout pays what was already counted: expenses do not change");
  t(HC.periodTotals(HC.calendarEntries(next), DEC, "w-mark").rows[0].paid === m1.paid, "the calendar's paid-out total equals Team's");
  t(ST.crewSummary(next["p-master"]).rows.length === ST.crewSummary(all["p-master"]).rows.length, "a payout to someone already in the crew does not change the crew");
  const toStairs = HC.addPayout(all, "p-stairs", "w-luis", "2026-12-11", 100);
  const row = ST.crewSummary(toStairs["p-stairs"]).rows.find(r => r.id === "w-luis");
  t(row && row.paid === 100 && PM.liveWorkerTotals(toStairs, "w-luis").paid === r2(PM.liveWorkerTotals(all, "w-luis").paid + 100), "a payout in a project without that helper: he joins its crew, so the project and Team both show it");
}

// ---------- 5. duplicates ----------
{
  const all = fresh(), e = HC.calendarEntries(all);
  t(HC.duplicateHours(e, "p-master", "w-mark", "2026-12-01", 8.5) && HC.duplicateHours(e, "p-master", "w-mark", "12/01/2026", 8.5), "the same hours as a sample GPS shift are a possible duplicate");
  t(!HC.duplicateHours(e, "p-kitchen", "w-mark", "2026-12-01", 8.5) && !HC.duplicateHours(e, "p-master", "w-mark", "2026-12-01", 8) && !HC.duplicateHours(e, "p-master", "w-luis", "2026-12-01", 8.5), "another project, other hours or another person is not");
  const next = HC.addHours(all, "p-kitchen", "w-luis", "2026-12-11", 5);
  t(HC.duplicateHours(HC.calendarEntries(next), "p-kitchen", "w-luis", "2026-12-11", 5), "hours added in this visit are recognised too");
  t(HC.duplicatePayout(e, "w-mark", "2026-12-04", 540) && !HC.duplicatePayout(e, "w-mark", "2026-12-04", 541) && !HC.duplicatePayout(e, "w-luis", "2026-12-04", 540), "the same payout to the same person on the same day");
  const pg = read("app/v2/(owner)/tools/calendar/page.tsx");
  t(/if \(dup && !dupOk\) \{ setDupOk\(true\); return; \}/.test(pg), "the screen asks for a second tap before saving a possible duplicate");
  t(/const value = paymentDraft\(num\)/.test(pg) && /disabled=\{form === "hours" \? !hoursOk : value === null\}/.test(pg), "the amount comes from the text on screen; an empty or invalid value cannot be saved");
}

// ---------- 6. owner-only, and no formula in the screen ----------
{
  const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of [...walk("app/v2/worker"), ...walk("app/v2/client"), ...walk("components/v2/worker"), ...walk("components/v2/client")].filter(x => /\.tsx?$/.test(x)))
    t(!/hoursCalendar/.test(read(f)), "no hours calendar in " + f);
  t(!/hoursCalendar|projectMoney|moneyStore/.test(read("lib/v2/portalData.ts")) && !/hoursCalendar/.test(read("lib/v2/dto.ts")), "the helper and client data builders do not use it");
  const pg = read("app/v2/(owner)/tools/calendar/page.tsx");
  t(!/\.rate\b|\* *rate|statementTotals|crewSummary|\.reduce\(/.test(pg), "the calendar screen computes no pay itself");
  t(/onChange=\{m => \{ setMode\(m\); setAnchor\(day\); \}\}/.test(pg), "switching week / month keeps the selected day inside the grid");
  t(/href="\/v2\/tools\/calendar"/.test(read("app/v2/(owner)/finances/page.tsx")) && /href="\/v2\/tools\/calendar"/.test(read("app/v2/(owner)/more/page.tsx")), "reachable from Finances › Team and More › Schedule");
}

console.log(`v2 team calendar: ${n} checks passed (calendar = Team = project = finances, validated hours and payouts, duplicates, owner-only)`);
