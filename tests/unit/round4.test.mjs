// tsx tests/unit/round4.test.mjs — regression tests for audit round 4 (offline, no DB)
import assert from "node:assert/strict";
const {processInbox,applyRows,presentIn}=await import("../../lib/inboxApply.ts");
const {parseFix,arrivalCheck,VERIFY_MARGIN_M,REJECT_MARGIN_M}=await import("../../lib/geoCheck.ts");
let n=0;const t=(c,m)=>{assert.ok(c,m);n++};

// ============ (1) helper inbox: no loss, no duplicates ============
// In-memory fakes of the account (cloud) and of worker_inbox with the SQL semantics of claim/finish/release.
function world(){
  const proj=[{id:"P1",client:"Chris",project:"Kitchen",receipts:[],workLog:[],crew:[],photos:[]}];
  const db={cloud:JSON.parse(JSON.stringify(proj)),local:JSON.parse(JSON.stringify(proj)),
    inbox:[
      {id:"h1",token:"T",worker:"Andriy",sid:"P1",kind:"hours",payload:{date:"2026-12-10",hours:8},created_at:"2026-12-10T20:00:00Z",applied:false,claimed:0},
      {id:"r1",token:"T",worker:"Andriy",sid:"P1",kind:"receipt",payload:{id:"R-1",amount:42.5,store:"HD",date:"12/10/2026"},created_at:"2026-12-10T20:01:00Z",applied:false,claimed:0},
      {id:"p1",token:"T",worker:"Andriy",sid:"P1",kind:"photo",payload:{path:"x.jpg",date:"2026-12-10"},created_at:"2026-12-10T20:02:00Z",applied:false,claimed:0},
      {id:"o1",token:"T",worker:"Andriy",sid:"GONE",kind:"hours",payload:{hours:1},created_at:"2026-12-10T20:03:00Z",applied:false,claimed:0},
    ],clock:1_000_000};
  const LEASE=600_000;
  const deps=(over={})=>({
    claim:async()=>db.inbox.filter(r=>!r.applied&&(!r.claimed||r.claimed<db.clock-LEASE)).map(r=>{r.claimed=db.clock;return r}),
    current:()=>db.local,
    save:async(next)=>{db.local=next;db.cloud=JSON.parse(JSON.stringify(next));return true},
    cloud:async()=>JSON.parse(JSON.stringify(db.cloud)),
    finish:async(ids)=>{for(const r of db.inbox)if(ids.includes(r.id)&&!r.applied){r.applied=true;r.claimed=0}return true},
    release:async(ids)=>{for(const r of db.inbox)if(ids.includes(r.id)&&!r.applied)r.claimed=0},
    helpers:{newId:(()=>{let i=0;return()=>"w"+(++i)})(),today:()=>"12/10/2026",payer:()=>undefined,rateOf:()=>35,now:()=>"2026-12-10T21:00:00Z"},
    ...over});
  const count=(p)=>({h:p.workLog.length,r:p.receipts.length,ph:p.photos.length});
  return {db,deps,count};
}
// a) happy path
{ const {db,deps,count}=world();const r=await processInbox(deps());
  t(r.applied.length===3&&!r.error,"happy path: 3 applied");
  t(JSON.stringify(count(db.cloud[0]))===JSON.stringify({h:1,r:1,ph:1}),"cloud has 1 hours, 1 receipt, 1 photo");
  t(db.inbox.find(x=>x.id==="o1").applied===false&&db.inbox.find(x=>x.id==="o1").claimed===0,"row for a missing project is NOT marked applied and is released (not lost)");
  const again=await processInbox(deps());t(again.applied.length===0,"second run: nothing new");
  t(JSON.stringify(count(db.cloud[0]))===JSON.stringify({h:1,r:1,ph:1}),"no duplicates after second run"); }
// b) internet lost during save (throws) → nothing marked applied, all released, retry later succeeds once
{ const {db,deps,count}=world();
  const r=await processInbox(deps({save:async()=>{throw new Error("Failed to fetch")}}));
  t(r.applied.length===0&&r.returned.length===4&&r.error,"offline save: nothing applied, all returned");
  t(db.inbox.every(x=>!x.applied&&!x.claimed),"offline save: all rows unapplied and released");
  t(count(db.cloud[0]).h===0,"offline save: cloud untouched");
  const r2=await processInbox(deps());t(r2.applied.length===3,"retry after reconnect applies all");
  t(JSON.stringify(count(db.cloud[0]))===JSON.stringify({h:1,r:1,ph:1}),"retry: exactly once"); }
// c) CAS conflict not resolved (save returns false) → nothing applied, released
{ const {db,deps}=world();
  const r=await processInbox(deps({save:async()=>false}));
  t(r.applied.length===0&&db.inbox.every(x=>!x.applied&&!x.claimed),"CAS failure: nothing applied, all released"); }
