// PR "GPS noise" fix (22.12.2026), copied harness of gps1_device.run.mjs. GPS-1: the REAL phone code (mobile/geo.ts + mobile/geoStore.ts + SQLite) against the REAL server route
// (app/api/worker-geo/route.ts), with native modules and the database replaced by doubles (tests/mobile/mocks, tests/route/mocks).
// Run through tests/unit/gps1_device.test.mjs (TSX_TSCONFIG_PATH=tests/mobile/tsconfig.json).
import assert from "node:assert/strict";

// ---- a controllable clock for the phone and the server ----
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
const NET=await import("./mocks/netinfo.ts");
const SQ=await import("./mocks/expo-sqlite.ts");
const G=await import("../../mobile/geo.ts");
const S=await import("../../mobile/geoStore.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const TOKEN_A="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",TOKEN_B="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",OWNER="owner-uid";
const SITES={A:{sid:"sid-A",lat:41.80,lng:-87.90},B:{sid:"sid-B",lat:41.81,lng:-87.90},C:{sid:"sid-C",lat:41.82,lng:-87.90}};
const H=3600e3,MIN=60e3;

// ---- network: the phone's fetch goes to the real route; can be offline or return a forced answer ----
const net={online:true,force:null,posts:[]};
globalThis.fetch=async(url,init={})=>{
  if(!net.online)throw new TypeError("Network request failed");
  if(net.force){const f=net.force;const r=await f(url,init);if(r)return r}
  const u=String(url);
  if(u.includes("/api/worker-geo")){
    if((init.method||"GET")==="GET")return R.GET(new NextRequest(u));
    const body=JSON.parse(init.body);net.posts.push(body);
    return R.POST(new NextRequest(u,{method:"POST",body:init.body}));
  }
  return new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}});
};

async function resetPhone(token=TOKEN_A){
  await G.clearToken();   // sign-out: also forgets the shared position of the last burst
  SS.store.clear();SS.fail.get.clear();SS.fail.set.clear();
  const d=await SQ.openDatabaseAsync("qc_geo_v1.db");try{await d.execAsync("DELETE FROM outbox; DELETE FROM kv; DELETE FROM dwell; DELETE FROM diag;")}catch{}
  if(token)SS.store.set("qc_worker_token",token);
  net.online=true;net.force=null;net.posts.length=0;LOC.loc.started=false;LOC.loc.byTask.clear();
}
function server({mode,tokens=[TOKEN_A]}={}){
  M.reset(true);PU.pushes.length=0;if(mode)process.env.GEO_V2_MODE=mode;else delete process.env.GEO_V2_MODE;
  // the link double serves one link at a time; tokens[0] is the active one (switch with useLink)
  W.world.projects=Object.values(SITES).map(s=>({sid:s.sid,client:s.sid,project:"P",address:`${s.sid} street, Westmont`,days:[]}));W.world.today=[];
  for(const s of Object.values(SITES))M.db.t.geo_cache.push({address:`${s.sid} street, westmont`.toLowerCase(),lat:s.lat,lng:s.lng});
  for(const t of tokens)M.db.t.worker_links.push({token:t,user_id:OWNER,worker:"W",geo_device:null,last_orphan_at:null});
  switchLink(tokens[0]);
}
function switchLink(token){W.world.link={token,user_id:OWNER,worker:"W",rate:30,projects:Object.values(SITES).map(s=>s.sid),revoked:false,expo_token:"x"}}
const posAt=(site,m,acc,t)=>({coords:{latitude:site.lat+m/111195,longitude:site.lng,accuracy:acc},timestamp:t});
async function sync(t){clock.t=t;LOC.loc.next=async()=>posAt(SITES.A,50000,10,t);return G.syncGeofences()}
/** a geofence wake at time t; the first position comes `fixDt` later (null = no position) */
async function wake(t,ev,site,m=20,acc=5,fixDt=5000){
  clock.t=t;LOC.loc.next=async()=>fixDt==null?null:posAt(site,m,acc,t+fixDt);
  await TM.tasks.get("qc-geofence")({data:{eventType:ev==="enter"?1:2,region:{identifier:site.sid}}});
}
async function flushAt(t){clock.t=t;await G.flushEvents()}
const result=()=>({
  shifts:M.db.t.worker_shifts.map(s=>({sid:s.sid,start:s.start_at,end:s.end_at??null,hours:s.hours??null})).sort((a,b)=>a.start.localeCompare(b.start)),
  inbox:M.db.t.worker_inbox.map(x=>({date:x.date,hours:x.hours})).sort((a,b)=>a.hours-b.hours||a.date.localeCompare(b.date)),
  gaps:M.db.t.worker_gaps.map(g=>({sid:g.sid,from:g.from_at,to:g.to_at})),
});
const T0=RealDate.parse("2026-12-15T13:50:00Z");   // 7:50 Chicago

