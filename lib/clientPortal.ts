import {supabaseAdmin} from "./supabaseAdmin";
import {statementTotals,dueNowOf,type Statement} from "./statement";
import {normName} from "./clients";
import {belongs,sameClient} from "./clientPortalRules";
export {belongs,sameClient};


/** Чий це кабінет. Посилання з clientId — лише записи цього клієнта (за id).
 *  Старе посилання без clientId — лише записи, що теж не мають clientId і мають те саме ім'я;
 *  записи з clientId (тобто прив'язані до конкретного клієнта) через старе посилання НЕ видно ніколи —
 *  навіть якщо клієнта видалили і створили іншого з таким самим ім'ям. */
export async function resolveClient(_userId:string,name:string,clientId?:string|null){
  if(clientId)return {id:String(clientId),ambiguous:false};
  return {id:null as string|null,ambiguous:!normName(name)};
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
  await supabaseAdmin.from("shared_quotes").insert({token,user_id:userId,status:"sent",data:{v:1,kind:"invoice",sid:s.id,client:s.client,...(s.clientId?{clientId:s.clientId}:{}),project:s.project,company,contact}});
  return token;
}
