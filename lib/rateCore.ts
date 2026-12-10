// Ліміт частоти — ядро без залежностей (тестується окремо).
// "ok" — лише коли база явно відповіла true; "limited" — явно false; будь-що інше (null, рядок, помилка, виняток) — "error".
export type RateState="ok"|"limited"|"error";
export async function rateState(call:()=>PromiseLike<{data:unknown;error:unknown}>):Promise<RateState>{
  try{
    const {data,error}=await call();
    if(error)return "error";
    if(data===true)return "ok";
    if(data===false)return "limited";
    return "error";
  }catch{return "error"}
}
