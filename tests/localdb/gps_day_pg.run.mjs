// lib/gpsSplit.ts and lib/gpsGaps.ts on a REAL PostgreSQL with every migration AND the proposed index + answer_gap() of PR #94.
import assert from "node:assert/strict";
const A=await import("./pgAdmin.ts");const S=await import("../../lib/gpsSplit.ts");const G=await import("../../lib/gpsGaps.ts");const P=await import("../route/mocks/push.ts");
const {sql,pause,slow}=A;
const RPC=process.env.QM_PG_PLAIN!=="1";                 // with the proposed SQL of PR #94, or the schema as it is in production now
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const U="00000000-0000-4000-8000-00000000000a",T="77777777-7777-4777-8777-777777777777";
const DAY=new Date(Date.now()-864e5).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
await sql(`insert into worker_links(token,user_id,worker,rate,projects) values ('${T}','${U}','W',35,'{a,b}') on conflict do nothing`);
await sql(`update user_statements set statements='[{"id":"a","client":"C","address":"1 Main Street","gpsDays":["${DAY}"]},{"id":"b","client":"C","address":"1 Main Street","gpsDays":["${DAY}"]}]' where user_id='${U}'`);
const clean=()=>sql(`delete from worker_inbox where token='${T}';delete from worker_gaps where token='${T}';delete from worker_shifts where token='${T}'`);
async function shift(h=8){await clean();const id=await sql(`insert into worker_shifts(token,user_id,sid,worker,start_at,source) values ('${T}','${U}','a','W',now()-interval '9 hours','geo') returning id`);
  await sql(`select close_shift('${id}',now()-interval '5 minutes',${h},'{"date":"${DAY}","hours":${h},"note":"it''s — ввечері","pick":["a","b"],"byDay":true}')`);
  return {id,ids:(await S.waitingGroups(U))[0].ids}}
const rows=async()=>JSON.parse(await sql(`select coalesce(json_agg(json_build_array(sid,(payload->>'hours')::numeric) order by sid),'[]') from worker_inbox where token='${T}'`));
const total=async()=>Number(await sql(`select coalesce(sum((payload->>'hours')::numeric),0) from worker_inbox where token='${T}'`));
const split=(ids,o)=>S.splitWaiting(U,ids,Object.entries(o).map(([sid,hours])=>({sid,hours})));

{ // 1. the stale request, on the real jsonb comparison
  const {ids}=await shift();let go,at;const gate=new Promise(r=>go=r),reached=new Promise(r=>at=r);let hit=false;
  pause.before=async q=>{if(!hit&&q.table==="worker_inbox"&&q.op==="update"){hit=true;at();await gate}};
  const a=split(ids,{a:8});await reached;const b=await split(ids,{a:5,b:3});go();const ra=await a;pause.before=null;
  eq([ra.ok,ra.status,b.ok],[false,409,true],"stale request refused");eq([await rows(),await total()],[[["a",5],["b",3]],8],"8 h stay 8 h");
}
for(let i=0;i<5;i++){ // really simultaneous
  const {ids}=await shift(10.55);const r=await Promise.all([split(ids,{a:10.55}),split(ids,{a:5.5,b:5.05}),split(ids,{b:10.55})]);
  assert.ok(r.filter(x=>x.ok).length<=1,"at most one wins");if(!r.some(x=>x.ok))assert.ok((await split(ids,{a:5.5,b:5.05})).ok,"free again after a draw");
  eq(await total(),10.55,"simultaneous: total unchanged");
}
{ // the lease keeps reopen_shift away while the day is being written
  const {id,ids}=await shift();let re;pause.before=async q=>{if(q.op==="upsert")re=await sql(`select reopen_shift('${id}','${T}',now())`)};
  const r=await split(ids,{a:5,b:3});pause.before=null;eq([r.ok,re,await total()],[true,"f",8],"not reopened under the reservation");
}
{ // 2. atomic reminder mark
  P.pushes.length=0;await shift();await sql(`delete from worker_geo_events where token='${U}'`);const now=Date.parse(DAY+"T12:00:00Z")+864e5;
  const m=await Promise.all([1,2,3].map(()=>S.remindSplit("morning",now)));eq([m.reduce((a,b)=>a+b,0),P.pushes.length],[1,1],"three simultaneous runs → one message");
  eq([await S.remindSplit("morning",now),P.pushes.length],[0,1],"and later none");
}
// 3. a divided break: answers through this branch (step by step) and through answer_gap() of PR #94
const rpc=(g,from,to,inbox)=>sql(`select answer_gap('${g}','${T}',${from?`'${from}'`:"null"},'${to}','a',${inbox?`'${JSON.stringify(inbox)}'`:"null"})`);
const js=(g,from,to)=>G.answerGap({token:T,gapId:g,count:to==="count",by:"owner",from});
async function gap(){await clean();const g=await sql(`insert into worker_gaps(token,user_id,sid,worker,from_at,to_at) values ('${T}','${U}','a','W','${DAY} 18:00Z','${DAY} 20:00Z') returning id`);
  const r=await js(g,null,"count");eq([r.ok,r.hours],[true,2],"break counted: 2 h");return {g,ids:(await S.waitingGroups(U))[0].ids}}
