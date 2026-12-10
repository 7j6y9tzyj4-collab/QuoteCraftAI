import {supabaseAdmin} from "./supabaseAdmin";
import {statementTotals,dueNowOf,type Statement} from "./statement";
import {normName} from "./clients";

export const sameClient=(a:string,b:string)=>normName(a)===normName(b);

/** Чий це клієнт: незмінний clientId (новіші посилання) або, для старих посилань, ім'я — лише якщо воно
 *  однозначно вказує на ОДНОГО клієнта. Два клієнти з однаковим ім'ям = ambiguous → нічого не показуємо. */
export async function resolveClient(userId:string,name:string,clientId?:string|null){
  if(clientId)return {id:String(clientId),ambiguous:false};
  const n=normName(name);if(!n)return {id:null,ambiguous:true};
  const {data}=await supabaseAdmin.from("user_clients").select("id,data").eq("user_id",userId);
  const hits=((data||[]) as {id:string;data:{name?:string}}[]).filter(r=>normName(r.data?.name||"")===n);
  return hits.length>1?{id:null,ambiguous:true}:{id:hits[0]?.id??null,ambiguous:false};
}
/** чи належить запис (проєкт / естімейт) цьому клієнтові: за id, а старий запис без id — за ім'ям */
export function belongs(rec:{client?:string;clientId?:string|null},who:{id:string|null;ambiguous:boolean},name:string){
  if(who.ambiguous)return false;
  if(rec.clientId)return !!who.id&&rec.clientId===who.id;
  return sameClient(rec.client||"",name);
}
/** проєкти клієнта з цифрами — для кабінету клієнта і оплати «все одразу» */
export async function clientProjects(userId:string,client:string,clientId?:string|null){
  const who=await resolveClient(userId,client,clientId);
  const {data:row}=await supabaseAdmin.from("user_statements").select("statements").eq("user_id",userId).maybeSingle();
  const list=((row?.statements||[]) as Statement[]).filter(s=>!s.own&&belongs(s,who,client));
  return list.map(s=>{const t=statementTotals(s);const d=dueNowOf(s,t);return {s,t,due:d}});
}

/** посилання-рахунок для проєкту: існуюче або нове */
export async function invoiceTokenFor(userId:string,s:Statement,company:string,contact:string):Promise<string>{
  const {data:rows}=await supabaseAdmin.from("shared_quotes").select("token").eq("user_id",userId).eq("data->>kind","invoice").eq("data->>sid",s.id).is("revoked_at",null).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).limit(1);
  const tok=(rows as any[]|null)?.[0]?.token as string|undefined;
  if(tok)return tok; // живе посилання (не відкликане і не прострочене)
  const token=crypto.randomUUID();
  await supabaseAdmin.from("shared_quotes").insert({token,user_id:userId,status:"sent",data:{v:1,kind:"invoice",sid:s.id,client:s.client,project:s.project,company,contact}});
  return token;
}