/** run one day script online and offline (no network from the first wake to `until`), compare server outcomes */
async function compare(name,script,{mode,offlineFrom=0}={}){
  const run=async(offline)=>{
    server({mode});await resetPhone();await sync(T0-H);
    for(let i=0;i<script.length;i++){const [t,ev,site,m,acc,fixDt]=script[i];if(offline&&i>=offlineFrom)net.online=false;await wake(t,ev,site,m,acc,fixDt===undefined?5000:fixDt)}
    net.online=true;const end=script[script.length-1][0]+2*H;
    for(let k=0;k<12;k++)await flushAt(end+k*31*MIN);   // after backoff, a few rounds
    return {res:result(),left:(await S.rows()).filter(r=>r.state!=="quarantine").length,q:(await S.rows()).filter(r=>r.state==="quarantine").length};
  };
  const on=await run(false),off=await run(true);
  eq(off.res,on.res,`${name}: offline = online (intervals, hours, breaks, owner inbox)`);
  eq([on.left,off.left,on.q,off.q],[0,0,0,0],`${name}: queues empty, nothing quarantined`);
  return on.res;
}


const exitsPosted=()=>net.posts.filter(p=>p.event==="exit"&&!p.supplement).length;
const decisions=()=>M.db.t.worker_geo_events.map(e=>`${e.event}:${e.decision}`);

// ===== 1. false "left" on site (20 m) → the later real departure (600 m) is still sent and closes the shift =====
for(const mode of [undefined,"off"]){
  const tag=mode?"off":"shadow";
  const r=await compare(`N1 false exit then real exit (${tag})`,[[T0,"enter",SITES.A,20,5],[T0+60*MIN,"exit",SITES.A,20,5],[T0+240*MIN,"exit",SITES.A,600,5]],{mode});
  eq(r.shifts.map(s=>[s.sid,s.end!=null]),[["sid-A",true]],`N1 (${tag}): one shift, CLOSED by the real departure`);
  eq(r.shifts[0].end,new RealDate(T0+240*MIN).toISOString(),`N1 (${tag}): closed at 11:50, not at the false exit`);
  ok(decisions().some(d=>/exit:exit_ignored_inside_site/.test(d)),`N1 (${tag}): the false exit was ignored by the server`);
}
{
  // count what the phone actually posted (online)
  server({});await resetPhone();await sync(T0-H);net.posts.length=0;
  await wake(T0,"enter",SITES.A,20,5);await wake(T0+60*MIN,"exit",SITES.A,20,5);await wake(T0+240*MIN,"exit",SITES.A,600,5);
  for(let k=0;k<6;k++)await flushAt(T0+242*MIN+k*31*MIN);
  eq(exitsPosted(),2,"N1: the phone posted BOTH departures (the second is not treated as a duplicate)");
}

// ===== 2. first "left" without a position (unconfirmed) → a real "left" 3 h later is sent and closes the shift =====
for(const mode of [undefined,"off"]){
  const tag=mode?"off":"shadow";
  const r=await compare(`N2 unconfirmed exit then real exit (${tag})`,[[T0,"enter",SITES.A,20,5],[T0+60*MIN,"exit",SITES.A,20,5,null],[T0+240*MIN,"exit",SITES.A,600,5]],{mode});
  eq(r.shifts.map(s=>[s.sid,s.end!=null]),[["sid-A",true]],`N2 (${tag}): the shift is closed (not left open)`);
  ok(decisions().some(d=>/exit:exit_(awaiting_fix|needs_review)/.test(d)),`N2 (${tag}): the first exit was not confirmed (no position): `+decisions().join(","));
  ok(M.db.t.worker_geo_events.filter(e=>e.event==="exit").length===2,`N2 (${tag}): both departures reached the server`);
}

