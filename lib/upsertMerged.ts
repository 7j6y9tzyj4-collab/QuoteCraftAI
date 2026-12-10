import {supabase} from "@/lib/supabase";
import {merge3} from "@/lib/merge3";
// Збереження одного запису (клієнт, розрахунок) з optimistic locking:
// читаємо свіжий рядок разом з revision → зливаємо (base = яким я його бачив, local = мої правки, cloud = що в акаунті) →
// оновлюємо лише якщо revision не змінився (compare-and-swap). Якщо хтось встиг змінити — повторюємо (до 3 разів).
const J=(x:unknown)=>JSON.stringify(x);
export async function upsertMerged<T extends {id:string;updatedAt?:string}>(table:string,userId:string,local:T,base:T|undefined):Promise<{data:T;error:any}>{
  let data=local;
  for(let attempt=0;attempt<3;attempt++){
    const {data:row,error:re}=await supabase.from(table).select("data,revision").eq("id",local.id).maybeSingle() as {data:{data:T;revision:number}|null;error:any};
    if(re)return {data,error:re};
    if(!row){
      const {error}=await supabase.from(table).insert({id:data.id,user_id:userId,data,updated_at:data.updatedAt||new Date().toISOString()});
      if(error&&error.code==="23505")continue; // хтось створив цей запис одночасно — читаємо й зливаємо
      return {data,error};
    }
    const cloud=row.data;
    if(J(cloud)!==J(base??cloud)||!base){data=merge3(base??cloud,local,cloud);if(J(data)!==J(local))data={...data,updatedAt:new Date().toISOString()}}
    const {data:upd,error}=await supabase.from(table).update({data,updated_at:data.updatedAt||new Date().toISOString()}).eq("id",data.id).eq("revision",row.revision).select("revision");
    if(error)return {data,error};
    if(upd&&upd.length)return {data,error:null};
    // revision змінився між читанням і записом — пробуємо ще раз; base не міняємо (це версія, від якої редагували)
    if(!base)base=cloud;
  }
  return {data,error:{message:"Запис щойно змінили на іншому пристрої — онови сторінку й перевір."}};
}
