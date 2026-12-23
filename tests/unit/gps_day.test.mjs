// Several projects on one day: pure rules, the screen, then the real routes.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const D=await import("../../lib/gpsDay.ts");const {SplitGroup,GpsDayPick}=await import("../../components/GpsDaySplit.tsx");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};
eq(D.gpsDay(Date.parse("2026-12-23T05:30:00Z")),"2026-12-22","Chicago day, not UTC");
eq(D.withDay(["2026-01-01","2026-12-20"],"2026-12-22",true),["2026-12-20","2026-12-22"],"old marks are dropped");
eq(D.withDay(["2026-12-22"],"2026-12-22",false),[],"unmark");
const pour=(r,p)=>D.pour(r.map((h,i)=>({id:"r"+i,hours:h})),Object.entries(p).map(([sid,hours])=>({sid,hours})))?.map(x=>[x.row,x.sid,x.hours,x.first])??null;
eq(pour([10.5],{a:6,b:4.5}),[["r0","a",6,true],["r0","b",4.5,false]],"one shift, two projects");
eq(pour([2,3,0],{a:0,b:5}),[["r0","b",2,true],["r1","b",3,true],["r2","b",0,true]],"all to one; a 'check' record follows");
eq(pour([10.55,0.1],{a:10.6,b:0.05}),[["r0","a",10.55,true],["r1","a",0.05,true],["r1","b",0.05,false]],"hundredths, no rounding loss");
eq([pour([2],{a:1}),pour([2],{a:3}),pour([2],{a:-1,b:3}),pour([],{a:0})],[null,null,null,null],"wrong sums refused");
for(let k=0;k<300;k++){const rows=Array.from({length:1+k%5},(_,i)=>((k*7+i*13)%47)/4+((k+i)%3)/100);const t=Math.round(rows.reduce((a,b)=>a+b,0)*100);const a=Math.floor(t*((k%10)/10));
  const out=D.pour(rows.map((h,i)=>({id:"r"+i,hours:h})),[{sid:"a",hours:a/100},{sid:"b",hours:(t-a)/100}]);
  const s=x=>Math.round(out.filter(o=>!x||o.sid===x).reduce((q,o)=>q+o.hours,0)*100);
  assert.deepEqual([s(),s("a"),s("b")],[t,a,t-a]);assert.equal(out.filter(o=>o.first).length,rows.length)}n++;
eq(D.evenly(10.5,["a","b"]),{a:5.25,b:5.25},"evenly");eq(D.evenly(10,["a","b","c"]),{a:3.5,b:3.25,c:3.25},"evenly in quarter hours");
const S=(id,project)=>({id,client:"Sehar",project,labor:[],receipts:[],payments:[]});const all=[S("a","1st floor"),S("b","Bonus Bath")];
const html=renderToStaticMarkup(React.createElement(SplitGroup,{g:{key:"k",worker:"Андрій",self:false,date:"2026-12-22",hours:10.5,ids:["i"],sids:["a","b"],check:[]},all,busy:false,onSave(){}}));
ok(html.includes("Андрій · 12/22 · 10.5 год")&&html.includes("1st floor")&&html.includes("Bonus Bath")&&html.includes("Лишилось 10.5 год")&&/disabled=""[^>]*>Записати/.test(html),"card: cannot save until everything is divided");
const pick=renderToStaticMarkup(React.createElement(GpsDayPick,{sibs:[{...all[0],gpsDays:[D.gpsDay()]},{...all[1],gpsDays:[D.gpsDay()]}],onDay(){}}));
ok(pick.includes("ввечері ти їх розподілиш")&&pick.split('checked=""').length===3,"two marked");
{ // a failed save: what was added on this device only is taken back, what is in the account stays
  const {withoutUnsaved}=await import("../../lib/inboxApply.ts");
  const acc=[{...all[0],workLog:[{id:"old",inbox:"i0",hours:1}]},{...all[1]}];
  const mine=[{...all[0],workLog:[...acc[0].workLog,{id:"i1",inbox:"i1",hours:2},{id:"m",hours:3}]},{...all[1],receipts:[{id:"r",inbox:"i2",amount:5},{id:"q",amount:6}]}];
  const b=withoutUnsaved(mine,acc,["i0","i1","i2"]);
  eq([b[0].workLog.map(w=>w.id),b[1].receipts.map(r=>r.id)],[["old","m"],["q"]],"only unsaved inbox entries are taken back; own edits stay");
  eq(withoutUnsaved(acc,acc,["i0"])[0]===acc[0],true,"nothing to take back → untouched");
}
console.log(`gps day pure: ${n} checks passed`);
const root=fileURLToPath(new URL("../..",import.meta.url));
process.stdout.write(execFileSync(process.execPath,["--import","tsx","tests/route/gps_day.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"}));
