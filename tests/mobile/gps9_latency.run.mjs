// GPS-9: how long a real departure waits when iOS has restarted the app and reports four zones at once.
// Virtual time: a position takes 3 s, every request 0.8 s, and iOS suspends the app after a time budget; the next wake is an hour later.
// GPS9_BASE=1 prints the figures for the code before GPS-9 (no assertions).
import assert from "node:assert/strict";
const BASE_RUN=process.env.GPS9_BASE==="1";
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


const realST=globalThis.setTimeout,realCT=globalThis.clearTimeout;
let timers=[],tid=1;const later=(fn,ms)=>{const x={id:tid++,at:clock.t+Math.max(0,ms||0),fn};timers.push(x);return x.id};
const settle=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r))};
/** run virtual time up to `end`; a suspended app runs nothing (its timers fire late, as on iOS) */
async function advance(end){for(;;){await settle();timers.sort((a,b)=>a.at-b.at);const x=timers[0];if(!x||x.at>end)break;timers.shift();clock.t=Math.max(clock.t,x.at);x.fn()}clock.t=end;await settle()}
const LAT=0.8e3,FIX=3e3;let posts=[];let zero=0;
globalThis.fetch=(url,init={})=>{const u=String(url);const isPost=init.method==="POST"&&u.includes("/api/worker-geo");
  if(!u.includes("/api/worker-geo"))return Promise.resolve(new Response('{"ok":true}',{status:200}));
  if(isPost)posts.push({at:clock.t-zero,...JSON.parse(init.body)});
  return new Promise((res,rej)=>later(()=>{(isPost?R.POST(new NextRequest(u,{method:"POST",body:init.body})):R.GET(new NextRequest(u))).then(res,rej)},LAT))};
const posAt=(m,t)=>({coords:{latitude:SITES.A.lat+m/111195,longitude:SITES.A.lng,accuracy:5},timestamp:t});
let where=20,measured=0;let open=0,onlyOne=false;
// onlyOne: of several simultaneous position requests just one is answered (what both phones showed on 21–23 Dec 2026)
LOC.loc.next=()=>{measured++;if(onlyOne&&open>0)return new Promise(()=>{});open++;return new Promise(r=>later(()=>{open--;r(posAt(where,clock.t))},FIX))};
SITES.B={sid:"sid-B",lat:41.86,lng:-87.9};SITES.C={sid:"sid-C",lat:41.87,lng:-87.9};SITES.D={sid:"sid-D",lat:41.88,lng:-87.9};
M.reset(true);delete process.env.GEO_V2_MODE;
W.world.projects=Object.values(SITES).map(s=>({sid:s.sid,client:s.sid,project:"P",address:`${s.sid} street, Westmont`,days:[]}));W.world.today=[];
for(const s of Object.values(SITES))M.db.t.geo_cache.push({address:`${s.sid} street, westmont`.toLowerCase(),lat:s.lat,lng:s.lng});
M.db.t.worker_links.push({token:TOKEN_A,user_id:OWNER,worker:"W",geo_device:null,last_orphan_at:null});
W.world.link={token:TOKEN_A,user_id:OWNER,worker:"W",rate:30,projects:Object.values(SITES).map(s=>s.sid),revoked:false,expo_token:"x"};
SS.store.set("qc_worker_token",TOKEN_A);
globalThis.setTimeout=(fn,ms,...a)=>later(()=>fn(...a),ms);globalThis.clearTimeout=id=>{timers=timers.filter(x=>x.id!==id)};
const fire=(id,ev)=>void TM.tasks.get("qc-geofence")({data:{eventType:ev==="enter"?1:2,region:{identifier:id}}});
const act=async(p,ms)=>{void p;await advance(clock.t+ms)};
await act(G.syncGeofences(),60e3);
let copy=100;const res={};
for(const [name,budget,one] of [["every position request answered, app alive 28 s",28e3,false],["one request answered, app alive 28 s",28e3,true],["one request answered, app alive 10 s",10e3,true]]){
  // a normal day before: B, C, D visited and closed, then arrival at A
  for(const s of ["B","C","D"]){where=(SITES[s].lat-SITES.A.lat)*111195+20;fire(SITES[s].sid,"enter");await advance(clock.t+30*60e3);where+=600;fire(SITES[s].sid,"exit");await advance(clock.t+30*60e3)}
  where=20;fire("sid-A","enter");await advance(clock.t+2*3600e3);
  onlyOne=false;timers=[];G=await import(`../../mobile/geo.ts?process=${++copy}`);await settle();
  zero=clock.t;posts=[];measured=0;where=600;open=0;onlyOne=one;
  for(const [i,id] of ["sid-B","sid-C","sid-D","sid-A"].entries()){void i;fire(id,"exit")}
  await advance(zero+budget);
  const closedNow=()=>M.db.t.worker_shifts.filter(s=>s.sid==="sid-A").at(-1).end_at;
  let done=null;const seen=posts.filter(p=>p.id==="sid-A"&&p.supplement)[0];if(closedNow()&&seen)done=(seen.at+LAT)/1000;
  res[name]={closedAfterSec:done,requests:posts.length,positions:measured};
  // iOS gives no more time: nothing runs until the next wake, an hour later
  onlyOne=false;const frozen=timers;timers=[];clock.t=zero+3600e3;timers=frozen;void G.flushEvents();await advance(clock.t+3*3600e3);
  if(!done)res[name].closedAfterSec=closedNow()?"only at the next wake":"never (its position never came)";
  if(!closedNow()){assert.ok(BASE_RUN,"closed in the end");where=600;fire("sid-A","exit");await advance(clock.t+60e3)}
}
const line=Object.entries(res).map(([k,v])=>`${k}: departure confirmed after ${typeof v.closedAfterSec==="number"?v.closedAfterSec.toFixed(1)+" s":v.closedAfterSec}, ${v.requests} requests, ${v.positions} positions`).join("\n  ");
if(!BASE_RUN){for(const v of Object.values(res)){assert.ok(typeof v.closedAfterSec==="number"&&v.closedAfterSec<=8,JSON.stringify(res));assert.deepEqual([v.requests,v.positions],[2,1],JSON.stringify(res))}}
console.log(`${BASE_RUN?"before GPS-9":"gps9 latency (virtual time, four zones reported at once)"}\n  ${line}`);
void realST;void realCT;process.exit(0);
