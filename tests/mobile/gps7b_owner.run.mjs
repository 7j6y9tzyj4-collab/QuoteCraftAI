// GPS-7b: the owner's phone on the REAL GPS-1 code (geo.ts + SQLite) and the REAL owner reminders (ownerGeo.ts), against the REAL
// server route (worker-geo with the owner's self link). Run through tests/unit/gps7b.test.mjs (TSX_TSCONFIG_PATH=tests/mobile/tsconfig.json).
import assert from "node:assert/strict";
const RealDate=Date;const clock={t:RealDate.parse("2026-12-15T13:00:00Z")};
globalThis.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[clock.t]))}static now(){return clock.t}};

const M=await import("../route/mocks/supabaseAdmin.ts");
const W=await import("../route/mocks/workerView.ts");
const PU=await import("../route/mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");
const {NextRequest}=await import("next/server");
const SS=await import("./mocks/expo-secure-store.ts");
const LOC=await import("./mocks/expo-location.ts");
const TM=await import("./mocks/expo-task-manager.ts");
const NOTE=await import("./mocks/expo-notifications.ts");
const SQ=await import("./mocks/expo-sqlite.ts");
const G=await import("../../mobile/geo.ts");
const OG=await import("../../mobile/ownerGeo.ts");
const S=await import("../../mobile/geoStore.ts");
const P=await import("../../mobile/geoProtocol.ts");
const GC=await import("../../lib/geo-core/index.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const SELF="5e1f5e1f-0000-4000-8000-00000000000a",HELPER="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",OWNER="owner-uid";
const SITES={A:{sid:"sid-A",lat:41.80,lng:-87.90},B:{sid:"sid-B",lat:41.81,lng:-87.90}};
const H=3600e3,MIN=60e3;
const net={online:true,posts:[]};
globalThis.fetch=async(url,init={})=>{
  if(!net.online)throw new TypeError("Network request failed");
  const u=String(url);
  if(u.includes("/api/worker-geo")){
    if((init.method||"GET")==="GET")return R.GET(new NextRequest(u));
    net.posts.push(JSON.parse(init.body));
    return R.POST(new NextRequest(u,{method:"POST",body:init.body}));
  }
  return new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}});
};
function server(link="self"){
  M.reset(true);PU.pushes.length=0;delete process.env.GEO_V2_MODE;
  W.world.ownerProjects=Object.values(SITES).map(s=>({sid:s.sid,client:"Client "+s.sid,project:"",address:`${s.sid} street, Westmont`,days:[]}));W.world.ownerToday=[];
  W.world.projects=W.world.ownerProjects;W.world.today=[];
  for(const s of Object.values(SITES))M.db.t.geo_cache.push({address:`${s.sid} street, westmont`.toLowerCase(),lat:s.lat,lng:s.lng});
  if(link==="self"){W.world.link={token:SELF,user_id:OWNER,worker:"Я",rate:0,projects:[],revoked:false,self:true};M.db.t.worker_links.push({token:SELF,user_id:OWNER,worker:"Я",self:true,geo_device:null,revoked:false})}
  else{W.world.link={token:HELPER,user_id:OWNER,worker:"W",rate:30,projects:Object.values(SITES).map(s=>s.sid),revoked:false};M.db.t.worker_links.push({token:HELPER,user_id:OWNER,worker:"W",geo_device:null,revoked:false})}
}
async function phone({owner=SELF,helper=null}={}){
  SS.store.clear();const d=await SQ.openDatabaseAsync("qc_geo_v1.db");try{await d.execAsync("DELETE FROM outbox; DELETE FROM kv; DELETE FROM dwell;")}catch{}
  if(owner)SS.store.set("qc_owner_gps_token",owner);if(helper)SS.store.set("qc_worker_token",helper);
  net.online=true;net.posts.length=0;LOC.loc.started=false;LOC.loc.byTask.clear();NOTE.sent.length=0;LOC.updates.running.clear();LOC.updates.starts=0;LOC.updates.refuse=false;
}
const posAt=(site,m,acc,t)=>({coords:{latitude:site.lat+m/111195,longitude:site.lng,accuracy:acc},timestamp:t});
async function wake(t,ev,site,m=20){clock.t=t;LOC.loc.next=async()=>posAt(site,m,5,t+5000);await TM.tasks.get("qc-geofence")({data:{eventType:ev==="enter"?1:2,region:{identifier:site.sid}}})}
const T0=RealDate.parse("2026-12-15T13:50:00Z");
const none=()=>({shifts:M.db.t.worker_shifts.length,inbox:M.db.t.worker_inbox.length,gaps:M.db.t.worker_gaps.length});
const ownerSites=Object.values(SITES).map(s=>({id:s.sid,lat:s.lat,lng:s.lng,radius:120,title:"Client "+s.sid}));

