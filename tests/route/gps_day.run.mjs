// Several projects on one day (22.12.2026): the REAL worker-geo and gps-owner routes, lib/gpsPick, lib/gpsSplit and the inbox
// application, against in-memory doubles.
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");const W=await import("./mocks/workerView.ts");const P=await import("./mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");const O=await import("../../app/api/gps-owner/route.ts");
const S=await import("../../lib/gpsSplit.ts");const IA=await import("../../lib/inboxApply.ts");
const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};
const OWNER="owner-uid-000000000000000000",JWT="jwt:"+OWNER;
const ANDRIY="11111111-1111-4111-8111-111111111111",SELF="5e1f5e1f-0000-4000-8000-00000000000a";
const ADDR="801 South Wilmette Avenue, Westmont",LAT=41.80,LNG=-87.90,ZONE="sid-bonus,sid-first,sid-master";
const H=3600e3,MIN=60e3,DAY="2026-12-21";
let NOW=Date.parse("2026-12-22T00:30:00Z");Date.now=()=>NOW;              // 18:30 Chicago on 12/21
const T8=Date.parse("2026-12-21T14:00:00Z");const iso=t=>new Date(t).toISOString();
const st=(id,x={})=>({id,client:"Sehar",clientId:"c1",project:id,address:ADDR,labor:[],receipts:[],payments:[],crew:[],workLog:[],...x});
function world(marks={},picks={}){
  M.reset(true);M.bulk.fail=false;P.pushes.length=0;delete process.env.GEO_V2_MODE;W.extraLinks.length=0;W.world.ownerFail=false;
  const sids=["sid-master","sid-first","sid-bonus"];
  W.world.projects=sids.map(sid=>({sid,client:"Sehar",project:sid,address:ADDR,days:[]}));W.world.today=[];W.world.ownerProjects=W.world.projects;W.world.ownerToday=[];
  M.db.t.geo_cache.push({address:ADDR.toLowerCase(),lat:LAT,lng:LNG});
  M.db.t.user_statements=[{user_id:OWNER,statements:sids.map(s=>st(s,{...(marks[s]?{gpsDays:marks[s]}:{}),...(picks[s]?{gpsPicks:picks[s]}:{})}))}];
  M.db.t.user_clients=[];M.db.t.user_settings=[{user_id:OWNER,schedule:[]}];
  W.world.link={token:ANDRIY,user_id:OWNER,worker:"Andriy",rate:35,projects:sids,revoked:false,expo_token:"expo-a"};
  M.db.t.worker_links.push({token:ANDRIY,user_id:OWNER,worker:"Andriy",projects:sids,geo_device:null,revoked:false});
}
let e=0;const ev=async(event,at,m=20)=>{const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token:ANDRIY,device:"dev-"+ANDRIY.slice(0,8)+"-0000000",event,eid:"gd-"+String(++e).padStart(8,"0"),at:iso(at),id:ZONE,lat:LAT+m/111195,lng:LNG,acc:8,fixAt:at,live:true})}));assert.equal(r.status,200,JSON.stringify(await r.clone().json()));return r.json()};
const api=async(b,jwt=JWT)=>{const r=await O.POST(new NextRequest("http://x/api/gps-owner",{method:"POST",headers:{authorization:"Bearer "+jwt},body:JSON.stringify(b)}));return {status:r.status,j:await r.json()}};
const groups=async()=>(await (await O.GET(new NextRequest("http://x/api/gps-owner?split=1",{headers:{authorization:"Bearer "+JWT}}))).json()).groups;
const inbox=()=>M.db.t.worker_inbox;const hrs=()=>inbox().map(r=>[r.sid,r.payload.hours,!!r.payload.pick]);
const apply=()=>{const rows=inbox().filter(r=>!r.applied_at);const r=IA.applyRows(M.db.t.user_statements[0].statements,rows,{newId:()=>"n"+(++e),today:()=>"12/21/2026",payer:()=>undefined,rateOf:()=>35});
  M.db.t.user_statements[0].statements=r.next;for(const x of inbox())if(r.ready.includes(x.id))x.applied_at=iso(NOW);return r};