// ===== 3. the start-up burst is still filtered =====
{
  server({});await resetPhone();await sync(T0-H);
  await wake(T0,"enter",SITES.A,20,5);await flushAt(T0+2*MIN);
  // zones restarted (a real change of the zone list) at 10:00
  const t1=T0+130*MIN;M.db.t.geo_cache.push({address:"sid-d street, westmont",lat:41.83,lng:-87.9});
  W.world.projects.push({sid:"sid-D",client:"sid-D",project:"P",address:"sid-D street, Westmont",days:[]});W.world.link.projects.push("sid-D");
  clock.t=t1;LOC.loc.next=async()=>posAt(SITES.A,20,5,t1);await G.syncGeofences();
  net.posts.length=0;
  await wake(t1+MIN,"exit",SITES.B,5000,5);await wake(t1+MIN,"exit",SITES.C,6000,5);   // start-up reports of far zones
  await wake(t1+2*MIN,"enter",SITES.A,20,5);                                            // start-up report of the zone he is in
  await flushAt(t1+5*MIN);
  eq(net.posts.filter(p=>!p.supplement&&["sid-B","sid-C"].includes(p.id)).length,2,"N3: zones the server has said nothing about yet: 'left' reaches the server once each (GPS-9: an unknown state is no proof)");
  eq(M.db.t.worker_shifts.map(s=>[s.sid,s.end_at??null]),[["sid-A",null]],"N3: …and the open shift of A is untouched");
  eq(net.posts.filter(p=>!p.supplement&&p.id==="sid-A"&&p.event==="enter").length,0,"N3: start-up 'arrived' of the zone he is already in not sent again");
  // after the start-up window a real departure is sent
  await wake(t1+60*MIN,"exit",SITES.A,600,5);for(let k=0;k<4;k++)await flushAt(t1+62*MIN+k*31*MIN);
  eq(M.db.t.worker_shifts.map(s=>s.end_at!=null),[true],"N3: the real departure after the window closes the shift");
}

// ===== 4. GPT 22.12: a false and then a real "left" BOTH inside the start-up window (shift already open) =====
{
  server({});await resetPhone();await sync(T0-H);
  await wake(T0,"enter",SITES.A,20,5);await flushAt(T0+2*MIN);
  const t1=T0+130*MIN;M.db.t.geo_cache.push({address:"sid-d street, westmont",lat:41.83,lng:-87.9});
  W.world.projects.push({sid:"sid-D",client:"sid-D",project:"P",address:"sid-D street, Westmont",days:[]});W.world.link.projects.push("sid-D");
  clock.t=t1;LOC.loc.next=async()=>posAt(SITES.A,20,5,t1);await G.syncGeofences();
  net.posts.length=0;
  await wake(t1+2*MIN,"exit",SITES.A,20,5);                 // false (still on site)
  await wake(t1+7*MIN,"exit",SITES.A,600,5);                // real, still inside the 10-min window
  for(let k=0;k<6;k++)await flushAt(t1+9*MIN+k*31*MIN);
  eq(exitsPosted(),2,"N4: both departures inside the start-up window were posted");
  eq(M.db.t.worker_shifts.map(s=>s.end_at!=null),[true],"N4: the real departure closes the shift");
}
// ===== 5. no known state (e.g. first run of the new app on a shift): start-up report dropped once, a later real "left" sent =====
{
  server({});await resetPhone();await sync(T0-H);
  await wake(T0,"enter",SITES.A,20,5);await flushAt(T0+2*MIN);
  const P=await import("../../mobile/geoProtocol.ts");await S.kvSet(P.ownerKey(TOKEN_A),"zoneLast",{});            // state lost (upgrade from an app without it)
  const t1=T0+130*MIN;M.db.t.geo_cache.push({address:"sid-d street, westmont",lat:41.83,lng:-87.9});
  W.world.projects.push({sid:"sid-D",client:"sid-D",project:"P",address:"sid-D street, Westmont",days:[]});W.world.link.projects.push("sid-D");
  clock.t=t1;LOC.loc.next=async()=>{throw new Error("no position")};await G.syncGeofences();   // no fix at the restart
  net.posts.length=0;
  await wake(t1+MIN,"exit",SITES.B,5000,5);                  // start-up report of a far zone
  await wake(t1+2*MIN,"exit",SITES.A,20,5);                  // a false "left" of zone A, still on site
  await wake(t1+7*MIN,"exit",SITES.A,600,5);                 // the real departure → sent
  for(let k=0;k<6;k++)await flushAt(t1+9*MIN+k*31*MIN);
  eq(net.posts.filter(p=>!p.supplement&&p.id==="sid-B").length,1,"N5: far zone with no known state → the server decides (GPS-9)");
  eq(exitsPosted(),3,"N5: state lost → nothing is dropped; the server ignores the false one");
  eq(M.db.t.worker_shifts.map(s=>s.end_at!=null),[true],"N5: the later real departure closes the shift");
}

