import {createHash} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {COPY_TABLES,photoPathsOf,chicagoDate,type CopyRule} from "./backupTables";

// 💾 Щоденна резервна копія. Правила:
//  • «ok» лише коли прочитано КОЖНУ таблицю і записаний файл прочитано назад і звірено (SHA-256);
//  • збій в одного користувача не зупиняє решту; неповна копія зберігається окремо (<день>.partial.json) і не замінює повну;
//  • старі копії прибираються тільки після перевіреної нової;
//  • фото звіряються зі справжніми файлами щоночі, а не зі списком «уже скопійовано».
// bucket "backups": <user>/<YYYY-MM-DD>.json + .manifest.json · <user>/receipts/<шлях> · _common/<день>.json · _status/last.json
export const BUCKET="backups",SRC="receipts",STATUS="_status/last.json",KEEP_DAYS=30;
const NO_TIME="no time left";
const PAGE=1000,USERS=200,LIST=1000;
type Db=Pick<SupabaseClient,"from"|"storage">&{auth:{admin:Pick<SupabaseClient["auth"]["admin"],"listUsers">}};
type Row=Record<string,any>;
export type UserReport={user:string;ok:boolean;file:string;counts:Record<string,number>;notCreated:string[];errors:string[];removed:number;photos:number;newPhotoCopies:number;photosMissing:number;photosLeft:number};
export type BackupReport={ok:boolean;date:string;started:string;finished:string;errors:string[];users:UserReport[]};
const sha=(s:string|Uint8Array)=>createHash("sha256").update(s).digest("hex");
const msg=(e:unknown)=>(e instanceof Error?e.message:String((e as {message?:string}|null)?.message||e)).slice(0,160);
const noTable=(e:unknown)=>["42P01","PGRST205"].includes(String((e as {code?:string}|null)?.code||""));
const DAY_FILE=/^\d{4}-\d{2}-\d{2}(\.partial|\.manifest)?\.json$/;

