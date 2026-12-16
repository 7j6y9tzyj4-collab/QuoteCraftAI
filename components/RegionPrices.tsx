"use client";
import {qmConfirm} from "@/components/qm2/dialog";
import {useEffect,useState} from "react";
import type {User} from "@supabase/supabase-js";
import {supabase} from "@/lib/supabase";
import type {PriceRule} from "@/lib/types";
import {STATE_COST,zipState,regionFactor,roundRate} from "@/lib/region";

// 📍 Регіон: ZIP → штат → ціни праці множаться на коефіцієнт (базовий прайс — Чикаго)
export default function RegionPrices({user,prices,onSave}:{user:User|null;prices:PriceRule[];onSave:(x:PriceRule[])=>Promise<string>}){
  const [zip,setZip]=useState("");const [applied,setApplied]=useState(1);const [savedZip,setSavedZip]=useState("");
  const [msg,setMsg]=useState("");const [busy,setBusy]=useState(false);const [ok,setOk]=useState(true);
  useEffect(()=>{if(!user)return;supabase.from("user_settings").select("zip,region_factor").eq("user_id",user.id).maybeSingle().then(({data,error}:{data:any;error:any})=>{
    if(error){setOk(false);return}
    setZip(data?.zip||"");setSavedZip(data?.zip||"");setApplied(Number(data?.region_factor)||1)})},[user]);
  if(!user||!ok)return null;
  const st=zipState(zip);const f=regionFactor(st);const name=st?STATE_COST[st]?.[0]:"";
  const ratio=f/applied;const pct=Math.round((f-1)*100);
  async function apply(){
    if(!user||!st)return;
    if(Math.abs(ratio-1)<0.005){await supabase.from("user_settings").upsert({user_id:user.id,zip:zip.trim(),region_factor:f,updated_at:new Date().toISOString()},{onConflict:"user_id"});setSavedZip(zip.trim());setMsg("ZIP збережено. Ціни вже під цей регіон.");return}
    if(!await qmConfirm(`Перерахувати ставки праці під ${name}? Усі ціни помножаться на ${ratio.toFixed(2)}. Потім окремі ціни можна підправити вручну.`))return;
    setBusy(true);setMsg("");
    try{
      const next=prices.map(p=>({...p,rate:roundRate((Number(p.rate)||0)*ratio),...(typeof p.rateMin==="number"?{rateMin:roundRate(p.rateMin*ratio)}:{}),...(typeof p.rateMax==="number"?{rateMax:roundRate(p.rateMax*ratio)}:{})}));
      await onSave(next);
      const {error}=await supabase.from("user_settings").upsert({user_id:user.id,zip:zip.trim(),region_factor:f,updated_at:new Date().toISOString()},{onConflict:"user_id"});
      if(error)throw error;
      setApplied(f);setSavedZip(zip.trim());setMsg(`Готово: ціни перераховано під ${name}.`);
    }catch(e){setMsg("Не вдалося: "+(e instanceof Error?e.message:String(e)))}finally{setBusy(false)}
  }
  return <section className="panel" style={{marginBottom:12}}>
    <h2 style={{margin:"0 0 6px"}}>📍 Мій регіон</h2>
    <p className="muted" style={{fontSize:14,margin:"0 0 8px"}}>Стартові ціни програми — під Чикаго. Введи свій ZIP, і ставки праці перерахуються під твій штат.</p>
    <div style={{display:"flex",gap:8,alignItems:"center"}}>
      <input inputMode="numeric" maxLength={5} placeholder="ZIP, напр. 28202" value={zip} onChange={e=>setZip(e.target.value.replace(/\D/g,"").slice(0,5))} style={{maxWidth:160}}/>
      <button className="primary" disabled={busy||!st||(zip.trim()===savedZip&&Math.abs(ratio-1)<0.005)} onClick={apply}>{busy?"Рахую…":"Застосувати"}</button>
    </div>
    {zip.length>=3&&<p style={{fontSize:14,margin:"8px 0 0"}}>{st?<><b>{name}</b>: ціни {pct===0?"як у Чикаго":pct<0?`~${-pct}% нижчі, ніж у Чикаго`:`~${pct}% вищі, ніж у Чикаго`}.</>:"Не впізнав ZIP."}</p>}
    {msg&&<p className="muted" style={{fontSize:14,margin:"6px 0 0"}}>{msg}</p>}
  </section>;
}
