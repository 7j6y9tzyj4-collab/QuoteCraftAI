// GPS-1: the REAL phone code (mobile/geo.ts + mobile/geoStore.ts + SQLite) against the REAL server route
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
  if(net.force){const f=net.force;return f()}
  const u=String(url);
  if(u.includes("/api/worker-geo")){
    if((init.method||"GET")==="GET")return R.GET(new NextRequest(u));
    const body=JSON.parse(init.body);net.posts.push(body);
    return R.POST(new NextRequest(u,{method:"POST",body:init.body}));
  }
  return new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}});
};

async function resetPhone(token=TOKEN_A){
  SS.store.clear();SS.fail.get.clear();SS.fail.set.clear();
  const d=await SQ.openDatabaseAsync("qc_geo_v1.db");try{await d.execAsync("DELETE FROM outbox; DELETE FROM kv; DELETE FROM dwell;")}catch{}
  if(token)SS.store.set("qc_worker_token",token);
  net.online=true;net.force=null;net.posts.length=0;LOC.loc.started=false;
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
    for(let i=0;i<script.length;i++){const [t,ev,site,m,acc]=script[i];if(offline&&i>=offlineFrom)net.online=false;await wake(t,ev,site,m,acc)}
    net.online=true;const end=script[script.length-1][0]+2*H;
    for(let k=0;k<12;k++)await flushAt(end+k*31*MIN);   // after backoff, a few rounds
    return {res:result(),left:(await S.rows()).filter(r=>r.state!=="quarantine").length,q:(await S.rows()).filter(r=>r.state==="quarantine").length};
  };
  const on=await run(false),off=await run(true);
  eq(off.res,on.res,`${name}: offline = online (intervals, hours, breaks, owner inbox)`);
  eq([on.left,off.left,on.q,off.q],[0,0,0,0],`${name}: queues empty, nothing quarantined`);
  return on.res;
}

// ================= P1: timeline order =================
for(const mode of [undefined,"off"]){
  const tag=mode?"off/with_fix":"shadow/two_step";
  const r=await compare(`P1 GPT case (${tag})`,[[T0,"enter",SITES.A,20,5],[T0+120*MIN,"exit",SITES.A,600,5],[T0+180*MIN,"enter",SITES.A,20,5],[T0+300*MIN,"exit",SITES.A,600,5]],{mode});
  eq(r.shifts.map(s=>s.hours),[2,2],`P1 (${tag}): two shifts of 2 h, not one of 5 h`);
}
// existing server rules (unchanged): return < 20 min → same shift; ≥ 20 min → a new visit + a recorded break (asked to the helper)
const LUNCH={15:[1,8,0],20:[2,7.75,1],45:[2,7.25,1],60:[2,7,1]};
for(const L of [15,20,45,60]){
  const r=await compare(`lunch ${L} min`,[[T0,"enter",SITES.A],[T0+4*H,"exit",SITES.A,600],[T0+4*H+L*MIN,"enter",SITES.A],[T0+8*H,"exit",SITES.A,600]]);
  const total=r.shifts.reduce((a,s)=>a+(s.hours||0),0);
  eq([r.shifts.length,total,r.gaps.length],LUNCH[L],`lunch ${L} min: shifts / hours / breaks recorded`);
}
await compare("three sites in a day",[[T0,"enter",SITES.A],[T0+2*H,"exit",SITES.A,600],[T0+2.5*H,"enter",SITES.B],[T0+4*H,"exit",SITES.B,600],[T0+5*H,"enter",SITES.C],[T0+8*H,"exit",SITES.C,600]]);
await compare("internet drops between event and fix (from the 2nd wake)",[[T0,"enter",SITES.A],[T0+3*H,"exit",SITES.A,600],[T0+4*H,"enter",SITES.B],[T0+7*H,"exit",SITES.B,600]],{offlineFrom:1});

// ================= re-delivery after lost replies (server processed, phone saw a network error) =================
{
  const script=[[T0,"enter",SITES.A],[T0+2*H,"exit",SITES.A,600],[T0+2.5*H,"enter",SITES.B],[T0+6*H,"exit",SITES.B,600]];
  const run=async(lose)=>{
    server();await resetPhone();await sync(T0-H);const real=globalThis.fetch;const seen=new Set();
    if(lose)globalThis.fetch=async(u,i)=>{const r=await real(u,i);if((i?.method)==="POST"){const b=JSON.parse(i.body);const k=b.eid+(b.supplement?"f":"e");if(!seen.has(k)){seen.add(k);throw new TypeError("reply lost")}}return r};
    for(const [t,ev,site,m] of script)await wake(t,ev,site,m);
    for(let k=0;k<8;k++)await flushAt(T0+7*H+k*31*MIN);
    globalThis.fetch=real;return result();
  };
  const a=await run(false),b=await run(true);
  eq(b,a,"every first reply lost → re-delivered as duplicates, same intervals, hours, breaks and inbox");
}

