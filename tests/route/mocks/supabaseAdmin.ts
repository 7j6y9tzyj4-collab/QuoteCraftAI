// In-memory stand-in for the Supabase admin client — just enough of the query builder and RPCs used by
// app/api/worker-geo/route.ts. `db.migrated=false` simulates production before the GPS-1s migration:
// the new table is missing and writes to the new columns fail (like PostgREST would), so fail-safe paths are exercised.
type Row=Record<string,any>;
const NEW_EVENT_COLS=["phone_fired_at","fix_at","attempts","app_version","domain","assignment_ref","zone","decision_v2","reason_v2","confirm_v2","confirm_reason_v2"];
export const db:{migrated:boolean;gps7a:boolean;t:Record<string,Row[]>;log:string[]}={migrated:true,gps7a:true,t:{},log:[]};
export function reset(migrated=true,gps7a=migrated){db.migrated=migrated;db.gps7a=gps7a;db.t={worker_links:[],worker_geo_events:[],worker_shifts:[],worker_inbox:[],worker_gaps:[],geo_cache:[],geo_settings:[]};db.log=[]}
reset();
let seq=1;
/** fault injection: return true for a SELECT that should fail with a timeout */
export const faults:{select:((table:string,cols:string[])=>boolean)|null}={select:null};
const missingCol=(table:string,cols:string[])=>(!db.migrated&&table==="worker_geo_events"&&cols.some(c=>NEW_EVENT_COLS.includes(c)))||(!db.gps7a&&table==="worker_links"&&cols.some(c=>c==="self"||c==="gps_domain"));
const missingTable=(table:string)=>!db.migrated&&table==="geo_settings";
const err=(code:string,message:string)=>({code,message});