// d) app closed after save, before finish (no finish, no release) → lease expires → next run sees entries already present → marks applied, no duplicate
{ const {db,deps,count}=world();
  await processInbox(deps({finish:async()=>{throw new Error("app killed")},release:async()=>{throw new Error("app killed")}}));
  t(count(db.cloud[0]).h===1&&db.inbox.filter(x=>x.applied).length===0,"crash before finish: saved but not marked");
  const early=await processInbox(deps());t(early.applied.length===0,"lease still active: other device / quick retry gets nothing");
  db.clock+=601_000;
  const r=await processInbox(deps());
  t(r.applied.length===3,"after lease expiry: rows confirmed and marked");
  t(JSON.stringify(count(db.cloud[0]))===JSON.stringify({h:1,r:1,ph:1}),"after crash + retry: still exactly one of each"); }
// e) save "succeeds" but the account does not contain the entry (overwritten by another device) → not marked applied
{ const {db,deps}=world();
  const r=await processInbox(deps({cloud:async()=>JSON.parse(JSON.stringify([{...db.cloud[0],workLog:[],receipts:[],photos:[]}]))}));
  t(r.applied.length===0&&db.inbox.every(x=>!x.applied),"entries missing in cloud after save → nothing marked applied"); }
// f) verification read fails → nothing marked
{ const {db,deps}=world();const r=await processInbox(deps({cloud:async()=>null}));
  t(r.applied.length===0&&db.inbox.every(x=>!x.applied&&!x.claimed),"cannot verify → released"); }
// g) receipt without payload.id: applying twice keeps one (id falls back to the inbox row id)
{ const rows=[{id:"rx",token:"T",worker:"A",sid:"P",kind:"receipt",payload:{amount:1},created_at:"x"}];
  const h={newId:()=>"n",today:()=>"t",payer:()=>undefined,rateOf:()=>0};
  const a=applyRows([{id:"P",receipts:[],workLog:[],crew:[],photos:[]}],rows,h);const b=applyRows(a.next,rows,h);
  t(b.next[0].receipts.length===1&&presentIn(b.next,rows[0]),"receipt without own id is idempotent"); }

// ============ (3) GPS: verified / unverified / rejected ============
const site={lat:41.9300,lng:-87.8400};const AT=Date.parse("2026-12-10T14:00:00Z");
const fx=(lat,lng,acc,ageMs=0)=>parseFix({lat,lng,acc,fixAt:AT-ageMs});
t(parseFix({lat:41.9,lng:-87.8})===null,"fix without accuracy is not trusted");
let a=arrivalCheck(fx(41.9301,-87.8401,15),site,120,AT);t(a.ok&&a.verified,"fresh accurate fix on site → verified");
a=arrivalCheck(null,site,120,AT);t(a.ok&&!a.verified,"no coordinates (old app / iOS gave none) → accepted, unverified");
a=arrivalCheck(fx(41.9301,-87.8401,15,10*60e3),site,120,AT);t(a.ok&&!a.verified,"10-min-old fix (offline queue) → accepted, unverified");
a=arrivalCheck(fx(41.9301,-87.8401,350),site,120,AT);t(a.ok&&!a.verified,"inaccurate fix (350 m) → accepted, unverified");
a=arrivalCheck(fx(41.9330,-87.8400,20),site,120,AT);t(a.ok&&!a.verified&&a.dist>120+20+VERIFY_MARGIN_M,"~330 m away (between thresholds) → accepted, unverified");
a=arrivalCheck(fx(41.95,-87.84,20),site,120,AT);t(!a.ok&&a.dist>120+20+REJECT_MARGIN_M,"2.2 km away with fresh accurate fix → rejected");
a=arrivalCheck(fx(34.0522,-118.2437,10,10*60e3),site,120,AT);t(a.ok&&!a.verified,"far but STALE fix → not rejected (offline event), only unverified");
a=arrivalCheck(fx(41.9301,-87.8401,15),null,120,AT);t(a.ok&&!a.verified,"site not geocoded → unverified");

// ============ (2) portal: records with a clientId are never shown through an old (unpinned) link ============
const {belongs:bel}=await import("../../lib/clientPortalRules.ts");
const legacy={id:null,ambiguous:false},pinned={id:"c2",ambiguous:false};
t(!bel({client:"Chris",clientId:"c1"},legacy,"Chris"),"old link 'Chris' does NOT show a record pinned to a client");
t(bel({client:"Chris"},legacy,"Chris"),"old link shows unpinned records with the same name");
t(!bel({client:"Chris",clientId:"c1"},pinned,"Chris"),"new 'Chris' (c2) does not see c1's records");
t(bel({client:"Chris",clientId:"c2"},pinned,"Chris"),"pinned link sees its own records");
t(!bel({client:"Chris"},pinned,"Chris"),"pinned link does not see unpinned records of a namesake");
t(!bel({client:""},{id:null,ambiguous:true},""),"empty name → nothing");

console.log(`round4: ${n} checks passed (inbox no-loss: offline / CAS failure / crash before finish / overwritten save / verify failure; GPS verified-unverified-rejected; portal pinning)`);
