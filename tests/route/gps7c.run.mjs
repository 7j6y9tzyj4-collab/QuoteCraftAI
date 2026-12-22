// The owner's control scenarios (19.12.2026) on the REAL worker-geo route + the REAL inbox apply, against in-memory doubles.
// Run through tests/unit/gps7c_route.test.mjs (TSX_TSCONFIG_PATH=tests/route/tsconfig.json).
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");
const W=await import("./mocks/workerView.ts");
const P=await import("./mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");
const IA=await import("../../lib/inboxApply.ts");
const ST=await import("../../lib/statement.ts");
const GR=await import("../../lib/geoReview.ts");
const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const OWNER="owner-uid",ANDRIY="11111111-1111-4111-8111-111111111111",SELF="5e1f5e1f-0000-4000-8000-00000000000a";
const SEHAR={sid:"sid-sehar",client:"Sehar",address:"801 South Wilmette Avenue, Westmont",lat:41.80,lng:-87.90};
const UZMA={sid:"sid-uzma",client:"Uzma",address:"55 Uzma Road, Burr Ridge",lat:41.75,lng:-87.93};
const SITES=[SEHAR,UZMA];
const NOW=Date.now();const T0=NOW-10*3600e3;const H=3600e3,MIN=60e3;
const iso=t=>new Date(t).toISOString();
let eidN=0;const eid=()=>`ctl-${String(++eidN).padStart(8,"0")}`;
const near=(site,m)=>({lat:site.lat+m/111195,lng:site.lng});

function world(){
  M.reset(true);P.pushes.length=0;delete process.env.GEO_V2_MODE;W.extraLinks.length=0;W.world.ownerFail=false;
  W.world.projects=SITES.map(s=>({sid:s.sid,client:s.client,project:"Bath",address:s.address,days:[]}));W.world.today=[];
  W.world.ownerProjects=W.world.projects;W.world.ownerToday=[];
  for(const s of SITES)M.db.t.geo_cache.push({address:s.address.toLowerCase(),lat:s.lat,lng:s.lng});
  W.world.link=person(ANDRIY,"Andriy");
}
/** a person: helper link or the owner's self link (live from `since`) */
function person(token,worker,{self=false,since=null}={}){
  const l={token,user_id:OWNER,worker,rate:self?0:35,projects:SITES.map(s=>s.sid),revoked:false,expo_token:self?null:"expo-"+token.slice(0,4),...(self?{self:true,self_live_since:since}:{})};
  M.db.t.worker_links.push({token,user_id:OWNER,worker,geo_device:null,revoked:false,...(self?{self:true,self_live_since:since}:{})});
  return l;
}
const add=(token,worker,o)=>{const l=person(token,worker,o);W.extraLinks.push(l);return l};
const post=async(token,body)=>{const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token,device:"dev-"+token.slice(0,8)+"-0000000",...body})}));return {status:r.status,j:await r.json()}};
// OLD app: coordinates; NEW app (GPS-1, two-step): bare event, then its distance sample
const oldEv=(token,ev,site,at,m=20)=>post(token,{event:ev,eid:eid(),at:iso(at),id:site.sid,...near(site,m),acc:8,fixAt:at,live:true});
async function newEv(token,ev,site,at,dist,{fixDt=5000}={}){
  const e=eid();
  const a=await post(token,{event:ev,eid:e,at:iso(at),firedAt:at,id:site.sid,appVersion:"1.0.0-gps1",live:true});
  if(fixDt!=null)await post(token,{event:ev,eid:e,id:site.sid,supplement:true,dist,acc:8,fixAt:at+fixDt,appVersion:"1.0.0-gps1"});
  return {e,a};
}
const shiftsOf=t=>M.db.t.worker_shifts.filter(s=>s.token===t).map(s=>[s.sid,s.end_at?Math.round((Date.parse(s.end_at)-Date.parse(s.start_at))/MIN):null,s.hours??null]);
const ownerPushes=()=>P.pushes.filter(p=>p.to==="owner:"+OWNER&&!p.title.startsWith("📱")).map(p=>p.title+" | "+p.body);

// ================= 1. Andriy arrives at Sehar and leaves Sehar → correct hours and messages =================
for(const app of ["old","new"]){
  world();
  if(app==="old"){await oldEv(ANDRIY,"enter",SEHAR,T0);await oldEv(ANDRIY,"exit",SEHAR,T0+4*H,600)}
  else{await newEv(ANDRIY,"enter",SEHAR,T0,20);await newEv(ANDRIY,"exit",SEHAR,T0+4*H,600)}
  eq(shiftsOf(ANDRIY).map(([sid,,h])=>[sid,h]),[["sid-sehar",4]],`1 (${app} app): one shift at Sehar, 4 h`);
  eq(M.db.t.worker_inbox.map(x=>x.hours),[4],`1 (${app} app): 4 h to the owner's inbox`);
  const msgs=ownerPushes();
  ok(msgs.length===2&&/Sehar/.test(msgs[0])&&/▶ Прибув/.test(msgs[0])&&/Sehar/.test(msgs[1])&&/⏹ Пішов .*4 год/.test(msgs[1]),`1 (${app} app): "arrived" and "left · 4 h" about Sehar: ${msgs.join(" / ")}`);
}

