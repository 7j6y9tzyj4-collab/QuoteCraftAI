// PR "GPS noise" (22.12.2026): pure rules + the route scenarios (separate process with module doubles).
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {shiftCovers,enterReviewSkip,ELSEWHERE_HOLD_MS} from "../../lib/geo-core/index.ts";
import {zoneGate,zoneSig,zoneKey,DUP_ENTER_MS,INITIAL_EXIT_MS} from "../../mobile/geoProtocol.ts";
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
eq(zoneGate({event:"exit",at:T-MIN},"exit",T,T-2*MIN),"send","a 'left' after another 'left' seen since the restart → sent (the first may have been false)");
eq(zoneGate({event:"exit",at:T-2*MIN},"exit",T,T-2*MIN),"dup_exit","the remembered start-up report itself (at the restart) → a repeat at that instant dropped");
eq(zoneGate({event:"exit",at:T-3*H},"exit",T,T-2*MIN),"dup_exit","already left before the restart → the start-up 'left' repeats it, dropped");
eq(zoneGate({event:"exit",at:T-3*H},"exit",T+INITIAL_EXIT_MS,T-2*MIN),"send","after the start-up window → sent");
eq(zoneGate({event:"enter",at:T-3*H},"exit",T,T-MIN),"send","60 s after a restart, he was in that zone → a real departure, sent");
eq(zoneGate({event:"exit",at:T-50e3,startup:true},"exit",T,T-MIN),"initial_exit","the start-up report of an unknown zone repeated while the zones settle → dropped");
eq(zoneGate({event:"exit",at:T-4*MIN,startup:true},"exit",T,T-5*MIN),"send","after the zones settled a 'left' of that zone is sent");
eq(zoneGate(undefined,"exit",T,T-2*MIN),"initial_exit","just restarted, never in that zone → start-up report, dropped");
eq(zoneGate(undefined,"exit",T,T-INITIAL_EXIT_MS-MIN),"send","no known state after the start-up window → sent (the server decides)");
eq(zoneGate({event:"enter",at:T-3*H},"enter",T,T-2*MIN),"dup_enter","inside since before the restart → the start-up 'arrived' is dropped");
eq(zoneGate({event:"enter",at:T-3*H},"exit",T,T-2*MIN),"send","inside before the restart and leaving → sent");
console.log(`gps_noise pure: ${n} checks passed`);

const root=fileURLToPath(new URL("../..",import.meta.url));
process.stdout.write(execFileSync(process.execPath,["--import","tsx","tests/route/gps_noise.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"}));
process.stdout.write(execFileSync(process.execPath,["--import","tsx","tests/mobile/gps_noise_device.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/mobile/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"}));
