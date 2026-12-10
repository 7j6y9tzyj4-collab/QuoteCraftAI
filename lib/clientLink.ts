import type {User} from "@supabase/supabase-js";
import {supabase} from "./supabase";
import {companyName,companyContact} from "./company";
import {pickPortalLink,type PortalRow} from "./clientLinkPick";

// 👤 Кабінет клієнта (/q/<token>, kind "client"): усі проєкти, рахунки й залишки клієнта на одній сторінці.
export async function clientPortalLink(user:User,client:string,clientId?:string|null):Promise<string>{
  const name=String(client||"").trim();if(!name)throw new Error("Немає імені клієнта");
  const {data:rows}=await supabase.from("shared_quotes").select("token,data,revoked_at,expires_at").eq("user_id",user.id).eq("data->>kind","client");
  // скільки клієнтів з таким ім'ям — старе посилання без id беремо лише коли ім'я однозначне
  const {data:cl}=await supabase.from("user_clients").select("data").eq("user_id",user.id);
  const same=((cl||[]) as {data?:{name?:string}}[]).filter(c=>String(c.data?.name||"").trim().toLowerCase().replace(/\s+/g," ")===name.toLowerCase().replace(/\s+/g," ")).length;
  const now=Date.now();
  const hit=pickPortalLink((rows||[]) as PortalRow[],clientId,name,same,now);
  const data={v:1,kind:"client",client:name,...(clientId?{clientId}:{}),company:companyName(),contact:companyContact()};
  const expires_at=new Date(now+365*864e5).toISOString(); // повторне «поділитись» продовжує дію на рік
  let token=hit?.token as string|undefined;
  if(token){const {error}=await supabase.from("shared_quotes").update({data,expires_at,updated_at:new Date().toISOString()}).eq("token",token);if(error)throw error}
  else{token=crypto.randomUUID();const {error}=await supabase.from("shared_quotes").insert({token,user_id:user.id,data,status:"sent"});if(error)throw error}
  return `${window.location.origin}/q/${token}`;
}