// ================= 2. working at Sehar, a false exit from Uzma → no effect, no message =================
for(const app of ["old","new"]){
  world();
  if(app==="old")await oldEv(ANDRIY,"enter",SEHAR,T0);else await newEv(ANDRIY,"enter",SEHAR,T0,20);
  P.pushes.length=0;
  if(app==="old")await oldEv(ANDRIY,"exit",UZMA,T0+H,900);else await newEv(ANDRIY,"exit",UZMA,T0+H,900);
  eq(shiftsOf(ANDRIY),[["sid-sehar",null,null]],`2 (${app} app): Sehar shift still open, untouched`);
  eq([ownerPushes().length,M.db.t.worker_inbox.length],[0,0],`2 (${app} app): no message about Uzma, nothing in the inbox`);
}
{
  // no open shift at all (arrival missed) → an exit is diagnostics only: no "left" message
  world();
  const r=await oldEv(ANDRIY,"exit",UZMA,T0+H,900);
  eq([r.j.orphanExit,ownerPushes().length,shiftsOf(ANDRIY)],[true,0,[]],"2: exit without a matching arrival → no message, no shift");
  ok(M.db.t.worker_geo_events.some(e=>e.decision==="orphan_exit"),"2: kept as diagnostics (orphan_exit)");
  const r2=await newEv(ANDRIY,"exit",UZMA,T0+2*H,900);await new Promise(x=>setTimeout(x,50));
  eq([ownerPushes().length,shiftsOf(ANDRIY)],[0,[]],"2 (new app): the same — diagnostics only");
  ok(r2.a.status===200,"2 (new app): acknowledged");
}

// ================= 3. a false arrival elsewhere never closes the right shift without confirmation =================
for(const [name,go] of [
  ["new app, arrival at Uzma with no position",async()=>newEv(ANDRIY,"enter",UZMA,T0+H,null,{fixDt:null})],
  ["new app, arrival at Uzma but the phone is 600 m away",async()=>newEv(ANDRIY,"enter",UZMA,T0+H,600)],
  ["new app, arrival at Uzma with an inaccurate position (± 300 m)",async()=>{const e=eid();await post(ANDRIY,{event:"enter",eid:e,at:iso(T0+H),firedAt:T0+H,id:UZMA.sid,appVersion:"1.0.0-gps1",live:true});return post(ANDRIY,{event:"enter",eid:e,id:UZMA.sid,supplement:true,dist:40,acc:300,fixAt:T0+H+5000,appVersion:"1.0.0-gps1"})}],
  ["old app, arrival at Uzma with coordinates far away",async()=>oldEv(ANDRIY,"enter",UZMA,T0+H,800),"old"],
]){
  world();
  await (name.startsWith("old")?oldEv(ANDRIY,"enter",SEHAR,T0):newEv(ANDRIY,"enter",SEHAR,T0,20));
  await go();
  eq(shiftsOf(ANDRIY),[["sid-sehar",null,null]],`3: ${name} → Sehar stays open`);
}
for(const app of ["old","new"]){
  // a CONFIRMED arrival at Uzma does move him: Sehar closes at that moment, Uzma opens (unchanged rule)
  world();
  if(app==="old"){await oldEv(ANDRIY,"enter",SEHAR,T0);await oldEv(ANDRIY,"enter",UZMA,T0+2*H,20)}
  else{await newEv(ANDRIY,"enter",SEHAR,T0,20);await newEv(ANDRIY,"enter",UZMA,T0+2*H,20)}
  eq(shiftsOf(ANDRIY).map(([sid,m])=>[sid,m]),[["sid-sehar",120],["sid-uzma",null]],`3 (${app} app): confirmed arrival at Uzma → Sehar closed at that moment (2 h), Uzma open`);
}

