"use client";
import StoreLinks from "@/components/StoreLinks";
import {nativeDocScan} from "@/lib/nativeApp";
import {useEffect,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import type {WorkerView,WorkerProject} from "@/lib/workerView";
import {addMonths,dayPay,monthSummary} from "@/lib/workerMonth";
import {prepareJobPhoto} from "@/lib/jobPhotos";
import ShopList from "@/components/ShopList";
import AutoTranslate from "@/components/AutoTranslate";
import {Receipt,Camera,Clock,Navigation,MapPin,ChevronRight,CircleCheck,KeyRound,TimerOff} from "lucide-react";

const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const today=()=>new Date().toLocaleDateString("sv-SE");
const fmtL=(d:string,loc:string)=>{const x=new Date(d+"T12:00:00");return isNaN(+x)?d:x.toLocaleDateString(loc,{weekday:"short",day:"numeric",month:"short"})};
type Lang="uk"|"en";
const T={
  uk:{call:"📞 Клієнт",hoursH:"⏱ Скільки працював",other:"інше число годин",note:"що робив (необов'язково)",save:(h:string)=>`✓ Записати ${h} год`,saving:"Записую…",saved:(h:number,d:string)=>`✓ Записано ${h} год за ${d}`,
    h:"год",total:"Разом на цьому об'єкті",pending:"⏳ — ще не переглянуто",media:"📷 Чеки й фото",rec:"🧾 Фото чека",reading:"Читаю чек…",photo:"🏗 Фото роботи",sending:"Надсилаю…",
    counts:(r:number,p:number)=>`Чеків по об'єкту: ${r} · фото: ${p}. Чек фотографуй рівно, щоб було видно суму.`,sent:"✓ Надіслано: ",recNo:"чек (сума не прочиталась — Василь перевірить)",ph:"фото",
    scope:"📋 Що робимо",opts:"Опції (тільки якщо клієнт погодив): ",buy:"📦 Матеріали з естімейту",buyHint:"Купив — одразу сфотографуй чек тут.",
    none:"Поки немає проєктів.",tr:"Перекладаю…",units:{each:"шт",sqft:"sq ft",linear_ft:"lin ft",hour:"год",room:"кімн."} as Record<string,string>,loc:"uk-UA"},
  en:{call:"📞 Client",hoursH:"⏱ Hours worked",other:"other number of hours",note:"what you did (optional)",save:(h:string)=>`✓ Save ${h} h`,saving:"Saving…",saved:(h:number,d:string)=>`✓ Saved ${h} h for ${d}`,
    h:"h",total:"Total on this job",pending:"⏳ — not reviewed yet",media:"📷 Receipts & photos",rec:"🧾 Receipt photo",reading:"Reading receipt…",photo:"🏗 Work photo",sending:"Sending…",
    counts:(r:number,p:number)=>`Receipts on this job: ${r} · photos: ${p}. Shoot the receipt straight so the total is readable.`,sent:"✓ Sent: ",recNo:"receipt (total not read — will be checked)",ph:"photo",
    scope:"📋 Scope of work",opts:"Options (only if the client approved): ",buy:"📦 Materials from the estimate",buyHint:"Bought something — take a photo of the receipt here.",
    none:"No projects yet.",tr:"Translating…",units:{each:"pcs",sqft:"sq ft",linear_ft:"lin ft",hour:"h",room:"room"} as Record<string,string>,loc:"en-US"},
};
// переклад обсягу робіт / матеріалів на українську (кеш у браузері)
const TRK="qc_w_tr_uk";
function useUk(texts:string[],on:boolean,token:string){
  const [map,setMap]=useState<Record<string,string>|null>(null);
  useEffect(()=>{let m={};try{m=JSON.parse(localStorage.getItem(TRK)||"{}")}catch{};setMap(m)},[]);
  const [busy,setBusy]=useState(false);
  const key=texts.join("\u0001");
  useEffect(()=>{
    if(!on||!map)return;
    const need=Array.from(new Set(texts.filter(t=>t&&!map[t])));
    if(!need.length)return;
    let alive=true;setBusy(true);
    (async()=>{
      const out:Record<string,string>={};
      for(let i=0;i<need.length;i+=30){
        const chunk=need.slice(i,i+30);
        try{const r=await fetch("/api/translate",{method:"POST",headers:{"Content-Type":"application/json","x-worker-token":token},body:JSON.stringify({texts:chunk,to:"uk"})});const j=await r.json();if(r.ok&&Array.isArray(j.texts))chunk.forEach((t,k)=>out[t]=j.texts[k])}catch{}
      }
      if(!alive)return;
      setMap(m=>{const next={...(m||{}),...out};try{localStorage.setItem(TRK,JSON.stringify(next))}catch{};return next});setBusy(false);
    })();
    return()=>{alive=false};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key,on,!!map]);
  return {tr:(t:string)=>on&&t&&map?(map[t]||t):t,busy:on&&busy};
}
const card:React.CSSProperties={background:"#fff",borderRadius:18,padding:16,marginTop:12,boxShadow:"0 1px 2px rgba(0,0,0,0.04), 0 4px 16px rgba(0,0,0,0.04)"};

async function post(body:object){
  const r=await fetch("/api/worker",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d?.error||"Помилка");return d;
}

function Project({token,p,lang,worker,shift}:{token:string;p:WorkerProject;lang:Lang;worker:string;shift?:WorkerView["shift"]}){
  const L=T[lang];const fmt=(d:string)=>fmtL(d,L.loc);const unitL=(u:string)=>L.units[u]||u;
  const {tr,busy:trBusy}=useUk([...p.scope.flatMap(x=>[x.name,x.note]),...p.materials.flatMap(x=>[x.name,x.note])],lang==="uk",token);
  const router=useRouter();
  const [date,setDate]=useState(today());
  const [hours,setHours]=useState<number|"">("");
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState("");
  const [msg,setMsg]=useState("");
  const rec=useRef<HTMLInputElement>(null),ph=useRef<HTMLInputElement>(null);
  async function addHours(){
    if(!hours)return;setBusy("h");setMsg("");
    try{await post({token,sid:p.sid,action:"hours",date,hours,note});setMsg(L.saved(Number(hours),fmt(date)));setHours("");setNote("");router.refresh()}
    catch(e){setMsg(e instanceof Error?e.message:String(e))}finally{setBusy("")}
  }
  // 🧾 чек: спочатку показуємо, що прочитала програма (і чи такий чек уже є), а додаємо тільки після «Додати»
  const [draft,setDraft]=useState<any|null>(null);const [dup,setDup]=useState("");
  async function scanReceipt(files:FileList|null){
    const f=files?.[0];if(!f)return;setBusy("receipt");setMsg("");
    try{const j=await prepareJobPhoto(f);const d=await post({token,sid:p.sid,action:"receipt_scan",photo:j.dataUrl});setDraft(d.draft);setDup(d.dup||"")}
    catch(e){setMsg(e instanceof Error?e.message:String(e))}finally{setBusy("");if(rec.current)rec.current.value=""}
  }
  async function confirmReceipt(){
    if(!draft)return;setBusy("rc");
    try{await post({token,sid:p.sid,action:"receipt_confirm",draft,dupOk:!!dup});setMsg(L.sent+`${draft.store||"чек"} ${money(Number(draft.amount)||0)}`);setDraft(null);setDup("");router.refresh()}
    catch(e){setMsg(e instanceof Error?e.message:String(e))}finally{setBusy("")}
  }
  async function cancelReceipt(){
    if(!draft)return;const pth=draft.photoPath;setDraft(null);setDup("");setMsg(lang==="en"?"Receipt not added.":"Чек не додано.");
    try{await post({token,sid:p.sid,action:"receipt_cancel",photoPath:pth})}catch{}
  }
  async function upload(files:FileList|null,kind:"receipt"|"photo"){
    if(kind==="receipt"){await scanReceipt(files);return}
    if(!files?.length)return;setBusy(kind);setMsg("");
    const out:string[]=[];
    try{
      for(const f of Array.from(files)){
        const j=await prepareJobPhoto(f);
        const d=await post({token,sid:p.sid,action:kind,photo:j.dataUrl});
        void d;out.push(L.ph);
      }
      setMsg(L.sent+out.join(", "));router.refresh();
    }catch(e){setMsg(e instanceof Error?e.message:String(e))}finally{setBusy("");if(rec.current)rec.current.value="";if(ph.current)ph.current.value=""}
  }
  const big:React.CSSProperties={padding:"0 12px",minHeight:50,borderRadius:14,fontWeight:600,fontSize:16,border:"none",display:"inline-flex",alignItems:"center",justifyContent:"center"};
  return <>
    <div style={card}>
      <h2 style={{margin:0}}>{p.client}</h2>
      <p style={{margin:"4px 0 0",color:"#636366"}}>{p.project}</p>
      <div style={{display:"flex",gap:8,marginTop:10,flexWrap:"wrap"}}>
        {p.address&&<a href={`https://maps.apple.com/?q=${encodeURIComponent(p.address)}`} target="_blank" rel="noreferrer" style={{...big,background:"#F2F2F7",color:"#1D1D1F",textDecoration:"none",flex:1,textAlign:"center"}}>📍 {p.address}</a>}
        {p.phone&&<a href={`tel:${p.phone.replace(/[^\d+]/g,"")}`} style={{...big,background:"#F2F2F7",color:"#1D1D1F",textDecoration:"none",flex:"none"}}>{L.call}</a>}
      </div>
      {p.access&&<div data-notr style={{fontSize:15,margin:"8px 0",padding:"8px 10px",borderRadius:10,background:"rgba(255,149,0,0.14)",border:"1px solid rgba(255,149,0,0.28)",color:"#1D1D1F"}}>🔑 <b>{lang==="en"?"How to get in":"Як зайти"}:</b> {p.access}</div>}
      <StoreLinks address={p.address} title={lang==="en"?"🛒 Nearest stores":"🛒 Найближчі магазини"} compact/>
    </div>

    {p.scope.length>0&&<details style={card} open={p.scope.length<=6}><summary style={{fontWeight:600,fontSize:16}}>{L.scope}{trBusy?` · ${L.tr}`:""}</summary>
      <ol style={{paddingLeft:20}}>{p.scope.filter(s=>!s.optional).map((s,i)=><li key={i} style={{marginTop:6}}><b>{tr(s.name)}</b>{s.qty>1||s.unit!=="each"?` — ${s.qty} ${unitL(s.unit)}`:""}{s.note&&<div style={{fontSize:13,color:"#636366"}}>{tr(s.note)}</div>}</li>)}</ol>
      {p.scope.some(s=>s.optional)&&<p style={{fontSize:13,color:"#636366"}}>{L.opts}{p.scope.filter(s=>s.optional).map(s=>tr(s.name)).join("; ")}</p>}
    </details>}
    <ShiftClock token={token} sid={p.sid} shift={shift||null} en={lang==="en"} address={p.address}/>
    <div id="w-hours" style={card}>
      <h3 style={{marginTop:0}}>{L.hoursH}</h3>
      <input type="date" value={date} max={today()} onChange={e=>setDate(e.target.value)} style={{width:"100%",padding:10,borderRadius:10,border:"1px solid #D1D1D6",fontSize:16}}/>
      <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:6,marginTop:8}}>
        {[4,6,8,9,10].map(h=><button key={h} onClick={()=>setHours(h)} style={{...big,background:hours===h?"#0071E3":"#F2F2F7",color:hours===h?"#fff":"#1D1D1F"}}>{h}</button>)}
      </div>
      <input type="number" inputMode="decimal" step="0.5" min="0.5" max="16" placeholder={L.other} value={hours} onChange={e=>setHours(e.target.value?Number(e.target.value):"")} style={{width:"100%",padding:10,borderRadius:10,border:"1px solid #D1D1D6",fontSize:16,marginTop:8}}/>
      <input placeholder={L.note} value={note} onChange={e=>setNote(e.target.value)} style={{width:"100%",padding:10,borderRadius:10,border:"1px solid #D1D1D6",fontSize:16,marginTop:8}}/>
      <button disabled={!hours||busy==="h"} onClick={addHours} style={{...big,width:"100%",marginTop:8,background:"#0071E3",color:"#fff",opacity:!hours?.5:1}}>{busy==="h"?L.saving:L.save(String(hours||""))}</button>
      {p.days.length>0&&<div style={{marginTop:12}}>
        {p.days.slice(0,5).map((d,i)=><div key={i} style={{display:"flex",justifyContent:"space-between",padding:"6px 0",borderTop:"1px solid rgba(60,60,67,0.14)",fontSize:14}}>
          <span>{fmt(d.date)}{d.note?<small style={{color:"#636366"}}> · {d.note}</small>:null}</span><b>{d.hours} {L.h}{d.pending?" ⏳":""}</b></div>)}
        <small style={{color:"#636366"}}>{L.total}: <b>{p.hours} {L.h}</b>{p.days.some(d=>d.pending)?" · "+L.pending:""}{p.days.length>5?(lang==="en"?" · all days — tap “This week” at the top":" · усі дні — плитка «Цей тиждень» угорі"):""}</small>
      </div>}
    </div>

    <div id="w-media" style={card}>
      <h3 style={{marginTop:0}}>{L.media}</h3>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
        <button disabled={!!busy||!!draft} onClick={()=>{const scan=nativeDocScan();if(scan)void scan.then(fs=>{if(fs.length){const dt=new DataTransfer();dt.items.add(fs[0]);void upload(dt.files,"receipt")}});else rec.current?.click()}} style={{...big,background:"#0071E3",color:"#fff"}}>{busy==="receipt"?L.reading:L.rec}</button>
        <button disabled={!!busy} onClick={()=>ph.current?.click()} style={{...big,background:"#0071E3",color:"#fff"}}>{busy==="photo"?L.sending:L.photo}</button>
      </div>
      <input ref={rec} type="file" accept="image/*" capture="environment" hidden onChange={e=>upload(e.target.files,"receipt")}/>
      <input ref={ph} type="file" accept="image/*" multiple hidden onChange={e=>upload(e.target.files,"photo")}/>
      <small style={{color:"#636366",display:"block",marginTop:6}}>{L.counts(p.receipts,p.photos)}</small>
      {draft&&<div style={{marginTop:10,padding:12,borderRadius:14,border:dup?"2px solid #FF9500":"1px solid #D1D1D6",background:dup?"rgba(255,149,0,0.14)":"#fff"}}>
        <b style={{display:"block",marginBottom:6}}>{lang==="en"?"Check the receipt":"Перевір чек"}</b>
        {dup&&<p style={{margin:"0 0 8px",color:"#9A5700",fontSize:14,fontWeight:700}}>⚠ {lang==="en"?"This receipt is already in the app:":"Цей чек уже є в програмі:"} <span style={{fontWeight:500}}>{dup}</span><br/>{lang==="en"?"Add it anyway?":"Додати все одно?"}</p>}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
          <label style={{fontSize:13,color:"#636366"}}>{lang==="en"?"Store":"Магазин"}<input value={draft.store||""} onChange={e=>setDraft({...draft,store:e.target.value})} style={{display:"block",width:"100%",padding:10,borderRadius:10,border:"1px solid #D1D1D6",fontSize:16,boxSizing:"border-box"}}/></label>
          <label style={{fontSize:13,color:"#636366"}}>{lang==="en"?"Total, $":"Сума, $"}<input type="number" inputMode="decimal" step="0.01" value={draft.amount||""} onChange={e=>setDraft({...draft,amount:Number(e.target.value)||0})} style={{display:"block",width:"100%",padding:10,borderRadius:10,border:"1px solid #D1D1D6",fontSize:16,boxSizing:"border-box"}}/></label>
        </div>
        <small style={{display:"block",color:"#636366",marginTop:6}}>{draft.date}{draft.items?` · ${String(draft.items).slice(0,140)}`:""}</small>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6,marginTop:8}}>
          {(["mine","biz"] as const).map(k=>{const on=k==="biz"?draft.paidBy==="biz":draft.paidBy!=="biz"&&!!draft.paidBy;
            return <button key={k} onClick={()=>setDraft({...draft,paidBy:k==="biz"?"biz":worker})} style={{minHeight:44,padding:"0 8px",borderRadius:12,border:"none",background:on?"#0071E3":"#F2F2F7",color:on?"#fff":"#1D1D1F",fontWeight:600,fontSize:15}}>
              {k==="mine"?(lang==="en"?"💳 My own card":"💳 Моя картка"):(lang==="en"?"💼 Business card":"💼 Бізнес-картка")}</button>})}
        </div>
        <small style={{display:"block",color:"#636366",marginTop:4}}>{draft.card?`${lang==="en"?"Card on receipt":"Картка на чеку"}: ****${draft.card}`:(lang==="en"?"Card not read — choose who paid.":"Картку не прочитало — вибери, хто платив.")}</small>
        {!draft.amount&&<small style={{display:"block",color:"#C5221F",marginTop:4}}>{lang==="en"?"Total not read — type it in.":"Суму не прочитало — впиши вручну."}</small>}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:10}}>
          <button disabled={busy==="rc"} onClick={cancelReceipt} style={{...big,background:"#F2F2F7",color:"#1D1D1F"}}>{lang==="en"?"✕ Cancel":"✕ Скасувати"}</button>
          <button disabled={busy==="rc"||!draft.paidBy} onClick={confirmReceipt} style={{...big,background:dup?"#FF9500":"#0071E3",color:"#fff"}}>{busy==="rc"?"…":dup?(lang==="en"?"Add anyway":"Все одно додати"):(lang==="en"?"✓ Add":"✓ Додати")}</button>
        </div>
      </div>}
    </div>
    <ShopList key={"p"+p.sid} kind="punch" hideEmpty lang={lang} authHeaders={{"x-worker-token":token}} style={card} call={async(x:any)=>{const a=x.action==="list"?"shop_list":"shop_"+x.action;return post({...x,token,sid:p.sid,action:a})}}/>
    <ShopList key={p.sid} lang={lang} authHeaders={{"x-worker-token":token}} style={card} call={async(x:any)=>{const a=x.action==="list"?"shop_list":"shop_"+x.action;return post({...x,token,sid:p.sid,action:a})}}/>
    {msg&&<div style={{...card,background:msg.startsWith("✓")?"rgba(52,199,89,0.14)":"rgba(255,59,48,0.12)",color:msg.startsWith("✓")?"#1B7A34":"#C5221F"}}>{msg}</div>}

    {p.materials.length>0&&<details style={card}><summary style={{fontWeight:600,fontSize:16}}>{L.buy}{trBusy?` · ${L.tr}`:""}</summary>
      <ul style={{paddingLeft:20}}>{p.materials.map((m,i)=><li key={i} style={{marginTop:6}}>{tr(m.name)}{m.note&&<div style={{fontSize:13,color:"#636366"}}>{tr(m.note)}</div>}</li>)}</ul>
      <p style={{fontSize:13,color:"#636366"}}>{L.buyHint}</p>
    </details>}
  </>;
}

