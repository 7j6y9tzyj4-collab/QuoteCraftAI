"use client";
import {useRef,useState} from "react";
import SignaturePad,{SigImg,type SigHandle} from "./SignaturePad";
import type {QuoteLine} from "@/lib/sharedQuote";
import ZelleBox from "./ZelleBox";

const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const r2=(n:number)=>Math.round(n*100)/100;

// Сторінка клієнта: опційні позиції — галочками, сума перераховується; потім ім'я → Accept → (за бажанням) завдаток карткою.
export default function OptionsAccept({token,optional,baseTotal,depositPct,accepted,acceptedName,acceptedAt,acceptedSig="",chosen,zelle}:{
  token:string;optional:QuoteLine[];baseTotal:number;depositPct:number;
  accepted:boolean;acceptedName:string;acceptedAt:string;acceptedSig?:string;chosen?:number[];zelle:string;
}){
  const [sel,setSel]=useState<number[]>(chosen||[]);
  const [name,setName]=useState("");
  const [done,setDone]=useState(accepted?{name:acceptedName,at:acceptedAt,sig:acceptedSig}:null as null|{name:string;at:string;sig?:string});
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState("");
  const pad=useRef<SigHandle>(null);
  const add=sel.reduce((a,i)=>a+(optional[i]?.total||0),0);
  const total=r2(baseTotal+add);
  const deposit=r2(total*depositPct/100);
  const toggle=(i:number)=>{if(done)return;setSel(s=>s.includes(i)?s.filter(x=>x!==i):[...s,i].sort((a,b)=>a-b))};
  async function accept(){
    if(!name.trim()){setErr("Please type your name.");return}
    const sig=pad.current?.get()||null;if(!sig){setErr("Please sign in the box.");return}
    setBusy(true);setErr("");
    try{
      const r=await fetch("/api/quote-accept",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,name:name.trim(),sig,options:sel})});
      const d=await r.json();if(!r.ok)throw new Error(d?.error||"Error");
      setDone({name:name.trim(),at:d.accepted_at,sig:sig||undefined});
    }catch(e){setErr(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
  }
  return <>
    {optional.length>0&&<>
      <h3 style={{marginTop:24}}>Optional add-ons</h3>
      <p style={{fontSize:14,color:"#636366",margin:"0 0 8px"}}>{done?"Add-ons you selected:":"Check the items you'd like to add — the total updates automatically."}</p>
      <div style={{display:"grid",gap:8}}>
        {optional.map((l,i)=>{const on=sel.includes(i);return <label key={i} style={{display:"flex",gap:12,alignItems:"flex-start",padding:12,borderRadius:12,border:`2px solid ${on?"#0071E3":"rgba(60,60,67,0.14)"}`,background:on?"#eff4ff":"#fff",cursor:done?"default":"pointer",opacity:done&&!on?.55:1}}>
          <input type="checkbox" checked={on} disabled={!!done} onChange={()=>toggle(i)} style={{width:22,height:22,marginTop:2,flex:"none"}}/>
          <span style={{flex:1}}><strong>{l.name}</strong>{l.note&&<span className="sharedNote" style={{display:"block"}}>{l.note}</span>}<small style={{color:"#636366"}}>{l.qty} {l.unit}</small></span>
          <b style={{whiteSpace:"nowrap"}}>+{money(l.total)}</b>
        </label>})}
      </div>
    </>}
    {optional.length>0&&<div className="sharedTotals" style={{marginTop:16}}>
      {add>0&&<><div><span>Estimate</span><span>{money(baseTotal)}</span></div><div><span>Selected add-ons</span><span>+{money(add)}</span></div></>}
      <div className="grand"><span>{add>0?"Your total":"Total"}</span><span>{money(total)}</span></div>
      {deposit>0&&<div><span>Required deposit ({depositPct}%)</span><strong>{money(deposit)}</strong></div>}
    </div>}
    {done?<>
      <div className="noPrint" style={{marginTop:24,padding:16,borderRadius:14,background:"rgba(52,199,89,0.14)",color:"#1B7A34"}}>
        ✓ Estimate accepted{done.name?` by ${done.name}`:""}{done.at?` on ${new Date(done.at).toLocaleDateString("en-US")}`:""} — {money(total)}. Thank you — we will contact you to schedule the work.<SigImg src={done.sig}/>
      </div>
      <ZelleBox zelle={zelle} amount={deposit}/>
    </>:<div className="noPrint" style={{marginTop:24,padding:16,borderRadius:14,border:"1px solid #D1D1D6"}}>
      <h3 style={{marginTop:0}}>Accept this estimate — {money(total)}</h3>
      <p style={{fontSize:14,color:"#636366"}}>Type your name, sign below and press Accept. This does not charge anything — we will contact you to confirm the schedule and deposit.</p>
      <SignaturePad ref={pad}/>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <input value={name} onChange={e=>setName(e.target.value)} placeholder="Your full name" style={{flex:"1 1 200px",padding:10,borderRadius:10,border:"1px solid #D1D1D6"}}/>
        <button className="primary" disabled={busy} onClick={accept}>{busy?"Sending…":"Accept estimate"}</button>
      </div>
      {err&&<p style={{color:"#C5221F",fontSize:14}}>{err}</p>}
    </div>}
  </>;
}