// ================= 4. the owner and Andriy on one site — each his own time =================
{
  world();
  add(SELF,"Я",{self:true,since:iso(T0-H)});                      // the owner's real hours ON (separate permission) — test only here
  await newEv(ANDRIY,"enter",SEHAR,T0,20);
  await newEv(SELF,"enter",SEHAR,T0+30*MIN,25);
  await newEv(SELF,"exit",SEHAR,T0+3.5*H,600);
  await newEv(ANDRIY,"exit",SEHAR,T0+4*H,600);
  eq([shiftsOf(ANDRIY),shiftsOf(SELF)].map(x=>x.map(([sid,,h])=>[sid,h])),[[["sid-sehar",4]],[["sid-sehar",3]]],"4: Andriy 4 h, the owner 3 h — separately");
  const own=M.db.t.worker_inbox.find(x=>x.self===true),and=M.db.t.worker_inbox.find(x=>!x.self);
  eq([own?.hours,and?.hours],[3,4],"4: two inbox entries, the owner's marked self");
  const msgs=ownerPushes();
  ok(msgs.length===2&&msgs.every(m=>/Andriy/.test(m)),"4: messages only about Andriy (no 'arrived/left' to the owner about himself)");
  // the owner's site applies the inbox: the owner's hours go to "Me", Andriy's to Andriy
  const st={id:"sid-sehar",client:"Sehar",project:"Bath",labor:[],receipts:[],payments:[],crew:[{id:"me",name:"Я",rate:0,self:true}],workLog:[]};
  const rows=M.db.t.worker_inbox.map((x,i)=>({id:"in-"+i,token:x.self?SELF:ANDRIY,worker:x.self?"Я":"Andriy",sid:"sid-sehar",kind:"hours",payload:x,created_at:iso(T0)}));
  let nid=0;const h={newId:()=>"n"+(++nid),today:()=>"12/15/2026",payer:()=>undefined,rateOf:()=>35};
  const out=IA.applyRows([st],rows,h).next[0];
  const by=Object.fromEntries((out.crew||[]).map(c=>[c.id,c]));
  eq(out.workLog.map(w=>[by[w.workerId].name,!!by[w.workerId].self,w.hours]).sort(),[["Andriy",false,4],["Я",true,3]],"4: owner's 3 h in 'Me', Andriy's 4 h on Andriy");
  const again=IA.applyRows([out],rows,h).next[0];
  eq(again.workLog.length,2,"4: applying the same inbox again adds nothing");
  const cs=ST.crewSummary(out);
  eq([cs.cost,cs.rows.find(r=>r.self).hours],[140,3],"4: the owner's hours are not a helper cost (4 × $35 = $140 only)");
}
{
  // owner NOT switched on (default) → test data only; events from before the switch stay test data after it
  world();const me=add(SELF,"Я",{self:true,since:null});
  await newEv(SELF,"enter",SEHAR,T0,20);await newEv(SELF,"exit",SEHAR,T0+2*H,600);
  eq([shiftsOf(SELF),M.db.t.worker_inbox.length],[[],0],"4: owner switch off → no shift, no hours (test data only)");
  me.self_live_since=iso(T0+3*H);
  await newEv(SELF,"enter",SEHAR,T0+H,20);                         // an old event delivered late, before the switch time
  eq(shiftsOf(SELF),[],"4: an event older than the switch never writes hours");
  await newEv(SELF,"enter",SEHAR,T0+4*H,20);await newEv(SELF,"exit",SEHAR,T0+6*H,600);
  eq(shiftsOf(SELF).map(([sid,,h])=>[sid,h]),[["sid-sehar",2]],"4: after the switch → the owner's own shift, 2 h");
}

// ================= 5. three cleaners, one address, one hour → 1 h each, 3 person-hours =================
{
  world();
  const C=["c1c1c1c1-0000-4000-8000-000000000001","c2c2c2c2-0000-4000-8000-000000000002","c3c3c3c3-0000-4000-8000-000000000003"];
  W.world.link=null;C.forEach((t,i)=>add(t,"Cleaner "+(i+1)));
  for(const t of C)await newEv(t,"enter",SEHAR,T0+Math.random()*60e3,20);
  for(const t of C)await newEv(t,"exit",SEHAR,T0+H+2*MIN,600);
  eq(C.map(t=>shiftsOf(t).map(([,,h])=>h)),[[1],[1],[1]],"5: each cleaner 1 h");
  eq(M.db.t.worker_inbox.reduce((a,x)=>a+x.hours,0),3,"5: 3 person-hours in total");
}

// ================= 6. offline and redelivery without duplicates =================
{
  world();
  const a=await newEv(ANDRIY,"enter",SEHAR,T0,20);
  const x=await newEv(ANDRIY,"exit",SEHAR,T0+4*H,600);
  // the phone repeats everything (lost answers, offline replay), in a different order
  await post(ANDRIY,{event:"exit",eid:x.e,at:iso(T0+4*H),firedAt:T0+4*H,id:SEHAR.sid,appVersion:"1.0.0-gps1",live:true});
  await post(ANDRIY,{event:"enter",eid:a.e,at:iso(T0),firedAt:T0,id:SEHAR.sid,appVersion:"1.0.0-gps1",live:true});
  await post(ANDRIY,{event:"enter",eid:a.e,id:SEHAR.sid,supplement:true,dist:20,acc:8,fixAt:T0+5000,appVersion:"1.0.0-gps1"});
  eq([shiftsOf(ANDRIY).map(([,,h])=>h),M.db.t.worker_inbox.length,ownerPushes().length],[[4],1,2],"6: replayed events → one shift, one inbox entry, no repeated messages");
}