// 🧾 Усі мої чеки по всіх об'єктах: натиснув на чек — видно картку, фото і можна виправити, хто платив.
function MyReceipts({token,v,lang}:{token:string;v:WorkerView;lang:Lang}){
  const en=lang==="en";const router=useRouter();
  const all=v.projects.flatMap(p=>p.myReceipts.map(r=>({...r,sid:p.sid,where:`${p.client}${v.projects.filter(y=>y.client===p.client).length>1&&p.project?` — ${String(p.project).trim().slice(0,30)}`:""}`}))).sort((a,b)=>b.date.localeCompare(a.date));
  const [open,setOpen]=useState(false);const [sel,setSel]=useState("");const [busy,setBusy]=useState("");const [err,setErr]=useState("");
  const [urls,setUrls]=useState<Record<string,string>>({});
  if(!all.length)return null;
  const sum=all.reduce((a,r)=>a+r.amount,0);const mine=all.filter(r=>r.payer==="mine");const none=all.filter(r=>r.payer==="none").length;
  async function setPayer(r:typeof all[number],k:"mine"|"biz"){setBusy(r.id+k);setErr("");
    try{await post({token,sid:r.sid,action:"receipt_payer",id:r.id,paidBy:k});router.refresh()}catch(e){setErr(e instanceof Error?e.message:String(e))}finally{setBusy("")}}
  async function photo(r:typeof all[number]){setBusy(r.id+"p");setErr("");
    try{const d=await post({token,sid:r.sid,action:"receipt_photo",id:r.id});if(d.url)setUrls(u=>({...u,[r.id]:d.url}))}catch(e){setErr(e instanceof Error?e.message:String(e))}finally{setBusy("")}}
  const tag=(r:typeof all[number])=>r.payer==="mine"?{t:en?"💳 my card":"💳 моя картка",c:"#0071E3",b:"rgba(0,122,255,0.10)"}:r.payer==="biz"?{t:en?"💼 business card":"💼 бізнес-картка",c:"#636366",b:"#F2F2F7"}:{t:en?"⚠ who paid?":"⚠ хто платив?",c:"#C5221F",b:"rgba(255,59,48,0.12)"};
  const btn=(on:boolean):React.CSSProperties=>({minHeight:44,padding:"0 8px",borderRadius:12,border:"none",background:on?"#0071E3":"#F2F2F7",color:on?"#fff":"#1D1D1F",fontWeight:600,fontSize:15});
  return <>
    <div className="qm2-space"/>
    <div className="qm2-list"><button className="qm2-row" onClick={()=>setOpen(o=>!o)} aria-expanded={open}>
      <span className="qm2-row-ico" style={{background:none?"#FF3B30":"#FF9500"}}><Receipt size={18}/></span>
      <span className="qm2-row-main wrap"><span className="qm2-row-title" style={{display:"block"}}>{en?"My receipts":"Мої чеки"} · {all.length}</span>
        <span className="qm2-row-sub" style={{display:"block",color:none?"var(--red-text)":undefined}}>{en?`my card: ${mine.length} · ${money(mine.reduce((a,r)=>a+r.amount,0))}`:`з моєї картки: ${mine.length} · ${money(mine.reduce((a,r)=>a+r.amount,0))}`}{none?(en?` · ${none} without payer`:` · ${none} без платника`):""}</span></span>
      <span className="qm2-row-end" style={{color:"var(--text)",fontWeight:600}}>{money(sum)}</span>
      <ChevronRight size={18} className="qm2-chev" style={{transform:open?"rotate(90deg)":undefined}}/>
    </button></div>
    {open&&<div style={{...card,marginTop:10,padding:0}}>
      {err&&<div style={{padding:"10px 14px",color:"#C5221F",fontSize:14}}>{err}</div>}
      {all.map((r,k)=>{const g=tag(r);const on=sel===r.id;return <div key={r.sid+r.id} style={{borderTop:k?"1px solid #f2f2f7":"none"}}>
        <button onClick={()=>setSel(on?"":r.id)} style={{display:"flex",width:"100%",justifyContent:"space-between",gap:10,alignItems:"center",padding:"12px 14px",border:"none",background:on?"#F2F2F7":"transparent",textAlign:"left",color:"#000"}}>
          <span style={{minWidth:0}}><b style={{display:"block",fontSize:16}}>{r.store||(en?"Receipt":"Чек")}</b>
            <small style={{display:"block",color:"#8e8e93"}}>{fmtL(r.date,T[lang].loc)} · {r.where}</small>
            <small style={{display:"inline-block",marginTop:4,padding:"2px 8px",borderRadius:8,background:g.b,color:g.c,fontWeight:700}}>{g.t}</small></span>
          <b style={{flex:"none",fontSize:16}}>{money(r.amount)}</b>
        </button>
        {on&&<div style={{padding:"0 14px 14px"}}>
          <div style={{fontSize:14,color:"#636366"}}>{en?"Card on the receipt":"Картка на чеку"}: <b>{r.card?`****${r.card}`:(en?"not read":"не прочиталась")}</b></div>
          {r.items&&<div style={{fontSize:13,color:"#636366",marginTop:4}}>{r.items}</div>}
          {r.pending&&<div style={{fontSize:13,color:"#9A5700",marginTop:4}}>{en?"Not reviewed by the owner yet":"Власник ще не переглянув"}</div>}
          {r.photo&&(urls[r.id]?<a href={urls[r.id]} target="_blank" rel="noreferrer"><img src={urls[r.id]} alt="" style={{display:"block",width:"100%",maxHeight:360,objectFit:"contain",borderRadius:10,marginTop:8,background:"#F2F2F7"}}/></a>
            :<button disabled={busy===r.id+"p"} onClick={()=>photo(r)} style={{marginTop:8,border:"none",borderRadius:12,minHeight:44,background:"rgba(0,122,255,0.10)",color:"#0066CC",fontWeight:600,fontSize:15,padding:"0 14px"}}>{busy===r.id+"p"?"…":(en?"🖼 Show receipt photo":"🖼 Показати фото чека")}</button>)}
          <div style={{fontSize:13,color:"#636366",marginTop:10}}>{en?"Who paid for it?":"Хто за нього платив?"}</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6,marginTop:4}}>
            <button disabled={!!busy} onClick={()=>setPayer(r,"mine")} style={btn(r.payer==="mine")}>{busy===r.id+"mine"?"…":(en?"💳 My own card":"💳 Моя картка")}</button>
            <button disabled={!!busy} onClick={()=>setPayer(r,"biz")} style={btn(r.payer==="biz")}>{busy===r.id+"biz"?"…":(en?"💼 Business card":"💼 Бізнес-картка")}</button>
          </div>
        </div>}
      </div>})}
    </div>}
  </>;
}