/** every row, in a stable order, checked against the row count of the database; null — the table does not exist yet */
export async function readAll(db:Db,table:string,rule:CopyRule,where:{user:string}|{tokens:string[]}|{orphans:true}|{all:true},/** checked before every page */late:()=>boolean=()=>false):Promise<Row[]|null>{
  if("tokens" in where&&!where.tokens.length)return [];
  for(let attempt=1;;attempt++){
    const rows:Row[]=[];let total=0;
    for(let from=0;;from+=PAGE){
      if(late())throw new Error(`${table}: ${NO_TIME}`);
      let q:any=db.from(table).select("*",{count:"exact"});
      if("user" in where)q=q.eq("user_id",where.user);else if("tokens" in where)q=q.in("token",where.tokens);else if("orphans" in where)q=q.is("user_id",null);
      for(const k of rule.key)q=q.order(k,{ascending:true});
      const {data,error,count}=await q.range(from,from+PAGE-1);
      if(error){if(rule.optional&&noTable(error))return null;throw new Error(`${table}: ${msg(error)}`)}
      if(typeof count!=="number")throw new Error(`${table}: no row count`);
      total=count;rows.push(...(data||[]));
      if(rows.length>=total||!data?.length)break;
    }
    const unique=new Set(rows.map(r=>JSON.stringify(rule.key.map(k=>r[k])))).size;
    if(rows.length===total&&unique===rows.length)return rule.drop?rows.map(r=>Object.fromEntries(Object.entries(r).filter(([k])=>!rule.drop!.includes(k)))):rows;
    // rows were added or removed while reading → read again
    if(attempt>=3)throw new Error(`${table}: read ${rows.length} of ${total} rows`);
  }
}
/** totals kept beside the copy: a restore must give exactly the same */
export function totalsOf(tables:Record<string,Row[]>){
  const st=(tables.user_statements||[]).flatMap(r=>Array.isArray(r.statements)?r.statements as Row[]:[]);
  const n=(k:string)=>st.reduce((a,s)=>a+(Array.isArray(s?.[k])?s[k].length:0),0);
  const sum=(k:string,f:string)=>Math.round(100*st.reduce((a,s)=>a+(Array.isArray(s?.[k])?(s[k] as Row[]).reduce((b,x)=>b+(Number(x?.[f])||0),0):0),0))/100;
  return {projects:st.length,receipts:n("receipts"),receiptsSum:sum("receipts","amount"),payments:n("payments"),paymentsSum:sum("payments","amount"),
    hoursRows:n("workLog"),hours:sum("workLog","hours"),payouts:n("payouts"),payoutsSum:sum("payouts","amount")};
}
async function put(db:Db,path:string,body:string){
  const {error}=await db.storage.from(BUCKET).upload(path,body,{contentType:"application/json",upsert:true,cacheControl:"0"});   // no cache: it is read back at once
  if(error)throw new Error(`save: ${msg(error)}`);
}
/** saves, reads the file back and compares; only then writes its manifest */
async function saveVerified(db:Db,base:string,out:Row,totals:Row){
  const body=JSON.stringify(out),want=sha(body);
  await put(db,`${base}.json`,body);
  const {data,error}=await db.storage.from(BUCKET).download(`${base}.json`);
  if(error||!data)throw new Error("verify: the saved copy cannot be read");
  if(sha(new Uint8Array(await data.arrayBuffer()))!==want)throw new Error("verify: the saved copy differs");
  await put(db,`${base}.manifest.json`,JSON.stringify({version:2,created_at:out.exported_at,sha256:want,bytes:Buffer.byteLength(body),counts:out.counts,not_created:out.not_created,totals}));
}
/** real files of one folder: name → size */
async function folder(db:Db,bucket:string,dir:string){
  const m=new Map<string,number>();
  for(let offset=0;;offset+=LIST){
    const {data,error}=await db.storage.from(bucket).list(dir,{limit:LIST,offset,sortBy:{column:"name",order:"asc"}});
    if(error)throw new Error(`photos list: ${msg(error)}`);
    for(const f of data||[])if(f.id)m.set(f.name,Number(f.metadata?.size)||0);
    if((data||[]).length<LIST)return m;
  }
}
async function copyPhotos(db:Db,uid:string,paths:string[],late:()=>boolean,r:UserReport){
  const dirs=new Map<string,string[]>();
  for(const p of paths){const i=p.lastIndexOf("/");const d=i<0?"":p.slice(0,i);dirs.set(d,[...(dirs.get(d)||[]),p.slice(i+1)])}
  for(const [d,names] of dirs){
    if(late()){r.photosLeft+=names.length;continue}
    const src=await folder(db,SRC,d),dst=await folder(db,BUCKET,`${uid}/receipts/${d}`.replace(/\/$/,""));
    for(const name of names){
      const size=src.get(name);const path=d?`${d}/${name}`:name;
      if(!size){if(!dst.has(name))r.photosMissing++;continue}      // no original: an existing copy stays, otherwise there is nothing to copy
      if(dst.get(name)===size)continue;
      if(late()){r.photosLeft++;continue}                          // the next night goes on
      const {data:blob,error}=await db.storage.from(SRC).download(path);
      if(error||!blob||blob.size!==size){r.errors.push("photo: not downloaded");r.photosLeft++;continue}
      const {error:e2}=await db.storage.from(BUCKET).upload(`${uid}/receipts/${path}`,blob,{contentType:blob.type||"image/jpeg",upsert:true});
      if(e2){r.errors.push("photo: not saved");r.photosLeft++;continue}
      r.newPhotoCopies++;
    }
  }
}
async function cleanOld(db:Db,dir:string,cutoff:string){
  const old=[...(await folder(db,BUCKET,dir)).keys()].filter(n=>DAY_FILE.test(n)&&n.slice(0,10)<cutoff).map(n=>`${dir}/${n}`);
  if(!old.length)return 0;
  const {error}=await db.storage.from(BUCKET).remove(old);if(error)throw new Error(`old copies: ${msg(error)}`);
  return old.length;
}
async function allUsers(db:Db){
  const out:{id:string;email?:string}[]=[];const seen=new Set<string>();
  for(let page=1;;page++){
    const {data,error}=await db.auth.admin.listUsers({page,perPage:USERS});
    if(error)throw new Error(`users: ${msg(error)}`);
    for(const u of data.users)if(!seen.has(u.id)){seen.add(u.id);out.push({id:u.id,email:u.email})}
    if(data.users.length<USERS)return out;
  }
}

