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
  r.payload={...r.payload,splitAt:iso(NOW-3*MIN)};eq((await api({action:"split",ids:g[0].ids,parts:[{sid:"sid-first",hours:2}]})).status,200,"expired → taken over");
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
console.log(`gps day split: ${n} checks passed`);process.exit(0);