// 📊 Розбивка грошей помічника: тиждень по днях, місяць по тижнях і об'єктах, години по об'єктах, хто скільки винен, усі виплати
type Det="week"|"month"|"hours"|"owed"|"paid";
function MoneyDetail({v,kind,lang,onClose}:{v:WorkerView;kind:Det;lang:Lang;onClose:()=>void}){
  const en=lang==="en";const loc=en?"en-US":"uk-UA";
  const [wk,setWk]=useState(v.weekFrom);const [ym,setYm]=useState(v.month.ym);const [view,setView]=useState<Det>(kind);
  const shift=(iso:string,k:number)=>{const d=new Date(iso+"T12:00:00");d.setDate(d.getDate()+k);return d.toLocaleDateString("sv-SE")};
  const name=(p:WorkerProject)=>`${p.client}${p.project?` — ${p.project}`:""}`;
  const row:React.CSSProperties={display:"flex",justifyContent:"space-between",gap:10,padding:"9px 0",borderTop:"1px solid #f2f2f7",fontSize:15};
  const sub:React.CSSProperties={display:"block",color:"#8e8e93",fontSize:12,marginTop:1};
  const tot=(l:string,val:string,c?:string)=><div style={{...row,fontWeight:600,fontSize:16,borderTop:"2px solid #e5e5ea",color:c}}><span>{l}</span><span>{val}</span></div>;
  let title="",body:React.ReactNode=null;
  if(view==="week"){
    const to=shift(wk,6);
    const days=v.projects.flatMap(p=>p.days.filter(d=>d.date>=wk&&d.date<=to).map(d=>({...d,p}))).sort((a,b)=>a.date.localeCompare(b.date));
    const h=days.reduce((a,d)=>a+d.hours,0),e=days.reduce((a,d)=>a+dayPay(d,d.p.rate),0);
    const fmt=(d:string)=>new Date(d+"T12:00:00").toLocaleDateString(loc,{day:"numeric",month:"short"});
    title=en?"Week":"Тиждень";
    body=<>
      {kind==="month"&&<button onClick={()=>setView("month")} style={{border:"none",background:"transparent",color:"#0066CC",fontWeight:600,fontSize:15,minHeight:44,padding:0}}>‹ {en?"Back to month":"Назад до місяця"}</button>}
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",margin:"4px 0 6px"}}>
        <button onClick={()=>setWk(shift(wk,-7))} style={{border:"none",background:"#f2f2f7",borderRadius:10,padding:"8px 12px",fontWeight:700}}>‹</button>
        <b>{fmt(wk)} – {fmt(to)}{wk===v.weekFrom?(en?" · this week":" · цей тиждень"):""}</b>
        <button disabled={wk>=v.weekFrom} onClick={()=>setWk(shift(wk,7))} style={{border:"none",background:"#f2f2f7",borderRadius:10,padding:"8px 12px",fontWeight:700,opacity:wk>=v.weekFrom?.3:1}}>›</button>
      </div>
      {!days.length&&<div style={{color:"#8e8e93",padding:"10px 0"}}>{en?"No hours this week.":"Цього тижня годин немає."}</div>}
      {days.map((d,k)=><div key={k} style={row}><span style={{minWidth:0}}><b>{fmtL(d.date,loc)}</b> · {name(d.p)}{d.pending&&<b style={{color:"#9A5700",fontSize:12}}> · {en?"not confirmed yet":"ще не підтверджено"}</b>}{d.note&&<small style={sub}>{d.note}</small>}</span><span style={{whiteSpace:"nowrap",textAlign:"right"}}>{d.hours} {en?"h":"год"} × ${d.rate??d.p.rate}<small style={sub}>{money(dayPay(d,d.p.rate))}</small></span></div>)}
      {days.length>0&&tot(en?`Total: ${h} h`:`Разом: ${h} год`,money(e),"#248A3D")}
    </>;
  }else if(view==="month"){
    const m=monthSummary(v.projects,ym);const now=ym>=v.month.ym;const hL=en?"h":"год";
    const fmt=(d:string)=>new Date(d+"T12:00:00").toLocaleDateString(loc,{day:"numeric",month:"short"});
    const first=v.projects.flatMap(p=>p.days.map(d=>d.date)).reduce((a,d)=>!a||d<a?d:a,"").slice(0,7);const old=!first||ym<=first;
    const nav=(off:boolean):React.CSSProperties=>({border:"none",background:"#f2f2f7",borderRadius:10,minWidth:44,minHeight:44,fontWeight:700,opacity:off?.3:1});
    title=en?"Month":"Місяць";
    body=<>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",margin:"4px 0 6px"}}>
        <button aria-label={en?"Previous month":"Попередній місяць"} disabled={old} onClick={()=>setYm(addMonths(ym,-1))} style={nav(old)}>‹</button>
        <b style={{textAlign:"center"}}>{new Date(ym+"-15T12:00:00").toLocaleDateString(loc,{month:"long",year:"numeric"})}{now?(en?" · this month":" · цей місяць"):""}</b>
        <button aria-label={en?"Next month":"Наступний місяць"} disabled={now} onClick={()=>setYm(addMonths(ym,1))} style={nav(now)}>›</button>
      </div>
      {!m.weeks.length&&<div style={{color:"#8e8e93",padding:"10px 0"}}>{en?"No hours this month.":"Цього місяця годин немає."}</div>}
      {m.weeks.length>0&&<>
        {tot(en?`Total: ${m.hours} h`:`Разом: ${m.hours} год`,money(m.earned),"#248A3D")}
        <small style={sub}>{en?`Days worked: ${m.days}`:`Робочих днів: ${m.days}`}</small>
        <b style={{display:"block",margin:"14px 0 4px"}}>{en?"By week":"По тижнях"}</b>
        {m.weeks.map(w=><button key={w.monday} onClick={()=>{setWk(w.monday);setView("week")}} style={{...row,width:"100%",minHeight:44,alignItems:"center",background:"transparent",border:"none",borderTop:"1px solid #f2f2f7",textAlign:"left",color:"inherit"}}><span style={{minWidth:0}}><b>{w.from===w.to?fmt(w.from):`${fmt(w.from)} – ${fmt(w.to)}`}</b><small style={sub}>{w.hours} {hL}</small></span><b style={{whiteSpace:"nowrap"}}>{money(w.earned)} ›</b></button>)}
        <b style={{display:"block",margin:"14px 0 4px"}}>{en?"By job":"По об'єктах"}</b>
        {m.jobs.map(j=>{const p=v.projects.find(x=>x.sid===j.sid)!;return <div key={j.sid} style={row}><span style={{minWidth:0}}><b>{name(p)}</b><small style={sub}>{j.hours} {hL}</small></span><b style={{whiteSpace:"nowrap"}}>{money(j.earned)}</b></div>})}
      </>}
    </>;
  }else if(view==="hours"){
    title=en?"Hours by job":"Години по об'єктах";
    const ps=v.projects.filter(p=>p.hours>0);
    body=<>{ps.map(p=><div key={p.sid} style={row}><span style={{minWidth:0}}><b>{name(p)}</b><small style={sub}>{p.hours} {en?"h":"год"}{(()=>{const rs=[...new Set(p.days.map((d:any)=>d.rate??p.rate))].sort((a:any,b:any)=>a-b);return rs.length>1?` × $${rs[0]}–$${rs[rs.length-1]}`:` × $${rs[0]??p.rate}`})()}{p.days.length?` · ${fmtL(p.days[p.days.length-1].date,loc)} – ${fmtL(p.days[0].date,loc)}`:""}</small></span><b style={{whiteSpace:"nowrap"}}>{money(p.earned)}</b></div>)}
      {tot(en?`Total: ${v.hours} h`:`Разом: ${v.hours} год`,money(v.earned))}</>;
  }else if(view==="owed"){
    title=en?"What you are owed":"Що тобі винні";
    const ps=v.projects.filter(p=>Math.abs(p.owed)>0.005||p.earned||p.paid);
    body=<>{ps.map(p=><div key={p.sid} style={row}><span style={{minWidth:0}}><b>{name(p)}</b><small style={sub}>{en?"work":"робота"} {money(p.earned)}{p.reimb>0?` + ${en?"receipts":"чеки"} ${money(p.reimb)}`:""}{p.paid>0?` − ${en?"paid":"виплачено"} ${money(p.paid)}`:""}</small></span><b style={{whiteSpace:"nowrap",color:p.owed>0.5?"#9A5700":p.owed<-0.5?"#0071E3":"#248A3D"}}>{money(p.owed)}</b></div>)}
      {tot(en?"Total owed":"Разом винні",money(v.owed),v.owed>0.5?"#9A5700":"#248A3D")}
      {ps.some(p=>p.owed<-0.5)&&<small style={sub}>{en?"A negative amount means you were paid ahead for that job.":"Мінус — тобі заплатили наперед за цей об'єкт."}</small>}</>;
  }else{
    title=en?"Payouts":"Виплати";
    const all=v.projects.flatMap(p=>p.payouts.map(x=>({...x,p}))).sort((a,b)=>b.date.localeCompare(a.date));
    body=<>{!all.length&&<div style={{color:"#8e8e93",padding:"10px 0"}}>{en?"No payouts yet.":"Виплат ще не було."}</div>}
      {all.map((x,k)=><div key={k} style={row}><span style={{minWidth:0}}><b>{fmtL(x.date,loc)}</b>{x.method?` · ${x.method}`:""}<small style={sub}>{en?"for":"за"} {name(x.p)} · {en?"from":"від"} {v.company||(en?"the company":"компанії")}</small></span><b style={{whiteSpace:"nowrap"}}>{money(x.amount)}</b></div>)}
      {all.length>0&&tot(en?"Total paid":"Разом виплачено",money(v.paid))}</>;
  }
  return <div style={{...card,marginTop:10}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><b style={{fontSize:18}}>{title}</b><button onClick={onClose} style={{border:"none",background:"#f2f2f7",borderRadius:999,width:30,height:30,fontWeight:600}}>✕</button></div>
    {body}
  </div>;
}

export default function WorkerPortal({token,v,preview}:{token:string;v:WorkerView;preview?:boolean}){
  const [det,setDet]=useState<Det|null>(null);
  const [i,setI]=useState(0);
  const [lang,setLang]=useState<Lang>("uk");
  useEffect(()=>{try{const l=localStorage.getItem("qc_w_lang");if(l==="en"||l==="uk")setLang(l)}catch{}},[]);
  // 🔔 у застосунку на iPhone: дозвіл на сповіщення і токен → сервер, щоб приходило «📍 Ти на об'єкті — час пішов» / «⏹ Зміну закрито»
  useEffect(()=>{const rn=(window as unknown as {ReactNativeWebView?:{postMessage(s:string):void}}).ReactNativeWebView;if(!rn||preview)return; // перегляд власником — не підміняти телефон помічника своїм
    const f=(e:Event)=>{const d=(e as CustomEvent).detail as {granted?:boolean;token?:string;device?:string}|undefined;if(d?.granted&&d.token)fetch("/api/worker",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,action:"push_token",expoToken:d.token,device:d.device||""})}).catch(()=>{})};
    window.addEventListener("qc-push",f);rn.postMessage("qc:push:on");return()=>window.removeEventListener("qc-push",f)},[token,preview]);
  const pick=(l:Lang)=>{setLang(l);try{localStorage.setItem("qc_w_lang",l)}catch{}};
  const L=T[lang];
  const p=v.projects[i];
  const en=lang==="en";const hr=new Date().getHours();
  const hello=en?(hr<12?"Good morning":hr<18?"Good afternoon":"Good evening"):(hr<12?"Доброго ранку":hr<18?"Добрий день":"Добрий вечір");
  const open=(sid:string,to:"w-proj"|"w-hours"|"w-media"|"w-clock"="w-proj")=>{const k=v.projects.findIndex(x=>x.sid===sid);if(k>=0)setI(k);setTimeout(()=>document.getElementById(to)?.scrollIntoView({behavior:"smooth",block:"start"}),80)};
  const shiftPr=v.shift?v.projects.find(x=>x.sid===v.shift!.sid):undefined;
  const cur=p?.sid;
  // Layout, classes and icons: approved demo helper home (redesign-v2, app/v2/worker/page.tsx); data, money and GPS logic are the app's own.
  return <div className="qmroot" style={{maxWidth:560,margin:"0 auto",paddingBottom:40}}><AutoTranslate on={false} strip/><div className="qmh">
    <div className="qm2-top"><div className="qm2-sub">{v.company}</div>
      <div className="qm2-seg" role="group" aria-label="Language" style={{width:104}}>{(["uk","en"] as Lang[]).map(l=><button key={l} aria-pressed={lang===l} onClick={()=>pick(l)}>{l==="uk"?"UA":"EN"}</button>)}</div></div>
    <div className="qm2-sub qm2-cap">{new Date().toLocaleDateString(L.loc,{weekday:"long",day:"numeric",month:"long"})}</div>
    <h1 className="qm2-large">{hello}, {v.worker}</h1>
    <div className="qm2-space"/>

    {v.shift&&<><section className="qm2-fin" aria-label={en?"Current shift":"Поточна зміна"}>
      <div className="qm2-row-flex" style={{justifyContent:"space-between",flexWrap:"wrap"}}>
        <span className="qm2-pill on"><CircleCheck size={14}/>{en?"On shift":"Зміна йде"}</span>
        {shiftPr&&<span className="qm2-pill"><MapPin size={14}/>{shiftPr.client}</span>}
      </div>
      <ShiftTimer start={v.shift.start}/>
      <div className="qm2-fin-label">{en?"Started at":"Початок о"} {new Date(v.shift.start).toLocaleTimeString(en?"en-US":"uk-UA",{hour:"numeric",minute:"2-digit"})}{shiftPr?.project?` · ${shiftPr.project}`:""}</div>
      <button className="qm2-fin-link" onClick={()=>open(v.shift!.sid,"w-clock")}>{en?"Finish work":"Закінчити роботу"} <ChevronRight size={18}/></button>
    </section><div className="qm2-space"/></>}

    <section className="qm2-fin" aria-label={en?"My money":"Мої гроші"}>
      <button onClick={()=>setDet(det==="owed"?null:"owed")} style={{display:"block",width:"100%",textAlign:"left"}}>
        <div className="qm2-fin-label">{en?"Owed to you":"Тобі винні"}</div>
        <div className="qm2-fin-big" style={v.owed>0.5?{color:"#FFB340"}:undefined}>{money(v.owed)}</div>
        <div className="qm2-fin-label" style={{marginTop:2}}>{en?"work":"робота"} {money(Math.max(0,v.owed-(v.reimbOwed??0)))}{(v.reimbOwed??0)>0?<> + {en?"receipts":"чеки"} {money(v.reimbOwed??0)}</>:null}</div>
      </button>
      <div className="qm2-fin-grid">
        <button onClick={()=>setDet(det==="week"?null:"week")} style={{textAlign:"left"}}><span className="qm2-fin-label">{en?"This week":"Цей тиждень"}</span><b>{money(v.week.earned)}</b><span className="qm2-fin-label">{v.week.hours} {L.h}{v.week.rate===null?` · ${en?"different rates":"різні ставки"}`:` × $${v.week.rate??v.rate}`}</span></button>
        <button onClick={()=>setDet(det==="month"?null:"month")} style={{textAlign:"left"}}><span className="qm2-fin-label">{en?"This month":"Цей місяць"}</span><b>{money(v.month.earned)}</b><span className="qm2-fin-label">{v.month.hours} {L.h} · {en?"days":"днів"}: {v.month.days}</span></button>
        <button onClick={()=>setDet(det==="hours"?null:"hours")} style={{textAlign:"left",gridColumn:"1 / -1"}}><span className="qm2-fin-label">{en?"All hours":"Усього годин"}</span><b>{v.hours}</b><span className="qm2-fin-label">{en?"earned":"заробив"} {money(v.earned)}</span></button>
      </div>
      <button className="qm2-fin-link" style={{minHeight:v.lastPaid?56:44}} onClick={()=>setDet(det==="paid"?null:"paid")}><span style={{textAlign:"left"}}>{en?"Paid out":"Виплачено"} {money(v.paid)}{v.lastPaid?<span style={{display:"block",fontWeight:400,fontSize:13,opacity:.7}}>{en?"last":"остання"}: {money(v.lastPaid.amount)}{v.lastPaid.method?` (${v.lastPaid.method})`:""} · {fmtL(v.lastPaid.date,L.loc)}</span>:null}</span><ChevronRight size={18} style={{flex:"none"}}/></button>
    </section>
    {det&&<div className="qmh-legacy"><MoneyDetail key={det} v={v} kind={det} lang={lang} onClose={()=>setDet(null)}/></div>}

    {cur&&<div className="qm2-quick">
      <button onClick={()=>open(cur,"w-media")}><Receipt size={22}/><span>{en?"Receipt":"Чек"}</span></button>
      <button onClick={()=>open(cur,"w-media")}><Camera size={22}/><span>{en?"Photos":"Фото"}</span></button>
      <button onClick={()=>open(cur,"w-hours")}><Clock size={22}/><span>{en?"Hours":"Години"}</span></button>
      <button onClick={()=>open(v.shift?.sid||cur,"w-clock")}><MapPin size={22}/><span>{v.shift?(en?"Finish":"Закінчити"):(en?"Start":"Почати")}</span></button>
    </div>}

    <GapCards token={token} gaps={v.gaps||[]} en={lang==="en"}/>
    <MyReceipts token={token} v={v} lang={lang}/>

    {v.today.length>0&&<><h2 className="qm2-h2">{en?"Today":"Сьогодні"}</h2>
      <div className="qm2-list">{v.today.map((j,k)=><div className="qm2-job" key={k}>
        <button className="qm2-job-head" onClick={()=>j.sid&&open(j.sid)} disabled={!j.sid}>
          {j.time&&<span className="qm2-time">{j.time}</span>}
          <span style={{flex:1,minWidth:0}}>
            <span style={{display:"block",fontWeight:600}}>{j.client}</span>
            {j.title&&<span className="qm2-row-sub" style={{display:"block"}}>{j.title}</span>}
            {j.address&&<span className="qm2-row-sub" style={{display:"block",whiteSpace:"normal"}}>{j.address}</span>}
          </span>
          {j.sid&&<ChevronRight size={18} className="qm2-chev"/>}
        </button>
        {j.access&&<p className="qm2-warn" data-notr><KeyRound size={16}/><span><b>{en?"How to get in":"Як зайти"}:</b> {j.access}</span></p>}
        <div className="qm2-job-actions" style={{paddingLeft:0}}>
          {j.address&&<a href={`https://maps.apple.com/?daddr=${encodeURIComponent(j.address)}`} target="_blank" rel="noreferrer"><Navigation size={15}/>{en?"Route":"Маршрут"}</a>}
          {j.sid&&<button onClick={()=>open(j.sid,"w-clock")}><MapPin size={15}/>{v.shift?.sid===j.sid?(en?"Finish work":"Закінчити роботу"):(en?"Start work":"Почав роботу")}</button>}
        </div>
      </div>)}</div></>}
    {v.soon.length>0&&<><h2 className="qm2-h2">{en?"Coming up":"Найближчі роботи"}</h2>
      <div className="qm2-list">{v.soon.map((j,k)=><div className="qm2-row noicon" key={k}>
        <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{j.client}</span>{j.title&&<span className="qm2-row-sub" style={{display:"block"}}>{j.title}</span>}</span>
        <span className="qm2-badge blue">{fmtL(j.start,L.loc)}{j.time?` · ${j.time}`:""}</span>
      </div>)}</div></>}
    <h2 id="w-proj" className="qm2-h2">{en?"My jobs":"Мої об'єкти"}</h2>
    {v.projects.length>1&&<div className="qm2-seg wrap" role="group" aria-label={en?"My jobs":"Мої об'єкти"} style={{flexWrap:"wrap",marginBottom:4}}>{v.projects.map((x,k)=><button key={x.sid} aria-pressed={k===i} onClick={()=>setI(k)} style={{flex:"1 1 30%"}}>{x.client}{v.projects.filter(y=>y.client===x.client).length>1&&x.project?<small style={{display:"block",fontWeight:400,fontSize:12,opacity:.75}}>{String(x.project).trim().slice(0,28)}</small>:null}</button>)}</div>}
  </div>
    {p?<Project key={p.sid+lang} token={token} p={p} lang={lang} worker={v.worker} shift={v.shift}/>:<div style={card}>{L.none}</div>}
  </div>;
}

