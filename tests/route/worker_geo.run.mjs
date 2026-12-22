// GPS-1s route tests: the real app/api/worker-geo/route.ts against in-memory doubles (tests/route/mocks).
// Run through tests/unit/gps1s_route.test.mjs (needs --tsconfig tests/route/tsconfig.json for the module doubles).
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");
const W=await import("./mocks/workerView.ts");
const P=await import("./mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");
const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const TOKEN="11111111-1111-4111-8111-111111111111",OWNER="owner-uid",DEV="device-aaaaaaaaaaaaaaaa",SID="sid-sehar";
const SITE={lat:41.8,lng:-87.9},ADDR="801 South Wilmette Avenue, Westmont";
const north=m=>({lat:SITE.lat+m/111195,lng:SITE.lng});   // ~m metres north of the site
let eidN=0;const eid=()=>`evt-${String(++eidN).padStart(6,"0")}`;

const coordLeaks=[];let rowsSeen=0;
function scanCoords(){for(const [t,rows] of Object.entries(M.db.t))if(t!=="geo_cache")for(const r of rows){rowsSeen++;for(const [k,v] of Object.entries(r))
  if(/(^|_)(lat|lng)$/.test(k)&&!/^site_/.test(k)&&v!=null)coordLeaks.push(`${t}.${k}`)}}
function world({migrated=true,settings=[],projects=1}={}){
  scanCoords();M.reset(migrated);P.pushes.length=0;delete process.env.GEO_V2_MODE;
  W.world.link={token:TOKEN,user_id:OWNER,worker:"Andriy",rate:30,projects:[],revoked:false,expo_token:"expo-1"};
  W.world.projects=[];W.world.today=[];
  for(let i=0;i<projects;i++){const sid=i?`sid-${i}`:SID,addr=i?`${100+i} Test Street, Westmont`:ADDR;
    W.world.link.projects.push(sid);W.world.projects.push({sid,client:i?`C${i}`:"Sehar & Asad",project:"Bath",address:addr,days:[]});
    M.db.t.geo_cache.push({address:addr.trim().toLowerCase(),lat:SITE.lat+i*0.01,lng:SITE.lng})}
  M.db.t.worker_links.push({token:TOKEN,user_id:OWNER,worker:"Test",geo_device:null,last_orphan_at:null});
  if(migrated)for(const s of settings)M.db.t.geo_settings.push({user_id:OWNER,person:null,shadow_outer:false,...s});
}
const post=async body=>{const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token:TOKEN,device:DEV,id:SID,...body})}));return {status:r.status,j:await r.json()}};
const get=async q=>{const r=await R.GET(new NextRequest(`http://x/api/worker-geo?token=${TOKEN}${q||""}`));return r.json()};
const shifts=()=>M.db.t.worker_shifts;
const evRow=e=>M.db.t.worker_geo_events.find(x=>x.eid===e);
const T0=Date.now()-6*3600e3;   // events 6 h ago (all later events stay in the past; not "too old")
const iso=t=>new Date(t).toISOString();
// payloads: OLD app sends coordinates; NEW app sends only distance/accuracy (+ appVersion)
const oldEnter=(m,acc,at,extra={})=>({event:"enter",eid:eid(),at:iso(at),...north(m),acc,fixAt:at,...extra});
const newEnter=(m,acc,at,extra={})=>({event:"enter",eid:eid(),at:iso(at),dist:m,acc,fixAt:at,firedAt:at,appVersion:"2.0.0",...extra});