// ================= one set of zones for the whole app =================
{
  server();await phone();
  await OG.syncOwnerGeofences(ownerSites);                       // the site's names list arrives (old message)
  eq([...LOC.loc.byTask.keys()],[],"owner GPS token present → the old owner zones are NOT started");
  clock.t=T0-H;LOC.loc.next=async()=>posAt(SITES.A,50000,10,T0-H);
  const st=await G.syncGeofences();
  eq([st,[...LOC.loc.byTask.keys()]],["on",["qc-geofence"]],"owner zones run on the shared GPS task only");
  eq(LOC.loc.byTask.get("qc-geofence").map(r=>r.identifier),["sid-A","sid-B"],"the owner's own sites, from the server");
  ok([...LOC.loc.byTask.values()].reduce((a,r)=>a+r.length,0)<=20,"whole app ≤ 20 regions (iOS limit)");
  // the old task already running (app updated mid-day) → stopped when the token arrives
  LOC.loc.byTask.set("qc-owner-geofence",[{identifier:"sid-A"}]);
  await OG.syncOwnerGeofences(ownerSites);
  eq([...LOC.loc.byTask.keys()],["qc-geofence"],"the old owner zones are stopped — never two sets");
}
{
  // no owner GPS token (server before the GPS-7a migration / revoked) → the old reminders exactly as before
  server();await phone({owner:null});
  await OG.syncOwnerGeofences(ownerSites);
  eq([...LOC.loc.byTask.keys()],["qc-owner-geofence"],"no token → old owner zones as before");
  clock.t=T0;await TM.tasks.get("qc-owner-geofence")({data:{eventType:1,region:{identifier:"sid-A"}}});
  eq(NOTE.sent.map(x=>x.title),["📍 Ви на об'єкті: Client sid-A"],"old reminder still works");
  eq(net.posts.length,0,"no GPS events without a token");
}

