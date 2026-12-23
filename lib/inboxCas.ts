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
/** Update one record only if it is still not applied AND its whole payload and project are the ones that were read (a request that
 *  read an older state changes nothing). true — written, false — it has changed meanwhile. */
export async function casInbox(row:{id:string;sid:string;payload:Payload},patch:Record<string,unknown>):Promise<boolean>{
  const {data,error}=await supabaseAdmin.from("worker_inbox").update(patch).eq("id",row.id).eq("sid",row.sid).is("applied_at",null)
    .eq("payload",JSON.stringify(row.payload)).select("id");
  if(error)throw error;
  return (data||[]).length===1;
}
/** One break = one record with payload.gap (unique in the proposed index); the other parts of a divided break carry splitGap. */
export const gapOf=(p:Payload):string=>String(p?.gap||p?.splitGap||"");
