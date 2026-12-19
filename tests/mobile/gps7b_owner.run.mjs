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
  net.online=true;net.posts.length=0;LOC.loc.started=false;LOC.loc.byTask.clear();NOTE.sent.length=0;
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
  // a revoked owner token: the server answers 404 → the app can fall back (lastZonesHttp)
  server();W.world.link.revoked=true;await phone();
  clock.t=T0-H;const st=await G.syncGeofences();
  eq([st,G.lastZonesHttp],["error",404],"revoked owner token → error 404 (the app returns to the old reminders)");
  eq(net.posts.length,0,"nothing sent with a revoked token");
}
{
  // signed out: neither token → nothing is sent, nothing deleted
  server();await phone();clock.t=T0-H;LOC.loc.next=async()=>posAt(SITES.A,50000,10,T0-H);await G.syncGeofences();
  net.online=false;await wake(T0,"enter",SITES.A);net.online=true;
  SS.store.delete("qc_owner_gps_token");
  await G.flushEvents();
  eq([net.posts.length,(await S.rows(P.ownerKey(SELF))).length>0],[0,true],"signed out → nothing sent, the queue is kept");
}
console.log(`GPS-7b owner phone: ${n} checks passed (one set of zones, old reminders without a token, reminders on shared zones, owner events = test data, offline, helper phone unchanged, revoked token, signed out)`);
process.exit(0);