const logged=()=>Object.fromEntries(M.db.t.user_statements[0].statements.map(s=>[s.id,s.workLog.reduce((a,w)=>a+w.hours,0)]));
const TWO={"sid-first":[DAY],"sid-bonus":[DAY]};

{ // nothing marked → as before: the active project
  world({},{"sid-master":[iso(T8-H)]});await ev("enter",T8);await ev("exit",T8+4*H,600);
  eq(hrs(),[["sid-master",4,false]],"no marks → the active project, as before");
  world({"sid-first":["2026-12-20"],"sid-bonus":["2026-12-20"]},{"sid-master":[iso(T8-H)]});await ev("enter",T8);await ev("exit",T8+4*H,600);
  eq(hrs(),[["sid-master",4,false]],"marks of another day do not count");
  world({"sid-first":[DAY]},{"sid-master":[iso(T8-H)]});await ev("enter",T8);await ev("exit",T8+4*H,600);
  eq(hrs(),[["sid-first",4,false]],"one mark → that project, stronger than the active one");
}
{ // two marked → waits, quiet during the day, divided once
  world(TWO,{"sid-master":[iso(T8-H)]});await ev("enter",T8);await ev("exit",T8+10.5*H,600);
  eq([inbox().length,inbox()[0].payload.pick,inbox()[0].payload.byDay],[1,["sid-first","sid-bonus"],true],"two marks → the hours wait");
  ok(!P.pushes.some(p=>/вибери активний/.test(p.body))&&P.pushes.some(p=>/ввечері розподілиш/.test(p.body)),"no 'choose the active project' warning");
  eq([apply().ready.length,logged()["sid-first"]],[0,0],"nothing is recorded by itself");
  const g=await groups();eq([g.length,g[0].worker,g[0].hours,g[0].date,g[0].sids],[1,"Andriy",10.5,DAY,["sid-first","sid-bonus"]],"shown to the owner");
  eq((await api({action:"resolve",sid:"sid-first",sids:["sid-master","sid-first","sid-bonus"]})).j.moved,0,"'active project' never takes these hours as a whole");
  eq((await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:6},{sid:"sid-bonus",hours:4}]})).status,400,"parts that do not add up → refused");
  eq((await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-master",hours:10.5}]})).status,400,"a project that was not marked → refused");
  eq((await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:10.5}]},"jwt:stranger-uid-0000000000000")).status,409,"another account sees nothing");
  M.bulk.fail=true;eq((await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:6},{sid:"sid-bonus",hours:4.5}]})).status,500,"database failure → error");M.bulk.fail=false;
  eq([hrs().map(x=>x.slice(1)),inbox()[0].payload.splitBy],[[[10.5,true]],undefined],"… and nothing changed, it can be repeated");
  const two=await Promise.all([1,2].map(()=>api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:6},{sid:"sid-bonus",hours:4.5}]})));
  eq(two.map(r=>r.status).sort(),[200,409],"double tap → one wins");
  eq(hrs(),[["sid-first",6,false],["sid-bonus",4.5,false]],"divided exactly");
  apply();apply();eq(logged(),{"sid-master":0,"sid-first":6,"sid-bonus":4.5},"applied once to each project");
  eq(await groups(),[],"nothing left to divide");
}
{ // back within 20 minutes after the day was divided but not yet applied → the hours are never written twice
  world(TWO);await ev("enter",T8);await ev("exit",T8+8*H,600);const g=await groups();
  await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:5},{sid:"sid-bonus",hours:3}]});
  await ev("enter",T8+8*H+10*MIN);await ev("exit",T8+9*H+10*MIN,600);
  eq(inbox().reduce((a,r)=>a+r.payload.hours,0),9,"8 h divided + 1 h new, not 8 twice");
  eq((await groups()).map(x=>x.hours),[1],"only the new hour waits");
}
{ // not divided yet → the same return simply continues the shift (unchanged rule)
  world(TWO);await ev("enter",T8);await ev("exit",T8+8*H,600);await ev("enter",T8+8*H+10*MIN);await ev("exit",T8+9*H,600);
  eq(hrs().map(x=>x.slice(1)),[[9,true]],"rejoined shift: one record");
}
{ // several visits and a counted break are divided together; a break stays one break
  world(TWO);await ev("enter",T8);await ev("exit",T8+2*H,600);await ev("enter",T8+3*H);await ev("exit",T8+6*H,600);
  const gap=M.db.t.worker_gaps[0];gap.id=gap.id||"gap-1";await api({action:"gap",id:gap.id,answer:"count"});
  const g=await groups();eq([g.length,g[0].hours,g[0].ids.length],[1,6,3],"2 h + 3 h + 1 h break in one group");
  eq((await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:1.5},{sid:"sid-bonus",hours:4.5}]})).status,200,"divided");
  apply();eq([logged()["sid-first"],logged()["sid-bonus"]],[1.5,4.5],"exact sums");
  ok(new Set(inbox().map(r=>r.payload.shift).filter(Boolean)).size===2,"one record per shift keeps the shift");
}
{ // the crashed save of another device expires by itself
  world(TWO);await ev("enter",T8);await ev("exit",T8+2*H,600);const r=inbox()[0];const g=await groups();
  r.payload={...r.payload,splitBy:"x",splitAt:iso(NOW-MIN)};eq((await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:2}]})).status,409,"being saved elsewhere");
  r.payload={...r.payload,splitAt:iso(NOW-11*MIN)};eq((await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:2}]})).status,200,"expired → taken over");
  eq([hrs(),"splitBy" in inbox()[0].payload],[[["sid-first",2,false]],false],"clean record");
}
{ // reminders
  world(TWO);await ev("enter",T8);await ev("exit",T8+9*H,600);
  P.pushes.length=0;NOW=Date.parse("2026-12-22T01:00:30Z");                 // 19:00 Chicago
  eq([await S.remindSplit("evening"),P.pushes.length],[1,1],"evening: one message");ok(/Andriy 9 год/.test(P.pushes[0].body),"who and how much");
  P.pushes.length=0;NOW=Date.parse("2026-12-22T13:00:00Z");eq([await S.remindSplit("morning"),P.pushes.length],[1,1],"next morning: one reminder");
  P.pushes.length=0;NOW=Date.parse("2026-12-23T13:00:00Z");eq(await S.remindSplit("morning"),0,"no more after that");
  NOW=Date.parse("2026-12-22T01:00:30Z");world(TWO);await ev("enter",T8);P.pushes.length=0;eq(await S.remindSplit("evening"),0,"somebody is still there → not yet");
  NOW=Date.parse("2026-12-22T01:40:00Z");P.pushes.length=0;await ev("exit",Date.parse("2026-12-22T01:39:00Z"),600);
  eq(P.pushes.filter(p=>/Розподіли сьогоднішні/.test(p.title)).length,1,"asked when the last one leaves");
}
// ===== review of 73fe019 (23.12.2026) =====
/** stop the FIRST request right before its k-th statement of a kind, run `other`, then let it go on */
async function during(match,other,first){
  let hit=false,go;const gate=new Promise(r=>go=r);
  let reached;const at=new Promise(r=>reached=r);
  M.pause.before=async q=>{if(!hit&&match(q)){hit=true;reached();await gate}};
  const a=first();await at;const b=await other();go();const ra=await a;M.pause.before=null;return [ra,b];
}
const reserve=q=>q.table==="worker_inbox"&&q.op==="update"&&!!q.payload?.payload?.splitBy;
const write=q=>q.table==="worker_inbox"&&q.op==="upsert";
const day8=async()=>{world(TWO);await ev("enter",T8);await ev("exit",T8+8*H,600);return (await groups())[0].ids};
const all8=ids=>()=>api({action:"split",ids,parts:[{sid:"sid-first",hours:8}]});
const five3=ids=>()=>api({action:"split",ids,parts:[{sid:"sid-first",hours:5},{sid:"sid-bonus",hours:3}]});
const sum=()=>Object.values(logged()).reduce((a,b)=>a+b,0);
{ // 1. A reads, stops before reserving; B divides 5 + 3 and finishes; A goes on
  const ids=await day8();const [a,b]=await during(reserve,five3(ids),all8(ids));
  eq([a.status,b.status],[409,200],"1: the stale request is refused");
  apply();eq([sum(),logged()["sid-first"],logged()["sid-bonus"]],[8,5,3],"1: 8 h stay 8 h (was 11)");
  eq(inbox().some(r=>r.payload.splitBy||r.claimed_at),false,"1: no reservation left behind");
}
{ // 1b. the same, but B's hours are already in the projects
  const ids=await day8();const [a]=await during(reserve,async()=>{const r=await five3(ids)();apply();return r},all8(ids));
  apply();eq([a.status,sum()],[409,8],"1b: already applied → refused, 8 h");
}
{ // 1c. A reserves and stands still for 11 minutes; B takes over, divides; A goes on
  const ids=await day8();const t=NOW;let k=0;const secondRead=q=>q.table==="worker_inbox"&&q.op==="select"&&++k===2;
  const [a,b]=await during(secondRead,async()=>{NOW+=11*MIN;return five3(ids)()},all8(ids));NOW=t;
  apply();eq([a.status,b.status,sum()],[409,200,8],"1c: overtaken → refused, 8 h");
}
{ // … and while a reservation is alive nobody takes it over: B is refused, A finishes
  const ids=await day8();const [a,b]=await during(write,five3(ids),all8(ids));apply();
  eq([a.status,b.status,sum(),logged()["sid-first"]],[200,409,8,8],"1c: B during A's write → refused, 8 h");
}
{ // 1d. "active project" read the waiting list before the division: it does not write the whole record back
  world({},{});M.db.t.user_settings[0].schedule=[];await ev("enter",T8);await ev("exit",T8+8*H,600);
  const ids=(await groups())[0].ids;const S3=["sid-master","sid-first","sid-bonus"];
  const [a,b]=await during(q=>q.table==="worker_inbox"&&q.op==="update",five3(ids),()=>api({action:"resolve",sid:"sid-master",sids:S3}));
  apply();eq([a.j.moved,b.status,sum(),logged()["sid-master"]],[0,200,8,0],"1d: stale 'active project' changes nothing");
}
{ // 1e. back at the site while the day is being written: the shift is not reopened under the reservation
  const ids=await day8();const [a]=await during(write,async()=>{await ev("enter",T8+8*H+10*MIN)},five3(ids));
  await ev("exit",T8+9*H+10*MIN,600);eq([a.status,inbox().reduce((x,r)=>x+r.payload.hours,0)],[200,9],"1e: 8 h + 1 h new, not 8 twice");
}
{ // 2. at most one evening and one morning message per day
  NOW=Date.parse("2026-12-22T00:30:00Z");await day8();const asked=()=>P.pushes.filter(p=>/озподіл/.test(p.title)).length;
  P.pushes.length=0;NOW=Date.parse("2026-12-22T01:00:30Z");
  eq([await S.remindSplit("evening"),await S.remindSplit("evening"),asked()],[1,0,1],"2: evening run twice → one message");
  eq([await S.remindSplit("evening",NOW+20*MIN),asked()],[0,1],"2: a late repeat → still one");
  NOW+=40*MIN;await ev("enter",NOW-30*MIN);await ev("exit",NOW-MIN,600);await S.askSplitAfterClose(OWNER);eq(asked(),1,"2: somebody came back and left after the evening message → no second one");
  P.pushes.length=0;NOW=Date.parse("2026-12-22T13:00:00Z");
  eq([...(await Promise.all([S.remindSplit("morning"),S.remindSplit("morning")])).sort(),asked()],[0,1,1],"2: two morning runs at once → one message");
  // the last person leaves after 19:00: two closes, then a repeated cron
  NOW=Date.parse("2026-12-22T01:40:00Z");await day8();
  await Promise.all([S.askSplitAfterClose(OWNER),S.askSplitAfterClose(OWNER)]);await S.remindSplit("evening");eq(asked(),1,"2: after-close and the cron share one evening message");
  // a lost push is not sent twice; the next morning still comes
  NOW=Date.parse("2026-12-22T00:30:00Z");await day8();P.pushes.length=0;P.pushCtl.result=0;NOW=Date.parse("2026-12-22T01:00:30Z");
  await S.remindSplit("evening");P.pushCtl.result=1;await S.remindSplit("evening");eq(asked(),1,"2: an undelivered evening message is not repeated");
  NOW=Date.parse("2026-12-22T13:00:00Z");eq(await S.remindSplit("morning"),1,"2: … the morning one comes");
}
{ // 3. a counted break divided between projects, then answered again / corrected
  NOW=Date.parse("2026-12-22T00:30:00Z");world(TWO);await ev("enter",T8);await ev("exit",T8+2*H,600);await ev("enter",T8+3*H);await ev("exit",T8+6*H,600);
  const g=M.db.t.worker_gaps[0];g.id=g.id||"gap-1";await api({action:"gap",id:g.id,answer:"count"});
  const row=inbox().find(r=>r.payload.gap===g.id);
  eq((await api({action:"split",ids:[row.id],parts:[{sid:"sid-first",hours:0.25},{sid:"sid-bonus",hours:0.75}]})).status,200,"3: break divided");
  const parts=()=>inbox().filter(r=>r.payload.gap===g.id||r.payload.splitGap===g.id);
  eq([parts().length,parts().filter(r=>r.payload.gap).length],[2,1],"3: only one record has the break's key");
  const again=await api({action:"gap",id:g.id,answer:"count"});eq([again.status,parts().reduce((a,r)=>a+r.payload.hours,0)],[200,1],"3: the same answer again → still 1 h");
  await api({action:"gap",id:g.id,answer:"skip"});eq(parts().length,0,"3: switched off → both parts removed");
  await api({action:"gap",id:g.id,answer:"count"});eq(parts().map(r=>[r.payload.hours,!!r.payload.pick]),[[1,true]],"3: counted again → 1 h waits, once");
}
// ===== review of a21013d (23.12.2026): switching a break off while it is being divided =====
{
  const brk=async()=>{NOW=Date.parse("2026-12-22T00:30:00Z");world(TWO);await ev("enter",T8);await ev("exit",T8+2*H,600);await ev("enter",T8+3*H);await ev("exit",T8+6*H,600);
    const g=M.db.t.worker_gaps[0];g.id=g.id||"gap-1";await api({action:"gap",id:g.id,answer:"count"});
    // only the break is looked at: the visits are divided separately
    const row=inbox().find(r=>r.payload.gap===g.id);M.db.t.worker_inbox=[row];
    return {g,skip:()=>api({action:"gap",id:g.id,answer:"skip"}),cut:()=>api({action:"split",ids:[row.id],parts:[{sid:"sid-first",hours:0.25},{sid:"sid-bonus",hours:0.75}]})}};
  const state=g=>[g.answer,inbox().reduce((a,r)=>a+r.payload.hours,0),inbox().some(r=>r.payload.splitBy||r.claimed_at)];
  // the first write of the skip after it has read the entries (the reservation; in a21013d — the DELETE itself)
  const skipWrites=q=>q.table==="worker_inbox"&&(q.op==="delete"||q.op==="update");
  { const {g,skip,cut}=await brk();const [a,b]=await during(skipWrites,cut,skip);
    eq([b.status,a.status>=400],[200,true],"4: skip read, stopped; 0.25 + 0.75 divided; skip goes on → refused");
    eq(state(g),["count",1,false],"4: the answer stays 'count' with its whole hour — never 'skip' with 0.75 h left");
    eq((await skip()).status,200,"4: skip again");eq([g.answer,inbox().length],["skip",0],"4: both parts removed");apply();eq(sum(),0,"4: nothing reaches the projects"); }
  { const {g,skip,cut}=await brk();const [a,b]=await during(q=>q.table==="worker_inbox"&&q.op==="delete",cut,skip);
    eq([a.status,b.status,g.answer,inbox().length],[200,409,"skip",0],"4: skip already holds the entry → the division is refused, all removed"); }
  { const {g,skip,cut}=await brk();const [b,a]=await during(reserve,skip,cut);
    eq([b.status,a.status,g.answer,inbox().length],[409,200,"skip",0],"4: division read, skip finished → the division writes nothing back"); }
  { const {g,skip,cut}=await brk();const [b,a]=await during(write,skip,cut);
    eq([b.status,a.status>=400],[200,true],"4: division holds the entry → skip refused");eq(state(g),["count",1,false],"4: … one whole hour in two parts"); }
  { // already divided: one of the parts changes under the skip → none is removed
    const {g,skip,cut}=await brk();await cut();const p=inbox().find(r=>r.payload.splitGap);let k=0;
    const [a]=await during(q=>skipWrites(q)&&++k===2,async()=>{p.applied_at=iso(NOW)},skip);
    eq(a.status>=400,true,"4: a part was added to its project meanwhile → refused");eq(state(g),["count",1,false],"4: all or none: the other part is still there, free");
    eq([(await skip()).j.applied,inbox().map(r=>r.payload.hours)],[true,[0.75]],"4: repeated → only the added part stays, and the owner is told"); }
}
// ===== review of f3d8522 (23.12.2026): switching a break off while processInbox is adding its hours to the project =====
{
  // the owner's app: the real processInbox; claim / finish / release do what claim_inbox, finish_inbox and release_inbox do in SQL
  const app=(hook={})=>{const cur=()=>M.db.t.user_statements[0].statements;const free=r=>!r.applied_at&&(!r.claimed_at||NOW-Date.parse(r.claimed_at)>=10*MIN);
    return IA.processInbox({
      claim:async()=>{const c="claim-"+(++e);const rows=inbox().filter(free);for(const r of rows){r.claimed_at=iso(NOW);r.claim_id=c}const copy=rows.map(r=>structuredClone(r));await hook.claimed?.();return {claimId:c,rows:copy}},
      current:cur,save:async x=>{M.db.t.user_statements[0].statements=hook.only?x.map(s=>({...s,workLog:(s.workLog||[]).filter(w=>hook.only(s.id,w))})):x;await hook.saved?.();return true},cloud:async()=>hook.offline?null:cur(),
      finish:async(c,ids)=>{const d=inbox().filter(r=>ids.includes(r.id)&&!r.applied_at&&r.claim_id===c&&IA.presentIn(cur(),r));for(const r of d){r.applied_at=iso(NOW);r.claimed_at=null;r.claim_id=null}return d.map(r=>r.id)},
      release:async(c,ids)=>{if(hook.offline==="all")throw new Error("Failed to fetch");for(const r of inbox())if(ids.includes(r.id)&&!r.applied_at&&r.claim_id===c){r.claimed_at=null;r.claim_id=null}},
      helpers:{newId:()=>"n"+(++e),today:()=>"12/21/2026",payer:()=>undefined,rateOf:()=>35}})};
  const make=async divided=>{NOW=Date.parse("2026-12-22T00:30:00Z");world(divided?TWO:{"sid-first":[DAY]});await ev("enter",T8);await ev("exit",T8+2*H,600);await ev("enter",T8+3*H);await ev("exit",T8+6*H,600);
    const g=M.db.t.worker_gaps[0];g.id=g.id||"gap-1";await api({action:"gap",id:g.id,answer:"count"});const row=inbox().find(r=>r.payload.gap===g.id);M.db.t.worker_inbox=[row];
    if(divided)eq((await api({action:"split",ids:[row.id],parts:[{sid:"sid-first",hours:0.25},{sid:"sid-bonus",hours:0.75}]})).status,200,"5: divided");
    return {g,skip:()=>api({action:"gap",id:g.id,answer:"skip"}),count:()=>api({action:"gap",id:g.id,answer:"count"})}};
  for(const [name,divided] of [["one project",false],["divided break",true]])for(const when of ["saved","claimed"]){
    const {g,skip,count}=await make(divided);let s;const r=await app({[when]:async()=>{s=await skip()}});
    eq([s.status>=400,g.answer],[true,"count"],`5 ${name}, ${when}: the app holds the hours → skip refused, the answer stays`);
    eq([r.error,r.applied.length,sum()],[undefined,divided?2:1,1],`5 ${name}, ${when}: finish accepted, 1 h in the projects`);
    const again=await skip();eq([again.status,again.j.applied,inbox().length],[200,true,divided?2:1],`5 ${name}, ${when}: skip again → told that the hours are already in the project`);
    await count();await app();await app();eq(sum(),1,`5 ${name}, ${when}: counted again and applied → 1 h, not 2`);
  }
  for(const divided of [false,true]){ // the skip has read a free entry, then the app claims it and saves
    const {g,skip}=await make(divided);const [a,r]=await during(q=>q.table==="worker_inbox"&&(q.op==="update"||q.op==="delete"),()=>app(),skip);
    eq([a.status>=400,g.answer,r.error,sum()],[true,"count",undefined,1],"5: claimed after the skip has read it → refused, 1 h");
  }
  { // claimed and saved, not finished: the lease of a released claim differs from the one the skip has read
    const {g,skip}=await make(true);let k=0;const [a,r]=await during(q=>q.table==="worker_inbox"&&q.op==="update"&&++k===2,()=>app(),skip);
    // the skip already holds the first part, the app gets only the second one → the skip steps back, all or none
    eq([a.status>=400,g.answer,r.error,sum()],[true,"count",undefined,0.75],"5: the app took one part meanwhile → refused");await app();eq(sum(),1,"5: … and the first part is free again: 1 h in all");
  }
  { const {g,skip}=await make(true);eq([(await skip()).status,g.answer,inbox().length],[200,"skip",0],"5: nobody is adding → skip works as before");await app();eq(sum(),0,"5: 0 h"); }
  { const {g,skip}=await make(false);inbox()[0].claimed_at=iso(NOW-11*MIN);inbox()[0].claim_id="dead";eq([(await skip()).status,inbox().length],[200,0],"5: an expired lease (app closed) does not block for ever"); }
  // ===== review of fb71332: saved in the account, then the connection is lost before finish =====
  for(const [name,divided] of [["one project",false],["divided break",true]])for(const [how,offline] of [["released",true],["lease expired",'all']]){
    const {g,skip,count}=await make(divided);const r0=await app({offline});
    eq([r0.error,sum(),inbox().every(r=>!r.applied_at)],["could not verify",1,true],`6 ${name}, ${how}: 1 h is in the projects, the record is not marked`);
    if(offline==="all"){eq((await skip()).status>=400,true,`6 ${name}: the lease is still alive → refused`);NOW+=11*MIN}
    const s=await skip();eq([s.status,s.j.applied,inbox().length],[200,true,divided?2:1],`6 ${name}, ${how}: skip keeps the records and says the hours are in the project`);
    eq(inbox().some(r=>r.claimed_at||r.payload.splitBy),false,`6 ${name}, ${how}: no reservation left`);
    await count();const r1=await app();await app();eq([sum(),r1.applied.length,inbox().every(r=>r.applied_at)],[1,divided?2:1,true],`6 ${name}, ${how}: counted again → 1 h, not 2; the records are marked`);
  }
  { // each part by itself: only the first one had reached its project
    const {g,skip,count}=await make(true);await app({offline:true,only:sid=>sid==="sid-first"});eq(sum(),0.25,"6 parts: only 0.25 h was saved");
    const s=await skip();eq([s.j.applied,inbox().map(r=>[r.sid,r.payload.hours])],[true,[["sid-first",0.25]]],"6 parts: the saved part stays, the other is removed");
    await count();const w=inbox().find(r=>r.payload.pick);eq(w.payload.hours,0.75,"6 parts: counted again → exactly the missing 0.75 h waits");
    await api({action:"split",ids:[w.id],parts:[{sid:"sid-bonus",hours:0.75}]});await app();await app();eq([sum(),logged()["sid-first"],logged()["sid-bonus"]],[1,0.25,0.75],"6 parts: 1 h in all");
  }
  { // the owner moved the saved entry to another project: found by its unique id
    const {g,skip}=await make(false);await app({offline:true});const L=M.db.t.user_statements[0].statements;const w=L.find(s=>s.id==="sid-first").workLog.pop();L.find(s=>s.id==="sid-master").workLog.push(w);
    eq([(await skip()).j.applied,inbox().length],[true,1],"6: moved entry is found");
  }
  for(const divided of [false,true]){ // the projects cannot be read → nothing is removed, the same answer can be sent again
    const {g,skip}=await make(divided);const before=JSON.stringify(inbox().map(r=>[r.id,r.payload]));
    M.faults.select=t=>t==="user_statements";const s=await skip();M.faults.select=null;
    eq([s.status>=400,g.answer,JSON.stringify(inbox().map(r=>[r.id,r.payload]))===before,inbox().some(r=>r.claimed_at)],[true,"count",true,false],"6: read failed → refused, records untouched and free");
    eq([(await skip()).status,g.answer,inbox().length],[200,"skip",0],"6: … repeated → removed");
  }
}
console.log(`gps day split: ${n} checks passed`);process.exit(0);