// ================= a day on the owner's phone: test data on the server, reminders on the phone =================
{
  server();await phone();await OG.syncOwnerGeofences(ownerSites);
  clock.t=T0-H;LOC.loc.next=async()=>posAt(SITES.A,50000,10,T0-H);await G.syncGeofences();
  await wake(T0,"enter",SITES.A);
  await wake(T0+4*MIN,"enter",SITES.A);                          // nothing new: second wake while there
  await wake(T0+4*H,"exit",SITES.A,600);
  await wake(T0+4.2*H,"enter",SITES.B);await wake(T0+5*H,"exit",SITES.B,600);
  for(let k=0;k<4;k++){clock.t=T0+6*H+k*31*MIN;await G.flushEvents()}
  const ev=M.db.t.worker_geo_events;
  ok(ev.length>=4&&ev.every(e=>e.token===SELF&&(e.decision==="self_shadow")),"every owner event reached the server as test data");
  eq(none(),{shifts:0,inbox:0,gaps:0},"no shift, inbox entry or break for the owner");
  eq(PU.pushes.filter(p=>!/GPS-облік власника/.test(p.title)),[],"no hours push");
  eq(NOTE.sent.map(x=>x.title),["📍 Ви на об'єкті: Client sid-A","⏹ Ви поїхали: Client sid-A","📍 Ви на об'єкті: Client sid-B","⏹ Ви поїхали: Client sid-B"],"the reminders ride on the shared zones (once a day per site)");
  const on=await OG.ownerOnSite();
  eq(on.map(x=>x.id).sort(),["sid-A","sid-B"],"\"Ви на об'єкті\" card data as before");
  ok(!/"(lat|lng|latitude|longitude)"/.test(JSON.stringify(net.posts)),"no coordinates sent");
  const who=P.ownerKey(SELF);
  eq((await S.rows(who)).filter(r=>r.state==="pending").length,0,"the owner's queue is delivered");
}
{
  // offline all day → delivered later, same result
  server();await phone();await OG.syncOwnerGeofences(ownerSites);
  clock.t=T0-H;LOC.loc.next=async()=>posAt(SITES.A,50000,10,T0-H);await G.syncGeofences();
  net.online=false;await wake(T0,"enter",SITES.A);await wake(T0+3*H,"exit",SITES.A,600);
  eq(M.db.t.worker_geo_events.length,0,"offline: nothing reached the server");
  ok(NOTE.sent.length===2,"offline: reminders still shown on the phone");
  net.online=true;for(let k=0;k<6;k++){clock.t=T0+4*H+k*31*MIN;await G.flushEvents()}
  ok(M.db.t.worker_geo_events.length>=2&&M.db.t.worker_geo_events.every(e=>e.decision==="self_shadow"),"back online: delivered as test data");
  eq(none(),{shifts:0,inbox:0,gaps:0},"still nothing written");
}
{
  // a helper's phone is unchanged: the helper token wins, no owner reminders on it
  server("helper");await phone({owner:SELF,helper:HELPER});        // even with a stray owner token: the helper token wins
  clock.t=T0-H;LOC.loc.next=async()=>posAt(SITES.A,50000,10,T0-H);await G.syncGeofences();
  await wake(T0,"enter",SITES.A);
  ok(M.db.t.worker_geo_events.length>0&&M.db.t.worker_geo_events.every(e=>e.token===HELPER)&&NOTE.sent.length===0,"helper phone: helper events, no owner reminders");
}
{
  // signed out: neither token → nothing is sent, nothing deleted
  server();await phone();clock.t=T0-H;LOC.loc.next=async()=>posAt(SITES.A,50000,10,T0-H);await G.syncGeofences();
  net.online=false;await wake(T0,"enter",SITES.A);net.online=true;
  SS.store.delete("qc_owner_gps_token");
  await G.flushEvents();
  eq([net.posts.length,(await S.rows(P.ownerKey(SELF))).length>0],[0,true],"signed out → nothing sent, the queue is kept");
}