/** Running time of the open shift, as in the demo's shift card. Display only — hours are still counted by the server. */
function ShiftTimer({start}:{start:string}){
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const t=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(t)},[]);
  const s=Math.max(0,Math.floor((now-new Date(start).getTime())/1000));const pad=(n:number)=>String(n).padStart(2,"0");
  return <div className="qm2-fin-big" style={{fontSize:44,marginTop:10}} aria-live="off" suppressHydrationWarning>{Math.floor(s/3600)}:{pad(Math.floor((s%3600)/60))}:{pad(s%60)}</div>;
}

// 📍 «Почав / Закінчив роботу» з GPS: години рахуються самі й ідуть власнику, як звичайний запис годин.
function ShiftClock({token,sid,shift,en,address}:{token:string;sid:string;shift:WorkerView["shift"];en:boolean;address:string}){
  const router=useRouter();
  const [busy,setBusy]=useState(false);const [msg,setMsg]=useState("");const [lunch,setLunch]=useState(false);
  const [need,setNeed]=useState(false);const [manual,setManual]=useState("");const [now,setNow]=useState(Date.now());
  useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(t)},[]);
  const here=shift&&shift.sid===sid;const other=shift&&shift.sid!==sid;
  // помилка GPS: 1 — доступ заборонено (треба увімкнути), 2/3 — нема сигналу / не встиг
  const gps=()=>new Promise<{lat?:number;lng?:number;acc?:number;err?:number}>(res=>{
    if(!("geolocation" in navigator))return res({err:2});
    navigator.geolocation.getCurrentPosition(p=>res({lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy}),e=>res({err:e.code||2}),{enableHighAccuracy:true,timeout:15000,maximumAge:60000});
  });
  const [fails,setFails]=useState(0);const [denied,setDenied]=useState(false);
  async function go(action:"clock_in"|"clock_out",noGps=false){
    setBusy(true);setMsg(en?"Getting location…":"Визначаю місце…");
    try{
      const g0=noGps?{}:await gps();const {err,...g}=g0 as {lat?:number;lng?:number;acc?:number;err?:number};
      // 📍 GPS обов'язковий для «Почав»: без місця не записуємо (після 2 невдалих спроб через слабкий сигнал — можна без GPS)
      if(action==="clock_in"&&!noGps&&g.lat==null){
        if(err===1){setDenied(true);setMsg("");return}
        setFails(f=>f+1);setMsg(en?"Could not get your location (weak signal). Step outside or near a window and try again.":"Не вдалося визначити місце (слабкий сигнал). Вийди надвір або до вікна й спробуй ще раз.");return;
      }
      setDenied(false);
      const r=await post({token,sid,action,...g,lunch,...(need&&manual?{hours:Number(manual)}:{})});
      if(action==="clock_in"){setFails(0);setMsg(g.lat!=null?(en?"✓ Started. Location saved.":"✓ Почав. Місце записано."):(en?"✓ Started without location.":"✓ Почав без місця."))}
      else{setMsg(r.already?(en?"✓ This shift was already closed.":"✓ Цю зміну вже закрито."):en?`✓ Done: ${r.hours} h sent.`:`✓ Готово: ${r.hours} год надіслано.`);setNeed(false);setManual("");setLunch(false)}
      router.refresh();
    }catch(e){const m=e instanceof Error?e.message:String(e);setMsg(m);if(/14/.test(m))setNeed(true)}finally{setBusy(false)}
  }
  const mins=here?Math.max(0,Math.round((now-new Date(shift!.start).getTime())/60000)):0;
  const dur=`${Math.floor(mins/60)} ${en?"h":"год"} ${mins%60} ${en?"min":"хв"}`;
  const startT=here?new Date(shift!.start).toLocaleTimeString(en?"en-US":"uk-UA",{hour:"numeric",minute:"2-digit"}):"";
  const btn={display:"block",width:"100%",minHeight:50,padding:"0 16px",borderRadius:14,border:"none",fontWeight:600,fontSize:17,color:"#fff",cursor:"pointer"} as const;
  return <div id="w-clock" style={card}>
    <h3 style={{marginTop:0}}>{en?"📍 Time clock":"📍 Робочий час"}</h3>
    {other?<p style={{margin:0,color:"#9A5700"}}>{en?"Your shift is running on another job. Finish it there first.":"Зміна йде на іншому об'єкті — спершу закінчи її там."}</p>
    :here?<>
      <p style={{margin:"0 0 10px",fontSize:16}}>{en?"Working since":"Працюєш з"} <b>{startT}</b> · <b>{dur}</b>{shift!.dist!=null&&shift!.dist>250?<span style={{color:"#9A5700"}}> · {en?"far from the job address":"далеко від адреси об'єкта"}</span>:null}</p>
      <label style={{display:"flex",gap:8,alignItems:"center",fontSize:15,marginBottom:8}}><input type="checkbox" checked={lunch} onChange={e=>setLunch(e.target.checked)} style={{width:20,height:20}}/>{en?"Subtract 30 min lunch":"Мінус 30 хв обід"}</label>
      {need&&<input type="number" inputMode="decimal" step="0.25" min="0.25" max="16" value={manual} onChange={e=>setManual(e.target.value)} placeholder={en?"hours actually worked":"скільки годин реально працював"} style={{width:"100%",padding:10,borderRadius:10,border:"1px solid #D1D1D6",fontSize:16,marginBottom:8}}/>}
      <button disabled={busy||(need&&!manual)} onClick={()=>go("clock_out")} style={{...btn,background:"#D70015"}}>{busy?"…":en?"⏹ Finished work":"⏹ Закінчив роботу"}</button>
    </>:<>
      <p style={{margin:"0 0 10px",fontSize:14,color:"#636366"}}>{en?"Tap when you start and when you finish — hours are counted automatically. Location must be on; it is saved only at these two moments.":"Натисни, коли почав і коли закінчив, і години порахуються самі. Потрібен доступ до місця — воно записується лише в ці два моменти."}{address?"":(en?" (No job address yet — location will be saved without checking.)":" (Адреси об'єкта нема — місце запишеться без перевірки.)")}</p>
      <button disabled={busy} onClick={()=>go("clock_in")} style={{...btn,background:"#0071E3"}}>{busy?"…":en?"▶ Started work":"▶ Почав роботу"}</button>
      {denied&&<div style={{marginTop:10,padding:12,borderRadius:12,background:"rgba(255,149,0,0.14)",border:"1px solid rgba(255,149,0,0.28)",fontSize:14,lineHeight:1.5}}>
        <b>{en?"📍 Location is turned off for this page":"📍 Доступ до місця вимкнено"}</b>
        <ol style={{margin:"6px 0 0",paddingLeft:18}}>{(en?["Open Settings → Privacy & Security → Location Services — turn it On.","Scroll down to Safari Websites → choose “While Using the App”.","Come back here and tap “▶ Started work” again."]
          :["Відкрий Налаштування → Конфіденційність і безпека → Служби локації — увімкни.","Прокрути вниз до «Веб-сайти Safari» → вибери «Під час використання».","Повернись сюди й натисни «▶ Почав роботу» ще раз."]).map((t,k)=><li key={k}>{t}</li>)}</ol>
        <small style={{color:"#636366"}}>{en?"Location is saved only when you tap Start and Finish — nobody tracks you in between.":"Місце записується тільки коли натискаєш «Почав» і «Закінчив» — між ними ніхто не стежить."}</small>
      </div>}
      {fails>=2&&!denied&&<button disabled={busy} onClick={()=>go("clock_in",true)} style={{...btn,marginTop:8,background:"#fff",color:"#9A5700",border:"1px solid #9A5700",fontSize:15}}>{en?"Start without location (the owner will see ⚠️)":"Почати без місця (власник побачить ⚠️)"}</button>}
    </>}
    {msg&&<p style={{margin:"8px 0 0",fontSize:14}}>{msg}</p>}
  </div>;
}

