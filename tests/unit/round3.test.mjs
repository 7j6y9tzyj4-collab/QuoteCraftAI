// tsx tests/unit/round3.test.mjs — regression tests for audit round 3 (offline, no DB)
import assert from "node:assert/strict";
const {deviceHash,parseFix,arrivalCheck,distM}=await import("../../lib/geoCheck.ts");
const {rateState}=await import("../../lib/rateCore.ts");
const {expoClaim}=await import("../../lib/pushClaim.ts");
const {pickPortalLink}=await import("../../lib/clientLinkPick.ts");
let n=0;const t=(cond,msg)=>{assert.ok(cond,msg);n++};

// --- (3) device binding stores only a hash; junk ids are refused
const h=deviceHash("abcdef0123456789-device");
t(/^[0-9a-f]{64}$/.test(h),"hash is sha256 hex");
t(deviceHash("abcdef0123456789-device")===h,"hash is stable");
t(deviceHash("abcdef0123456789-devicf")!==h,"different device → different hash");
for(const bad of ["","short",null,undefined,123,"has space in it 1234","x".repeat(65),"<script>alert(1)</script>"])t(deviceHash(bad)==="",`bad device id refused: ${String(bad).slice(0,12)}`);

// --- (4) coordinates: validation + arrival distance check
t(parseFix({lat:"41.9",lng:"-87.8",acc:"20"})?.lat===41.9,"numeric strings accepted");
for(const bad of [{lat:91,lng:0},{lat:0,lng:0},{lat:"x",lng:1},{lat:41,lng:-87,acc:5000},{lat:41,lng:-87,acc:-1},{lat:41},{},null,{lat:NaN,lng:1},{lat:Infinity,lng:1}])t(parseFix(bad)===null,`bad fix refused: ${JSON.stringify(bad)}`);
const site={lat:41.9300,lng:-87.8400};
t(arrivalCheck(parseFix({lat:41.9302,lng:-87.8401,acc:15}),site,120).ok,"on site → ok");
t(arrivalCheck(parseFix({lat:41.9335,lng:-87.8400,acc:30}),site,120).ok,"~390 m (late event / GPS drift) → ok");
const far=arrivalCheck(parseFix({lat:41.88,lng:-87.63,acc:10}),site,120);
t(!far.ok&&far.dist>15000,"18 km away (spoofed / wrong site) → rejected");
t(arrivalCheck(parseFix({lat:41.95,lng:-87.84,acc:2000}),site,120).ok===true,"accuracy 2 km → treated as no fix (not rejected)");
t(arrivalCheck(null,site,120).ok&&arrivalCheck(parseFix({lat:41.9,lng:-87.8}),null,120).ok,"old app (no fix) / no geocode → not blocked");
t(Math.abs(distM({lat:0,lng:0},{lat:0,lng:1})-111195)<5,"haversine sanity");

// --- (7) rate limit: DB error is reported as error (caller decides), never silently "ok"
t(await rateState(async()=>({data:true,error:null}))==="ok","allowed");
t(await rateState(async()=>({data:false,error:null}))==="limited","limited");
t(await rateState(async()=>({data:null,error:{message:"db down"}}))==="error","rpc error → error");
t(await rateState(async()=>{throw new Error("network")})==="error","exception → error");

// --- (1) Expo push token: another account cannot take over a phone's token
t(expoClaim(null,"A","h1")==="insert","new token");
t(expoClaim({user_id:"A",sub:{expo:"x",device:"h1"}},"A","")==="refresh","same account refresh");
t(expoClaim({user_id:"A",sub:{expo:"x",device:"h1"}},"B","h2")==="conflict","other account, other phone → conflict");
t(expoClaim({user_id:"A",sub:{expo:"x",device:"h1"}},"B","")==="conflict","other account, no device → conflict");
t(expoClaim({user_id:"A",sub:{expo:"x"}},"B","h1")==="conflict","legacy row without device → conflict");
t(expoClaim({user_id:"A",sub:{expo:"x",device:"h1"}},"B","h1")==="rebind","same phone signed into another account → allowed");

// --- (2) client portal link: legacy (name-only) link never moves to another client
const now=Date.parse("2026-12-10T12:00:00Z");
const rows=[
  {token:"legacy-chris",data:{client:"Chris"}},
  {token:"id-c1",data:{client:"Chris",clientId:"c1"}},
  {token:"revoked",data:{client:"Ann",clientId:"c9"},revoked_at:"2026-12-01T00:00:00Z"},
  {token:"expired",data:{client:"Bob"},expires_at:"2026-01-01T00:00:00Z"},
];
t(pickPortalLink(rows,"c1","Chris",2,now)?.token==="id-c1","own link by clientId");
t(pickPortalLink(rows,"c2","Chris",2,now)===undefined,"second 'Chris' does NOT get the legacy or the other Chris link");
t(pickPortalLink(rows,"c2","Chris",1,now)?.token==="legacy-chris","unique name → legacy link adopted");
t(pickPortalLink(rows,null,"chris ",1,now)?.token==="legacy-chris","legacy project, unique name → legacy link");
t(pickPortalLink(rows,null,"Chris",2,now)===undefined,"legacy project, ambiguous name → new link");
t(pickPortalLink(rows,"c9","Ann",1,now)===undefined,"revoked link never reused");
t(pickPortalLink(rows,null,"Bob",1,now)===undefined,"expired link never reused");
t(pickPortalLink([{token:"x",data:{client:"Chris",clientId:"c1"}}],"c2","Chris",1,now)===undefined,"link with another clientId never taken even when name is unique");

console.log(`round3: ${n} checks passed (device hash, coordinates, rate-limit errors, Expo token claim, portal link pick)`);