// ================= GPT review of f9213b5 — 1. the arrival's independent second measurement =================
const visitsOf=()=>GC.selfVisits(M.db.t.worker_geo_events.filter(e=>e.token===SELF).map(e=>({event:e.event,at:e.at,decision_v2:e.decision_v2,confirm_v2:e.confirm_v2,fix_at:e.fix_at,assignment_ref:e.assignment_ref})));
async function ownerDay(){server();await phone();await OG.syncOwnerGeofences(ownerSites);clock.t=T0-H;LOC.loc.next=async()=>posAt(SITES.A,50000,10,T0-H);await G.syncGeofences()}
const dwellTask=async(t,m=15)=>{clock.t=t;await TM.tasks.get("qc-geo-dwell")({data:{locations:[posAt(SITES.A,m,5,t)]}})};
{
  // A: enter → no other wake for 4 h → exit. iOS delivers the short background session → confirmed
  await ownerDay();
  await wake(T0,"enter",SITES.A);
  ok(LOC.updates.running.has("qc-geo-dwell"),"A: after the arrival a short background location session starts");
  await dwellTask(T0+1*MIN);                                      // too early (dwell 3 min) → nothing yet
  ok(LOC.updates.running.has("qc-geo-dwell"),"A: still waiting for the dwell time");
  await dwellTask(T0+4*MIN);
  eq(LOC.updates.running.has("qc-geo-dwell"),false,"A: session stopped right after the second measurement");
  await wake(T0+4*H,"exit",SITES.A,600);for(let k=0;k<3;k++){clock.t=T0+5*H+k*31*MIN;await G.flushEvents()}
  const v=visitsOf();
  eq([M.db.t.worker_geo_events.find(e=>e.event==="enter").confirm_v2,v.confirmed.credited,v.review.visits],["arrival_confirmed",4,0],"A: arrival confirmed by the background measurement → 4 confirmed hours");
  eq((await S.health(P.ownerKey(SELF))).dwellSent,1,"A: health counts the second measurement");
  eq(none(),{shifts:0,inbox:0,gaps:0},"A: still test data only");
}
{
  // A': iOS gives nothing (no session updates, no wake) → manual review, counted as missed
  await ownerDay();
  await wake(T0,"enter",SITES.A);
  await wake(T0+4*H,"exit",SITES.A,600);for(let k=0;k<3;k++){clock.t=T0+5*H+k*31*MIN;await G.flushEvents()}
  const v=visitsOf();
  eq([v.confirmed.credited,v.review.possibleCredited],[0,4],"A': no second measurement → 0 confirmed, 4 h on manual review (GPS rules not weakened)");
  eq((await S.health(P.ownerKey(SELF))).dwellMissed,1,"A': health counts the missed second measurement");
  eq(LOC.updates.running.has("qc-geo-dwell"),false,"A': the session does not run on (stopped after expiry)");
}
{
  // B: iOS refuses the background session → the app opened after 4 min still confirms
  await ownerDay();LOC.updates.refuse=true;
  await wake(T0,"enter",SITES.A);
  clock.t=T0+4*MIN;LOC.loc.next=async()=>posAt(SITES.A,12,5,T0+4*MIN);await G.syncGeofences();
  await wake(T0+4*H,"exit",SITES.A,600);for(let k=0;k<3;k++){clock.t=T0+5*H+k*31*MIN;await G.flushEvents()}
  eq(visitsOf().confirmed.credited,4,"B: session refused → app opened after 4 min confirms (4 h)");
}
{
  // C: the app opened already on site → the same second measurement (was: two candidates, never confirmed)
  server();await phone();await OG.syncOwnerGeofences(ownerSites);
  clock.t=T0;LOC.loc.next=async()=>posAt(SITES.A,20,5,T0);await G.syncGeofences();
  ok(LOC.updates.running.has("qc-geo-dwell")&&(await S.dwells(P.ownerKey(SELF))).length===1,"C: opening on site schedules the second measurement and starts the session");
  clock.t=T0+4*MIN;LOC.loc.next=async()=>posAt(SITES.A,15,5,T0+4*MIN);await G.syncGeofences();
  await wake(T0+4*H,"exit",SITES.A,600);for(let k=0;k<3;k++){clock.t=T0+5*H+k*31*MIN;await G.flushEvents()}
  const ent=M.db.t.worker_geo_events.filter(e=>e.event==="enter");
  ok(ent.some(e=>e.confirm_v2==="arrival_confirmed"),"C: an arrival_confirmed exists");
  eq(visitsOf().confirmed.credited,4,"C: 4 confirmed hours");
}
{
  // the second measurement taken outside the zone (left early) → not confirmed (no weakening)
  await ownerDay();
  await wake(T0,"enter",SITES.A);
  await dwellTask(T0+4*MIN,600);
  await wake(T0+2*H,"exit",SITES.A,600);for(let k=0;k<3;k++){clock.t=T0+3*H+k*31*MIN;await G.flushEvents()}
  eq([M.db.t.worker_geo_events.find(e=>e.event==="enter").confirm_v2,visitsOf().confirmed.credited],["not_confirmed",0],"second position 600 m → not confirmed, nothing credited");
}

// ================= 2. revoked token: the old reminders come back at once =================
{
  await ownerDay();
  LOC.loc.byTask.set("qc-owner-geofence",[{identifier:"sid-A"}]);           // app updated mid-day: old zones still on
  eq(await OG.refreshOwnerGps(),"gps","valid token → shared zones");
  eq([...LOC.loc.byTask.keys()],["qc-geofence"],"old zones stopped only AFTER the shared zones are on");
  W.world.link.revoked=true;
  eq(await OG.refreshOwnerGps(),"legacy","revoked token (404) → back to the old reminders");
  eq([[...LOC.loc.byTask.keys()],LOC.loc.byTask.get("qc-owner-geofence")?.map(r=>r.identifier),SS.store.has("qc_owner_gps_token")],[["qc-owner-geofence"],["sid-A","sid-B"],false],"old zones restored from the last site list, shared zones off, token removed — never zero zones");
  clock.t=T0;await TM.tasks.get("qc-owner-geofence")({data:{eventType:1,region:{identifier:"sid-B"}}});
  ok(NOTE.sent.some(x=>/Client sid-B/.test(x.title)),"the restored old zones remind again");
}
{
  // a network error is not a revoked token: shared zones and token stay
  await ownerDay();
  net.online=false;eq(await OG.refreshOwnerGps(),"gps","no network → unchanged");net.online=true;
  eq([[...LOC.loc.byTask.keys()],SS.store.has("qc_owner_gps_token")],[["qc-geofence"],true],"no network: shared zones and token kept, old zones not restarted");
  // token just received, shared zones never confirmed yet, old zones running, no network → the old zones stay (never zero zones)
  LOC.loc.byTask.clear();LOC.loc.byTask.set("qc-owner-geofence",[{identifier:"sid-A"}]);
  net.online=false;await OG.refreshOwnerGps();net.online=true;
  ok(LOC.loc.byTask.has("qc-owner-geofence"),"unconfirmed shared zones → the old zones are not stopped");
}