export async function runBackup(db:Db,o:{now?:()=>number;budgetMs?:number}={}):Promise<BackupReport>{
  const now=o.now||Date.now;const t0=now();const budget=o.budgetMs??220_000;const late=()=>now()-t0>budget;
  const day=chicagoDate(new Date(t0)),cutoff=chicagoDate(new Date(t0-KEEP_DAYS*864e5));
  const rep:BackupReport={ok:false,date:day,started:new Date(t0).toISOString(),finished:"",errors:[],users:[]};
  const photoJobs:{uid:string;paths:string[];r:UserReport}[]=[];
  try{
    const {data:b}=await db.storage.getBucket(BUCKET);
    if(!b){const {error}=await db.storage.createBucket(BUCKET,{public:false});if(error&&!/exist/i.test(error.message))throw error}
    // 1. the data of everyone first, then photos: a long photo queue never costs anyone his copy
    for(const u of await allUsers(db)){
      const r:UserReport={user:u.id,ok:false,file:"",counts:{},notCreated:[],errors:[],removed:0,photos:0,newPhotoCopies:0,photosMissing:0,photosLeft:0};
      try{
        if(late())throw new Error(NO_TIME);
        const tables:Record<string,Row[]>={};
        for(const [t,rule] of COPY_TABLES){
          if(rule.common)continue;
          try{
            if(rule.byLinks&&!tables.worker_links)throw new Error(`${t}: no worker links`);
            const rows=await readAll(db,t,rule,rule.byLinks?{tokens:tables.worker_links.map(l=>String(l.token))}:{user:u.id},late);
            if(!rows){r.notCreated.push(t);continue}
            tables[t]=rows;r.counts[t]=rows.length;
          }catch(e){r.errors.push(msg(e));if(late())break}   // the rest of the time is for saving what was read and the report
        }
        if(!r.errors.length&&!Object.values(r.counts).some(n=>n>0))continue;   // порожній акаунт — без копії
        const photos=photoPathsOf(tables);r.photos=photos.length;
        const out={app:"QuoteCraft",version:2,user_id:u.id,email:u.email||"",exported_at:new Date(now()).toISOString(),date:day,counts:r.counts,not_created:r.notCreated,errors:r.errors,receipt_photos:photos,tables};
        if(r.errors.length){
          // better than nothing, but never in place of a full copy; the old copies stay
          r.file=`${u.id}/${day}.partial.json`;await put(db,r.file,JSON.stringify(out));
        }else{
          r.file=`${u.id}/${day}.json`;await saveVerified(db,`${u.id}/${day}`,out,totalsOf(tables));
          r.removed=await cleanOld(db,u.id,cutoff);
        }
        photoJobs.push({uid:u.id,paths:photos,r});
      }catch(e){r.errors.push(msg(e))}
      rep.users.push(r);
    }
    // 2. rows that belong to nobody in particular
    try{
      const tables:Record<string,Row[]>={};const counts:Record<string,number>={};const not_created:string[]=[];
      for(const [t,rule] of COPY_TABLES)if(rule.common||rule.orphans){const rows=await readAll(db,t,rule,rule.common?{all:true}:{orphans:true},late);if(rows){tables[t]=rows;counts[t]=rows.length}else not_created.push(t)}
      await saveVerified(db,`_common/${day}`,{app:"QuoteCraft",version:2,exported_at:new Date(now()).toISOString(),date:day,counts,not_created,tables},{});
      await cleanOld(db,"_common",cutoff);
    }catch(e){rep.errors.push("common: "+msg(e))}
    // 3. photos
    for(const j of photoJobs)try{await copyPhotos(db,j.uid,j.paths,late,j.r)}catch(e){j.r.errors.push(msg(e))}
  }catch(e){rep.errors.push(msg(e))}
  for(const r of rep.users)r.ok=!r.errors.length;
  rep.ok=!rep.errors.length&&rep.users.every(r=>r.ok);rep.finished=new Date(now()).toISOString();
  try{await put(db,STATUS,JSON.stringify(rep))}catch(e){rep.ok=false;rep.errors.push("status: "+msg(e))}
  return rep;
}

/** Asked by ANOTHER job (the evening one): is the last copy fresh and full? null — yes; otherwise what to tell the admin. */
export const STALE_MS=26*3600e3;
export async function backupProblem(db:Pick<Db,"storage">,now=Date.now()):Promise<string|null>{
  const when=(t:number)=>new Date(t).toLocaleString("en-US",{timeZone:"America/Chicago",month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit"});
  const {data:top,error}=await db.storage.from(BUCKET).list("_status",{limit:10});
  if(error)return "Не вдалося перевірити резервну копію: сховище не відповідає.";
  if(!(top||[]).some(f=>f.name==="last.json")){
    // the new version has not run yet: judge by the newest daily file
    const {data:dirs}=await db.storage.from(BUCKET).list("",{limit:LIST});let newest=0;
    for(const d of (dirs||[]).filter(x=>!x.id)){const {data:f}=await db.storage.from(BUCKET).list(d.name,{limit:5,sortBy:{column:"created_at",order:"desc"}});
      for(const x of f||[])if(x.id&&DAY_FILE.test(x.name))newest=Math.max(newest,Date.parse(String(x.created_at))||0)}
    return now-newest<STALE_MS?null:newest?`Останній раз копія зробилась ${when(newest)}.`:"Жодної копії немає.";
  }
  const {data}=await db.storage.from(BUCKET).download(STATUS);
  let s:BackupReport|null=null;try{s=data?JSON.parse(await data.text()):null}catch{/* unreadable */}
  const t=Date.parse(String(s?.finished));
  if(!s||!Number.isFinite(t))return "Не вдалося прочитати стан резервної копії.";
  if(now-t>STALE_MS)return `Останній раз копія зробилась ${when(t)}.`;
  if(s.ok)return null;
  const errors=[...s.errors,...s.users.flatMap(u=>u.errors)];
  return `Копія ${when(t)} неповна: ${errors[0]||"помилка"}${errors.length>1?` і ще ${errors.length-1}`:""}.`;
}
