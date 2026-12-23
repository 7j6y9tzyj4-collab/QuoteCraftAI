// Changing a waiting hours record (worker_inbox) safely: a change is written only onto exactly the record that was read.
import {supabaseAdmin} from "@/lib/supabaseAdmin";

type Payload=Record<string,unknown>|null;
/** A crashed division frees its records after this time. The route lives 30 s at most (maxDuration), so a request that could
 *  still write is long gone before anybody may take its records over. */
export const RESERVE_MS=10*60e3;
/** the record is being divided between projects right now */
export const reserved=(p:Payload,now=Date.now())=>!!p?.splitBy&&now-Date.parse(String(p.splitAt||""))<RESERVE_MS;
/** without the marks of a reservation */
export const unreserved=(p:Payload):Record<string,unknown>=>{const {splitBy:_b,splitAt:_a,...rest}=p||{};void _b;void _a;return rest};
/** the owner's app is adding the record to a project right now (claim_inbox: a lease of 10 minutes, a new claim_id each time) */
export const LEASE_MS=10*60e3;
export const leased=(r:{claimed_at?:string|null},now=Date.now())=>!!r.claimed_at&&now-Date.parse(r.claimed_at)<LEASE_MS;
/** Update one record only if it is still not applied AND its whole payload and project are the ones that were read (a request that
 *  read an older state changes nothing). With `claim` — also only if nobody has claimed it since. true — written, false — it has changed meanwhile. */
export async function casInbox(row:{id:string;sid:string;payload:Payload},patch:Record<string,unknown>,claim?:{was:string|null}):Promise<boolean>{
  let q=supabaseAdmin.from("worker_inbox").update(patch).eq("id",row.id).eq("sid",row.sid).is("applied_at",null)
    .eq("payload",JSON.stringify(row.payload));
  if(claim)q=claim.was==null?q.is("claim_id",null):q.eq("claim_id",claim.was);
  const {data,error}=await q.select("id");
  if(error)throw error;
  return (data||[]).length===1;
}
/** Which of these records are already in the owner's projects, by the unique inbox id (any project: an entry may have been moved).
 *  A record can be there without applied_at: the app saved, then lost the connection before finish. Throws when it cannot be read. */
export async function storedInbox(userId:string,ids:string[]):Promise<Set<string>>{
  const {data,error}=await supabaseAdmin.from("user_statements").select("statements").eq("user_id",userId).maybeSingle();
  if(error)throw error;
  const list=(data as {statements?:unknown}|null)?.statements??[];
  if(!Array.isArray(list))throw new Error("statements unreadable");
  const want=new Set(ids),out=new Set<string>();
  for(const s of list as {workLog?:{inbox?:string}[]}[])for(const w of s?.workLog||[])if(w?.inbox&&want.has(w.inbox))out.add(w.inbox);
  return out;
}
/** One break = one record with payload.gap (unique in the proposed index); the other parts of a divided break carry splitGap. */
export const gapOf=(p:Payload):string=>String(p?.gap||p?.splitGap||"");