// ---------- 1. OLD app: GET answer unchanged ----------
{
  world({projects:25});
  const g=await get("");
  eq(Object.keys(g),["regions"],"old app: same response shape (regions only)");
  eq(g.regions.length,20,"old app: still up to 20 zones");
  ok(g.regions.every(r=>r.radius===120),"old app: radius stays 120 m");
}
// ---------- 2. NEW app: GET with mode and parameters ----------
{
  world({projects:25});
  let g=await get("&appVersion=2.0.0");
  eq([g.mode,g.domain,g.legacyRadius],["shadow","renovation",120],"new app, no settings → test mode (shadow)");
  eq([g.params.radius,g.params.outer],[100,150],"R = 100, outer = R + 50 = 150");
  eq(g.regions.length,18,"≤ 18 zones (iOS 20 per app, room left)");eq(g.zonesDropped,7,"7 zones reported as dropped");
  ok(g.regions.every(r=>r.radius===120),"shadow by default: iOS region stays at the OLD 120 m → real hours cannot change");
  world({projects:3,settings:[{domain:"renovation",gps_mode:"shadow",shadow_outer:true}]});
  g=await get("&appVersion=2.0.0");
  ok(g.regions.every(r=>r.radius===150),"shadow + opt-in → iOS region R + 50 = 150 m");
  world({projects:3,settings:[{domain:"renovation",gps_mode:"off"}]});
  g=await get("&appVersion=2.0.0");
  eq([g.mode,g.regions[0].radius],["off",120],"mode off → old radius");
  world({projects:3,settings:[{domain:"renovation",gps_mode:"shadow"},{domain:"renovation",person:TOKEN,gps_mode:"off"}]});
  eq((await get("&appVersion=2.0.0")).mode,"off","a person's own row overrides the domain row");
  world({projects:3,settings:[{domain:"renovation",gps_mode:"shadow"}]});process.env.GEO_V2_MODE="off";
  eq((await get("&appVersion=2.0.0")).mode,"off","server kill switch (GEO_V2_MODE=off) without reinstalling the app");
  world({projects:3,migrated:false});
  g=await get("&appVersion=2.0.0");
  eq([g.mode,g.regions[0].radius],["off",120],"settings table missing (not migrated) → off, old radius");
  world({projects:2});W.world.today=[{sid:"sid-1"}];
  g=await get("&appVersion=2.0.0");
  eq(g.regions[0].id,"sid-1","today's job first in the zone list");
}

// ---------- 3. OLD and NEW payloads → identical real decision ----------
for(const [m,acc] of [[40,10],[118,10],[140,30],[400,60]]){
  world();
  const at=T0;
  const a=await post(oldEnter(m,acc,at));
  const sa=shifts()[0]&&{start:shifts()[0].start_at,verified:shifts()[0].start_verified,dist:shifts()[0].start_dist_m};
  world();
  const b=await post(newEnter(m,acc,at));
  const sb=shifts()[0]&&{start:shifts()[0].start_at,verified:shifts()[0].start_verified,dist:shifts()[0].start_dist_m};
  eq([b.status,b.j.started],[a.status,a.j.started],`${m} m ± ${acc}: same answer for old and new app`);
  eq(sb,sa,`${m} m ± ${acc}: same real shift (start, verified, distance)`);
}

// ---------- 4. OLD app: shift + coordinates never stored ----------
{
  world();
  const e=oldEnter(60,10,T0);const r=await post(e);
  eq(r.j.started,true,"old app arrival opens the real shift as before");
  const s=shifts()[0];
  eq([s.start_lat,s.start_lng],[null,null],"phone coordinates are no longer stored on the shift");
  eq(s.start_dist_m,60,"distance kept");
  const row=evRow(e.eid);
  eq([row.decision,row.dist_m,row.acc_m],["started",60,10],"GPS-0 diagnostics incl. distance for an arrival");
  eq([row.zone,row.decision_v2],["in","arrival_candidate"],"new logic result stored separately (60+10 ≤ 100)");
  ok(!("lat" in row)&&!("lng" in row),"no coordinates on the event row");
  eq(P.pushes.filter(p=>p.to.startsWith("owner")&&/Прибув/.test(p.body)).length,1,"one arrival notification to the owner (no duplicate from the new logic)");
}

// ---------- 5. Duplicate event (same eid) ----------
{
  world();
  const e=oldEnter(50,10,T0);await post(e);const r=await post(e);
  eq(r.j.ignored,"duplicate event","same event twice → ignored");
  eq(shifts().length,1,"still one shift");
}

