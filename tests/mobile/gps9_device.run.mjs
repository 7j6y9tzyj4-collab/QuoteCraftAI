// GPS-9: a departure reaches the server without opening the app. The REAL phone code (mobile/geo.ts + geoStore.ts + SQLite) against
// the REAL worker-geo route. A process restart = a second copy of geo.ts on the same SQLite / keychain, then iOS reports every zone.
// Run through tests/unit/gps9.test.mjs. GPS9_BASE=1: print results without stopping (used to compare with the code before GPS-9).
import nodeAssert from "node:assert/strict";
const BASE_RUN=process.env.GPS9_BASE==="1";const failed=[];
const soft=f=>(...a)=>{try{f(...a)}catch(e){if(!BASE_RUN)throw e;failed.push(a[a.length-1])}};
const assert={deepEqual:soft(nodeAssert.deepEqual),ok:soft(nodeAssert.ok)};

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
let G=await import("../../mobile/geo.ts");
const P=await import("../../mobile/geoProtocol.ts");
const EX=await import("./mocks/expo.ts");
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
  EX.bg.on=false;EX.bg.refuse=false;EX.bg.holds.length=0;net.online=true;net.force=null;net.posts.length=0;LOC.loc.started=false;LOC.loc.byTask.clear();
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



const iso=t=>new RealDate(t).toISOString();
const WHO=P.ownerKey(TOKEN_A);
let copy=1;
/** iOS ended the app and starts it again at time t */
async function restart(t){clock.t=t;G=await import(`../../mobile/geo.ts?process=${++copy}`)}
/** iOS reports several zones at the same moment; the phone is at `m` metres north of `site` */
let measured=0;
async function burst(t,list,site,m,acc=5,fixDt=3000){
  clock.t=t;measured=0;LOC.loc.next=async()=>{measured++;return fixDt==null?null:posAt(site,m,acc,t+fixDt)};
  await Promise.all(list.map(([id,ev])=>TM.tasks.get("qc-geofence")({data:{eventType:ev==="enter"?1:2,region:{identifier:id}}})));
}
const rounds=async(t,k=6)=>{for(let i=0;i<k;i++)await flushAt(t+i*31*MIN)};
const events=()=>net.posts.filter(p=>!p.supplement).map(p=>`${p.id}:${p.event}`);
const shifts=()=>M.db.t.worker_shifts.map(s=>[s.sid,s.end_at??null,s.hours??null]);
/** the four sites of a normal week: B, C and D were visited and closed by the server, A is open since T0 */
async function weekThenA(){
  server({});SITES.D={sid:"sid-D",lat:41.88,lng:-87.90};SITES.B.lat=41.86;SITES.C.lat=41.87;   // 7–9 km from A
  server({});await resetPhone();await sync(T0-30*H);
  let t=T0-29*H;for(const s of [SITES.B,SITES.C,SITES.D]){await wake(t,"enter",s);await wake(t+H,"exit",s,600);t+=2*H}
  await rounds(T0-20*H,2);await wake(T0,"enter",SITES.A);await rounds(T0+2*MIN,1);
  net.posts.length=0;
}
const FOUR=[["sid-B","exit"],["sid-C","exit"],["sid-D","exit"],["sid-A","exit"]];
const X=T0+2*H;