// ===== 6. GPT 22.12: a real "left" in the first 90 s after a restart (iOS settling) from the zone the person was in =====
async function restartOnShift(){
  server({});await resetPhone();await sync(T0-H);
  await wake(T0,"enter",SITES.A,20,5);await flushAt(T0+2*MIN);
  const t1=T0+130*MIN;M.db.t.geo_cache.push({address:"sid-d street, westmont",lat:41.83,lng:-87.9});
  W.world.projects.push({sid:"sid-D",client:"sid-D",project:"P",address:"sid-D street, Westmont",days:[]});W.world.link.projects.push("sid-D");
  clock.t=t1;LOC.loc.next=async()=>posAt(SITES.A,20,5,t1);await G.syncGeofences();
  net.posts.length=0;return t1;
}
const firstPosts=()=>net.posts.filter(p=>!p.supplement).map(p=>[p.id,p.event]);
for(const sec of [5,60,89,91]){
  const t1=await restartOnShift();
  await wake(t1+2000,"exit",SITES.B,5000,5);await wake(t1+3000,"exit",SITES.C,6000,5);   // start-up reports of far zones
  await wake(t1+sec*1000,"exit",SITES.A,600,5);
  await wake(t1+sec*1000+500,"exit",SITES.B,5000,5);                                      // a far zone reported once more
  for(let k=0;k<6;k++)await flushAt(t1+4*MIN+k*31*MIN);
  eq(firstPosts().filter(p=>p[0]==="sid-A"),[["sid-A","exit"]],`N6 (${sec} s): the real departure was posted`);
  eq(M.db.t.worker_shifts.map(s=>[s.sid,s.end_at]),[["sid-A",new RealDate(t1+sec*1000).toISOString()]],`N6 (${sec} s): the shift is closed at the departure`);
  ok(firstPosts().filter(p=>p[0]==="sid-B").length<=2&&firstPosts().filter(p=>p[0]==="sid-C").length===1,`N6 (${sec} s): far zones reach the server (the phone is < 2 km from B, so B is not filtered): `+JSON.stringify(firstPosts()));
}
{
  // all reports of the restart arrive AT ONCE (iOS): none of them may lose the state of zone A
  const t1=await restartOnShift();
  clock.t=t1+3000;LOC.loc.next=async()=>posAt(SITES.A,20,5,t1+4000);
  const fire=(site,type)=>TM.tasks.get("qc-geofence")({data:{eventType:type,region:{identifier:site.sid}}});
  await Promise.all([fire(SITES.B,2),fire(SITES.A,1),fire(SITES.C,2),fire({sid:"sid-D"},2)]);
  eq(firstPosts().filter(p=>p[0]==="sid-A"),[],"N7: the repeated arrival of zone A is dropped");
  eq(M.db.t.worker_shifts.map(s=>[s.sid,s.end_at??null]),[["sid-A",null]],"N7: the far zones' reports change nothing");net.posts.length=0;
  await wake(t1+60e3,"exit",SITES.A,600,5);for(let k=0;k<6;k++)await flushAt(t1+4*MIN+k*31*MIN);
  eq([firstPosts(),M.db.t.worker_shifts.map(s=>s.end_at!=null)],[[["sid-A","exit"]],[true]],"N7: the departure 60 s after the restart closes the shift");
}
{
  // a false "left" (still on site) and the real one, both within the first 90 s
  const t1=await restartOnShift();
  await wake(t1+10e3,"exit",SITES.A,20,5);await wake(t1+60e3,"exit",SITES.A,600,5);
  for(let k=0;k<6;k++)await flushAt(t1+4*MIN+k*31*MIN);
  eq([exitsPosted(),M.db.t.worker_shifts.map(s=>s.end_at)],[2,[new RealDate(t1+60e3).toISOString()]],"N8: both sent; closed by the real one");
}
console.log(`gps_noise device: ${n} checks passed`);