// ---------- 6. Larger iOS region in test mode never opens a real shift outside the old zone ----------
{
  world({settings:[{domain:"renovation",gps_mode:"shadow",shadow_outer:true}]});
  const e=newEnter(140,10,T0);
  const r=await post(e);
  eq([r.status,r.j.deferred],[200,true],"new app, 140 ± 10 m (outside old 120 m) → held back");
  eq(shifts().length,0,"no real shift");
  eq(evRow(e.eid).decision,"deferred_outside_legacy","reason recorded");
  eq(evRow(e.eid).decision_v2,"possible_arrival","new logic: possible arrival (uncertain zone)");
  // a supplement with a position that is NOT newer does nothing
  let s=await post({event:"enter",eid:e.eid,supplement:true,dist:50,acc:10,fixAt:T0,appVersion:"2.0.0"});
  eq([s.j.supplemented,shifts().length],[true,0],"same timestamp → not a new measurement, no shift");
  eq(evRow(e.eid).confirm_v2,"stale_second_fix","stale second fix recorded (diagnostics)");
  // a newer position inside the old zone → the held arrival goes through once, at the first proven inside measurement
  s=await post({event:"enter",eid:e.eid,supplement:true,dist:50,acc:10,fixAt:T0+4*60e3,appVersion:"2.0.0"});
  eq(s.j.started,true,"newer position inside the old zone → real shift");
  eq(shifts()[0].start_at,iso(T0+4*60e3),"…no credit before the in-zone measurement");
  eq(evRow(e.eid).decision,"deferred_outside_legacy_resolved_started","outcome recorded on the event");
  s=await post({event:"enter",eid:e.eid,supplement:true,dist:40,acc:10,fixAt:T0+6*60e3,appVersion:"2.0.0"});
  eq([s.j.supplemented,shifts().length],[true,1],"a repeated supplement never makes a second shift");
  // supplement for an event not received yet → the phone keeps it
  s=await post({event:"enter",eid:eid(),supplement:true,dist:40,acc:10,fixAt:T0,appVersion:"2.0.0"});
  eq(s.status,409,"supplement before its event → 409, retried later");
}
{
  // without the opt-in the new app uses the old 120 m region → exactly the old behaviour (no hold-back)
  world();
  const r=await post(newEnter(140,10,T0));
  eq(r.j.started,true,"shadow default: same as the old app (140 m is within the old verify margin)");
}
{
  // held arrival, newer position still outside → no shift
  world({settings:[{domain:"renovation",gps_mode:"shadow",shadow_outer:true}]});
  const e=newEnter(145,5,T0);await post(e);
  await post({event:"enter",eid:e.eid,supplement:true,dist:135,acc:5,fixAt:T0+4*60e3,appVersion:"2.0.0"});
  eq(shifts().length,0,"newer position still outside the old zone → no shift");
}

// ---------- 7. Exits ----------
{
  world();await post(oldEnter(30,10,T0));
  const x=await post({event:"exit",eid:eid(),at:iso(T0+3*3600e3),...north(40),acc:10,fixAt:T0+3*3600e3+2000});
  eq(x.j.ignored,"exit while the phone is inside the site zone","old app: exit at 40 m → drift, shift stays open");
  const y=await post({event:"exit",eid:eid(),at:iso(T0+3*3600e3+60e3),dist:40,acc:10,fixAt:T0+3*3600e3+62000,appVersion:"2.0.0"});
  eq(y.j.ignored,"exit while the phone is inside the site zone","new app: same with a distance only");
  const ex={event:"exit",eid:eid(),at:iso(T0+4*3600e3),dist:900,acc:20,fixAt:T0+4*3600e3+3000,appVersion:"2.0.0"};
  const z=await post(ex);
  eq(z.j.hours,4,"real departure closes the shift with the same hours as before (4 h)");
  eq(evRow(ex.eid).decision_v2,"departure_candidate","new logic: departure candidate");
  eq(M.db.t.worker_inbox.length,1,"one hours record");
}
{
  // exit with no position: real shift stays open; new logic marks it unverified (silence never confirms a departure)
  world();await post(oldEnter(30,10,T0));
  const ex={event:"exit",eid:eid(),at:iso(T0+2*3600e3),appVersion:"2.0.0"};
  await post(ex);
  eq(evRow(ex.eid).decision_v2,"exit_unverified","no position → exit unverified in the new logic");
}

// ---------- 8. Not migrated yet: real handling and GPS-0 diagnostics unaffected ----------
{
  world({migrated:false});
  const e=oldEnter(60,10,T0);const r=await post(e);
  eq(r.j.started,true,"no new columns → shift still opens");
  eq(evRow(e.eid).decision,"started","GPS-0 diagnostics still written");
  ok(evRow(e.eid).decision_v2===undefined,"no new-logic data (mode off)");
  eq(evRow(e.eid).status,"processed","event confirmed to the phone");
}