// ================= 3. sign-out: owner A → owner B =================
{
  await ownerDay();
  net.online=false;await wake(T0,"enter",SITES.A);net.online=true;              // A's event waits offline
  ok((await OG.ownerOnSite()).length===1,"A is on site");
  const A=P.ownerKey(SELF);const pendingA=(await S.rows(A)).filter(r=>r.state==="pending").length;
  // the app's sign-out sequence
  await G.stopGeofences();await OG.ownerSignOut();await G.clearToken();await G.clearOwnerGpsToken();
  eq(await OG.ownerOnSite(),[],"after sign-out: no site, client name or visit time of A");
  ok(!["qc_owner_sites","qc_owner_sites_sig","qc_owner_geo_state","qc_owner_sites_full"].some(k=>SS.store.has(k)),"owner reminder state removed");
  eq([[...LOC.loc.byTask.keys()],LOC.updates.running.size],[[],0],"no zones, no background session");
  eq((await S.rows(A)).filter(r=>r.state==="pending").length,pendingA,"A's unsent GPS events are kept (not deleted)");
  // owner B signs in on the same phone
  const SELF_B="5e1f5e1f-0000-4000-8000-00000000000b";
  W.world.link={token:SELF_B,user_id:"owner-b",worker:"Я",rate:0,projects:[],revoked:false,self:true};M.db.t.worker_links.push({token:SELF_B,user_id:"owner-b",worker:"Я",self:true,geo_device:null,revoked:false});
  SS.store.set("qc_owner_gps_token",SELF_B);
  await OG.syncOwnerGeofences([{id:"sid-A",lat:SITES.A.lat,lng:SITES.A.lng,radius:120,title:"B's client"}]);
  clock.t=T0+H;LOC.loc.next=async()=>posAt(SITES.A,50000,10,T0+H);await G.syncGeofences();
  await wake(T0+2*H,"enter",SITES.A);
  eq((await OG.ownerOnSite()).map(x=>x.title),["B's client"],"B sees only B's site");
  ok(net.posts.every(b=>b.token===SELF_B),"only B's events are sent from B's session");
  eq((await S.rows(A)).filter(r=>r.state==="pending").length,pendingA,"A's events stay with A (not sent under B)");
}

{
  // the first 90 s after the zones restarted: a real departure still reminds the owner, a far zone's start-up report does not
  await ownerDay();await wake(T0,"enter",SITES.A);
  const t1=T0+2*H;SS.store.set("qc_geo_started",String(t1));
  await wake(t1+5000,"exit",SITES.B,5000);
  const st=async()=>(await OG.ownerOnSite()).map(x=>[x.id,x.out]);
  eq(await st(),[["sid-A",0]],"start-up report of a far zone: the owner is still on site A");
  await wake(t1+60e3,"exit",SITES.A,600);
  eq(await st(),[["sid-A",t1+60e3]],"real departure 60 s after a restart: reminder state follows");
}

console.log(`GPS-7b owner phone: ${n} checks passed (one set of zones, old reminders without a token, reminders on shared zones, owner events = test data, offline, helper phone unchanged, signed out; second measurement A/A'/B/C, no weakening, revoked-token fallback, network error, sign-out A→B)`);
process.exit(0);
