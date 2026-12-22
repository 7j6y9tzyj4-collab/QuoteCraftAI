// PR 2 (22.12.2026): breaks, the owner's trips, the active project, departures without a position — on the REAL worker-geo
// route, the REAL gps-owner route, the REAL review cron and lib/gpsGaps.ts, against in-memory doubles.
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");
const W=await import("./mocks/workerView.ts");
const P=await import("./mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");
const O=await import("../../app/api/gps-owner/route.ts");
const G=await import("../../lib/gpsGaps.ts");
const GR=await import("../../lib/geoReview.ts");
const IA=await import("../../lib/inboxApply.ts");
const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const OWNER="owner-uid-000000000000000000",JWT="jwt:"+OWNER;
const ANDRIY="11111111-1111-4111-8111-111111111111",SELF="5e1f5e1f-0000-4000-8000-00000000000a";
const SEHAR={sid:"sid-sehar",client:"Sehar",address:"801 South Wilmette Avenue, Westmont",lat:41.80,lng:-87.90};
const UZMA={sid:"sid-uzma",client:"Uzma",address:"55 Uzma Road, Burr Ridge",lat:41.75,lng:-87.93};
const HOUSE={...SEHAR,zone:"sid-master,sid-first"};
const MASTER={sid:"sid-master",client:"Sehar",address:SEHAR.address,lat:SEHAR.lat,lng:SEHAR.lng};
const FIRST={sid:"sid-first",client:"Sehar",address:SEHAR.address,lat:SEHAR.lat,lng:SEHAR.lng};
const H=3600e3,MIN=60e3;
// a fixed clock: 21.12.2026, 20:00 Chicago; the day's events start at 08:00 Chicago (all the same Chicago day, in the past)
const FIXED=Date.parse("2026-12-22T02:00:00Z");const realNow=Date.now;Date.now=()=>FIXED;
const T8=Date.parse("2026-12-21T14:00:00Z");                        // 08:00 Chicago
const iso=t=>new Date(t).toISOString();
let eidN=0;const eid=()=>`gg-${String(++eidN).padStart(8,"0")}`;
function world(sites=[SEHAR,UZMA]){
  M.reset(true);P.pushes.length=0;delete process.env.GEO_V2_MODE;W.extraLinks.length=0;W.world.ownerFail=false;
  W.world.projects=sites.map(s=>({sid:s.sid,client:s.client,project:s.sid,address:s.address,days:[]}));W.world.today=[];
  W.world.ownerProjects=W.world.projects;W.world.ownerToday=[];
  for(const s of sites)if(!M.db.t.geo_cache.some(c=>c.address===s.address.toLowerCase()))M.db.t.geo_cache.push({address:s.address.toLowerCase(),lat:s.lat,lng:s.lng});
  W.world.link={token:ANDRIY,user_id:OWNER,worker:"Andriy",rate:35,projects:sites.map(s=>s.sid),revoked:false,expo_token:"expo-a"};
  M.db.t.worker_links.push({token:ANDRIY,user_id:OWNER,worker:"Andriy",geo_device:null,revoked:false,expo_token:"expo-a"});
}
const post=async(token,body)=>{const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token,device:"dev-"+token.slice(0,8)+"-0000000",...body})}));return {status:r.status,j:await r.json()}};
const oldEv=(token,ev,site,at,m=20)=>post(token,{event:ev,eid:eid(),at:iso(at),id:site.zone||site.sid,lat:site.lat+m/111195,lng:site.lng,acc:8,fixAt:at,live:true});
const owner=async(body)=>{const r=await O.POST(new NextRequest("http://x/api/gps-owner",{method:"POST",headers:{authorization:"Bearer "+JWT},body:JSON.stringify(body)}));return {status:r.status,j:await r.json()}};
const ownerGet=async(sid="")=>{const r=await O.GET(new NextRequest("http://x/api/gps-owner?sid="+sid,{headers:{authorization:"Bearer "+JWT}}));return await r.json()};
const shiftsOf=t=>M.db.t.worker_shifts.filter(s=>s.token===t).map(s=>[s.sid,s.end_at?Math.round((Date.parse(s.end_at)-Date.parse(s.start_at))/MIN):null]);

