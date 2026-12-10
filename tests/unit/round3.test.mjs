// tsx tests/unit/round3.test.mjs — regression tests for audit round 3 (offline, no DB)
import assert from "node:assert/strict";
const {deviceHash,parseFix,distM}=await import("../../lib/geoCheck.ts");
const {rateState}=await import("../../lib/rateCore.ts");
const {pickPortalLink}=await import("../../lib/clientLinkPick.ts");
let n=0;const t=(cond,msg)=>{assert.ok(cond,msg);n++};

// --- (3) device binding stores only a hash; junk ids are refused
const h=deviceHash("abcdef0123456789-device");
t(/^[0-9a-f]{64}$/.test(h),"hash is sha256 hex");
t(deviceHash("abcdef0123456789-device")===h,"hash is stable");
t(deviceHash("abcdef0123456789-devicf")!==h,"different device → different hash");
for(const bad of ["","short",null,undefined,123,"has space in it 1234","x".repeat(65),"<script>alert(1)</script>"])t(deviceHash(bad)==="",`bad device id refused: ${String(bad).slice(0,12)}`);

// --- (4) coordinates: validation + arrival check (verified / unverified / rejected) — see round4.test for thresholds
t(parseFix({lat:"41.9",lng:"-87.8",acc:"20"})?.lat===41.9,"numeric strings accepted");
for(const bad of [{lat:91,lng:0,acc:5},{lat:0,lng:0,acc:5},{lat:"x",lng:1,acc:5},{lat:41,lng:-87,acc:5000},{lat:41,lng:-87,acc:-1},{lat:41,acc:5},{},null,{lat:NaN,lng:1,acc:5},{lat:Infinity,lng:1,acc:5},{lat:41,lng:-87}])t(parseFix(bad)===null,`bad fix refused: ${JSON.stringify(bad)}`);
t(Math.abs(distM({lat:0,lng:0},{lat:0,lng:1})-111195)<5,"haversine sanity");

// --- (7) rate limit: DB error is reported as error (caller decides), never silently "ok"
t(await rateState(async()=>({data:true,error:null}))==="ok","allowed");
t(await rateState(async()=>({data:false,error:null}))==="limited","limited");
t(await rateState(async()=>({data:null,error:{message:"db down"}}))==="error","rpc error → error");
t(await rateState(async()=>{throw new Error("network")})==="error","exception → error");
for(const odd of [null,undefined,"true",1,0,{},[]])t((await rateState(async()=>({data:odd,error:null})))==="error",`unexpected rpc answer ${JSON.stringify(odd)} → error (never allowed)`);

// --- (2) client portal link: no automatic rebinding of old public tokens
const now=Date.parse("2026-12-10T12:00:00Z");
const rows=[
  {token:"legacy-chris",data:{client:"Chris"}},
  {token:"id-c1",data:{client:"Chris",clientId:"c1"}},
  {token:"revoked",data:{client:"Ann",clientId:"c9"},revoked_at:"2026-12-01T00:00:00Z"},
  {token:"expired",data:{client:"Bob"},expires_at:"2026-01-01T00:00:00Z"},
];
t(pickPortalLink(rows,"c1","Chris",now)?.token==="id-c1","own link by clientId");
t(pickPortalLink(rows,"c2","Chris",now)===undefined,"another 'Chris' (new client, same name) gets a NEW link — never the legacy or c1 link");
t(pickPortalLink(rows,null,"chris ",now)?.token==="legacy-chris","project without clientId → its own legacy link (still unpinned)");
t(pickPortalLink(rows,"c9","Ann",now)===undefined,"revoked link never reused");
t(pickPortalLink(rows,null,"Bob",now)===undefined,"expired link never reused");
t(pickPortalLink([{token:"x",data:{client:"Chris",clientId:"c1"}}],null,"Chris",now)===undefined,"pinned link is never handed out by name");

console.log(`round3: ${n} checks passed (device hash, coordinate parsing, rate-limit answers, portal link pick)`);