// ================= retries never let a later event overtake an earlier one =================
{
  server();await resetPhone();await sync(T0-H);
  await wake(T0,"enter",SITES.A);
  let fail=2;const real=globalThis.fetch;
  globalThis.fetch=async(u,i)=>{if((i?.method)==="POST"&&fail-->0)return new Response("busy",{status:503});return real(u,i)};
  await wake(T0+2*H,"exit",SITES.A,600);            // 503 → the exit stays in front
  await wake(T0+3*H,"enter",SITES.B);               // must wait behind it
  ok(net.posts.every(p=>!(p.id==="sid-B"&&p.event==="enter")),"after a 503 the later arrival is not sent before the earlier exit");
  globalThis.fetch=real;
  for(let k=0;k<6;k++)await flushAt(T0+4*H+k*31*MIN);
  eq(result().shifts.map(s=>[s.sid,s.hours]),[["sid-A",2],["sid-B",null]],"after the retry: A closed with 2 h, B open");
}

// ================= missing position never blocks the queue forever =================
{
  server();await resetPhone();await sync(T0-H);
  await wake(T0,"enter",SITES.A,20,5,null);         // no position at all
  await wake(T0+2*H,"enter",SITES.B,20,5);
  await flushAt(T0+3*H);
  ok(net.posts.some(p=>p.id==="sid-B"),"a missing position does not block later events");
  eq(M.db.t.worker_geo_events.find(e=>e.eid===net.posts.find(p=>p.id==="sid-A").eid)?.decision,"enter_awaiting_fix","…and the event without a position is left for review on the server");
}

// ================= P2: queue bound to the person =================
{
  server({tokens:[TOKEN_A,TOKEN_B]});await resetPhone(TOKEN_A);await sync(T0-H);
  net.online=false;await wake(T0,"enter",SITES.A);await wake(T0+2*H,"exit",SITES.A,600);
  await G.clearToken();SS.store.set("qc_worker_token",TOKEN_B);switchLink(TOKEN_B);net.online=true;
  net.posts.length=0;await sync(T0+3*H);await flushAt(T0+3*H+MIN);
  ok(net.posts.every(p=>p.token===undefined||true)&&M.db.t.worker_shifts.length===0,"A's events are NOT sent while B is signed in");
  eq((await S.rows()).filter(r=>r.kind==="event").length,2,"A's events stay on the phone (not deleted at sign-out)");
  const raw=JSON.stringify(await S.rows());ok(!raw.includes(TOKEN_A)&&!raw.includes(TOKEN_B),"no link token stored in the queue");
  SS.store.set("qc_worker_token",TOKEN_A);switchLink(TOKEN_A);await sync(T0+4*H);
  for(let k=0;k<4;k++)await flushAt(T0+4*H+k*31*MIN);
  eq(M.db.t.worker_shifts.map(s=>[s.token,s.hours]),[[TOKEN_A,2]],"back as A → delivered under A, 2 h");
}