{
  // forced test mode while the new columns are missing: the failed new-logic write must not lose GPS-0 data
  world({migrated:false});process.env.GEO_V2_MODE="shadow";
  const e=oldEnter(60,10,T0);const r=await post(e);
  eq([r.j.started,evRow(e.eid).decision,evRow(e.eid).dist_m],[true,"started",60],"new-logic write failing → GPS-0 diagnostics and the shift unaffected");
  delete process.env.GEO_V2_MODE;
}
{
  // two supplements for one held arrival at the same moment → exactly one real shift
  world({settings:[{domain:"renovation",gps_mode:"shadow",shadow_outer:true}]});
  const e=newEnter(140,10,T0);await post(e);
  const sup=dt=>post({event:"enter",eid:e.eid,supplement:true,dist:50,acc:10,fixAt:T0+dt,appVersion:"2.0.0"});
  const rs=await Promise.all([sup(4*60e3),sup(5*60e3)]);
  eq([shifts().length,rs.filter(r=>r.j.started).length],[1,1],"concurrent supplements → one shift");
}

// ---------- GPT review of 793385065c: regressions ----------
const sup=(e,extra)=>post({event:e.event,id:e.id??SID,eid:e.eid,supplement:true,appVersion:"2.0.0",...extra});
const OUTER=[{domain:"renovation",gps_mode:"shadow",shadow_outer:true}];
{
  // #1 premature close: new app exit WITHOUT a position, then its position 20 m from the house → the shift must stay open
  world();await post(oldEnter(30,10,T0));
  const xAt=T0+3600e3;const ex={event:"exit",eid:eid(),at:iso(xAt),live:true,appVersion:"2.0.0"};
  const r=await post(ex);
  eq([r.j.awaiting,shifts()[0].end_at??null],[true,null],"#1 exit without a position → held, shift still open");
  eq(evRow(ex.eid).decision,"exit_awaiting_fix","#1 held state recorded");
  const s1=await sup(ex,{dist:20,acc:5,fixAt:xAt+1000});
  eq([s1.j.ignored,shifts()[0].end_at??null,M.db.t.worker_inbox.length],["exit while the phone is inside the site zone",null,0],"#1 position 20 ± 5 m → no close, no hours");
  eq(evRow(ex.eid).decision_v2,"stay_inside","#1 new logic: the position became the event's first signal (inside)");
  await sup(ex,{dist:900,acc:10,fixAt:xAt+5000});
  eq([shifts()[0].end_at??null],[null],"#1 a later outside position does not re-open the resolved exit");
}
{
  // #1b held exit resolved by an outside position → closes at the ORIGINAL exit time, once
  world();await post(oldEnter(30,10,T0));
  const xAt=T0+3*3600e3;const ex={event:"exit",eid:eid(),at:iso(xAt),appVersion:"2.0.0"};
  await post(ex);
  const a=await sup(ex,{dist:600,acc:10,fixAt:xAt+4000});
  eq([a.j.hours,shifts()[0].end_at],[3,iso(xAt)],"#1b outside position → closed at the exit time (3 h)");
  const b=await sup(ex,{dist:700,acc:10,fixAt:xAt+9000});
  eq([b.j.supplemented,M.db.t.worker_inbox.length],[true,1],"#1b repeated supplement (lost reply / re-delivery) → no second hours record");
  eq(evRow(ex.eid).decision,"exit_awaiting_fix_resolved_closed","#1b outcome recorded");
}
{
  // #1c held exit, unclear position, then nothing within 10 min → owner check, shift open
  world();await post(oldEnter(30,10,T0));
  const xAt=T0+2*3600e3;const ex={event:"exit",eid:eid(),at:iso(xAt),appVersion:"2.0.0"};
  await post(ex);
  await sup(ex,{dist:130,acc:20,fixAt:xAt+3000});
  eq([shifts()[0].end_at??null,evRow(ex.eid).decision],[null,"exit_awaiting_fix"],"#1c unclear position → still held");
  const late=await sup(ex,{dist:900,acc:10,fixAt:xAt+20*60e3});
  eq([late.j.review,shifts()[0].end_at??null,evRow(ex.eid).decision],[true,null,"exit_needs_review"],"#1c position after the 10-min window → owner check, not a close");
}
{
  // #1d returned before the exit position arrived → shift stays open
  world();await post(oldEnter(30,10,T0));
  const xAt=T0+2*3600e3;const ex={event:"exit",eid:eid(),at:iso(xAt),appVersion:"2.0.0"};
  await post(ex);
  await post(newEnter(40,10,xAt+3*60e3));
  const r=await sup(ex,{dist:500,acc:10,fixAt:xAt+2000});
  eq([r.j.ignored,shifts()[0].end_at??null],["returned before the exit was confirmed",null],"#1d came back → exit not applied");
}
{
  // #1e old app: exit with no position still closes as before (compatibility)
  world();await post(oldEnter(30,10,T0));
  const r=await post({event:"exit",eid:eid(),at:iso(T0+3600e3)});
  eq(r.j.hours,1,"#1e old app exit without a position → unchanged old behaviour");
}
{
  // #1f enter without a position with the larger region → held, not opened
  world({settings:OUTER});
  const e={event:"enter",eid:eid(),at:iso(T0),appVersion:"2.0.0"};
  const r=await post(e);
  eq([r.j.awaiting,shifts().length],[true,0],"#1f enter without a position, larger region → held");
  const s1=await sup(e,{dist:30,acc:5,fixAt:T0+60e3});
  eq([s1.j.started,shifts()[0].start_at],[true,iso(T0+60e3)],"#1f starts at the first inside fix");
}
{
  // #2 supplement claiming another project → refused, nothing opened
  world({settings:OUTER,projects:2});
  const e=newEnter(145,5,T0);await post(e);
  const r=await post({event:"enter",id:"sid-1",eid:e.eid,supplement:true,dist:35,acc:5,fixAt:T0+220e3,appVersion:"2.0.0"});
  eq([r.status,r.j.error,shifts().length],[409,"event identity mismatch",0],"#2 different project on the same eid → refused");
  const r2=await post({event:"exit",eid:e.eid,supplement:true,dist:35,acc:5,fixAt:T0+220e3,appVersion:"2.0.0"});
  eq([r2.status,shifts().length],[409,0],"#2 different event type on the same eid → refused");
  const r3=await sup(e,{dist:35,acc:5,fixAt:T0+220e3});
  eq([r3.j.started,shifts()[0].sid],[true,SID],"#2 correct supplement → shift on the ORIGINAL project");
}
{
  // #3 interim results do not block the next good measurement
  world();
  const e=newEnter(40,10,T0);await post(e);
  await sup(e,{dist:35,acc:10,fixAt:T0+10e3});
  eq(evRow(e.eid).confirm_v2,"wait_dwell","#3 10 s later → wait_dwell");
  await sup(e,{dist:35,acc:10,fixAt:T0+240e3});
  eq(evRow(e.eid).confirm_v2,"arrival_confirmed","#3 240 s later → arrival_confirmed (no longer stuck)");
  await sup(e,{dist:500,acc:10,fixAt:T0+400e3});
  eq(evRow(e.eid).confirm_v2,"arrival_confirmed","#3 final result is not overwritten");
}
{
  // #4 a rejected first signal is never "confirmed"
  world();
  const e=newEnter(500,5,T0);await post(e);
  eq(evRow(e.eid).decision_v2,"ignore_outside","#4 first 500 m → ignore_outside");
  await sup(e,{dist:20,acc:5,fixAt:T0+230e3});
  eq(evRow(e.eid).confirm_v2,"new_candidate","#4 later 20 m → new candidate, not arrival_confirmed");
}
{
  // #5 kill switch between the event and its position → no automatic opening, left for a check
  world({settings:OUTER});
  const e=newEnter(145,5,T0);await post(e);
  process.env.GEO_V2_MODE="off";
  const r=await sup(e,{dist:35,acc:5,fixAt:T0+220e3});
  delete process.env.GEO_V2_MODE;
  eq([r.j.review,shifts().length,evRow(e.eid).decision],[true,0,"enter_needs_review"],"#5 new logic switched off → no shift, owner check");
  const again=await sup(e,{dist:30,acc:5,fixAt:T0+300e3});
  eq([again.j.supplemented,shifts().length],[true,0],"#5 switching back on later does not resurrect it");
}
{
  // #6 an only-possibly-inside position never resolves a held arrival
  world({settings:OUTER});
  const e=newEnter(145,5,T0);await post(e);
  const r=await sup(e,{dist:145,acc:30,fixAt:T0+220e3});
  eq([r.j.supplemented,shifts().length],[true,0],"#6 145 ± 30 → not proof, still held");
  const r2=await sup(e,{dist:118,acc:10,fixAt:T0+300e3});
  eq([r2.j.supplemented,shifts().length],[true,0],"#6 118 ± 10 = 128 > 120 → still held");
  const r3=await sup(e,{dist:100,acc:10,fixAt:T0+360e3});
  eq([r3.j.started,shifts().length],[true,1],"#6 100 ± 10 → proof → opened");
}
{
  // pending primary event → supplement waits
  world({settings:OUTER});
  const e=newEnter(145,5,T0);await post(e);
  evRow(e.eid).status="pending";
  const r=await sup(e,{dist:35,acc:5,fixAt:T0+220e3});
  eq([r.status,shifts().length],[409,0],"supplement while the event is still pending → 409, retried");
}
{
  // late supplement after another shift opened elsewhere → no second shift, no closing of the newer one
  world({settings:OUTER,projects:2});
  const e=newEnter(145,5,T0);await post(e);
  await post({...newEnter(30,5,T0+30*60e3),id:"sid-1"});
  const r=await sup(e,{dist:35,acc:5,fixAt:T0+40*60e3});
  eq([shifts().length,shifts().filter(x=>x.end_at==null).length,shifts().find(x=>x.end_at==null).sid],[1,1,"sid-1"],"late supplement → the newer shift elsewhere is untouched");
  ok(/ignored|ok/.test(JSON.stringify(r.j)),"late supplement answered");
}
{
  // The default 120 m region also uses two-step delivery.
  world();
  const e={event:"enter",eid:eid(),at:iso(T0),appVersion:"2.0.0"};
  const r=await post(e);
  eq([r.j.awaiting,shifts().length],[true,0],"default radius: no fix, no shift");
  await sup(e,{dist:500,acc:5,fixAt:T0+2000});
  eq(shifts().length,0,"default radius: outside supplement does not open a shift");
}
for(const migrated of [false,true]){
  world({migrated});
  process.env.GEO_V2_MODE=migrated?"off":"shadow";
  const enter={event:"enter",eid:eid(),at:iso(T0),appVersion:"2.0.0"};
  const r=await post(enter);
  eq([r.j.review,shifts().length],[true,0],"off: no unverified arrival");
  await post(oldEnter(30,10,T0));
  const x=await post({event:"exit",eid:eid(),at:iso(T0+3600e3),appVersion:"2.0.0"});
  eq([x.j.review,shifts()[0].end_at??null,M.db.t.worker_inbox.length],[true,null,0],"off: no unverified departure");
}
{
  world({settings:OUTER});
  const e=newEnter(500,5,T0);await post(e);
  const r=await sup(e,{dist:20,acc:5,fixAt:T0+40*60e3});
  eq([r.j.review,shifts().length],[true,0],"a position 40 minutes later cannot backdate an arrival");
}
{
  world({settings:OUTER,projects:2});
  const e=newEnter(145,5,T0);await post(e);
  await post({...newEnter(30,5,T0+60e3),id:"sid-1"});
  const r=await sup(e,{dist:20,acc:5,fixAt:T0+3*60e3});
  eq([r.j.review,shifts().length,shifts()[0].end_at??null],[true,1,null],"an intervening visit cannot be closed by a delayed arrival");
}
for(const fix of [{acc:120,fixAt:T0},{acc:5,fixAt:T0-121000}]){
  world();
  const r=await post(newEnter(20,5,T0,fix));
  eq([r.j.awaiting,shifts().length],[true,0],"poor or stale primary fix is held");
}
{
  // concurrent supplements on a held exit → closed once
  world();await post(oldEnter(30,10,T0));
  const xAt=T0+3*3600e3;const ex={event:"exit",eid:eid(),at:iso(xAt),appVersion:"2.0.0"};await post(ex);
  await Promise.all([sup(ex,{dist:600,acc:10,fixAt:xAt+3000}),sup(ex,{dist:650,acc:10,fixAt:xAt+4000})]);
  eq(M.db.t.worker_inbox.length,1,"concurrent supplements on a held exit → one hours record");
}

