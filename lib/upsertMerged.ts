import {supabase} from "@/lib/supabase";
import {casSave} from "@/lib/casCore";
// Збереження одного запису (клієнт, розрахунок) з optimistic locking (revision + compare-and-swap) і злиттям змін.
export function upsertMerged<T extends {id:string;updatedAt?:string}>(table:string,userId:string,local:T,base:T|undefined){
  return casSave<T>(supabase,table,userId,local,base);
}