// ===== 1. CRITICAL: no double counting — 08:00–10:00 Sehar, 10:15–11:15 Uzma, 11:30 back at Sehar =====
{
  world();
  await oldEv(ANDRIY,"enter",SEHAR,T8);await oldEv(ANDRIY,"exit",SEHAR,T8+2*H,600);
  await oldEv(ANDRIY,"enter",UZMA,T8+2.25*H);await oldEv(ANDRIY,"exit",UZMA,T8+3.25*H,600);
  await oldEv(ANDRIY,"enter",SEHAR,T8+3.5*H);
  eq(shiftsOf(ANDRIY),[["sid-sehar",120],["sid-uzma",60],["sid-sehar",null]],"1: three shifts as before");
  eq(M.db.t.worker_gaps,[],"1: NO break 10:00–11:30 (the Uzma hour is never counted again); the 15 min after Uzma is not a break");
}
{
  // a real break after the other visit: Uzma 10:15–10:45, back 11:30 → break 10:45–11:30 only
  world();
  await oldEv(ANDRIY,"enter",SEHAR,T8);await oldEv(ANDRIY,"exit",SEHAR,T8+2*H,600);
  await oldEv(ANDRIY,"enter",UZMA,T8+2.25*H);await oldEv(ANDRIY,"exit",UZMA,T8+2.75*H,600);
  await oldEv(ANDRIY,"enter",SEHAR,T8+3.5*H);
  eq(M.db.t.worker_gaps.map(g=>[Math.round((Date.parse(g.from_at)-T8)/MIN),Math.round((Date.parse(g.to_at)-T8)/MIN)]),[[165,210]],"1: break only 10:45–11:30, after the Uzma visit");
  ok(P.pushes.some(p=>p.to==="worker:expo-a"&&/45 хв/.test(p.body)),"1: the helper is asked about 45 min");
  // a late event records another shift INSIDE the break after it was created → the answer credits only the free minutes
  M.db.t.worker_shifts.push({id:"late-1",token:ANDRIY,user_id:OWNER,sid:"sid-x",worker:"Andriy",start_at:iso(T8+3*H),end_at:iso(T8+3.25*H),source:"geo"});
  const g=M.db.t.worker_gaps[0];
  const r=await G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"});
  eq([r.ok,r.hours],[true,0.5],"1: 45 min − 15 min on another shift = 30 min → 0.5 h (rounding unchanged)");
}
{
  // a plain break with nothing in between (unchanged behaviour): 10:00–10:40
  world();
  await oldEv(ANDRIY,"enter",SEHAR,T8);await oldEv(ANDRIY,"exit",SEHAR,T8+2*H,600);await oldEv(ANDRIY,"enter",SEHAR,T8+2*H+40*MIN);
  eq(M.db.t.worker_gaps.length,1,"1: a 40-min break is still recorded");
}

