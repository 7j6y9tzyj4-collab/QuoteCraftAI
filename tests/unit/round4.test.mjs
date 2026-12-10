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
  const stored=(r)=>{const pr=db.cloud.find(x=>x.id===r.sid);if(!pr)return false;const l=r.kind==="hours"?pr.workLog:r.kind==="receipt"?pr.receipts:pr.photos;return l.some(x=>x.inbox===r.id)};
  let seq=0;
  const deps=(over={})=>({
    // SQL semantics of claim_inbox / finish_inbox / release_inbox (migration 20261210200000)
    claim:async()=>{const c="claim-"+(++seq);const rows=db.inbox.filter(r=>!r.applied&&(!r.claimed||r.claimed<db.clock-LEASE)).map(r=>{r.claimed=db.clock;r.claimId=c;return r});return {claimId:rows.length?c:null,rows}},
    current:()=>db.local,
    save:async(next)=>{db.local=next;db.cloud=JSON.parse(JSON.stringify(next));return true},
    cloud:async()=>JSON.parse(JSON.stringify(db.cloud)),
    finish:async(c,ids)=>{const out=[];for(const r of db.inbox)if(ids.includes(r.id)&&!r.applied&&r.claimId===c&&stored(r)){r.applied=true;r.claimed=0;r.claimId=null;out.push(r.id)}return out},
    release:async(c,ids)=>{for(const r of db.inbox)if(ids.includes(r.id)&&!r.applied&&r.claimId===c){r.claimed=0;r.claimId=null}},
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

// h) stale process: A's lease expired and B re-claimed → A's finish/release do nothing, B applies exactly once
{ const {db,deps,count}=world();
  let aClaim;const A=deps({finish:async()=>{throw new Error("A slow")},release:async()=>{}});
  const origClaim=A.claim;A.claim=async()=>{const r=await origClaim();aClaim=r.claimId;return r};
  await processInbox(A);                                   // A saved, did not finish
  db.clock+=601_000;
  const B=deps();const rb=await processInbox(B);
  t(rb.applied.length===3,"B (new reservation) applies after A's lease expired");
  const late=await deps().finish(aClaim,["h1","r1","p1"]);t(late.length===0,"A's late finish with old claim id does nothing");
  await deps().release(aClaim,["o1"]);t(db.inbox.find(x=>x.id==="o1").claimId!==aClaim,"A's late release cannot touch B's/new reservation");
  t(JSON.stringify(count(db.cloud[0]))===JSON.stringify({h:1,r:1,ph:1}),"still exactly one of each"); }
// i) payload.id collision: two receipts from helpers with the same payload.id → both kept, each with its own unique inbox id
{ const {db,deps}=world();
  db.inbox=[{id:"rA",token:"T",worker:"A",sid:"P1",kind:"receipt",payload:{id:"same",amount:5},created_at:"1",applied:false,claimed:0},
            {id:"rB",token:"T",worker:"B",sid:"P1",kind:"receipt",payload:{id:"same",amount:7},created_at:"2",applied:false,claimed:0}];
  const r=await processInbox(deps());
  const rc=db.cloud[0].receipts;
  t(r.applied.length===2&&rc.length===2,"both colliding receipts applied");
  t(new Set(rc.map(x=>x.id)).size===2&&rc.some(x=>x.id==="same")&&rc.some(x=>x.id==="rB"),"second gets the unique inbox id as entry id");
  t(rc.find(x=>x.inbox==="rA").amount===5&&rc.find(x=>x.inbox==="rB").amount===7,"amounts not mixed up");
  const again=await processInbox(deps());t(again.applied.length===0&&db.cloud[0].receipts.length===2,"re-run: no duplicates"); }
// j) an existing (non-helper) receipt already has the payload.id → helper receipt is still added, under its inbox id
{ const rows=[{id:"rq",token:"T",worker:"A",sid:"P",kind:"receipt",payload:{id:"R-9",amount:3},created_at:"x"}];
  const h={newId:()=>"n",today:()=>"t",payer:()=>undefined,rateOf:()=>0};
  const a=applyRows([{id:"P",receipts:[{id:"R-9",amount:99}],workLog:[],crew:[],photos:[]}],rows,h);
  t(a.next[0].receipts.length===2&&a.next[0].receipts.some(x=>x.id==="rq"&&x.inbox==="rq"),"payload.id taken by another receipt → entry id = inbox id"); }

// ============ (2) portal: no automatic matching by name, ever ============
const {belongs:bel}=await import("../../lib/clientPortalRules.ts");
const {pickPortalLink}=await import("../../lib/clientLinkPick.ts");
const legacy={id:null,ambiguous:false},pinned={id:"c2",ambiguous:false};
t(!bel({client:"Chris",clientId:"c1"},legacy,"Chris"),"old link does not show a pinned record");
t(!bel({client:"Chris"},legacy,"Chris"),"old link does not show even an unpinned record with the same name");
t(!bel({client:"Chris",clientId:"c1"},pinned,"Chris"),"client c2 does not see c1's records");
t(bel({client:"Chris",clientId:"c2"},pinned,"Chris"),"pinned link sees its own records");
t(!bel({client:"Chris"},pinned,"Chris"),"pinned link does not see unpinned records of a namesake");
t(pickPortalLink([{token:"legacy",data:{client:"Chris"}}],null,"Chris")===undefined,"no link is handed out without a clientId");
t(pickPortalLink([{token:"legacy",data:{client:"Chris"}}],"c2","Chris")===undefined,"legacy link never adopted by a clientId");

// ============ (5) device binding outcome ============
const {bindOutcome}=await import("../../lib/geoCheck.ts");
t(bindOutcome("abc","abc")==="ok","bound to us → continue");
t(bindOutcome(null,"abc")==="unavailable","NULL (revoked / missing link) → stop");
t(bindOutcome(undefined,"abc")==="unavailable","no answer → stop");
t(bindOutcome("other","abc")==="mismatch","another phone won → stop");
t(bindOutcome("abc","")==="mismatch","no device hash → stop");

console.log(`round4+5: ${n} checks passed (inbox: offline / CAS failure / crash / overwritten save / verify failure / stale claim / payload.id collision; GPS thresholds; portal no name matching; bind outcome)`);
