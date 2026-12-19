// GPS-1: phone delivery protocol (mobile/geoProtocol.ts) — config, distance samples without coordinates, 409 codes, backoff, send order, dwell, health.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const P=await import("../../mobile/geoProtocol.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};
const t0=Date.parse("2026-12-19T13:50:00Z");

// --- server config ---
eq(P.parseConfig({mode:"shadow",delivery:"two_step",params:{freshSec:120,maxAccM:65,dwellMinSec:180,dwellMaxSec:300}}).delivery,"two_step","shadow + two_step → two-step delivery");
eq(P.parseConfig({mode:"off",delivery:"with_fix",params:{freshSec:300,maxAccM:200}}),{mode:"off",delivery:"with_fix",freshSec:300,maxAccM:200,dwellMinSec:180,dwellMaxSec:300},"off → one complete request with the old limits");
eq(P.parseConfig({regions:[]}).delivery,"with_fix","old server (no mode) → one complete request");
eq(P.parseConfig(null).mode,"unknown","no answer → unknown, safe default");
eq(P.parseConfig({mode:"off",delivery:"two_step"}).delivery,"with_fix","two_step is never used while the server is off");
eq(P.parseConfig({mode:"shadow",delivery:"two_step",params:{maxAccM:99999}}).maxAccM,65,"out-of-range limits → defaults");
eq(P.parseRegions({regions:[{id:"a",lat:41.8,lng:-87.9,radius:120},{id:"",lat:1,lng:1,radius:1},{id:"b",lat:"x",lng:1,radius:1}]}).map(r=>r.id),["a"],"only valid zones");
eq(P.parseRegions({regions:Array.from({length:25},(_,i)=>({id:"z"+i,lat:41,lng:-87,radius:120}))}).length,20,"≤ 20 zones (iOS)");

// --- samples: a distance, never coordinates ---
const site={lat:41.8,lng:-87.9};
const pos=(m,acc,t)=>({latitude:site.lat+m/111195,longitude:site.lng,accuracy:acc,timestamp:t});
const s=P.toSample(pos(118,10,t0),site);
eq([s.dist,s.acc,s.fixAt],[118,10,t0],"118 m ± 10 → distance sample");
ok(!Object.keys(s).some(k=>/lat|lng|lon/i.test(k)),"sample has no coordinates");
eq(P.toSample(pos(50,null,t0),site),null,"no accuracy → no sample");
eq(P.toSample(pos(50,2000,t0),site),null,"accuracy worse than 1.5 km → no sample");
eq(P.toSample(pos(50,10,t0),null),null,"unknown site → no sample");
const cfg=P.parseConfig({mode:"shadow",delivery:"two_step",params:{freshSec:120,maxAccM:65}});
ok(P.usable(s,t0+60e3,t0+60e3,cfg),"fresh and accurate → usable");
ok(!P.usable(s,t0+3*60e3,t0+3*60e3,cfg),"3 min apart → not usable");
ok(!P.usable({...s,acc:80},t0,t0,cfg),"± 80 m → not usable in shadow");

// --- payloads ---
const ev=P.eventBody({id:"sid-1",event:"enter",eid:"e1",firedAt:t0,live:true,appVersion:"1.0.0-gps1"});
eq(ev,{id:"sid-1",event:"enter",eid:"e1",at:new Date(t0).toISOString(),firedAt:t0,live:true,appVersion:"1.0.0-gps1"},"two-step primary: bare, at = firedAt");
const evf=P.eventBody({id:"sid-1",event:"exit",eid:"e2",firedAt:t0,live:true,appVersion:"1.0.0-gps1",sample:s});
eq([evf.dist,evf.acc,evf.fixAt],[118,10,t0],"with_fix primary carries the sample");
const fx=P.fixBody({id:"sid-1",event:"enter",eid:"e1",appVersion:"1.0.0-gps1",sample:s});
eq([fx.supplement,fx.eid,fx.id,fx.event],[true,"e1","sid-1","enter"],"supplement keeps the event identity");
assert.throws(()=>P.assertNoCoords({lat:1}),/coordinates/);n++;
assert.throws(()=>P.assertNoCoords({longitude:1}),/coordinates/);n++;
P.assertNoCoords({dist:1,acc:2,fixAt:3,site_ref:"x"});n++;

