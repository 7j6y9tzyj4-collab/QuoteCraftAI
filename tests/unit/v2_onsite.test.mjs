// tsx tests/unit/v2_onsite.test.mjs — QuoteMaister 2.0 "On site" card (W15): the current card's rules (shown while on
// site or after a stay of 20+ minutes; quarter-hour suggestion), confirmed recording that cannot repeat, and hours that
// reach the calendar, Team, pay and the project's figures. No GPS code is used.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

const OS = await import("../../lib/v2/onSite.ts");
const HC = await import("../../lib/v2/hoursCalendar.ts");
const PM = await import("../../lib/v2/projectMoney.ts");
const MS = await import("../../lib/v2/moneyStore.ts");
const D = await import("../../lib/v2/demo.ts");
const ST = await import("../../lib/statement.ts");
const r2 = x => Math.round(x * 100) / 100;
const fresh = () => { MS.moneyStore.reset(); return MS.moneyStore.snapshot(); };
const none = new Set();

// ---------- 1. the current card's rules ----------
const card = read("components/OnSiteCard.tsx");
t(card.includes("const q=(ms:number)=>Math.max(0.25,Math.round(ms/3600000*4)/4);") && card.includes("s.in>0||(s.out>0&&s.out-s.first>=20*60000)"), "the current card still has the rules the preview follows");
for (const [min, h] of [[0, 0.25], [7, 0.25], [8, 0.25], [22, 0.25], [23, 0.5], [60, 1], [219, 3.75], [312, 5.25]]) t(OS.suggestedHours(min * 60000) === h, `${min} min → ${h} h (quarter hours, at least 0.25)`);
for (const [txt, want] of [["3.75", 3.75], ["3,75", 3.75], ["3.8", 3.75], ["3.9", 4], ["0.1", null], ["0", null], ["-1", null], ["", null], ["abc", null], ["16", 16], ["16.1", 16], ["16.2", null], ["16.5", null]]) t(OS.editedHours(txt) === want, `edited "${txt}" → ${want}`);
const v = OS.visibleSessions(OS.SESSIONS, OS.DEMO_NOW, none);
t(v.map(s => s.id).join() === "os3,os2,os1", "on site first, newest first; a 14-minute stop is not shown");
const os1 = v.find(s => s.id === "os1"), os2 = v.find(s => s.id === "os2"), os3 = v.find(s => s.id === "os3");
t(os1.minutes === 219 && os1.hours === 3.75 && !os1.here && os1.name === "Alex" && os1.title === "Kitchen Floor Tile", "the owner was at the kitchen 8:02–11:41: 219 min → 3.75 h");
t(os2.here && os2.minutes === 312 && os2.hours === 5.25 && os2.name === "Mark Nowak" && os2.gps === "verified", "Mark on site since 7:58: 312 min → 5.25 h, GPS verified");
t(os3.here && os3.gps === "unverified", "a session with GPS not confirmed shows that status");

// ---------- 2. recording: confirmation, no repeat, duplicates ----------
{
  OS.onSiteStore.reset();
  const all = fresh();
  t(OS.recordSession(all, os1, 0, none).status === "invalid" && OS.recordSession(all, os1, 17, none).status === "invalid", "0 or more than 16 h is refused");
  const r = OS.recordSession(all, os1, 3.75, none);
  t(r.status === "ok", "a confirmed session is recorded");
  const logged = new Set(["os1"]);
  t(OS.recordSession(r.list, os1, 3.75, logged).status === "already" && OS.recordSession(r.list, os1, 3.75, logged, true).status === "already", "a recorded session can never be recorded again, even when confirming a duplicate");
  t(OS.onSiteStore.mark("os1") && !OS.onSiteStore.mark("os1"), "marking a session recorded works once");
  t(OS.visibleSessions(OS.SESSIONS, OS.DEMO_NOW, OS.onSiteStore.version()).every(s => s.id !== "os1"), "a recorded session leaves the card");
  // the same hours for the same person, day and project already in the calendar → a second confirmation is needed
  const pre = HC.addHours(all, "p-kitchen", "w-mark", OS.SESSIONS[1].first.slice(0, 10), 5.25);
  t(OS.recordSession(pre, os2, 5.25, none).status === "duplicate", "Mark's 5.25 h already entered in the calendar → possible duplicate");
  t(OS.recordSession(pre, os2, 5.25, none, true).status === "ok", "the owner can record it anyway after confirming again");
  t(OS.recordSession(pre, os2, 5, none).status === "ok", "different hours are not a duplicate");
  const src = read("components/v2/owner/OnSiteCard.tsx");
  t(/onClick=\{\(\) => setAsk\(\{ id: s\.id, dup: false \}\)\}/.test(src) && /role="alertdialog"/.test(src) && /confirm\(s\.id, ask!\.dup\)/.test(src), "the record button only opens a confirmation; recording happens on Confirm");
  t(/moneyStore\.setAll\(r\.list\); onSiteStore\.mark\(id\)/.test(src), "after recording, the session is marked so it cannot be recorded twice");
}

