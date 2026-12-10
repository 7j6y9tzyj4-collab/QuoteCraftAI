import type {User} from "@supabase/supabase-js";
import {supabase} from "./supabase";
import {companyName,companyContact} from "./company";
import type {Room} from "./survey";

const EN:Record<string,string>={"Двері":"Door","Вікно":"Window","Проріз":"Opening"};
/** знімок кімнати для клієнта: без фото, сканів, нотаток і AI-плану; назви англійською */
export function roomSnapshot(r:Room):Room{
  return {id:r.id,name:r.name,length:r.length,width:r.width,height:r.height,photos:[],notes:"",
    openings:(r.openings||[]).map(o=>({...o,name:EN[o.name]||(/[а-яіїєґ]/i.test(o.name)?(/двер/i.test(o.name)?"Door":"Opening"):o.name)})),
    fixtures:(r.fixtures||[]).map(f=>({...f,label:f.label&&!/[а-яіїєґ]/i.test(f.label)?f.label:undefined,fromPhoto:undefined,fromScan:undefined})),
    walls:r.walls||[],ceiling:r.ceiling,tiles:r.tiles,parts:r.parts||[],outline:r.outline,floorTile:r.floorTile,look:r.look};
}
// 🧊 3D-план для клієнта (/q/<token>, kind "room3d") — одне посилання на кімнату, при повторному «поділитись» оновлюється
export async function roomShareLink(user:User,room:Room,client?:string,project?:string):Promise<string>{
  const {data:rows}=await supabase.from("shared_quotes").select("token,data,revoked_at,expires_at").eq("user_id",user.id).eq("data->>kind","room3d");
  const hit=((rows||[]) as any[]).find(r=>r.data?.roomId===room.id&&!r.revoked_at&&(!r.expires_at||new Date(r.expires_at).getTime()>Date.now()));
  const data={v:1,kind:"room3d",roomId:room.id,room:roomSnapshot(room),client:client||"",project:project||room.name||"",company:companyName(),contact:companyContact()};
  let token=hit?.token as string|undefined;
  if(token){const {error}=await supabase.from("shared_quotes").update({data,status:"sent",expires_at:new Date(Date.now()+365*864e5).toISOString(),updated_at:new Date().toISOString()}).eq("token",token);if(error)throw error}
  else{token=crypto.randomUUID();const {error}=await supabase.from("shared_quotes").insert({token,user_id:user.id,data,status:"sent"});if(error)throw error}
  return `${window.location.origin}/q/${token}`;
}