// ---------- 9. live row → real decisions still by the old rules in this version ----------
{
  world({settings:[{domain:"renovation",gps_mode:"live"}]});
  const e=newEnter(118,30,T0);const r=await post(e);
  eq([r.j.deferred,shifts().length,evRow(e.eid).decision],[true,0,"deferred_outside_legacy"],"live requested: uncertain 118 ± 30 m is held, no real shift");
  ok(/live not enabled/.test(evRow(e.eid).reason_v2),"…and that is recorded");
}

// ---------- 10. kill switch: nothing from the new logic ----------
{
  world();process.env.GEO_V2_MODE="off";
  const e=newEnter(60,10,T0);await post(e);
  ok(evRow(e.eid).decision_v2===undefined&&evRow(e.eid).zone===undefined,"GEO_V2_MODE=off → no new-logic writes");
  delete process.env.GEO_V2_MODE;
}

// Evening reconciliation is independent of the presence of an open shift.
const cron=await import("../../app/api/cron/shifts/route.ts");
const morning=await import("../../app/api/cron/geo-review/route.ts");
const runCron=async(route=cron)=>{
  const prev=process.env.CRON_SECRET;
  try{
    process.env.CRON_SECRET="test-only-secret-for-cron";
    const r=await route.GET(new NextRequest("http://x/api/cron/shifts",{headers:{authorization:"Bearer "+process.env.CRON_SECRET}}));
    return r.json();
  }finally{if(prev==null)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=prev}
};
const bare=()=>({event:"enter",eid:eid(),at:iso(T0),appVersion:"2.0.0"});
for(const scenario of ["missing","poor","late","removed","interrupted","off","no migration","outer"]){
  world({migrated:scenario!=="no migration",settings:scenario==="outer"?OUTER:[]});
  if(scenario==="off")process.env.GEO_V2_MODE="off";
  const e=scenario==="poor"?newEnter(40,80,T0):scenario==="outer"?newEnter(145,5,T0):bare();
  await post(e);
  const row=evRow(e.eid);
  if(scenario==="late")await sup(e,{dist:20,acc:5,fixAt:T0+11*60e3});
  if(scenario==="removed"){
    W.world.link.projects=[];
    const r=await sup(e,{dist:25,acc:5,fixAt:T0+60e3});
    eq([r.status,r.j.review,row.decision],[200,true,"enter_needs_review"],"removed assignment requires review");
  }
  if(scenario==="interrupted"){
    row.decision="enter_awaiting_fix_resolving";
    await sup(e,{dist:20,acc:5,fixAt:T0+60000});
  }
  eq((await runCron()).reviews,0,"do not race an in-flight event: "+scenario);
  row.created_at=iso(T0);
  P.pushes.length=0;
  eq((await runCron()).reviews,1,"evening reminder: "+scenario);
  eq([P.pushes.length,P.pushes[0]?.to,shifts().length,M.db.t.worker_inbox.length],[1,"owner:"+OWNER,0,0],"one owner alert, no hours: "+scenario);
  eq((await runCron()).reviews,0,"no duplicate after successful reminder: "+scenario);
}
{
  world();const e=bare();await post(e);evRow(e.eid).created_at=iso(T0);
  const visit=newEnter(20,5,T0+3*3600e3);await post(visit);
  await post({...visit,eid:eid(),event:"exit",dist:500,at:iso(T0+4*3600e3),fixAt:T0+4*3600e3});
  eq([shifts().length,shifts()[0].hours,(await runCron()).reviews],[1,1,1],"short closed visit cannot hide missing morning arrival");
}
{
  world();const e=bare();await post(e);
  await sup(e,{dist:30,acc:5,fixAt:T0+8*60e3});
  evRow(e.eid).created_at=iso(T0);
  eq([shifts()[0].start_at,(await runCron()).reviews],[iso(T0+8*60e3),0],"use measurement time, never network arrival or a bare trigger");
}
{
  world({projects:22});process.env.GEO_V2_MODE="off";
  const g=await get("&appVersion=2.0.0");
  eq([g.delivery,g.regions.length,g.regions[0].radius],["with_fix",20,120],"off requests one complete payload with legacy regions");
  const r=await post(newEnter(40,80,T0));
  eq(r.j.started,true,"off still accepts a complete arrival at legacy accuracy");
  const x=await post({...newEnter(500,5,T0+3600e3),event:"exit"});
  eq(x.j.hours,1,"off still handles confirmed departures");
}

