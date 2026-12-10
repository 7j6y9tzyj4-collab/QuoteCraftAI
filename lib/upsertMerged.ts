import {supabase} from "@/lib/supabase";
import {merge3} from "@/lib/merge3";
// Збереження одного запису (клієнт, розрахунок) без затирання: якщо з іншого пристрою чи Claude запис уже змінили,
// спершу зливаємо (base = яким я його бачив, local = мої правки, cloud = що зараз в акаунті), тоді зберігаємо.
const J=(x:unknown)=>JSON.stringify(x);
export async function upsertMerged<T extends {id:string;updatedAt?:string}>(table:string,userId:string,local:T,base:T|undefined):Promise<{data:T;error:any}>{
  let data=local;
  if(base){
    const {data:row}=await supabase.from(table).select("data").eq("id",local.id).maybeSingle() as {data:{data:T}|null};
    const cloud=row?.data;
    if(cloud&&J(cloud)!==J(base)){data=merge3(base,local,cloud);data={...data,updatedAt:new Date().toISOString()}}
  }
  const {error}=await supabase.from(table).upsert({id:data.id,user_id:userId,data,updated_at:data.updatedAt||new Date().toISOString()},{onConflict:"id"});
  return {data,error};
}