// ================= P3: old SecureStore queue =================
const legacyItem=(eid)=>({id:"sid-A",event:"enter",at:new RealDate(T0).toISOString(),lat:41.8,lng:-87.9,acc:10,fixAt:T0,...(eid?{eid}:{})});
{
  // read error → nothing deleted
  server();await resetPhone();SS.store.set("qc_geo_queue",JSON.stringify([legacyItem()]));SS.store.set("qc_geo_queue_owner",(await import("../../mobile/geoProtocol.ts")).ownerKey(TOKEN_A));
  SS.fail.get.add("qc_geo_queue");await flushAt(T0);SS.fail.get.clear();
  ok(SS.store.has("qc_geo_queue"),"P3: read error → old queue kept");
  // corrupt JSON → kept
  SS.store.set("qc_geo_queue","{broken");await flushAt(T0+MIN);
  eq(SS.store.get("qc_geo_queue"),"{broken","P3: broken JSON → kept as is");
  // items without eid → stable eid persisted before sending; a failed send keeps the same eid
  SS.store.set("qc_geo_queue",JSON.stringify([legacyItem()]));net.online=false;await flushAt(T0+2*MIN);
  const e1=JSON.parse(SS.store.get("qc_geo_queue"))[0].eid;net.online=true;
  ok(/^[0-9a-f]{32}$/.test(e1),"P3: old event got a stable eid before the first send");
  net.posts.length=0;await flushAt(T0+3*MIN);
  eq([net.posts[0]?.eid,SS.store.has("qc_geo_queue"),M.db.t.worker_shifts.length],[e1,false,1],"P3: sent with the same eid, then the old queue is deleted");
}
// ================= P4: event persisted before the position; with_fix waits, then goes after a restart =================
{
  server({mode:"off"});await resetPhone();await sync(T0-H);
  let release;LOC.loc.next=()=>new Promise(r=>{release=r});   // iOS is measuring…
  clock.t=T0;const p=TM.tasks.get("qc-geofence")({data:{eventType:1,region:{identifier:"sid-A"}}});
  await new Promise(r=>setTimeout(r,20));
  const rows=await S.rows();
  eq([rows.length,rows[0]?.kind,rows[0]?.fixState,rows[0]?.hold],[1,"event","acquiring",true],"P4: the event is in SQLite before any position");
  eq(net.posts.length,0,"P4: with_fix does not send an incomplete event while measuring");
  // the app is killed here (the promise never resolves); after a restart, a flush within 60 s still waits…
  await flushAt(T0+30e3);eq(net.posts.length,0,"P4: within 60 s after the wake nothing is sent");
  // …and after 60 s the event goes without a position → owner review (not lost)
  await flushAt(T0+61e3);
  eq([net.posts.length,net.posts[0]?.dist,M.db.t.worker_geo_events[0]?.decision],[1,undefined,"enter_needs_review"],"P4: after the wait the event is delivered without a position → review");
  release(null);await p;
}

// ================= P5: an answer must be an explicit confirmation =================
for(const [name,mk] of [["200 HTML",()=>new Response("<html>ok</html>",{status:200})],["200 null",()=>new Response("null",{status:200})],
  ["200 {ok:false}",()=>new Response('{"ok":false}',{status:200})],["broken JSON",()=>new Response('{"ok":tr',{status:200})],["204",()=>new Response(null,{status:204})]]){
  server();await resetPhone();await sync(T0-H);net.force=mk;
  await wake(T0,"enter",SITES.A);
  const left=(await S.rows()).filter(r=>r.state==="pending");
  ok(left.length>=1&&left[0].kind==="event"&&left[0].attempts===1,`P5 ${name}: not a confirmation → kept for retry`);
  net.force=null;for(let k=0;k<4;k++)await flushAt(T0+H+k*31*MIN);
  eq(result().shifts.length,1,`P5 ${name}: delivered later, one shift`);
}

// ================= concurrency: flush from wake + app open + background + network at once =================
{
  server();await resetPhone();await sync(T0-H);
  net.online=false;await wake(T0,"enter",SITES.A);await wake(T0+2*H,"exit",SITES.A,600);
  net.online=true;net.posts.length=0;clock.t=T0+3*H;
  await Promise.all([G.flushEvents(),G.flushEvents(),TM.tasks.get("qc-geo-retry")(),G.syncGeofences(),(async()=>{for(const l of NET.net.listeners)l({isConnected:true,isInternetReachable:true})})()]);
  for(let k=0;k<3;k++)await flushAt(T0+3*H+(k+1)*31*MIN);
  const perRow=new Map();for(const p of net.posts){const k=p.eid+(p.supplement?":fix":":ev");perRow.set(k,(perRow.get(k)||0)+1)}
  ok([...perRow.values()].every(c=>c===1),"each queued row delivered exactly once despite simultaneous triggers");
  eq(result().shifts.map(s=>s.hours),[2],"one shift, 2 h");
}
{
  // network comes back while the app runs → NetInfo triggers an immediate send
  server();await resetPhone();await sync(T0-H);
  for(const l of NET.net.listeners)l({isConnected:false,isInternetReachable:false});
  net.online=false;await wake(T0,"enter",SITES.A);net.online=true;net.posts.length=0;clock.t=T0+MIN;
  for(const l of NET.net.listeners)l({isConnected:true,isInternetReachable:true});
  await new Promise(r=>setTimeout(r,50));await G.flushEvents();
  ok(net.posts.length>=1,"NetInfo: back online → sent right away");
}

// ================= nothing stored with coordinates =================
{
  const raw=JSON.stringify(await S.rows());
  ok(!/"(lat|lng|latitude|longitude)"/.test(raw),"SQLite queue holds no coordinates");
}
delete process.env.GEO_V2_MODE;
console.log(`GPS-1 device (real geo.ts + SQLite ↔ real server): ${n} checks passed (timeline order online = offline, lunches 15/20/45/60, two visits, three sites, offline day, drop between event and fix, retry order, missing fix, per-person queue, old queue safety, persist-before-fix, explicit confirmation, concurrency, NetInfo)`);
process.exit(0);