// ================= independent review (19.12.2026) =================
{
  // R-1: off mode — a doubtful exit from Uzma must not touch Andriy's Sehar hours
  world();process.env.GEO_V2_MODE="off";
  const full=(ev,site,at,dist,acc)=>post(ANDRIY,{event:ev,eid:eid(),at:iso(at),firedAt:at,id:site.sid,appVersion:"1.0.0-gps1",live:true,dist,acc,fixAt:at+3000});
  await full("enter",SEHAR,T0,20,8);
  await full("exit",UZMA,T0+H,900,400);                               // inaccurate exit from another site
  const ux=M.db.t.worker_geo_events.find(e=>e.event==="exit");
  eq([ux.decision,ux.assignment_ref],["exit_needs_review","sid-uzma"],"R-1: the doubtful Uzma exit records its own site even in off mode");
  P.pushes.length=0;
  await full("exit",SEHAR,T0+5*H,600,8);
  eq([shiftsOf(ANDRIY).map(([,,h])=>h),M.db.t.worker_inbox.map(x=>x.hours)],[[5],[5]],"R-1: Sehar credited 5 h as normal");
  ok(ownerPushes().length===1&&/⏹ Пішов .*5 год/.test(ownerPushes()[0])&&!/Uzma|перевір/.test(ownerPushes().join(" ")),"R-1: the normal 'left · 5 h' message, nothing about Uzma");
  delete process.env.GEO_V2_MODE;
}
{
  // R-2: the review cron never announces an exit from another site or an exit with no shift
  world();
  await newEv(ANDRIY,"enter",SEHAR,T0,20);
  await newEv(ANDRIY,"exit",UZMA,T0+H,null,{fixDt:null});            // bare Uzma exit, no position → held
  await newEv(ANDRIY,"exit",UZMA,T0-3*H,null,{fixDt:null});          // an exit before any shift (orphan)
  P.pushes.length=0;const age=()=>M.db.t.worker_geo_events.forEach(e=>{e.created_at=iso(NOW-2*H)});age();
  eq(await GR.remindUnresolved(),0,"R-2: no reminder for an exit from another site / without a shift");
  eq(ownerPushes(),[],"R-2: no message");
  ok(M.db.t.worker_geo_events.filter(e=>e.event==="exit").every(e=>/^\[review sent\] no matching shift/.test(e.reason||"")),"R-2: marked once (diagnostics), never announced later");
  eq(await GR.remindUnresolved(),0,"R-2: not repeated");
  // a doubtful exit of his OWN open shift is still announced (the owner must check those hours)
  await newEv(ANDRIY,"exit",SEHAR,T0+2*H,null,{fixDt:null});age();
  eq(await GR.remindUnresolved(),1,"R-2: own-site doubtful exit → reminded");
  // PR 2 (22.12.2026): the shift is still open → the reminder is the single "close the shift at that time?" proposal
  ok(/закрити зміну\?/.test(ownerPushes().join(" ")),"R-2: the reminder is the 'close the shift?' proposal");
}
for(const who of ["owner","helper"]){
  // R-3: the site leaves the list during the visit → the exit still closes the open shift (never a lost 400)
  world();
  let token=ANDRIY;
  if(who==="owner"){token=SELF;add(SELF,"Я",{self:true,since:iso(T0-H)});}
  await newEv(token,"enter",SEHAR,T0,20);
  if(who==="owner")W.world.ownerProjects=W.world.ownerProjects.filter(p=>p.sid!==SEHAR.sid);   // paid in full on site
  else W.world.link.projects=W.world.link.projects.filter(x=>x!==SEHAR.sid);                     // removed from the link
  const r=await newEv(token,"exit",SEHAR,T0+3*H,600);
  eq([r.a.status,shiftsOf(token).map(([sid,,h])=>[sid,h])],[200,[["sid-sehar",3]]],`R-3 (${who}): exit accepted, shift closed with 3 h`);
  const other=await post(token,{event:"exit",eid:eid(),at:iso(T0+4*H),firedAt:T0+4*H,id:SEHAR.sid,appVersion:"1.0.0-gps1",live:true});
  eq(other.status,400,`R-3 (${who}): with no open shift there, an exit for a site off the list is still refused`);
}
console.log(`Control scenarios: ${n} checks passed (Sehar hours + messages, false Uzma exit ignored silently, exit without arrival = diagnostics, false arrival elsewhere keeps the shift, owner + Andriy separately into "Me", owner switch + no retroactive hours, 3 cleaners = 3 person-hours, replay without duplicates)`);
