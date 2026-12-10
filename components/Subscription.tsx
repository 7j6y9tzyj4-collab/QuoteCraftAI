"use client";
import {useEffect,useState} from "react";
import type {User} from "@supabase/supabase-js";
import {supabase} from "@/lib/supabase";

// 💳 Підписка QuoteMaister: стан, пробний період, оформлення і керування (через Stripe)
type St={ok:boolean;status:"admin"|"active"|"trial"|"expired";daysLeft:number;periodEnd?:string|null;price:string;ready:boolean};
async function hdr(){const {data}=await supabase.auth.getSession();const t=data.session?.access_token;return t?{Authorization:`Bearer ${t}`,"Content-Type":"application/json"}:null}

export default function Subscription({user}:{user:User|null}){
  const [st,setSt]=useState<St|null>(null);const [busy,setBusy]=useState(false);const [err,setErr]=useState("");
  useEffect(()=>{if(!user)return;(async()=>{const h=await hdr();if(!h)return;const r=await fetch("/api/billing",{headers:h});const j=await r.json();if(r.ok)setSt(j);else setErr(j?.error||"")})()},[user?.id]);
  async function go(action:"checkout"|"portal"){
    setBusy(true);setErr("");
    try{const h=await hdr();if(!h)throw new Error("Увійди в акаунт.");const r=await fetch("/api/billing",{method:"POST",headers:h,body:JSON.stringify({action})});const j=await r.json();if(!r.ok)throw new Error(j?.error||"Помилка");location.href=j.url}
    catch(e){setErr(e instanceof Error?e.message:"Помилка");setBusy(false)}
  }
  if(!user)return null;
  const box:React.CSSProperties={padding:14,borderRadius:14,background:"#f8fafc",border:"1px solid #e4e7ec",marginTop:12};
  return <section style={box}>
    <h3 style={{margin:"0 0 6px"}}>💳 Підписка QuoteMaister</h3>
    {!st&&!err&&<p className="muted">Завантажую…</p>}
    {st?.status==="admin"&&<p>Ти власник програми — без обмежень.</p>}
    {st?.status==="active"&&<><p>✅ Підписка активна{st.periodEnd?` до ${new Date(st.periodEnd).toLocaleDateString("uk-UA")}`:""}.</p><button className="secondary" disabled={busy} onClick={()=>go("portal")}>Керувати підпискою / картка / скасувати</button></>}
    {st?.status==="trial"&&<p>🎁 Безкоштовний період: залишилось <b>{st.daysLeft} {st.daysLeft===1?"день":st.daysLeft<5?"дні":"днів"}</b>.</p>}
    {st?.status==="expired"&&<p style={{color:"#b42318"}}>Безкоштовний період закінчився. AI-естімейти й чеки знову запрацюють після оформлення підписки. Усі дані збережені.</p>}
    {(st?.status==="trial"||st?.status==="expired")&&(st.ready
      ?<button className="primary" disabled={busy} onClick={()=>go("checkout")} style={{width:"100%"}}>{busy?"…":`Оформити підписку — ${st.price}`}</button>
      :<p className="muted" style={{fontSize:13}}>Оплата підписки скоро запрацює.</p>)}
    {err&&<p style={{color:"#b42318",fontSize:14}}>{err}</p>}
  </section>;
}