// ===== 2. answers: once, idempotent, owner sees and corrects =====
{
  world();
  await oldEv(ANDRIY,"enter",SEHAR,T8);await oldEv(ANDRIY,"exit",SEHAR,T8+2*H,600);await oldEv(ANDRIY,"enter",SEHAR,T8+3*H);
  const g=M.db.t.worker_gaps[0];
  const [a,b]=await Promise.all([G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"}),G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"})]);
  const hrs=M.db.t.worker_inbox.filter(x=>x.payload?.gap===g.id);
  eq([hrs.length,hrs[0]?.payload.hours,[a.ignored,b.ignored].filter(Boolean).length],[1,1,1],"2: double tap → one answer, one hours entry (1 h)");
  eq(g.answer,"count","2: answer = count");
  eq((await G.answerGap({token:ANDRIY,gapId:g.id,count:false,by:"helper"})).ignored,true,"2: the helper cannot change an answered break");
  const list=await ownerGet(SEHAR.sid);
  eq(list.gaps.map(x=>[x.answer,x.hours,x.applied]),[["count",1,false]],"2: the owner sees the answer and the hours");
  const s=await owner({action:"gap",id:g.id,answer:"skip"});
  eq([s.status,M.db.t.worker_inbox.filter(x=>x.payload?.gap===g.id).length,g.answer],[200,0,"skip"],"2: owner → not counted: the unapplied hours entry is removed");
  const c=await owner({action:"gap",id:g.id,answer:"count"});
  eq([c.j.hours,M.db.t.worker_inbox.filter(x=>x.payload?.gap===g.id).length,g.answer],[1,1,"count"],"2: owner → counted again: one entry");
  M.db.t.worker_inbox.find(x=>x.payload?.gap===g.id).applied_at=iso(Date.now());
  const s2=await owner({action:"gap",id:g.id,answer:"skip"});
  eq([s2.j.applied,M.db.t.worker_inbox.filter(x=>x.payload?.gap===g.id).length],[true,1],"2: already added to the project → kept, the owner is told to fix the hours");
  eq((await O.POST(new NextRequest("http://x/api/gps-owner",{method:"POST",body:JSON.stringify({action:"gap",id:g.id,answer:"count"})}))).status,401,"2: owner only");
}
{
  // the hours insert fails → the claim is undone (no "count" without hours), a retry works
  world();
  await oldEv(ANDRIY,"enter",SEHAR,T8);await oldEv(ANDRIY,"exit",SEHAR,T8+2*H,600);await oldEv(ANDRIY,"enter",SEHAR,T8+3*H);
  const g=M.db.t.worker_gaps[0];
  const orig=M.supabaseAdmin.from;let fail=true;
  M.supabaseAdmin.from=(t)=>{const q=orig(t);if(t==="worker_inbox"&&fail){const ins=q.insert.bind(q);q.insert=(p)=>{ins(p);q.run=async()=>({data:null,error:{code:"57014",message:"timeout"}});return q}}return q};
  const r=await G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"});
  eq([r.ok,g.answer??null,M.db.t.worker_inbox.filter(x=>x.payload?.gap===g.id).length],[false,null,0],"2: failed hours write → answer undone, nothing half-written");
  fail=false;M.supabaseAdmin.from=orig;
  const r2=await G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"});
  eq([r2.ok,g.answer,M.db.t.worker_inbox.filter(x=>x.payload?.gap===g.id).length],[true,"count",1],"2: the retry writes it once");
}
{
  // one reminder the next morning, only for yesterday's unanswered breaks of helpers
  world();
  M.db.t.worker_gaps.push({id:"gy",token:ANDRIY,user_id:OWNER,sid:SEHAR.sid,worker:"Andriy",from_at:iso(Date.now()-864e5),to_at:iso(Date.now()-864e5+30*MIN),answer:null});
  M.db.t.worker_gaps.push({id:"gt",token:ANDRIY,user_id:OWNER,sid:SEHAR.sid,worker:"Andriy",from_at:iso(Date.now()-10*MIN),to_at:iso(Date.now()),answer:null});
  P.pushes.length=0;
  const sent=await GR.remindGaps(Date.now());
  ok(sent<=1&&P.pushes.filter(p=>p.to==="worker:expo-a").length===sent,"2: at most one morning reminder per helper");
}

// ===== 3. the owner's trips: counted automatically when switched on, never asked; helpers unchanged =====
for(const on of [true,false]){
  world();
  const me={token:SELF,user_id:OWNER,worker:"Я",rate:0,projects:[SEHAR.sid,UZMA.sid],revoked:false,expo_token:null,self:true,self_live_since:iso(T8-H)};
  W.extraLinks.push(me);M.db.t.worker_links.push({token:SELF,user_id:OWNER,worker:"Я",geo_device:null,revoked:false,self:true,self_live_since:iso(T8-H)});
  M.db.t.geo_settings.push({id:"gs1",user_id:OWNER,domain:"renovation",person:null,gps_mode:"shadow",owner_travel:on});
  const ne=async(ev,site,at,dist)=>{const e=eid();await post(SELF,{event:ev,eid:e,at:iso(at),firedAt:at,id:site.sid,appVersion:"1.0.0-gps1",live:true});await post(SELF,{event:ev,eid:e,id:site.sid,supplement:true,dist,acc:8,fixAt:at+5000,appVersion:"1.0.0-gps1"})};
  await ne("enter",SEHAR,T8,20);await ne("exit",SEHAR,T8+2*H,600);await ne("enter",SEHAR,T8+3.5*H,20);
  const g=M.db.t.worker_gaps.find(x=>x.token===SELF);
  const e=M.db.t.worker_inbox.find(x=>x.payload?.gap===g?.id);
  if(on)eq([g.answer,e?.payload.hours,e?.payload.self],["count",1.5,true],"3: owner travel ON → the 1.5-h trip counted automatically, into 'Me'");
  else eq([g.answer??null,e],[null,undefined],"3: owner travel OFF → nothing counted automatically");
  ok(!P.pushes.some(p=>p.to==="worker:null"||/скажи: це за матеріалом/.test(p.body)&&p.to.includes("null")),"3: the owner is never asked");
  // helpers keep the question even with the owner's setting on
  await oldEv(ANDRIY,"enter",SEHAR,T8);await oldEv(ANDRIY,"exit",SEHAR,T8+2*H,600);await oldEv(ANDRIY,"enter",SEHAR,T8+3*H);
  const ga=M.db.t.worker_gaps.find(x=>x.token===ANDRIY);
  eq(ga.answer??null,null,`3 (${on?"on":"off"}): the helper's break is not auto-counted`);
}
{
  // not migrated (no owner_travel column / table) → off, fail-safe
  world();M.db.migrated=false;
  eq(await G.ownerTravelOn(OWNER),false,"3: setting unavailable → off");
  eq((await owner({action:"travel",on:true})).status,409,"3: switching it on asks for the migration");
  M.db.migrated=true;
}

