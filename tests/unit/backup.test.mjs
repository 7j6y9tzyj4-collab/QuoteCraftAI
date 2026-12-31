// Nightly backup (lib/backup.ts) on an in-memory account: full or honestly "not ok", every user, verified files, photos, alerts.
import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";
import {runBackup,backupProblem,totalsOf,readAll,STATUS} from "../../lib/backup.ts";
import {TABLE_RULES,COPY_TABLES,BACKUP_TABLES} from "../../lib/backupTables.ts";
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(a,m)=>{assert.ok(a,m);n++};
const DAY=864e5,NOW=Date.parse("2026-12-31T08:44:00Z"),iso=t=>new Date(t).toISOString();

{ // every table of the schema has a decision; unknown tables and unexplained exclusions fail here
  const sql=fs.readdirSync("supabase/migrations").map(f=>fs.readFileSync("supabase/migrations/"+f,"utf8").replace(/--.*$/gm,"")).join("\n");
  const schema=new Set([...sql.matchAll(/create table\s+(?:if not exists\s+)?(?:public\.)?"?([a-z_0-9]+)"?\s*\(/gi)].map(m=>m[1]));
  ok(schema.size>=37,"the schema was read: "+schema.size);
  eq([...schema].filter(t=>!TABLE_RULES[t]),[],"tables without a decision (add them to lib/backupTables.ts)");
  eq(Object.keys(TABLE_RULES).filter(t=>!schema.has(t)),[],"decisions about tables that do not exist");
  ok(Object.values(TABLE_RULES).every(r=>r.copy||r.why.length>10),"every exclusion is explained");
  for(const t of ["user_settings","worker_shifts","worker_gaps","worker_geo_events","shop_items","stripe_payments","shared_quote_versions","geo_settings"])ok(TABLE_RULES[t].copy,t);
  ok(BACKUP_TABLES.every(t=>TABLE_RULES[t]?.copy)&&!TABLE_RULES.app_secrets.copy);
}
function world(){
  const w={t:Object.fromEntries(COPY_TABLES.map(([t])=>[t,[]])),users:[],files:new Map(),fail:{},missing:new Set(),onRead:null,upFail:null,downFail:null,corrupt:null,listFail:null,cap:1000};
  const key=(b,p)=>b+"|"+p;
  w.put=(b,p,body,at=NOW)=>w.files.set(key(b,p),{body:Buffer.from(body),at});
  w.get=p=>{const f=w.files.get(key("backups",p));return f&&JSON.parse(f.body.toString())};
  w.names=(b="backups")=>[...w.files.keys()].filter(k=>k.startsWith(b+"|")).map(k=>k.slice(b.length+1)).sort();
  class Q{f=[];o=[];constructor(t){this.t=t}select(_c,o){this.cnt=o?.count;return this}eq(c,v){this.f.push(r=>r[c]===v);return this}in(c,v){this.f.push(r=>v.includes(r[c]));return this}is(c,v){this.f.push(r=>(r[c]??null)===v);return this}
    order(c){this.o.push(c);return this}
    async range(a,b){if(w.fail[this.t])return {data:null,error:w.fail[this.t]};if(w.missing.has(this.t))return {data:null,error:{code:"PGRST205",message:"no table"}};
      const all=w.t[this.t].filter(r=>this.f.every(f=>f(r))).sort((x,y)=>{for(const c of this.o){if(x[c]!==y[c])return x[c]<y[c]?-1:1}return 0});
      const res={data:structuredClone(all.slice(a,Math.min(b+1,a+w.cap))),error:null,count:this.cnt?all.length:null};w.onRead?.(this.t,a);return res}}
  const st=b=>({
    async upload(p,body){if(w.upFail?.(b,p))return {error:{message:"no space"}};let buf=body instanceof Blob?Buffer.from(await body.arrayBuffer()):Buffer.from(body);if(w.corrupt?.(b,p))buf=buf.subarray(1);w.files.set(key(b,p),{body:buf,at:NOW});return {error:null}},
    async download(p){const f=w.files.get(key(b,p));if(!f||w.downFail?.(b,p))return {data:null,error:{message:"not found"}};return {data:new Blob([f.body]),error:null}},
    async list(dir,{limit=100,offset=0,sortBy}={}){if(w.listFail?.(b,dir))return {data:null,error:{message:"timeout"}};const pre=dir?dir+"/":"";const m=new Map();
      for(const [k,f] of w.files){if(!k.startsWith(b+"|"+pre))continue;const rest=k.slice((b+"|"+pre).length);const i=rest.indexOf("/");if(i<0)m.set(rest,{name:rest,id:k,metadata:{size:f.body.length},created_at:iso(f.at)});else if(!m.has(rest.slice(0,i)))m.set(rest.slice(0,i),{name:rest.slice(0,i),id:null})}
      const l=[...m.values()].sort((a,c)=>a.name<c.name?-1:1);if(sortBy?.column==="created_at")l.sort((a,c)=>String(c.created_at)<String(a.created_at)?-1:1);return {data:l.slice(offset,offset+limit),error:null}},
    async remove(ps){for(const p of ps)w.files.delete(key(b,p));return {error:null}}});
  w.db={from:t=>new Q(t),storage:{from:st,getBucket:async()=>({data:{}}),createBucket:async()=>({error:null})},
    auth:{admin:{listUsers:async({page,perPage})=>({data:{users:w.users.slice((page-1)*perPage,page*perPage)},error:null})}}};
  return w;
}
const stmt=(uid,x={})=>({user_id:uid,statements:[{id:"p1",receipts:[{amount:10.1,photoPath:uid+"/p1/a.jpg"},{amount:0.2,photoPath:uid+"/p1/b.jpg"}],payments:[{amount:3000}],workLog:[{hours:6.25},{hours:4}],payouts:[{amount:200}]}],...x});
function one(){const w=world();w.users=[{id:"u1",email:"u1@example.com"}];w.t.user_statements=[stmt("u1")];w.t.user_settings=[{user_id:"u1",schedule:[1,2]}];
  w.t.worker_links=[{token:"t1",user_id:"u1"},{token:"t9",user_id:"other"}];w.t.worker_geo_events=[{token:"t1",eid:"e1"},{token:"t1",eid:"e2"},{token:"t9",eid:"e1"}];
  w.t.worker_shifts=[{id:"s1",user_id:"u1",hours:6,start_lat:41.8,start_lng:-87,end_lat:1,end_lng:2,start_dist_m:20}];w.t.stripe_events=[{id:"ev1"}];w.t.feedback=[{id:"f1",user_id:null,text:"x"},{id:"f2",user_id:"u1",text:"y"}];
  w.put("receipts","u1/p1/a.jpg","AAAA");w.put("receipts","u1/p1/b.jpg","BBBBBB");return w}
const run=(w,o={})=>runBackup(w.db,{now:()=>NOW,...o});

{ // a full copy
  const w=one();const r=await run(w);ok(r.ok,JSON.stringify(r));
  const c=w.get("u1/2026-12-31.json"),m=w.get("u1/2026-12-31.manifest.json");
  eq([c.tables.user_settings[0].schedule,c.tables.worker_geo_events.length,c.tables.feedback.length],[[1,2],2,1],"settings, own GPS events, own feedback");
  eq(c.tables.worker_shifts,[{id:"s1",user_id:"u1",hours:6,start_dist_m:20}],"phone coordinates are not copied");
  eq(m.sha256,createHash("sha256").update(w.files.get("backups|u1/2026-12-31.json").body).digest("hex"));
  eq(m.totals,{projects:1,receipts:2,receiptsSum:10.3,payments:1,paymentsSum:3000,hoursRows:2,hours:10.25,payouts:1,payoutsSum:200});eq(m.totals,totalsOf(c.tables),"the copy gives the same totals");
  const g=w.get("_common/2026-12-31.json");eq([g.tables.stripe_events.length,g.tables.feedback.map(x=>x.id)],[1,["f1"]]);
  eq(w.names().filter(x=>x.includes("receipts/")),["u1/receipts/u1/p1/a.jpg","u1/receipts/u1/p1/b.jpg"]);
  eq(await backupProblem(w.db,NOW+16*3600e3),null,"the evening check is calm");
  eq((await run(w)).users[0].newPhotoCopies,0,"the next night copies nothing twice");
  ok(!JSON.stringify(w.get(STATUS)).includes("example.com"),"no e-mails in the status");
}
{ // an error of ANY table → not ok, today's full copy and the old ones stay, the rest is saved separately
  for(const [t] of COPY_TABLES){
    const w=one();w.put("backups","u1/2026-11-01.json","old");w.put("backups","u1/2026-12-31.json","good");w.fail[t]={code:"57014",message:"timeout"};
    const r=await run(w);ok(!r.ok,t);ok(w.names().includes("u1/2026-11-01.json")||TABLE_RULES[t].common,t+": old copies stay");
    if(!TABLE_RULES[t].common){eq(w.files.get("backups|u1/2026-12-31.json").body.toString(),"good",t+": a full copy is not replaced");ok(w.get("u1/2026-12-31.partial.json").errors[0].startsWith(t))}
    ok(/неповна/.test(await backupProblem(w.db,NOW+16*3600e3)),t+": the owner is told");
  }
}
{ // "no such table" is accepted only where a migration may not be applied yet
  const w=one();w.missing.add("geo_settings");const r=await run(w);ok(r.ok);eq(r.users[0].notCreated,["geo_settings"]);
  const v=one();v.missing.add("worker_inbox");ok(!(await run(v)).ok);
}
{ // 450 users: everyone; one broken account does not stop the others
  const w=world();w.users=Array.from({length:450},(_,i)=>({id:"u"+String(i).padStart(3,"0")}));w.t.user_statements=w.users.map(u=>({user_id:u.id,statements:[]}));
  w.upFail=(b,p)=>p.startsWith("u005/");const r=await run(w);
  eq([r.ok,r.users.length,r.users.filter(u=>!u.ok).map(u=>u.user)],[false,450,["u005"]]);eq(w.names().filter(x=>/^u\d+\/2026-12-31\.json$/.test(x)).length,449);
  const e=world();e.users=[{id:"empty"}];const re=await run(e);eq([re.ok,re.users.length],[true,0],"an empty account needs no copy");
}
{ // paging: 2,500 rows, also when the server gives fewer rows per page; a change while reading → read again; endless change → error
  for(const cap of [1000,400]){const w=one();w.cap=cap;w.t.shop_items=Array.from({length:2500},(_,i)=>({id:String(i).padStart(5,"0"),user_id:"u1"}));
    const rows=await readAll(w.db,"shop_items",TABLE_RULES.shop_items,{user:"u1"}).catch(e=>e.message);
    if(cap===1000)eq(new Set(rows.map(r=>r.id)).size,2500);else ok(/read \d+ of 2500/.test(rows),"a short page is never taken for a full table: "+rows)}
  const w=one();w.t.shop_items=Array.from({length:1500},(_,i)=>({id:String(i+10).padStart(5,"0"),user_id:"u1"}));let once=0;
  w.onRead=(t,a)=>{if(t==="shop_items"&&a===0&&!once++)w.t.shop_items.unshift({id:"00000",user_id:"u1"})};
  const rows=await readAll(w.db,"shop_items",TABLE_RULES.shop_items,{user:"u1"});eq([rows.length,new Set(rows.map(r=>r.id)).size],[1501,1501],"no row twice, none lost");
}
{ // the file is damaged on the way → not ok, no manifest, old copies stay
  const w=one();w.put("backups","u1/2026-11-01.json","old");w.corrupt=(b,p)=>p==="u1/2026-12-31.json";const r=await run(w);
  ok(!r.ok&&/differs/.test(r.users[0].errors[0]));ok(w.names().includes("u1/2026-11-01.json")&&!w.names().includes("u1/2026-12-31.manifest.json"));
}
{ // only daily files older than 30 days go away
  const w=one();for(const f of ["2026-11-30.json","2026-11-30.manifest.json","2026-11-30.partial.json","2026-12-01.json","before-restore-2026-10-24.json"])w.put("backups","u1/"+f,"x");
  eq((await run(w)).users[0].removed,3);eq(w.names().filter(x=>/2026-1[0-2]-[0-3]\d/.test(x)&&!x.includes("12-31")),["u1/2026-12-01.json","u1/before-restore-2026-10-24.json"]);
}
{ // photos: a failure is repeated, not forgotten; the old "already copied" list is not believed; a deleted original keeps its copy
  const w=one();w.put("backups","u1/receipts/manifest.json",JSON.stringify({copied:["u1/p1/a.jpg","u1/p1/b.jpg"]}));w.downFail=(b,p)=>b==="receipts"&&p.endsWith("a.jpg");
  const r=await run(w);eq([r.ok,r.users[0].newPhotoCopies,r.users[0].photosLeft],[false,1,1]);w.downFail=null;
  const r2=await run(w);eq([r2.ok,r2.users[0].newPhotoCopies],[true,1],"copied the next night");
  w.files.delete("receipts|u1/p1/a.jpg");const r3=await run(w);eq([r3.ok,r3.users[0].photosMissing],[true,0]);ok(w.names().includes("u1/receipts/u1/p1/a.jpg"));
  w.files.delete("backups|u1/receipts/u1/p1/a.jpg");const r4=await run(w);eq([r4.ok,r4.users[0].photosMissing],[true,1],"nowhere → counted, not a nightly alarm");
  const l=one();l.listFail=(b)=>b==="receipts";const rl=await run(l);eq(rl.ok,false);ok(l.names().includes("u1/2026-12-31.json"),"the data copy is there anyway");
}
{ // no time left: data first; photos wait for the next night and that is not a failure
  const w=one();let c=0;const r=await runBackup(w.db,{now:()=>w.names().includes("_common/2026-12-31.manifest.json")?NOW+1e6:NOW,budgetMs:1000});void c;
  eq([r.ok,r.users[0].photosLeft],[true,2]);ok(w.names().includes("u1/2026-12-31.json"));
}
{ // slow database: the time limit also holds inside one account, inside one table and for the common rows; the report is always saved
  for(const step of [12e3,60e3]){const w=one();let t=NOW;w.onRead=()=>{t+=step};const r=await runBackup(w.db,{now:()=>t});
    ok(!r.ok&&t-NOW<=220e3+step,"stopped in time: "+(t-NOW)/1000+" s");ok(r.users[0].errors.some(e=>/no time left/.test(e))&&r.errors.some(e=>/no time left/.test(e)));
    ok(w.get("u1/2026-12-31.partial.json").tables.user_statements.length===1,"what was read is saved separately");eq(w.names().includes("u1/2026-12-31.json"),false);eq(w.get(STATUS).ok,false)}
  const w=one();let t=NOW;w.t.shop_items=Array.from({length:30000},(_,i)=>({id:String(i).padStart(6,"0"),user_id:"u1"}));w.onRead=x=>{if(x==="shop_items")t+=12e3};
  await runBackup(w.db,{now:()=>t});ok(t-NOW<=232e3,"a table of many pages stops too");
}
{ // the evening check
  const w=one();ok(/Жодної/.test(await backupProblem(w.db,NOW)));
  w.put("backups","u1/2026-12-31.json","{}",NOW);eq(await backupProblem(w.db,NOW+16*3600e3),null,"the first evening after the update: no false alarm");
  ok(/Останній раз/.test(await backupProblem(w.db,NOW+27*3600e3)));
  await run(w);ok(/Останній раз/.test(await backupProblem(w.db,NOW+27*3600e3)),"no copy for over 26 hours");
  w.put("backups",STATUS,"{broken");ok(/прочитати/.test(await backupProblem(w.db,NOW)));
  w.listFail=()=>true;ok(/не відповідає/.test(await backupProblem(w.db,NOW)));
}
console.log(`backup: ${n} checks passed`);
