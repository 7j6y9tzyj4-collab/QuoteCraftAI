// Кабінет помічника: підсумок за місяць (lib/workerMonth.ts)
import assert from "node:assert/strict";
import {addDays,addMonths,mondayOf,monthRange,monthSummary,sumRange} from "../../lib/workerMonth.ts";
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};

eq(monthRange("2026-12"),{from:"2026-12-01",to:"2026-12-31"},"December");
eq(monthRange("2028-02").to,"2028-02-29","leap February");
eq([addMonths("2026-12",1),addMonths("2027-01",-1),addMonths("2026-03",-3)],["2027-01","2026-12","2025-12"],"months cross the year");
eq([mondayOf("2026-12-01"),mondayOf("2026-12-06"),mondayOf("2026-12-07")],["2026-11-30","2026-11-30","2026-12-07"],"weeks start on Monday");
eq([addDays("2026-03-07",2),addDays("2026-11-01",1)],["2026-03-09","2026-11-02"],"clock changes do not shift a day");

const P=[
  {sid:"a",rate:35,days:[{date:"2026-11-30",hours:8,rate:35},{date:"2026-12-01",hours:6,rate:30},{date:"2026-12-30",hours:4,rate:35},{date:"2027-01-01",hours:5,rate:35}]},
  {sid:"b",rate:35,days:[{date:"2026-12-30",hours:2},{date:"2026-12-15",hours:0,extra:50}]},
  {sid:"c",rate:35,days:[{date:"2026-10-02",hours:3}]},
];
const m=monthSummary(P,"2026-12");
eq([m.hours,m.earned,m.days],[12,6*30+4*35+2*35+50,2],"each day at its own rate, the extra counted, two jobs in one day = one day");
eq(m.weeks.map(w=>[w.monday,w.from,w.to,w.hours,w.earned]),[["2026-11-30","2026-12-01","2026-12-06",6,180],["2026-12-14","2026-12-14","2026-12-20",0,50],["2026-12-28","2026-12-28","2026-12-31",6,210]],"weeks are cut at the month's edges");
eq([m.weeks.reduce((a,w)=>a+w.hours,0),m.weeks.reduce((a,w)=>a+w.earned,0)],[m.hours,m.earned],"weeks add up to the month");
eq(m.jobs.map(j=>[j.sid,j.hours,j.earned]),[["a",10,320],["b",2,120]],"jobs of this month only");
eq(m.jobs.reduce((a,j)=>a+j.earned,0),m.earned,"jobs add up to the month");
eq([monthSummary(P,"2026-09").weeks.length,monthSummary(P,"2026-09").hours],[0,0],"empty month");
eq(sumRange(P,"2026-12-01","2026-12-29").hours,6,"the tile counts up to today");
console.log(`worker_month: ${n} checks passed`);