const keys=g=>sql(`select count(*) filter (where payload->>'gap'='${g}')||' '||count(*) filter (where payload->>'splitGap'='${g}') from worker_inbox where token='${T}'`);
for(const via of RPC?["steps","answer_gap"]:["steps"]){
  const {g,ids}=await gap();const answer=(f,t,inbox)=>via==="steps"?js(g,f,t).then(r=>r.ignored?"f":r.ok?"t":"err"):rpc(g,f,t,inbox);
  eq((await split(ids,{a:0.5,b:1.5})).ok,true,`${via}: divided under the unique index`);eq([await keys(g),await rows()],["1 1",[["a",0.5],["b",1.5]]],`${via}: one key, one pointer`);
  eq([await answer(null,"count",{hours:2,date:DAY}),await total()],["f",2],`${via}: the same answer again → nothing`);
  // one part is already in its project
  await sql(`update worker_inbox set applied_at=now() where token='${T}' and sid='a'`);
  eq([await answer("count","skip"),await rows()],["t",[["a",0.5]]],`${via}: switched off → the part not yet added is removed, the added one stays`);
  eq([await answer("skip","count",{hours:1.5,date:DAY,splitGap:g,gapHours:2}),await total()],["t",2],`${via}: counted again → exactly the missing 1.5 h, 2 h in all`);
  eq(await keys(g),"1 1",`${via}: index respected`);
}
if(RPC){ // both parts removed and counted again → one whole record
  const {g,ids}=await gap();await split(ids,{a:0.5,b:1.5});eq([await rpc(g,"count","skip"),await total()],["t",0],"both parts removed");
  eq([(await js(g,"skip","count")).hours,await total(),await keys(g)],[2,2,"1 0"],"counted again → 2 h once");
}
if(RPC){ // the break is switched off exactly while it is being divided → refused as a whole, then repeated
  const {g,ids}=await gap();let a,b;pause.before=async q=>{if(q.op==="upsert"){pause.before=null;a=(await js(g,"count","skip")).ok;b=await rpc(g,"count","skip").catch(e=>e.message)}};
  eq((await split(ids,{a:0.5,b:1.5})).ok,true,"division finishes");eq([a,b,await total()],[false,"break is in use",2],"the correction waits, nothing lost");
  eq([await sql(`select answer from worker_gaps where id='${g}'`),(await js(g,"count","skip")).ok,await total()],["count",true,0],"repeated → removed");
}
// 4. review of a21013d: skip has read the entry and stopped; the division finishes; skip goes on
{
  const {g,ids}=await gap();let go,at;const gate=new Promise(r=>go=r),reached=new Promise(r=>at=r);let hit=false;
  pause.before=async q=>{if(!hit&&q.table==="worker_inbox"&&(q.op==="update"||q.op==="delete")){hit=true;at();await gate}};
  const a=js(g,"count","skip");await reached;const b=await split(ids,{a:0.5,b:1.5});go();const ra=await a;pause.before=null;
  eq([ra.ok,b.ok,await total(),await sql(`select answer from worker_gaps where id='${g}'`)],[false,true,2,"count"],"stale skip refused, the divided break is whole");
  eq([(await js(g,"count","skip")).ok,await total()],[true,0],"skip again → both parts removed");
}
for(let i=0;i<6;i++){ // really simultaneous: never "skip" with hours left, never "count" with hours missing
  const {g,ids}=await gap();await Promise.all([js(g,"count","skip"),split(ids,{a:0.5,b:1.5})]);
  const s=[await sql(`select answer from worker_gaps where id='${g}'`),await total()].join(" ");assert.ok(["skip 0","count 2"].includes(s),"simultaneous: "+s);n++;
}
if(RPC)for(let i=0;i<4;i++){ // answer_gap() arrives while the division's transaction is still open: it waits for the lock, then sees both parts
  const {g,ids}=await gap();slow.upsert=0.6;const b=split(ids,{a:0.5,b:1.5});await new Promise(r=>setTimeout(r,250+i*60));
  const a=await rpc(g,"count","skip").catch(e=>e.message);const rb=await b;slow.upsert=0;
  const s=[await sql(`select answer from worker_gaps where id='${g}'`),await total()].join(" ");
  assert.ok(rb.ok?(a==="t"?s==="skip 0":s==="count 2"):s==="skip 0",`answer_gap during the write: ${a} / ${rb.ok} / ${s}`);n++;
}
// 5. review of f3d8522: the real claim_inbox / finish_inbox / release_inbox around the real processInbox; the owner skips after "save"
{
  const IA=await import("../../lib/inboxApply.ts");
  const as=q=>sql(`begin; set local "request.jwt.claims"='{"sub":"${U}","role":"authenticated"}'; set local role authenticated; ${q}; commit`);
  const read=async()=>JSON.parse(await sql(`select statements from user_statements where user_id='${U}'`));
  const logged=async()=>(await read()).flatMap(s=>s.workLog||[]).reduce((a,w)=>a+w.hours,0);
  const wipe=()=>sql(`update user_statements set statements=(select jsonb_agg(e-'workLog') from jsonb_array_elements(statements) e) where user_id='${U}'`);
  const app=async(saved,offline)=>{let list=await read(),k=0;return IA.processInbox({
    claim:async()=>{const rows=JSON.parse(await as(`select coalesce(json_agg(c),'[]') from claim_inbox(600) c where c.token='${T}'`));return {claimId:rows[0]?.claim_id??null,rows}},
    current:()=>list,save:async x=>{await sql(`update user_statements set statements='${JSON.stringify(x).replace(/'/g,"''")}' where user_id='${U}'`);await saved?.();return true},cloud:offline?async()=>null:read,
    finish:async(c,ids)=>JSON.parse(await as(`select to_json(finish_inbox('${c}','{${ids}}'))`)),release:async(c,ids)=>{await as(`select release_inbox('${c}','{${ids}}')`)},
    helpers:{newId:()=>"n"+(++k),today:()=>"12/21/2026",payer:()=>undefined,rateOf:()=>35}})};
  for(const via of RPC?["steps","answer_gap"]:["steps"])for(const divided of [false,true]){
    await wipe();const {g,ids}=await gap();const name=`${via}, ${divided?"divided break":"one project"}`;
    eq((await split(ids,divided?{a:0.5,b:1.5}:{a:2})).ok,true,`${name}: ready`);
    const skip=()=>via==="steps"?js(g,"count","skip").then(r=>r.ok):rpc(g,"count","skip").then(x=>x==="t",()=>false);
    let s;const r=await app(async()=>{s=await skip()});
    eq([s,r.error??null,await logged(),await sql(`select answer from worker_gaps where id='${g}'`)],[false,null,2,"count"],`${name}: skip refused while the app holds the hours`);
    eq([await skip(),(await js(g,"skip","count")).ok],[true,true],`${name}: skip, then count`);await app();await app();eq(await logged(),2,`${name}: 2 h once, not twice`);
  }
  // review of fb71332: saved, then the connection is lost before finish; released at once or left to the 10-minute lease
  for(const via of RPC?["steps","answer_gap"]:["steps"])for(const divided of [false,true])for(const expired of [false,true]){
    await wipe();const {g,ids}=await gap();const name=`${via}, ${divided?"divided break":"one project"}, ${expired?"lease expired":"released"}`;
    await split(ids,divided?{a:0.5,b:1.5}:{a:2});const r=await app(null,true);eq([r.error,await logged(),await total()],["could not verify",2,2],`${name}: saved, not marked`);
    if(expired)await sql(`update worker_inbox set claimed_at=now()-interval '11 minutes',claim_id=gen_random_uuid() where token='${T}'`);
    const skip=()=>via==="steps"?js(g,"count","skip").then(x=>x.ok):rpc(g,"count","skip").then(x=>x==="t");
    eq([await skip(),await total()],[true,2],`${name}: the records are kept`);
    eq((await js(g,"skip","count")).ok,true,`${name}: counted again`);const r1=await app();await app();eq([await logged(),r1.applied.length],[2,divided?2:1],`${name}: 2 h once`);
  }
  for(const via of RPC?["steps","answer_gap"]:["steps"]){ // one of two parts is in its project; then the projects cannot be read
    await wipe();const {g,ids}=await gap();await split(ids,{a:0.5,b:1.5});await app(null,true);
    await sql(`update user_statements set statements=(select jsonb_agg(case when e->>'id'='b' then e-'workLog' else e end) from jsonb_array_elements(statements) e) where user_id='${U}'`);
    const skip=()=>via==="steps"?js(g,"count","skip").then(x=>x.ok):rpc(g,"count","skip").then(x=>x==="t",()=>false);
    await sql(`alter table user_statements rename to user_statements_x`);eq([await skip(),await total(),await sql(`select answer from worker_gaps where id='${g}'`)],[false,2,"count"],`${via}: projects unreadable → nothing removed, answer unchanged`);
    await sql(`alter table user_statements_x rename to user_statements`);eq([await skip(),await rows()],[true,[["a",0.5]]],`${via}: repeated → each part by itself`);
  }
  await wipe();
}
await clean();console.log(`pass gps_day_pg (${n} checks: real PostgreSQL, ${RPC?"with the proposed #94 index and answer_gap":"WITHOUT the #94 migration"})`);