// ===== 4. the active project at an address =====
{
  // two projects at Sehar's address, no choice, no schedule → hours wait for the owner's choice (not the first project)
  world([MASTER,FIRST,UZMA]);
  await oldEv(ANDRIY,"enter",HOUSE,T8);await oldEv(ANDRIY,"exit",HOUSE,T8+4*H,600);
  const e=M.db.t.worker_inbox.find(x=>x.hours===4);
  ok(e&&Array.isArray(e.pick)&&e.pick.length===2,"4: no choice → the hours entry carries both projects (waits)");
  ok(P.pushes.some(p=>/вибери активний проєкт/.test(p.body)),"4: the owner is told to pick the project");
  const st=[MASTER,FIRST].map(s=>({id:s.sid,client:"Sehar",project:s.sid,labor:[],receipts:[],payments:[],crew:[],workLog:[]}));
  const rows=[{id:"in-1",token:ANDRIY,worker:"Andriy",sid:e.shift?M.db.t.worker_shifts[0].sid:"",kind:"hours",payload:e,created_at:iso(T8)}];
  const h={newId:()=>"n1",today:()=>"12/22/2026",payer:()=>undefined,rateOf:()=>35};
  const out=IA.applyRows(st,rows,h);
  eq([out.orphan,out.next.every(s=>!(s.workLog||[]).length)],[["in-1"],true],"4: inbox apply leaves it waiting (no project gets it)");
  // the owner picks FIRST → the waiting hours move there
  M.db.t.worker_inbox=[{id:"in-1",user_id:OWNER,kind:"hours",sid:"sid-master",payload:{date:"2026-12-22",hours:4,pick:["sid-master","sid-first"]},applied_at:null}];
  const r=await owner({action:"resolve",sid:"sid-first",sids:["sid-master","sid-first"]});
  eq([r.j.moved,M.db.t.worker_inbox[0].sid,M.db.t.worker_inbox[0].payload.pick],[1,"sid-first",undefined],"4: resolve → the waiting hours go to the chosen project");
}
{
  // a choice in force at the event's moment wins; a later choice never moves recorded hours; late events use the old choice
  world([MASTER,FIRST]);
  M.db.t.user_statements=[{user_id:OWNER,statements:[{id:"sid-first",gpsPicks:[iso(T8-24*H)]},{id:"sid-master",gpsPicks:[iso(T8+5*H)]}]}];
  await oldEv(ANDRIY,"enter",HOUSE,T8);await oldEv(ANDRIY,"exit",HOUSE,T8+4*H,600);
  eq(shiftsOf(ANDRIY).map(([s])=>s),["sid-first"],"4: the choice in force at 08:00 (First) — not the later Master choice");
  ok(!M.db.t.worker_inbox[0].pick,"4: a chosen project → hours go straight there");
  await oldEv(ANDRIY,"enter",HOUSE,T8+6*H);await oldEv(ANDRIY,"exit",HOUSE,T8+8*H,600);
  eq(shiftsOf(ANDRIY).map(([s])=>s),["sid-first","sid-master"],"4: after the new choice → Master; the earlier shift stays on First");
  // exactly one of them scheduled that day → it; two scheduled → waits
  M.db.t.user_statements=[{user_id:OWNER,statements:[{id:"sid-master",client:"Sehar"},{id:"sid-first",client:"Sehar"}]}];
  M.db.t.user_settings=[{user_id:OWNER,schedule:[{sid:"sid-master",start:"2026-12-21",days:1,worker:"Andriy"}]}];
  M.db.t.worker_shifts.length=0;M.db.t.worker_inbox.length=0;
  await oldEv(ANDRIY,"enter",HOUSE,T8);await oldEv(ANDRIY,"exit",HOUSE,T8+H,600);
  eq([M.db.t.worker_shifts.at(-1).sid,!!M.db.t.worker_inbox.at(-1)?.pick],["sid-master",false],"4: one scheduled → Master");
  M.db.t.user_settings=[{user_id:OWNER,schedule:[{sid:"sid-master",start:"2026-12-21",days:1,worker:"Andriy"},{sid:"sid-first",start:"2026-12-21",days:1,worker:"Andriy"}]}];
  await oldEv(ANDRIY,"enter",HOUSE,T8+2*H);await oldEv(ANDRIY,"exit",HOUSE,T8+3*H,600);
  ok(Array.isArray(M.db.t.worker_inbox.at(-1)?.pick),"4: two scheduled at one address → the hours wait");
}