{
  world();const e=bare();await post(e);
  const row=evRow(e.eid);row.created_at=iso(T0);
  row.reason="[review "+(Date.now()-180000)+"] retry after a stopped cron";
  const prev=process.env.CRON_SECRET;
  const results=await Promise.all([runCron(),runCron()]);
  if(prev==null)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=prev;
  eq(results.reduce((n,r)=>n+r.reviews,0),1,"overlapping cron runs retry a stale claim once");
  await sup(e,{dist:30,acc:5,fixAt:T0+60000});
  eq(shifts().length,1,"review reminder does not consume a valid offline measurement");
}
// N1: an unresolved evening exit is visible in the morning, even with the phone offline.
{
  world();
  const start=Date.now()-23*3600e3;
  await post(oldEnter(30,5,start));
  const e={...bare(),event:"exit",at:iso(start+11*3600e3)};
  await post(e);
  evRow(e.eid).created_at=e.at;
  P.pushes.length=0;
  const denied=await morning.GET(new NextRequest("http://x/api/cron/geo-review"));
  eq([denied.status,P.pushes.length],[401,0],"no public review trigger");
  eq((await runCron(morning)).reviews,1,"morning sends an outstanding review without a phone request");
  eq([shifts()[0].end_at??null,M.db.t.worker_inbox.length,P.pushes.length],[null,0,1],"morning cannot close a shift older than 14 hours");
  // PR 2 (22.12.2026): an exit without a position while its shift is open → ONE proposal to close it at that time
  eq([P.pushes[0].url.startsWith("/?screen=pay&sid="+SID+"&tab=crew&gpsclose="),P.pushes[0].title.includes("Test site"),/закрити зміну\?/.test(P.pushes[0].title)],[true,true,true],"single assignment links to its project (close proposal)");
  eq((await runCron(morning)).reviews,0,"no duplicate morning alert");
}
{
  world({projects:2});
  for(const id of [SID,"sid-1"]){
    const e={...bare(),id};await post(e);evRow(e.eid).created_at=iso(T0);
  }
  P.pushes.length=0;
  eq((await runCron(morning)).reviews,1,"multiple projects share one summary");
  eq(P.pushes[0].url,"/?screen=pay","do not guess the project");
  eq((await runCron()).reviews,0,"evening skips events already sent in the morning");
}
// N2: compare actual legacy and with_fix transport through the same route.
for(const [age,accuracy] of [[180000,80],[300000,200]]){
  const results=[];
  for(const modern of [false,true]){
    world();process.env.GEO_V2_MODE="off";
    const enter=modern?newEnter:oldEnter;
    const r=await post(enter(40,10,T0,{fixAt:T0-age}));
    const x=await post(enter(900,accuracy,T0+3600e3,{event:"exit",fixAt:T0+3600e3-age}));
    results.push([r.j.started,x.j.hours,M.db.t.worker_inbox.length]);
  }
  eq(results,[[true,1,1],[true,1,1]],"off parity for both directions, age="+age+" accuracy="+accuracy);
}
{
  world();process.env.GEO_V2_MODE="off";
  const g=await get("&appVersion=2.0.0");
  eq([g.params.freshSec,g.params.maxAccM],[300,200],"with_fix advertises legacy sample limits");
  for(const [age,acc] of [[300001,10],[0,201]]){
    const r=await post(newEnter(20,acc,T0,{fixAt:T0-age}));
    eq([r.j.review,shifts().length],[true,0],"out-of-contract sample goes to review");
  }
  world();
  const s=await get("&appVersion=2.0.0");
  eq([s.params.freshSec,s.params.maxAccM],[120,65],"shadow keeps stricter limits");
}

// ---------- 11. no coordinates anywhere (every scenario above) ----------
scanCoords();
eq(coordLeaks,[],"no phone coordinates stored in any table, in any scenario");
ok(rowsSeen>40,"scan covered the rows of all scenarios");

console.log(`GPS-1s route: ${n} checks passed (old/new app compatibility, no coordinates stored, no duplicates, real hours protected, kill switch, not-migrated fail-safe)`);
