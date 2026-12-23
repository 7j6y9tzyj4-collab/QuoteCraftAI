// The Supabase admin client over psql: the statements PostgREST would send, on a REAL PostgreSQL (throw-away test database).
// Values are untyped literals, exactly as PostgREST passes them, so jsonb comparison, unique indexes and functions are real.
import {execFile} from "node:child_process";
const DB=process.env.QM_PG_DB||"";
export const pause:{before:((q:{table:string;op:string;payload:any})=>Promise<void>|void)|null}={before:null};
/** test hook: keep the upsert's transaction (and its row locks) open for this many seconds */
export const slow={upsert:0};
const lit=(v:any):string=>v==null?"null":"'"+(typeof v==="object"?JSON.stringify(v):String(v)).replace(/'/g,"''")+"'";
const col=(c:string)=>{const m=/^(\w+)->>(\w+)$/.exec(c);return m?`${m[1]}->>'${m[2]}'`:`"${c}"`};
export function sql(q:string):Promise<string>{return new Promise((ok,no)=>execFile("psql",["-X","-q","-At","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose","-d",DB,"-c",q],(e,out,err)=>{
  if(e){const m=/ERROR:\s+(\w{5}):\s*(.*)/.exec(err);return no({code:m?.[1]||"XX000",message:m?.[2]||err})}ok(out.trim())}))}
class Q{
  w:string[]=[];o="";l="";op="select";payload:any=null;ret=false;cols="*";
  constructor(public table:string){}
  select(c="*"){if(this.op==="select")this.cols=c;else this.ret=true;return this}
  eq(c:string,v:any){this.w.push(`${col(c)} = ${lit(v)}`);return this}
  is(c:string,v:any){this.w.push(`${col(c)} is ${v===null?"null":v}`);return this}
  in(c:string,v:any[]){this.w.push(`${col(c)} in (${v.map(lit).join()})`);return this}
  gte(c:string,v:any){this.w.push(`${col(c)} >= ${lit(v)}`);return this}
  lte(c:string,v:any){this.w.push(`${col(c)} <= ${lit(v)}`);return this}
  order(c:string,x:{ascending:boolean}){this.o=` order by ${col(c)} ${x.ascending?"asc":"desc"}`;return this}
  limit(n:number){this.l=` limit ${n}`;return this}
  update(p:any){this.op="update";this.payload=p;return this}
  insert(p:any){this.op="insert";this.payload=p;return this}
  upsert(p:any){this.op="upsert";this.payload=p;return this}
  delete(){this.op="delete";return this}
  abortSignal(){return this}
  async maybeSingle(){const r=await this.run();return r.error?r:{data:r.data[0]??null,error:null}}
  then(a:any,b:any){return this.run().then(a,b)}
  async run():Promise<{data:any;error:any}>{
    if(pause.before)await pause.before(this);
    const t=`public."${this.table}"`,w=this.w.length?` where ${this.w.join(" and ")}`:"";let q="";
    const rows=[].concat(this.payload??[]) as any[];const keys=Object.keys(rows[0]||{});const list=keys.map(k=>`"${k}"`).join();
    const from=`from jsonb_populate_recordset(null::${t}, ${lit(rows)})`;
    if(this.op==="select")q=`select ${this.cols} from ${t}${w}${this.o}${this.l}`;
    if(this.op==="update")q=`update ${t} set ${keys.map(k=>`"${k}" = x."${k}"`).join()} from (select ${list} ${from}) x${w.replace(/"(id|sid|token|payload|applied_at|claim_id|answer)"/g,`${t}."$1"`)} returning ${t}.*`;
    if(this.op==="delete")q=`delete from ${t}${w} returning *`;
    if(this.op==="insert"||this.op==="upsert")q=`insert into ${t}(${list}) select ${list} ${from}${this.op==="upsert"?` on conflict (id) do update set ${keys.map(k=>`"${k}" = excluded."${k}"`).join()}`:""} returning *`;
    try{const out=await sql(`with q as (${q}) select coalesce(json_agg(q),'[]')${this.op==="upsert"&&slow.upsert?`, pg_sleep(${slow.upsert})`:""} from q`);return {data:JSON.parse(out.replace(/\|$/,"")),error:null}}catch(e){return {data:null,error:e}}
  }
}
async function rpc(name:string,a:Record<string,any>){
  try{return {data:JSON.parse(await sql(`select to_json(${name}(${Object.entries(a).map(([k,v])=>`${k} => ${lit(v)}`).join()}))`)),error:null}}catch(e){return {data:null,error:e}}
}
export const supabaseAdmin={from:(t:string)=>new Q(t),rpc,auth:{}};
