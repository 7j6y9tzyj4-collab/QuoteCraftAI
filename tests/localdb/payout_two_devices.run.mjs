// Mac + iPhone on the real save_statements_cas (local PostgreSQL built by run.sh; never production).
// Usage: PGHOST=… PGPORT=… PGUSER=… QM_TEST_DB=qm_test npx tsx tests/localdb/payout_two_devices.run.mjs
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {deviceStore,recordPayout} from "../../lib/payoutSave.ts";
const DB=process.env.QM_TEST_DB||"qm_test",U="00000000-0000-4000-8000-0000000000aa";
const psql=sql=>new Promise((res,rej)=>{const p=spawn("psql",["-X","-q","-At","-v","ON_ERROR_STOP=1","-d",DB]);let o="",e="";p.stdout.on("data",d=>o+=d);p.stderr.on("data",d=>e+=d);p.on("close",c=>c?rej(new Error(e)):res(o.trim()));p.stdin.end(sql)});
const lit=x=>"$j$"+JSON.stringify(x)+"$j$::jsonb";
// each call is its own connection, signed in as the owner under row level security — like the app
const asOwner=q=>psql(`begin; set local role authenticated; set local request.jwt.claims='{"sub":"${U}","role":"authenticated"}'; ${q}; commit;`);
const read=async()=>JSON.parse(await asOwner(`select statements from user_statements where user_id='${U}'`));
const casSql=c=>asOwner(`select save_statements_cas(${lit(c)},'{}'::text[])`).then(JSON.parse);
const db={read,cas:casSql};
const mem=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>void m.set(k,v),removeItem:k=>void m.delete(k)}};
const proj=id=>({id,client:"Test",project:id,labor:[],crew:[{id:"w-"+id,name:"Helper",rate:35}],payments:[],receipts:[],workLog:[{id:"h0",date:"12/01/2026",workerId:"w-"+id,hours:20}]});
const reset=()=>psql(`insert into auth.users(id,email) values ('${U}','payout@example.com') on conflict do nothing; delete from user_statements where user_id='${U}'; insert into user_statements(user_id,statements) values ('${U}',${lit([proj("p1"),proj("p2")])});`);
const pay=(screen,op,amount,d=db,store=deviceStore("u",mem()),sid="p1")=>recordPayout({db:d,store,screen,newId:()=>crypto.randomUUID(),today:()=>"12/31/2026",attempt:{op,helper:"Helper",amount,parts:[{sid,workerId:"w-"+sid,amount,method:"Zelle"}]}});
const phoneSave=async()=>{for(let i=0;i<20;i++){const s=(await read()).find(x=>x.id==="p1");
  const r=await casSql([{...s,receipts:[...s.receipts,{id:"r-phone",date:"12/31/2026",amount:42.5}],workLog:[...s.workLog,{id:"h-phone",date:"12/31/2026",workerId:"w-p1",hours:6}]}]);if(!r.conflicts.length)return}throw new Error("phone could not save")};
const check=(l,want,m)=>{const s=l.find(x=>x.id==="p1");assert.equal(s.receipts.filter(r=>r.id==="r-phone").length,1,m+": receipt");assert.equal(s.workLog.filter(r=>r.id==="h-phone").length,1,m+": hours");assert.deepEqual((s.payouts||[]).map(p=>p.amount).sort((a,b)=>a-b),want,m+": payouts");assert.equal(s.workLog.length,2)};

await reset();let mac=await read();await phoneSave();
let r=await pay(mac,"A",200);assert.ok(r.ok,r.message);check(await read(),[200],"old copy on the Mac");
const canon=x=>JSON.stringify(x,(k,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort()):v);
assert.equal(canon(r.list),canon(await read()),"the Mac screen equals the account");
// the phone goes on from its own older screen: its save conflicts instead of erasing the payout
const stale=mac.find(x=>x.id==="p1");assert.deepEqual((await casSql([{...stale,notes:"old"}])).conflicts,["p1"]);check(await read(),[200],"stale save refused");

for(let i=0;i<15;i++){ // really at the same time, different connections
  await reset();mac=await read();const [a]=await Promise.all([pay(mac,"A",200),phoneSave()]);assert.ok(a.ok,a.message);check(await read(),[200],"parallel "+i);
}
await reset();mac=await read(); // the answer is lost after the commit, then the button is pressed again
const store=deviceStore("u",mem());let dead=false;
r=await pay(mac,"A",200,{read:async()=>dead?null:read(),cas:async c=>{await casSql(c);dead=true;return {error:"Load failed"}}},store);assert.ok(!r.ok);
await phoneSave();r=await pay(mac,"A",200,db,store);assert.ok(r.ok,r.message);check(await read(),[200],"repeat after a lost answer");

for(let i=0;i<8;i++){ // the first request is still running while the person records a different payout
  await reset();mac=await read();const st=deviceStore("u",mem());let slow;
  await pay(mac,"A",200,{read,cas:async c=>{slow=()=>casSql(c);return {error:"timeout"}}},st);
  const [b]=await Promise.all([pay(mac,"B",50,db,st),slow()]);const got=((await read())[0].payouts||[]).map(p=>p.amount);
  assert.deepEqual(got,b.ok?[50]:[200],"late request: exactly one of the two");
}
await psql(`delete from user_statements where user_id='${U}'; delete from auth.users where id='${U}';`);
console.log("payout_two_devices: PASSED on "+(await psql("show server_version")));