// ===== 5. departure without a position: one proposal, the owner closes it =====
{
  world();
  const ne=async(ev,site,at,dist,fix=true)=>{const e=eid();await post(ANDRIY,{event:ev,eid:e,at:iso(at),firedAt:at,id:site.sid,appVersion:"1.0.0-gps1",live:true});if(fix)await post(ANDRIY,{event:ev,eid:e,id:site.sid,supplement:true,dist,acc:8,fixAt:at+5000,appVersion:"1.0.0-gps1"})};
  await ne("enter",SEHAR,T8,20);await ne("exit",SEHAR,T8+10.5*H,0,false);
  eq(shiftsOf(ANDRIY),[["sid-sehar",null]],"5: exit without a position → the shift stays open, nothing written");
  M.db.t.worker_geo_events.forEach(e=>{e.created_at=iso(Date.now()-2*H)});P.pushes.length=0;
  eq(await GR.remindUnresolved(),1,"5: one proposal");
  const p=P.pushes.filter(x=>x.to==="owner:"+OWNER);
  ok(p.length===1&&/закрити зміну\?/.test(p[0].title)&&/Andriy/.test(p[0].title)&&/ймовірно закінчив/.test(p[0].body)&&/10 год 30 хв/.test(p[0].body)&&/gpsclose=/.test(p[0].url),"5: project, person, start, possible end, duration, link: "+p.map(x=>x.title+" | "+x.body).join(" / "));
  eq(await GR.remindUnresolved(),0,"5: not repeated");
  eq(M.db.t.worker_inbox.length,0,"5: no unconfirmed hours written automatically");
  const shift=M.db.t.worker_shifts[0];const at=decodeURIComponent(/at=([^&]+)/.exec(p[0].url)[1]);
  const c=await owner({action:"close",shift:shift.id,at});
  eq([c.j.ok,c.j.hours,shiftsOf(ANDRIY)],[true,10.5,[["sid-sehar",630]]],"5: the owner confirms → closed at the recorded time, 10.5 h");
  ok(/закрито власником/.test(M.db.t.worker_inbox[0]?.note||""),"5: hours entry marked as closed by the owner");
  eq((await owner({action:"close",shift:shift.id,at})).j.already,true,"5: a second confirmation changes nothing");
}

