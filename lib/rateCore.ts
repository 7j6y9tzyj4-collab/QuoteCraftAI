// Ліміт частоти — ядро без залежностей (тестується окремо).
// "ok" — можна; "limited" — перевищено; "error" — облік недоступний (рішення приймає той, хто викликає).
export type RateState="ok"|"limited"|"error";
export async function rateState(call:()=>PromiseLike<{data:unknown;error:unknown}>):Promise<RateState>{
  try{const {data,error}=await call();if(error)return "error";return data===false?"limited":"ok"}
  catch{return "error"}
}