// ---------- 3. the hours reach every view ----------
{
  const all = fresh();
  const owner = OS.recordSession(all, os1, 3.75, none).list;
  const e = owner["p-kitchen"].workLog.at(-1);
  t(e.workerId === "me" && e.hours === 3.75 && e.date === "2026-12-10" && HC.entrySource(e.id) === "site" && HC.sourceLabel(e.id) === "On site", "the owner's hours go into the kitchen's statement, labelled On site");
  t(owner["p-kitchen"].crew.find(c => c.id === "me").self === true && ST.crewSummary(owner["p-kitchen"]).cost === 0, "the owner joins the crew as himself: his hours cost nothing (crewSummary)");
  const kitchen = D.projects.find(p => p.id === "p-kitchen"), other = kitchen.expenses.filter(x => x.category !== "Materials");
  t(PM.projectExpenses(owner["p-kitchen"], other) === PM.projectExpenses(all["p-kitchen"], other) && D.finance("month", PM.liveProjects(owner)).exp === D.finance("month").exp, "the owner's own hours change no expense");
  t(HC.periodTotals(HC.calendarEntries(owner), ["2026-12-10"], "me").hours === 3.75 && HC.personOf("me").name === "Alex", "the calendar shows the owner's 3.75 h on Dec 10");
  const mark = OS.recordSession(all, os2, 5.25, none).list;
  const m0 = PM.liveWorkerTotals(all, "w-mark"), m1 = PM.liveWorkerTotals(mark, "w-mark");
  t(m1.hours === r2(m0.hours + 5.25) && m1.accrued === r2(m0.accrued + 157.5) && m1.owed === r2(m0.owed + 157.5), "Team / pay: Mark +5.25 h, +$157.50");
  t(PM.projectExpenses(mark["p-kitchen"], other) === r2(PM.projectExpenses(all["p-kitchen"], other) + 157.5) && D.finance("month", PM.liveProjects(mark)).exp === r2(D.finance("month").exp + 157.5), "project card and finances: +$157.50 labor");
  t(HC.periodTotals(HC.calendarEntries(mark), ["2026-12-10"], "w-mark").hours === 5.25, "the calendar shows Mark's 5.25 h on Dec 10");
}

// ---------- 4. no GPS code, owner-only ----------
for (const f of ["lib/v2/onSite.ts", "components/v2/owner/OnSiteCard.tsx"]) {
  const s = read(f);
  t(!/ReactNativeWebView|qc:onsite|geofence\(|navigator\.geolocation|watchPosition|getCurrentPosition|owner-geo|worker-geo|from "@\/components\/OnSiteCard"/.test(s.replace(/\/\/[^\n]*/g, "")), "no GPS, geofence, native bridge or current-card import in " + f);
}
const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
for (const f of [...walk("app/v2/worker"), ...walk("app/v2/client"), ...walk("components/v2/worker"), ...walk("components/v2/client")].filter(x => /\.tsx?$/.test(x)))
  t(!/onSite|OnSiteCard/.test(read(f)), "no on-site card in " + f);
t(/<OnSiteCard \/>/.test(read("app/v2/(owner)/page.tsx")), "the card is on the owner's Home");

console.log(`v2 on site: ${n} checks passed (current card's rules, confirmed and non-repeating recording, hours in calendar / Team / project / finances, no GPS code)`);
