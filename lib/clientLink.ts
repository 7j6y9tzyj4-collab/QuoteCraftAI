import type {User} from "@supabase/supabase-js";
import {supabase} from "./supabase";
import {companyName,companyContact} from "./company";

// 👤 Кабінет клієнта (/q/<token>, kind "client"): усі проєкти, рахунки й залишки клієнта на одній сторінці.
export async function clientPortalLink(user:User,client:string,clientId?:string|null):Promise<string>{
  const name=String(client||"").trim();if(!name)throw new Error("Немає імені клієнта");
  const {data:rows}=await supabase.from("shared_quotes").select("token,data,revoked_at,expires_at").eq("user_id",user.id).eq("data->>kind","client");
  const now=Date.now();
  const live=((rows||[]) as any[]).filter(r=>!r.revoked_at&&(!r.expires_at||new Date(r.expires_at).getTime()>now));
  // спершу — посилання саме цього клієнта (за незмінним id); старе посилання без id — лише якщо ім'я те саме
  const hit=(clientId&&live.find(r=>r.data?.clientId===clientId))
    ||live.find(r=>!r.data?.clientId&&String(r.data?.client||"").trim().toLowerCase()===name.toLowerCase());
  const data={v:1,kind:"client",client:name,...(clientId?{clientId}:{}),company:companyName(),contact:companyContact()};
  const expires_at=new Date(now+365*864e5).toISOString(); // повторне «поділитись» продовжує дію на рік
  let token=hit?.token as string|undefined;
  if(token){const {error}=await supabase.from("shared_quotes").update({data,expires_at,updated_at:new Date().toISOString()}).eq("token",token);if(error)throw error}
  else{token=crypto.randomUUID();const {error}=await supabase.from("shared_quotes").insert({token,user_id:user.id,data,status:"sent"});if(error)throw error}
  return `${window.location.origin}/q/${token}`;
}