// ===== 6. GPT review: ONE project rule for every way hours are written =====
const house=()=>{
  world([MASTER,FIRST]);
  M.db.t.user_statements=[{user_id:OWNER,statements:[{id:"sid-master",client:"Sehar"},{id:"sid-first",client:"Sehar"}]}];
  M.db.t.user_clients=[{user_id:OWNER,data:{name:"Sehar",address:SEHAR.address}}];
  M.db.t.user_settings=[{user_id:OWNER,schedule:[]}];
  M.db.t.worker_links[0].projects=["sid-master","sid-first"];
};
const ne=async(ev,at,dist,fix=true)=>{const e=eid();await post(ANDRIY,{event:ev,eid:e,at:iso(at),firedAt:at,id:HOUSE.zone,appVersion:"1.0.0-gps1",live:true});if(fix)await post(ANDRIY,{event:ev,eid:e,id:HOUSE.zone,supplement:true,dist,acc:8,fixAt:at+5000,appVersion:"1.0.0-gps1"})};
{
  // Master + 1st floor, no choice, no schedule: enter 08:00, exit without a position 18:30, the owner confirms
  house();
  await ne("enter",T8,20);await ne("exit",T8+10.5*H,0,false);
  const sh=M.db.t.worker_shifts[0];
  const c=await owner({action:"close",shift:sh.id,at:iso(T8+10.5*H)});
  const e=M.db.t.worker_inbox[0];
  eq([c.j.hours,sh.sid,Array.isArray(e?.pick)?[...e.pick].sort():null],[10.5,"sid-master",["sid-first","sid-master"]],"6: manual close → the hours WAIT (pick), not given to Master");
  const out=IA.applyRows([{id:"sid-master",client:"Sehar",project:"M",labor:[],receipts:[],payments:[],crew:[],workLog:[]}],[{id:"r1",token:ANDRIY,worker:"Andriy",sid:sh.sid,kind:"hours",payload:e,created_at:iso(T8)}],{newId:()=>"x",today:()=>"12/21/2026",payer:()=>undefined,rateOf:()=>35});
  eq(out.orphan,["r1"],"6: inbox apply does not give them to Master");
}
{
  // the same address: a counted 1-h break → waits too (same rule as the shift)
  house();
  await ne("enter",T8,20);await ne("exit",T8+2*H,600);await ne("enter",T8+3*H,20);
  const g=M.db.t.worker_gaps[0];
  const r=await G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"});
  const e=M.db.t.worker_inbox.find(x=>x.payload?.gap===g.id);
  eq([r.hours,Array.isArray(e?.payload?.pick)?[...e.payload.pick].sort():null],[1,["sid-first","sid-master"]],"6: counted break at an ambiguous address → waits (pick)");
  // the automatic close of the first shift carried the pick as well
  ok(Array.isArray(M.db.t.worker_inbox.find(x=>x.hours===2)?.pick),"6: automatic close → waits (pick)");
  // the owner picks 1st floor → BOTH the shift hours and the break move there
  const res=await owner({action:"resolve",sid:"sid-first",sids:["sid-master","sid-first"]});
  ok(res.j.moved>=1,"6: resolve moves the waiting break entry");
}
{
  // an active choice in force → manual close and break go to it, no pick
  house();
  M.db.t.user_statements[0].statements[1].gpsPicks=[iso(T8-H)];
  await ne("enter",T8,20);await ne("exit",T8+2*H,600);await ne("enter",T8+3*H,20);await ne("exit",T8+10.5*H,0,false);
  const g=M.db.t.worker_gaps[0];await G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"});
  const ge=M.db.t.worker_inbox.find(x=>x.payload?.gap===g.id);
  eq([ge.sid,ge.payload.pick],["sid-first",undefined],"6: break → the active project (1st floor)");
  const open=M.db.t.worker_shifts.find(s=>!s.end_at);
  await owner({action:"close",shift:open.id,at:iso(T8+10.5*H)});
  const ce=M.db.t.worker_inbox.find(x=>/закрито власником/.test(x.note||""));
  eq([open.sid,ce.pick],["sid-first",undefined],"6: manual close → the active project, no pick");
}
{
  // the choices can not be read → the hours wait (never treated as "no choice" → first project)
  house();
  await ne("enter",T8,20);
  M.faults.select=(t)=>t==="user_statements";
  await ne("exit",T8+10.5*H,0,false);
  const sh=M.db.t.worker_shifts[0];
  const c=await owner({action:"close",shift:sh.id,at:iso(T8+10.5*H)});
  eq([c.status,!!sh.end_at,M.db.t.worker_inbox.length],[503,false,0],"6: read error at manual close → nothing written, retry (never the first project)");
  M.faults.select=undefined;
  const c2=await owner({action:"close",shift:sh.id,at:iso(T8+10.5*H)});
  eq([c2.j.hours,Array.isArray(M.db.t.worker_inbox[0]?.pick)],[10.5,true],"6: retry after the error → waits (pick)");
  // the same at the automatic close
  house();
  await ne("enter",T8,20);
  M.faults.select=(t)=>t==="user_statements";
  await ne("exit",T8+4*H,600);
  M.faults.select=undefined;
  ok(Array.isArray(M.db.t.worker_inbox[0]?.pick),"6: read error at the automatic close → waits (pick)");
}
{
  // a break answered while the owner's data can not be read → the answer is undone, nothing written, can answer again
  house();
  await ne("enter",T8,20);await ne("exit",T8+2*H,600);await ne("enter",T8+3*H,20);
  const g=M.db.t.worker_gaps[0];const before=M.db.t.worker_inbox.length;
  M.faults.select=(t)=>t==="user_statements";
  let threw=false;try{await G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"})}catch{threw=true}
  M.faults.select=undefined;
  eq([threw||g.answer==null,g.answer??null,M.db.t.worker_inbox.length],[true,null,before],"6: break + read error → answer undone, nothing written");
  const r=await G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"});
  ok(r.hours===1&&Array.isArray(M.db.t.worker_inbox.find(x=>x.payload?.gap===g.id)?.payload?.pick),"6: answered again later → waits (pick)");
}
{
  // GPT 22.12: a read error AT ARRIVAL at a shared address → no shift on a technical project; the same event is repeated
  house();
  M.db.t.user_statements[0].statements[1].gpsPicks=[iso(T8-H)];   // 1st floor active
  const e1=eid();
  await post(ANDRIY,{event:"enter",eid:e1,at:iso(T8),firedAt:T8,id:HOUSE.zone,appVersion:"1.0.0-gps1",live:true});
  const sup={event:"enter",eid:e1,id:HOUSE.zone,supplement:true,dist:20,acc:8,fixAt:T8+5000,appVersion:"1.0.0-gps1"};
  M.faults.select=(t)=>t==="user_statements";
  const r1=await post(ANDRIY,sup);
  M.faults.select=undefined;
  eq([r1.status,M.db.t.worker_shifts.length],[503,0],"7: read error at arrival → 503, no shift opened on a technical project");
  const r2=await post(ANDRIY,sup);
  eq([r2.status,M.db.t.worker_shifts.map(x=>x.sid)],[200,["sid-first"]],"7: the same event repeated → the shift opens on the active project");
  await ne("exit",T8+4*H,600);
  const e=M.db.t.worker_inbox[0];
  const sh=M.db.t.worker_shifts.find(x=>x.id===e?.shift);
  eq([sh?.sid,e?.hours,e?.pick],["sid-first",4,undefined],"7: 4 h on 1st floor (close_shift writes the inbox row on the shift's project)");
}
{
  // a shift that holds a technical project (opened before this fix) while the rule says another one → never its hours
  house();
  M.db.t.user_statements[0].statements[1].gpsPicks=[iso(T8-H)];
  M.db.t.worker_shifts.push({id:"old-sh",token:ANDRIY,user_id:OWNER,sid:"sid-master",worker:"Andriy",start_at:iso(T8),end_at:null,start_verified:true,source:"geo"});
  await ne("exit",T8+4*H,600);
  const e=M.db.t.worker_inbox[0];
  ok(e&&e.hours===4&&Array.isArray(e.pick)&&e.pick.includes("sid-first"),"7: automatic close of a mismatched shift → the hours wait (pick), not Master");
  house();
  M.db.t.user_statements[0].statements[1].gpsPicks=[iso(T8-H)];
  M.db.t.worker_shifts.push({id:"old-sh2",token:ANDRIY,user_id:OWNER,sid:"sid-master",worker:"Andriy",start_at:iso(T8),end_at:null,start_verified:true,source:"geo"});
  const c=await owner({action:"close",shift:"old-sh2",at:iso(T8+4*H)});
  const e2=M.db.t.worker_inbox[0];
  ok(c.j.hours===4&&Array.isArray(e2?.pick)&&e2.pick.includes("sid-first"),"7: manual close of a mismatched shift → the hours wait (pick), not Master");
}
{
  // GPT 22.12: 1st floor is ALREADY active, hours wait (an old shift held Master) → counted there without switching the project
  house();
  const stm=M.db.t.user_statements[0].statements;stm[1].gpsPicks=[iso(T8-H)];const before=JSON.stringify(stm);
  const row=(id,o,x={})=>M.db.t.worker_inbox.push({id,token:ANDRIY,user_id:OWNER,worker:"Andriy",sid:"sid-master",kind:"hours",applied_at:null,created_at:iso(T8),payload:{date:"2026-12-21",...o},...x});
  row("w1",{hours:4,pick:["sid-master","sid-first"]});
  row("w2",{hours:1,pick:["sid-master","sid-first"],gap:"g1"});
  row("other",{hours:3,pick:["sid-x","sid-first"]});                                   // another address in the choice
  row("done",{hours:2,pick:["sid-master","sid-first"]},{applied_at:iso(T8)});           // already recorded
  row("plain",{hours:5});                                                              // recorded normally on Master
  row("alien",{hours:9,pick:["sid-master","sid-first"]},{user_id:"someone-else-0000000000"});
  const get=async()=>(await (await O.GET(new NextRequest("http://x/api/gps-owner?sid=sid-first&sids=sid-master,sid-first",{headers:{authorization:"Bearer "+JWT}}))).json()).waiting;
  eq(await get(),[{id:"w1",worker:"Andriy",date:"2026-12-21",hours:4},{id:"w2",worker:"Andriy",date:"2026-12-21",hours:1}],"8: the panel shows exactly this address's waiting hours");
  const others=()=>JSON.stringify(M.db.t.worker_inbox.filter(r=>!/^w/.test(r.id)));const o0=others();
  const r=await owner({action:"resolve",sid:"sid-first",sids:["sid-master","sid-first"]});
  eq([r.status,r.j.moved],[200,2],"8: both moved");
  eq(M.db.t.worker_inbox.filter(r=>/^w/.test(r.id)).map(r=>[r.sid,r.payload]),[["sid-first",{date:"2026-12-21",hours:4}],["sid-first",{date:"2026-12-21",hours:1,gap:"g1"}]],"8: on 1st floor, no longer waiting, hours unchanged");
  eq(JSON.stringify(stm),before,"8: the history of the active choice is unchanged");
  eq(others(),o0,"8: other address, recorded and another owner's hours untouched");
  eq([(await get()).length,(await owner({action:"resolve",sid:"sid-first",sids:["sid-master","sid-first"]})).j.moved],[0,0],"8: nothing left; a second tap changes nothing");
}
// ===== 9. answer_gap(): the same results with the database function, and without it (today's production) =====
{
  const run=async(mode)=>{
    M.faults.answerGap=mode;house();M.db.t.user_statements[0].statements[1].gpsPicks=[iso(T8-H)];
    await ne("enter",T8,20);await ne("exit",T8+2*H,600);await ne("enter",T8+3*H,20);
    const g=M.db.t.worker_gaps[0],rows=()=>M.db.t.worker_inbox.filter(x=>x.payload?.gap===g.id).map(x=>[x.sid,x.payload.hours,x.payload.pick??null]);
    const say=(count,from)=>G.answerGap({token:ANDRIY,gapId:g.id,count,by:"owner",from});const out=[];
    const two=await Promise.all([say(true,null),say(true,null)]);out.push(two.map(r=>!!r.ignored).sort(),two.find(r=>!r.ignored).hours,rows());
    out.push((await say(true,null)).ignored??false,rows());
    out.push((await say(false,"count")).applied??false,g.answer,rows());
    out.push((await say(true,"skip")).hours,rows());
    M.db.t.worker_inbox.find(x=>x.payload?.gap===g.id).applied_at=iso(T8);
    out.push((await say(false,"count")).applied??false,rows(),(await say(true,"skip")).hours,rows());
    return out;
  };
  const steps=await run(undefined);ok(!M.db.log.includes("rpc answer_gap"),"9: function missing → today's path");
  const fn=await run("on");ok(M.db.log.includes("rpc answer_gap"),"9: function present → used");
  eq(fn,steps,"9: same results both ways");
  eq(steps.slice(0,3),[[false,true],1,[["sid-first",1,null]]],"9: a double answer → one entry on the active project");
  eq(steps.slice(-4),[true,[["sid-first",1,null]],1,[["sid-first",1,null]]],"9: applied hours neither removed nor doubled");
  M.faults.answerGap="fail";house();await ne("enter",T8,20);await ne("exit",T8+2*H,600);await ne("enter",T8+3*H,20);
  const g=M.db.t.worker_gaps[0],before=M.db.t.worker_inbox.length;
  const r=await G.answerGap({token:ANDRIY,gapId:g.id,count:true,by:"helper"});
  eq([r.ok,g.answer??null,M.db.t.worker_inbox.length],[false,null,before],"9: the transaction failed → no fallback, nothing written, can be sent again");
  M.faults.answerGap=undefined;
}
Date.now=realNow;
console.log(`gps_gaps route: ${n} checks passed`);