// ⏸ «Тебе не було на об'єкті 11:40–12:35 — рахувати?» (виїзд і повернення за GPS)
function GapCards({token,gaps,en}:{token:string;gaps:NonNullable<WorkerView["gaps"]>;en:boolean}){
  const [done,setDone]=useState<string[]>([]);const [busy,setBusy]=useState("");const [err,setErr]=useState("");
  const tm=(iso:string)=>new Date(iso).toLocaleTimeString(en?"en-US":"uk-UA",{hour:"numeric",minute:"2-digit"});
  const left=gaps.filter(g=>!done.includes(g.id));if(!left.length)return null;
  async function ans(id:string,count:boolean){setBusy(id);setErr("");try{await post({token,action:"gap_answer",id,count});setDone(d=>[...d,id])}catch(e){setErr(e instanceof Error?e.message:String(e))}finally{setBusy("")}}
  // one compact demo list for all breaks that need an answer: a row per break, the question asked once in the caption
  return <>
    <div className="qm2-caption" style={{display:"flex",alignItems:"center",gap:6}}><TimerOff size={14}/>{en?`Off site by GPS · count as work time?`:`Не на об'єкті за GPS · рахувати в робочий час?`}</div>
    <div className="qm2-list">{left.map(g=><div key={g.id} className="qm2-row noicon" style={{flexWrap:"wrap",rowGap:8}}>
      <span className="qm2-row-main" style={{flex:"1 1 120px"}}><span className="qm2-row-title" style={{display:"block",fontVariantNumeric:"tabular-nums"}}>{tm(g.from)}–{tm(g.to)}</span>
        <span className="qm2-row-sub" style={{display:"block"}}>{g.min} {en?"min":"хв"}{g.client?` · ${g.client}`:""}</span></span>
      <span style={{display:"flex",gap:6,flex:"none"}}>
        <button className="qm2-secondary" style={{minHeight:36,padding:"0 12px",fontSize:14}} disabled={busy===g.id} onClick={()=>ans(g.id,true)}>{en?"Work":"По роботі"}</button>
        <button className="qm2-secondary" style={{minHeight:36,padding:"0 12px",fontSize:14,background:"var(--card-2)",color:"var(--text)"}} disabled={busy===g.id} onClick={()=>ans(g.id,false)}>{en?"Personal":"Особисте"}</button>
      </span>
    </div>)}</div>
    {err&&<p className="qm2-err">{err}</p>}
  </>;
}