/** a column or a JSON path like payload->>splitBy */
const val=(r:Row,c:string)=>{const m=/^(\w+)->>(\w+)$/.exec(c);return m?r[m[1]]?.[m[2]]:r[c]};
const canon=(x:any):string=>Array.isArray(x)?`[${x.map(canon).join()}]`:x&&typeof x==="object"?`{${Object.keys(x).filter(k=>x[k]!==undefined).sort().map(k=>JSON.stringify(k)+":"+canon(x[k])).join()}}`:JSON.stringify(x);
/** test hook: runs before each statement — lets a test stop one request exactly between two statements */
export const pause:{before:((q:{table:string;op:string;payload:any})=>Promise<void>|void)|null}={before:null};
/** fault injection for bulk writes: return true to fail the statement (nothing written) */
export const bulk:{fail:boolean}={fail:false};
class Q{
  f:((r:Row)=>boolean)[]=[];ord:{c:string;asc:boolean}|null=null;lim:number|null=null;op:"select"|"update"|"insert"|"upsert"|"delete"="select";
  payload:any=null;cols:string[]=[];ret=false;opts:any={};
  constructor(public table:string){}
  select(c="*"){if(this.op==="select")this.cols=c==="*"?[]:c.split(",").map(s=>s.trim());else this.ret=true;return this}
  fc:string[]=[];
  // a jsonb column is compared as a value (key order does not matter), like payload=eq.{"…"} in PostgREST
  eq(c:string,v:any){this.fc.push(c);this.f.push(r=>{const x=val(r,c);return x&&typeof x==="object"?canon(x)===canon(JSON.parse(String(v))):x===v});return this}
  is(c:string,v:any){this.f.push(r=>(val(r,c)??null)===v);return this}
  in(c:string,v:any[]){this.f.push(r=>v.includes(r[c]));return this}
  not(c:string,_o:string,_v:any){this.f.push(r=>r[c]!=null);return this}
  gte(c:string,v:any){this.f.push(r=>r[c]!=null&&String(r[c])>=String(v));return this}
  lte(c:string,v:any){this.f.push(r=>r[c]!=null&&String(r[c])<=String(v));return this}
  gt(c:string,v:any){this.f.push(r=>r[c]!=null&&String(r[c])>String(v));return this}
  lt(c:string,v:any){this.f.push(r=>r[c]!=null&&String(r[c])<String(v));return this}
  order(c:string,o:{ascending:boolean}){this.ord={c,asc:o.ascending};return this}
  limit(n:number){this.lim=n;return this}
  update(p:Row){this.op="update";this.payload=p;return this}
  insert(p:Row){this.op="insert";this.payload=p;return this}
  upsert(p:Row,o:any){this.op="upsert";this.payload=p;this.opts=o||{};return this}
  delete(){this.op="delete";return this}
  abortSignal(_s:AbortSignal){return this}
  async maybeSingle(){const r=await this.run();if(r.error)return r;return {data:(r.data||[])[0]??null,error:null}}
  async single(){const r=await this.run();if(r.error)return r;return {data:(r.data||[])[0]??null,error:(r.data||[]).length?null:err("PGRST116","no rows")}}
  then(res:any,rej:any){return this.run().then(res,rej)}
  rows(){return db.t[this.table]||(db.t[this.table]=[])}
  async run():Promise<{data:any;error:any}>{
    if(pause.before)await pause.before(this);
    if(missingTable(this.table))return {data:null,error:err("42P01",`relation ${this.table} does not exist`)};
    if(this.op==="select"&&faults.select?.(this.table,this.cols))return {data:null,error:err("57014","canceling statement due to statement timeout")};
    if(this.op==="select"&&missingCol(this.table,[...this.cols,...this.fc]))return {data:null,error:err("42703","column does not exist")};
    const all=this.rows();let hit=all.filter(r=>this.f.every(f=>f(r)));
    if(this.op==="select"){
      if(this.ord){const {c,asc}=this.ord;hit=[...hit].sort((a,b)=>(String(a[c])<String(b[c])?-1:1)*(asc?1:-1))}
      if(this.lim!=null)hit=hit.slice(0,this.lim);
      return {data:hit.map(r=>({...r})),error:null};
    }
    if(this.op==="update"){
      if(missingCol(this.table,Object.keys(this.payload)))return {data:null,error:err("42703","column does not exist")};
      for(const r of hit)Object.assign(r,this.payload);db.log.push(`update ${this.table} ${Object.keys(this.payload).join(",")}`);
      return {data:this.ret?hit.map(r=>({...r})):null,error:null};
    }
    if(this.op==="delete"){db.t[this.table]=all.filter(r=>!hit.includes(r));return {data:this.ret?hit.map(r=>({...r})):null,error:null}}
    if(this.op==="upsert"&&Array.isArray(this.payload)){   // INSERT … ON CONFLICT (id) DO UPDATE: one statement, all or nothing
      if(bulk.fail)return {data:null,error:err("57014","canceling statement due to statement timeout")};
      const next=[...all];
      for(const p of this.payload){const i=next.findIndex(r=>r.id===p.id);if(i>=0)next[i]={...next[i],...p};else next.push({...p})}
      const shifts=next.filter(r=>r.kind==="hours"&&r.payload?.shift).map(r=>r.payload.shift);
      if(new Set(shifts).size!==shifts.length)return {data:null,error:err("23505","worker_inbox_one_hours_per_shift")};
      db.t[this.table]=next;return {data:null,error:null};
    }
    if(this.op==="insert"||this.op==="upsert"){
      const row={id:`row-${seq++}`,created_at:new Date().toISOString(),...this.payload};
      if(this.table==="worker_shifts"&&all.some(r=>r.token===row.token&&r.end_at==null))return {data:null,error:err("23505","one open shift")};
      if(this.op==="upsert"&&this.table==="worker_gaps"&&all.some(r=>r.token===row.token&&r.from_at===row.from_at))return {data:[],error:null};
      all.push(row);db.log.push(`insert ${this.table}`);
      return {data:this.ret?[{...row}]:null,error:null};
    }
    return {data:null,error:null};
  }
}

