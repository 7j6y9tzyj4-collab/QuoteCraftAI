import {merge3} from "./merge3";
// Ядро compare-and-swap збереження одного запису {id,data,revision}. Окремо від supabase-клієнта — щоб тестувати конкурентність.
const J=(x:unknown)=>JSON.stringify(x);
export async function casSave<T extends {id:string;updatedAt?:string}>(db:any,table:string,userId:string,local:T,base:T|undefined):Promise<{data:T;error:any}>{
  let data=local;
  for(let attempt=0;attempt<3;attempt++){
    const {data:row,error:re}=await db.from(table).select("data,revision").eq("id",local.id).maybeSingle() as {data:{data:T;revision:number}|null;error:any};
    if(re)return {data,error:re};
    if(!row){
      const {error}=await db.from(table).insert({id:data.id,user_id:userId,data,updated_at:data.updatedAt||new Date().toISOString()});
      if(error&&error.code==="23505")continue;
      return {data,error};
    }
    const cloud=row.data;
    data=local;
    if(!base||J(cloud)!==J(base)){data=merge3(base??cloud,local,cloud);if(J(data)!==J(local))data={...data,updatedAt:new Date().toISOString()}}
    const {data:upd,error}=await db.from(table).update({data,updated_at:data.updatedAt||new Date().toISOString()}).eq("id",data.id).eq("revision",row.revision).select("revision");
    if(error)return {data,error};
    if(upd&&upd.length)return {data,error:null};
    if(!base)base=cloud;
  }
  return {data,error:{message:"Запис щойно змінили на іншому пристрої — онови сторінку й перевір."}};
}
