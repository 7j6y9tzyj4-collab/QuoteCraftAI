import {NextRequest} from "next/server";
import {supabaseAdmin} from "./supabaseAdmin";
import {rateState,type RateState} from "./rateCore";
export type {RateState};

// Ліміт частоти: не більше max запитів з ключем key за windowSec.
// Якщо облік недоступний — за замовчуванням ВІДМОВЛЯЄМО (fail-closed). Кожен виклик вирішує явно.
export function rateCheck(key:string,max:number,windowSec:number):Promise<RateState>{
  return rateState(()=>supabaseAdmin.rpc("rate_hit",{p_key:key,p_max:max,p_window_sec:windowSec}));
}
export async function rateOk(key:string,max:number,windowSec:number,{onError="deny"}:{onError?:"deny"|"allow"}={}):Promise<boolean>{
  const s=await rateCheck(key,max,windowSec);
  if(s==="error"){console.error(`rate limit unavailable (${onError}) for ${key.split(":")[0]}`);return onError==="allow"}
  return s==="ok";
}
export const ipOf=(req:NextRequest)=>(req.headers.get("x-forwarded-for")||"").split(",")[0].trim()||req.headers.get("x-real-ip")||"unknown";