// --- server answers (G1: 409 told apart by code) ---
eq(P.classify(200,{ok:true,awaiting:true}),"ack","held by the server → delivered");
eq(P.classify(200,{ok:true,review:true}),"ack","owner review → delivered");
eq(P.classify(200,{ok:true,ignored:"duplicate event"}),"ack","duplicate → delivered");
eq(P.classify(409,{error:"event not received yet",code:"primary_missing"}),"wait_primary","primary missing → retry after the primary");
eq(P.classify(409,{error:"event still being processed",code:"primary_pending"}),"wait_primary","primary pending → retry");
eq(P.classify(409,{error:"event identity mismatch",code:"identity_mismatch"}),"quarantine","identity mismatch → quarantine, never retried forever");
eq(P.classify(409,{error:"event identity mismatch"}),"quarantine","…also from a server without codes");
eq(P.classify(429,{}),"retry","429 → retry");eq(P.classify(503,{}),"retry","503 → retry");eq(P.classify(500,{}),"retry","500 → retry");
eq(P.classify(null,null),"retry","network error → retry");
for(const st of [400,403,404,422,426])eq(P.classify(st,{error:"x"}),"quarantine",`${st} → quarantine`);

// --- backoff and order ---
eq([0,1,2,7,8,30].map(P.backoffMs),[15e3,30e3,60e3,1800e3,3600e3,3600e3],"bounded backoff");
const row=(eid,kind,c,extra={})=>({rowid:c,eid,kind,body:{},attempts:0,nextAt:0,state:"pending",createdAt:c,...extra});
eq(P.sendable([row("a","fix",2),row("a","event",1),row("b","event",3)],10).map(r=>r.kind+r.eid),["eventa","eventb"],"a fix waits for its own event");
eq(P.sendable([row("a","fix",2),row("b","event",3)],10).map(r=>r.kind+r.eid),["fixa","eventb"],"event acknowledged → its fix goes");
eq(P.sendable([row("a","event",1,{nextAt:99}),row("b","event",2,{state:"quarantine"})],10).length,0,"not due / quarantined → not sent");

// --- dwell ---
const c2=P.parseConfig({mode:"shadow",delivery:"two_step",params:{dwellMinSec:180}});
eq(P.dwellDue({eid:"a",id:"s",firstFixAt:t0+5e3,firedAt:t0},t0+60e3,c2),"wait","1 min → wait");
eq(P.dwellDue({eid:"a",id:"s",firstFixAt:t0+5e3,firedAt:t0},t0+4*60e3,c2),"now","4 min → take it");
eq(P.dwellDue({eid:"a",id:"s",firstFixAt:null,firedAt:t0},t0+11*60e3,c2),"expired","after 10 min → too late for the server window");

// --- health ---
let h=P.emptyHealth("2026-12-19");
h=P.noteFix(h,t0,{dist:30,acc:5,fixAt:t0+12e3});h=P.noteFix(h,t0,{dist:30,acc:5,fixAt:t0+45e3});h=P.noteFix(h,t0,null);h=P.noteFix(h,t0,{dist:30,acc:5,fixAt:t0-60e3});
eq([h.fixes,h.slowFix,h.missingFix,h.fixDelaySumMs],[2,1,2,57e3],"fix latency: 12 s ok, 45 s slow, none / cached-before-wake = missing");

// --- the phone code never stores coordinates ---
{
  const geo=readFileSync(new URL("../../mobile/geo.ts",import.meta.url),"utf8");
  const store=readFileSync(new URL("../../mobile/geoStore.ts",import.meta.url),"utf8");
  ok(/assertNoCoords\(body\)/.test(store),"every queued body is checked for coordinates");
  ok(!/enqueue\([^)]*coords/.test(geo)&&!/latitude:\s*p\.coords\.latitude[^;]*enqueue/.test(geo),"positions are not queued");
  ok(/sendLegacyQueue/.test(geo)&&/deleteItemAsync\(LEGACY_QUEUE_KEY/.test(geo),"the old coordinate queue is sent once and deleted");
  ok(/appVersion=\$\{encodeURIComponent\(APP_VERSION\)\}/.test(geo),"zones requested with appVersion (new answer)");
  ok(!/^\s*import .*react-native/m.test(readFileSync(new URL("../../mobile/geoProtocol.ts",import.meta.url),"utf8")),"protocol module has no native imports");
}
console.log(`GPS-1 phone protocol: ${n} checks passed (config/off fallback, distance-only samples, payloads, 409 codes, backoff, send order, dwell, fix latency, no coordinates)`);