// ===== 1. process restarted by a real departure: only that departure is sent =====
{
  await weekThenA();await restart(X-1000);await burst(X,FOUR,SITES.A,600);
  eq(events(),["sid-A:exit"],"1: four zones reported at once → one event sent, the real departure");
  eq(shifts().at(-1),["sid-A",iso(X),2],"1: the shift is closed at the departure, 2 h");
  eq(measured,1,"1: one position for the whole burst");
  eq((await S.rows()).length,0,"1: nothing left in the queue");
}
// ===== 2. nothing is dropped when the phone cannot be sure =====
for(const [name,before,fix] of [
  ["state unreadable",async()=>{const d=await SQ.openDatabaseAsync("qc_geo_v1.db");await d.execAsync("UPDATE kv SET v='{broken' WHERE k IN ('zoneLast','zoneClosed')")}],
  ["state lost",async()=>{const d=await SQ.openDatabaseAsync("qc_geo_v1.db");await d.execAsync("DELETE FROM kv WHERE k IN ('zoneLast','zoneClosed')")}],
  ["no position",async()=>{},[600,5,null]],["position ± 200 m",async()=>{},[600,200,3000]]]){
  await weekThenA();await before();await restart(X-1000);await burst(X,FOUR,SITES.A,...(fix||[600]));await rounds(X+2*MIN);
  eq([...events()].sort(),["sid-A:exit","sid-B:exit","sid-C:exit","sid-D:exit"],`2 ${name}: every departure reaches the server`);
  if(!fix)eq(shifts().at(-1),["sid-A",iso(X),2],`2 ${name}: the shift is closed, 2 h`);
}
// ===== 3. the list of projects at the address changed → the zone has a new id =====
for(const how of ["zones restarted","zones and process restarted"]){
  await weekThenA();
  W.world.projects.push({sid:"sid-A2",client:"sid-A",project:"P2",address:"sid-A street, Westmont",days:[]});W.world.link.projects.push("sid-A2");
  if(how.includes("process"))await restart(X-3*MIN);
  clock.t=X-2*MIN;LOC.loc.next=async()=>null;await G.syncGeofences();
  const id=LOC.loc.regions.map(r=>r.identifier).find(x=>x.includes("sid-A"));ok(id.includes("sid-A2"),`3 ${how}: new zone id ${id}`);net.posts.length=0;
  await burst(X,[["sid-B","exit"],["sid-C","exit"],["sid-D","exit"],[id,"exit"]],SITES.A,600);await rounds(X+2*MIN,2);
  eq(events(),[`${id}:exit`],`3 ${how}: the departure from the changed zone is sent, far closed zones are not`);
  eq(shifts().at(-1),["sid-A",iso(X),2],`3 ${how}: the shift is closed`);
}
// ===== 4. GPT: enter → false exit 20 m → process restart → real exit 600 m =====
for(const mode of [undefined,"off"]){
  const tag=mode||"shadow";
  server({mode});await resetPhone();await sync(T0-H);await wake(T0,"enter",SITES.A);await wake(T0+H,"exit",SITES.A,20);
  await restart(X-1000);await burst(X,[["sid-A","exit"]],SITES.A,600);await rounds(X+2*MIN,3);
  eq(shifts(),[["sid-A",iso(X),2]],`4 (${tag}): closed by the real departure after the restart`);
}
// ===== 5. the server closed the zone, then the person came back =====
{
  await weekThenA();await wake(T0+H,"exit",SITES.A,600);await wake(T0+90*MIN,"enter",SITES.B);await restart(X-1000);
  await burst(X,FOUR,SITES.B,3000);await rounds(X+2*MIN,2);
  eq(shifts().at(-1).slice(0,2),["sid-B",iso(X)],"5: an arrival after the server's answer → the departure is sent even from 3 km");
  // closed by the server, no arrival seen by the phone (missed), a departure close to the site → still sent
  await weekThenA();await restart(X-1000);net.posts.length=0;await burst(X,[["sid-B","exit"]],SITES.B,900);
  eq(events(),["sid-B:exit"],"5: 900 m from the site → sent, the server decides");
}
// ===== 5a. GPT: the address's project list goes A → A,A2 → A; an arrival under A,A2 cancels the server's old "closed" of A =====
for(const [name,late,restarted,m] of [["online",false,false,3000],["the answer to the old departure comes after the arrival",true,false,3000],["process restarted too",false,true,3000],["control, 600 m",false,false,600]]){
  server({});await resetPhone();
  const lists={A:[...W.world.projects],AA2:[...W.world.projects,{sid:"sid-A2",client:"sid-A",project:"P2",address:"sid-A street, Westmont",days:[]}]};
  const setZones=async(l,t)=>{W.world.projects=lists[l];W.world.link.projects=lists[l].map(p=>p.sid);clock.t=t;LOC.loc.next=async()=>null;await G.syncGeofences();return LOC.loc.regions.map(r=>r.identifier).find(x=>x.includes("sid-A"))};
  const at=(t,ev,id,d)=>burst(t,[[id,ev]],SITES.A,d);
  let z=await setZones("A",T0-H);eq(z,"sid-A",`5a ${name}: zone A`);
  await at(T0,"enter",z,20);if(late)net.force=(_u,i)=>{if(i.method==="POST")throw new TypeError("Network request failed")};await at(T0+H,"exit",z,600);
  const closed=async()=>Object.keys(await S.kvGet(WHO,"zoneClosed",{})).sort();
  if(!late)eq(await closed(),["sid-A"],`5a ${name}: the server closed A`);
  const T=T0+3*H;z=await setZones("AA2",T-MIN);ok(z.includes("sid-A2")&&z.includes("sid-A"),`5a ${name}: zone ${z}`);
  await at(T,"enter",z,20);if(late){net.force=null;await rounds(T+31*MIN,2)}
  eq([await closed(),shifts().at(-1)[1]],[[],null],`5a ${name}: the old answer is cancelled (or not kept), the new shift is open`);
  const E=T+2*H;z=await setZones("A",E-2*MIN);eq(z,"sid-A",`5a ${name}: zone A again`);if(restarted)await restart(E-MIN);net.posts.length=0;
  await at(E,"exit",z,m);await rounds(E+2*MIN,3);
  eq([events(),shifts().at(-1).slice(1)],[["sid-A:exit"],[iso(E),2]],`5a ${name}: the departure is sent and closes the shift, 2 h`);
}
{
  // an arrival elsewhere cancels nothing
  await weekThenA();const c=Object.keys(await S.kvGet(WHO,"zoneClosed",{})).sort();eq(c,["sid-B","sid-C","sid-D"],"5a: B, C, D stay closed after the arrival at A");
}
// ===== 6. order: an exit and an arrival elsewhere reported in the same millisecond =====
for(const online of [true,false]){
  server({});await resetPhone();await sync(T0-H);await wake(T0,"enter",SITES.A);net.posts.length=0;
  await restart(X-1000);net.online=online;await burst(X,[["sid-A","exit"],["sid-C","enter"]],SITES.C,20);net.online=true;await rounds(X+2*MIN,4);
  eq(net.posts.slice(0,3).map(p=>`${p.id}:${p.event}${p.supplement?":position":""}`),["sid-A:exit","sid-A:exit:position","sid-C:enter"],`6 (${online?"online":"offline"}): the arrival never gets between the departure and its position`);
  eq([shifts()[0],shifts().at(-1)[0]],[["sid-A",iso(X),2],"sid-C"],`6 (${online?"online":"offline"}): 2 h at A, C open`);
}
for(const L of [15,40]){
  const r=await compare(`6 Sehar → Uzma after ${L} min`,[[T0,"enter",SITES.A],[X,"exit",SITES.A,600],[X+L*MIN,"enter",SITES.B]]);
  eq(r.shifts.map(s=>[s.sid,s.hours]),[["sid-A",2],["sid-B",null]],`6: 2 h at A, then B (${L} min)`);
}
// ===== 7. one position, a separate distance for each zone; the second measurement is another one =====
{
  await weekThenA();await S.kvSet(WHO,"zoneClosed",{});await restart(X-1000);await burst(X,FOUR,SITES.A,600);
  const pos=net.posts.filter(p=>p.supplement);
  eq([measured,new Set(pos.map(p=>p.fixAt)).size],[1,1],"7: one measurement");
  const near=(id,m)=>Math.abs(pos.find(p=>p.id===id).dist-m)<=15;
  ok(near("sid-A",600)&&near("sid-B",0.06*111195-600)&&near("sid-C",0.07*111195-600)&&near("sid-D",0.08*111195-600),"7: four different distances: "+pos.map(p=>p.dist));
  // an arrival inside a burst: its presence check later never reuses the shared position
  server({});await resetPhone();await sync(T0-H);await restart(T0-1000);
  await burst(T0,[["sid-B","exit"],["sid-A","enter"]],SITES.A,20);
  const first=net.posts.find(p=>p.id==="sid-A"&&p.supplement).fixAt;
  clock.t=T0+4*MIN;LOC.loc.next=async()=>posAt(SITES.A,20,5,first);await G.takeDueDwells();await G.flushEvents();
  eq(net.posts.filter(p=>p.id==="sid-A"&&p.supplement).length,1,"7: the same measurement again is not a second one");
  server({});await resetPhone();await sync(T0-H);await burst(T0+H,[["sid-B","exit"],["sid-A","enter"]],SITES.A,20);
  clock.t=T0+H+4*MIN;LOC.loc.next=async()=>posAt(SITES.A,25,5,T0+H+4*MIN);await G.takeDueDwells();await G.flushEvents();
  eq(net.posts.filter(p=>p.id==="sid-A"&&p.supplement).map(p=>p.fixAt),[T0+H+3000,T0+H+4*MIN],"7: the second measurement has its own time");
}
// ===== 8. background time =====
if(BASE_RUN)failed.push("8: (no background time in this version)");else{
  await weekThenA();await restart(X-1000);EX.bg.on=true;clock.t=X;
  let release;LOC.loc.next=()=>new Promise(r=>{release=r});
  const run=FOUR.map(([id])=>TM.tasks.get("qc-geofence")({data:{eventType:2,region:{identifier:id}}}));
  eq(EX.bg.holds.length,4,"8: each wake holds its own background time before its first await");
  await new Promise(r=>setTimeout(r,30));
  EX.expire(EX.bg.holds[0].id);
  eq(EX.bg.holds.map(h=>h.ended!=null),[true,false,false,false],"8: iOS ending one hold leaves the others");
  release(posAt(SITES.A,600,5,X+3000));await Promise.all(run);
  eq(EX.bg.holds.map(h=>h.reason),["expired","done","done","done"],"8: every hold ends exactly once; the expired one keeps its reason");
  eq(shifts().at(-1),["sid-A",iso(X),2],"8: the departure is delivered");
  EX.bg.holds.length=0;const real=S.addEvent;const d=await SQ.openDatabaseAsync("qc_geo_v1.db");
  await d.execAsync("ALTER TABLE outbox RENAME TO outbox_x");try{await wake(X+H,"enter",SITES.B)}catch{}await d.execAsync("ALTER TABLE outbox_x RENAME TO outbox");
  eq(EX.bg.holds.map(h=>h.reason),["error"],"8: a failing handler ends its hold too");void real;
  EX.bg.refuse=true;EX.bg.holds.length=0;await wake(X+2*H,"enter",SITES.B);eq(shifts().at(-1)[0],"sid-B","8: iOS refuses the time → the event is still handled");
}
// ===== 9. the request is cut off with the process: sent again, once on the server, attempts and backoff as before =====
{
  server({});await resetPhone();await sync(T0-H);await wake(T0,"enter",SITES.A);net.posts.length=0;
  const sent=[];net.force=(_u,i)=>{if(i.method==="POST"){sent.push(JSON.parse(i.body));return new Promise(()=>{})}};
  clock.t=X;LOC.loc.next=async()=>posAt(SITES.A,600,5,X+2000);void TM.tasks.get("qc-geofence")({data:{eventType:2,region:{identifier:"sid-A"}}});
  await new Promise(r=>setTimeout(r,60));net.force=null;
  await restart(X+20*MIN);await flushAt(X+20*MIN);
  eq([sent.length,net.posts[0].eid===sent[0].eid,net.posts[0].attempts],[1,true,0],"9: same event id; a request that never failed is not a failed attempt");
  eq([M.db.t.worker_geo_events.filter(e=>e.event==="exit").length,shifts()],[1,[["sid-A",iso(X),2]]],"9: one departure on the server, 2 h");
  const g=(await (S.diagList?.(WHO)??[])).find(x=>x.eid===sent[0].eid);
  eq([g?.sends,g?.first_send_at,g?.woke_at,g?.fix_at,g?.acked_at],[2,X,X,X+2000,X+20*MIN],"9: diagnostics survived the restart: two started requests, first at the wake");
}
// ===== 10. a retry that is due soon is sent while iOS still gives time; the backoff is the same =====
for(const on of [true,false]){
  server({});await resetPhone();await sync(T0-H);await wake(T0,"enter",SITES.A);net.posts.length=0;EX.bg.on=on;
  let lost=1;net.force=(_u,i)=>{if(i.method==="POST"&&lost-->0)throw new TypeError("Network request failed")};
  const realST=globalThis.setTimeout;const waits=[];
  globalThis.setTimeout=(fn,ms,...a)=>{if(ms>=14000&&ms<=15000){waits.push(ms);return on?realST(()=>{clock.t+=ms;fn(...a)},1):realST(()=>{},0)}return realST(fn,ms,...a)};
  await wake(X,"exit",SITES.A,600);globalThis.setTimeout=realST;net.force=null;
  eq(shifts()[0][1],on?iso(X):null,`10: ${on?"with":"without"} background time the departure ${on?"is delivered after the 15 s backoff":"waits for the next wake, as before"}`);
  if(on&&!BASE_RUN)eq([net.posts[0].attempts,waits.length>0],[1,true],"10: counted as one failed attempt, waited the usual backoff");
}
// ===== 11. diagnostics: no coordinates, no token =====
if(G.gpsDiagnostics){
  await weekThenA();await restart(X-1000);EX.bg.on=true;await burst(X,FOUR,SITES.A,600);
  const txt=await G.gpsDiagnostics();const raw=JSON.stringify(await S.diagList(WHO));
  ok(!/41\.\d|87\.\d|lat|lng|dist/i.test(txt+raw)&&!(txt+raw).includes(TOKEN_A),"11: no coordinates, distances or link token");
  ok(/sid-A.*\n.*saved \+.*position \+/.test(txt)&&/requests 1, confirmed/.test(txt)&&/background: done/.test(txt)&&/start-up report of a far closed zone/.test(txt),"11: readable report\n"+txt);
  const d=await SQ.openDatabaseAsync("qc_geo_v1.db");await d.execAsync("DROP TABLE diag");
  await wake(X+H,"enter",SITES.B);eq(shifts().at(-1)[0],"sid-B","11: broken diagnostics never stop an event");
}
console.log(BASE_RUN?`before GPS-9: ${failed.length} of ${n+0} checks fail:\n - ${failed.map(x=>String(x).split("\n")[0]).join("\n - ")}`:`gps9 device: ${n} checks passed`);
process.exit(0);
