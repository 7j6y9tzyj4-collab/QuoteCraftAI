// PR "GPS noise" (22.12.2026): pure rules + the route scenarios (separate process with module doubles).
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {shiftCovers,enterReviewSkip,ELSEWHERE_HOLD_MS} from "../../lib/geo-core/index.ts";
import {appVersionOf,arrivedSince,sameSite,isFarNoise,parseConfig,provesClosed,zoneGate,zoneSig,zoneKey,DUP_ENTER_MS,INITIAL_EXIT_MS} from "../../mobile/geoProtocol.ts";
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const T=Date.parse("2026-12-21T14:00:00Z"),H=3600e3,MIN=60e3,iso=t=>new Date(t).toISOString();

// shiftCovers / enterReviewSkip
const sh=[{sid:"s",start_at:iso(T-4*H),end_at:null,start_verified:true}];
eq(shiftCovers(T,sh,["s"]),true,"open shift covers");
eq(shiftCovers(T,sh,["u"]),false,"another site's shift does not cover");
eq(shiftCovers(T-5*H,sh,["s"]),false,"before the start");
eq(shiftCovers(T,[{sid:"s",start_at:iso(T-4*H),end_at:iso(T-H)}],["s"]),false,"ended before");
eq(enterReviewSkip(T,["u"],sh),"elsewhere","arrival elsewhere while a confirmed shift goes on");
eq(enterReviewSkip(T,["s"],sh),"recorded","arrival already recorded");
eq(enterReviewSkip(T,["u"],[{...sh[0],end_at:iso(T+ELSEWHERE_HOLD_MS-MIN)}]),null,"other shift ended soon after → reported");
eq(enterReviewSkip(T,["u"],[{...sh[0],start_verified:false}]),null,"unconfirmed other shift explains nothing");
eq(enterReviewSkip(T,["u"],[]),null,"no shift → reported");
eq(enterReviewSkip(T,[],sh),null,"unknown site → reported");

// zone signature: order-independent
const z=(id,lat=41.8)=>({identifier:id,latitude:lat,longitude:-87.9,radius:150});
eq(zoneSig([z("b,a"),z("c",41.7)]),zoneSig([z("c",41.7),z("a,b")]),"same zones, other order → same signature");
eq(zoneSig([z("a")])===zoneSig([z("a",41.81)]),false,"a moved site → a new signature");
eq(zoneSig([z("a")])===zoneSig([z("a"),z("c")]),false,"a site added → a new signature");
eq(zoneKey("sid-z, sid-a"),"sid-a,sid-z","zone key sorted");

// zone gate: repeats dropped, real crossings sent
const S0=T-2*H;   // zones started long ago
eq(zoneGate(undefined,"enter",T,S0),"send","first arrival");
eq(zoneGate({event:"enter",at:T-5*MIN},"enter",T,S0),"dup_enter","same arrival again within minutes (app opened)");
eq(zoneGate({event:"enter",at:T-DUP_ENTER_MS-MIN},"enter",T,S0),"send","an arrival long after → sent (exit may have been missed)");
eq(zoneGate({event:"exit",at:T-H},"enter",T,S0),"send","back after leaving → sent");
eq(zoneGate({event:"enter",at:T-H},"exit",T,S0),"send","leaving a zone he was in → sent");
eq(zoneGate({event:"exit",at:T-H},"exit",T,S0),"send","a second 'left' later (the first may have been false / unconfirmed) → SENT");
eq(zoneGate({event:"exit",at:T-3*MIN},"exit",T,S0),"send","even minutes later outside a start-up window → sent (the server decides)");
// GPS-9: what the phone knows by itself never drops a departure, also right after a restart
for(const [name,last] of [["nothing (state lost)",undefined],["left before the restart",{event:"exit",at:T-3*H}],["left since the restart",{event:"exit",at:T-MIN}],["an old start-up mark",{event:"exit",at:T-50e3,startup:true}],["inside",{event:"enter",at:T-3*H}]]){
  eq(zoneGate(last,"exit",T,T-2*MIN),"send",`zones restarted, known: ${name} → 'left' sent`);
  eq(zoneGate(last,"exit",T,S0,null,T-2000),"send",`process restarted, known: ${name} → 'left' sent`);
}
// only the server's answer makes a start-up 'left' a candidate, and only until the next arrival
const C={at:T-3*H};
eq(zoneGate({event:"exit",at:T-3*H},"exit",T,S0,C,T-2000),"check_far","process restarted, the server closed the zone → held for its position");
eq(zoneGate(undefined,"exit",T,T-2*MIN,C),"check_far","zones restarted, the server closed the zone → held for its position");
eq(zoneGate({event:"exit",at:T-3*H},"exit",T,S0,C,T-INITIAL_EXIT_MS-MIN),"send","long after the start → sent at once");
eq(zoneGate({event:"enter",at:T-H},"exit",T,S0,C,T-2000),"send","arrived there since → sent at once");
eq(zoneGate({event:"enter",at:T-3*H},"enter",T,T-2*MIN),"dup_enter","inside since before the restart → the start-up 'arrived' is dropped");
eq([["a","a,b"],["b,a","a"],["a,b","b,c"],["a","b"],["ab","a"],["",""]].map(([x,y])=>sameSite(x,y)),[true,true,true,false,false,false],"zones of one place share a project id");
eq([arrivedSince({"a,b":{event:"enter",at:T}},"a",T-H),arrivedSince({"a,b":{event:"enter",at:T-2*H}},"a",T-H),arrivedSince({"a,b":{event:"exit",at:T}},"a",T-H),arrivedSince({c:{event:"enter",at:T}},"a",T-H)],[true,false,false,false],"arrived at the place since, under any of its zone ids");
const cfg=parseConfig({mode:"shadow",delivery:"two_step",params:{freshSec:120,maxAccM:65}}),smp=(dist,acc=10,fixAt=T+3000)=>({dist,acc,fixAt});
eq([smp(5000),smp(600),smp(941),smp(2005),smp(5000,200),smp(5000,10,T-H),null].map(x=>isFarNoise(x,T,T+4000,cfg,150)),[true,false,false,false,false,false,false],"noise only by a fresh, accurate position far away");
eq([{ok:true,hours:2},{ok:true,closedForReview:true},{ok:true,orphanExit:true},{ok:true,ignored:"no open shift here"}].map(provesClosed),[true,true,true,true],"answers that prove no open shift");
eq([{ok:true},{ok:true,awaiting:true},{ok:true,review:true},{ok:true,supplemented:true},{ok:true,shadow:true},{ok:true,ignored:"exit while the phone is inside the site zone"},{ok:true,ignored:"event older than the open shift"},{ok:true,ignored:"duplicate event"},{ok:true,ignored:"older than a day"},{ok:false,hours:2},null].map(provesClosed),Array(11).fill(false),"answers that prove nothing");
eq([appVersionOf("1.0.0","26"),appVersionOf("1.0.0",""),appVersionOf("1.0.0","2(6)"),appVersionOf("10.20.30.40","12345")],["1.0.0+26-gps1","1.0.0-gps1","1.0.0-gps1","10.20.30.40-gps1"],"build number in the app version, never longer than the server accepts");
console.log(`gps_noise pure: ${n} checks passed`);

const root=fileURLToPath(new URL("../..",import.meta.url));
process.stdout.write(execFileSync(process.execPath,["--import","tsx","tests/route/gps_noise.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"}));
process.stdout.write(execFileSync(process.execPath,["--import","tsx","tests/mobile/gps_noise_device.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/mobile/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"}));