async function rpc(name:string,a:any):Promise<{data:any;error:any}>{
  const ev=db.t.worker_geo_events;
  if(name==="begin_geo_event"){
    const r=ev.find(x=>x.token===a.p_token&&x.eid===a.p_eid);
    if(r)return {data:r.status==="processed"?"duplicate":"busy",error:null};
    ev.push({token:a.p_token,eid:a.p_eid,event:a.p_event,at:a.p_at,status:"pending",created_at:new Date().toISOString()});
    return {data:"new",error:null};
  }
  if(name==="finish_geo_event"){
    const r=ev.find(x=>x.token===a.p_token&&x.eid===a.p_eid);if(!r)return {data:false,error:null};
    if(a.p_ok){r.status="processed";return {data:true,error:null}}
    if(r.status==="pending"){db.t.worker_geo_events=ev.filter(x=>x!==r);return {data:true,error:null}}
    return {data:false,error:null};
  }
  if(name==="bind_geo_device"){
    const l=db.t.worker_links.find(x=>x.token===a.p_token);if(!l)return {data:null,error:null};
    if(!l.geo_device)l.geo_device=a.p_device_hash;return {data:l.geo_device,error:null};
  }
  if(name==="close_shift"){
    const s=db.t.worker_shifts.find(x=>x.id===a.p_shift);if(!s||s.end_at!=null)return {data:false,error:null};
    s.end_at=a.p_end;s.hours=a.p_hours;if(a.p_inbox)db.t.worker_inbox.push({id:`inb-${seq++}`,token:s.token,user_id:s.user_id,worker:s.worker,sid:s.sid,kind:"hours",created_at:new Date().toISOString(),applied_at:null,payload:{...a.p_inbox,shift:s.id},shift:s.id,...a.p_inbox});
    return {data:true,error:null};
  }
  if(name==="reopen_shift"){
    // mirrors supabase/migrations/20261210230000_audit_round7.sql reopen_shift(p_shift, p_token, p_at)
    const sh=db.t.worker_shifts,s=sh.find(x=>x.id===a.p_shift&&x.token===a.p_token&&x.end_at!=null&&x.source==="geo");
    if(!s||!a.p_at)return {data:false,error:null};
    const at=Date.parse(a.p_at),end=Date.parse(s.end_at);
    if(at<end||at-end>=20*60e3)return {data:false,error:null};
    if(sh.some(x=>x.token===a.p_token&&x.id!==s.id&&x.end_at!=null&&Date.parse(x.end_at)>end))return {data:false,error:null};
    if(sh.some(x=>x.token===a.p_token&&x.end_at==null))return {data:false,error:null};
    if(db.t.worker_inbox.some(x=>x.payload?.shift===s.id&&(x.applied_at||(x.claimed_at&&Date.now()-Date.parse(x.claimed_at)<15*60e3))))return {data:false,error:null};
    db.t.worker_inbox=db.t.worker_inbox.filter(x=>x.shift!==s.id);s.end_at=null;s.hours=null;
    return {data:true,error:null};
  }
  if(name==="owner_self_link"){
    // mirrors supabase/migrations/20261220120000_gps7a_owner_self.sql (one active self link per user and domain)
    if(!db.migrated)return {data:null,error:err("PGRST202","Could not find the function public.owner_self_link")};
    const l=db.t.worker_links.find(x=>x.user_id===a.p_user&&x.self===true&&!x.revoked&&(x.gps_domain||"renovation")===a.p_domain);
    if(l)return {data:l.token,error:null};
    const token=`${String(seq++).padStart(8,"0")}-5e1f-4000-8000-000000000000`;
    db.t.worker_links.push({token,user_id:a.p_user,worker:"Я",rate:0,projects:[],revoked:false,self:true,gps_domain:a.p_domain,geo_device:null});
    return {data:token,error:null};
  }
  return {data:null,error:err("42883",`no rpc ${name}`)};
}
/** auth double: a JWT "jwt:<uid>" belongs to <uid> */
const auth={async getUser(jwt:string){const m=/^jwt:(.+)$/.exec(String(jwt||""));return {data:{user:m?{id:m[1]}:null},error:m?null:{message:"bad jwt"}}}};
export const supabaseAdmin={from:(t:string)=>new Q(t),rpc,auth};
