"use client";
import {qmConfirm} from "@/components/qm2/dialog";
import MeetingRecorder from "@/components/MeetingRecorder";
import {useMemo,useRef,useState} from "react";
import {Phone,MessageCircle,Mail,Navigation,Plus,Search,UserPlus,Trash2,FolderKanban,FileText,Link2,UserRound,Mic,Ruler,TrendingUp} from "lucide-react";
import {Avatar,BackBar,Row} from "@/components/qm2/ui";
import type {SavedCalc} from "@/lib/calcTypes";
import type {Statement} from "@/lib/statement";
import {statementTotals} from "@/lib/statement";
import ClientMoneyCard from "@/components/ClientMoneyCard";
import {clientHistory,clientMoney,missingClientNames,newClient,telHref,smsHref,mapHref,type Client} from "@/lib/clients";
import {newSurvey,type Survey} from "@/lib/survey";
import SurveyEditor from "@/components/SurveyEditor";
import type {User} from "@supabase/supabase-js";
import type {CalcTask} from "@/lib/calcTypes";

const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const money0=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(Math.round(n||0));
const d=(iso:string)=>iso?new Date(iso).toLocaleDateString("uk-UA"):"";

// Клієнти: список, картка з телефоном/адресою, уся історія (естімейти, розрахунки, оплачено, винен).
export default function ClientsScreen({apple=false,topExtra,clients,calcs,statements,onSave,onDelete,onOpenCalc,onOpenStatement,onNewEstimate,user,tasks,onSurveyToEstimate,onShareBundle,onMeetingToEstimate}:{
  apple?:boolean;topExtra?:React.ReactNode;
  onMeetingToEstimate?:(c:Client,m:import("@/lib/meeting").Meeting)=>void;
  onShareBundle?:(c:Client,ests:SavedCalc[])=>Promise<string>;
  clients:Client[];calcs:SavedCalc[];statements:Statement[];user:User|null;tasks:CalcTask[];onSurveyToEstimate:(c:Client,s:Survey)=>void;
  onSave:(c:Client)=>void;onDelete:(id:string)=>void;
  onOpenCalc:(c:SavedCalc)=>void;onOpenStatement:(id:string)=>void;onNewEstimate:(c:Client)=>void;
}){
  const [q,setQ]=useState("");
  const [openId,setOpenId]=useState<string|null>(null);
  const [draft,setDraft]=useState<Client|null>(null);
  const [surveyId,setSurveyId]=useState<string|null>(null);
  const [roomId,setRoomId]=useState<string|null>(null);
  const [bundleMsg,setBundleMsg]=useState("");
  const [bundleBusy,setBundleBusy]=useState(false);const [sec,setSec]=useState<""|"contact"|"meet"|"survey"|"fin">("");
  const missing=useMemo(()=>missingClientNames(clients,calcs,statements),[clients,calcs,statements]);
  const rows=useMemo(()=>clients.map(c=>({c,h:clientHistory(c,calcs,statements,clients)})).sort((a,b)=>{
    const mx=(...xs:string[])=>xs.reduce((m,x)=>x>m?x:m,"");const la=mx(a.h.sts[0]?.updatedAt||"",a.h.ests[0]?.updatedAt||"",a.c.updatedAt),lb=mx(b.h.sts[0]?.updatedAt||"",b.h.ests[0]?.updatedAt||"",b.c.updatedAt);return lb.localeCompare(la)}),[clients,calcs,statements]);
  const shown=rows.filter(r=>!q.trim()||[r.c.name,r.c.phone,r.c.address].join(" ").toLowerCase().includes(q.trim().toLowerCase()));
  const cur=clients.find(c=>c.id===openId)||null;
  const clientsNow=useRef(clients);clientsNow.current=clients; // after an in-app question, save over the current client

  if(cur&&surveyId){
    const sv=(cur.surveys||[]).find(s=>s.id===surveyId);
    if(sv)return <SurveyEditor key={sv.id+(roomId||"")} initialRoom={roomId} survey={sv} user={user} clientId={cur.id} clientName={cur.name} tasks={tasks} onBack={()=>{setSurveyId(null);setRoomId(null)}}
      onChange={s=>onSave({...cur,surveys:(cur.surveys||[]).map(x=>x.id===s.id?s:x),updatedAt:new Date().toISOString()})}
      onToEstimate={s=>onSurveyToEstimate(cur,s)}/>;
  }
  if(cur){
    const h=clientHistory(cur,calcs,statements,clients);const m=clientMoney(h.sts);
    const e=draft&&draft.id===cur.id?draft:cur;
    const dirty=draft&&draft.id===cur.id&&JSON.stringify(draft)!==JSON.stringify(cur);
    const set=(p:Partial<Client>)=>setDraft({...e,...p});
    return <>
      {apple?<div className="qmh"><div className="qmh-page" style={{paddingBottom:0}}>
        {/* Layout: approved demo client profile (redesign-v2, components/v2/owner/ClientProfile.tsx) */}
        <BackBar label="Клієнти" onBack={()=>{setOpenId(null);setDraft(null)}} right={<>{topExtra}<button className="qm2-icon-btn" aria-label="Видалити клієнта" style={{color:"var(--red-text)"}} onClick={async ()=>{if(await qmConfirm(`Видалити клієнта «${cur.name}» зі списку? Естімейти й Оплати залишаться.`)){onDelete(cur.id);setOpenId(null)}}}><Trash2 size={20}/></button></>}/>
        <div style={{textAlign:"center",marginTop:4}}>
          <Avatar name={cur.name||"?"} lg/>
          <h1 className="qm2-large" style={{fontSize:28,marginTop:10}}>{cur.name}</h1>
          {cur.address&&<div className="qm2-sub">{cur.address}</div>}
        </div>
        <div className="qm2-actions4">
          {cur.phone?<a href={telHref(cur.phone)}><Phone size={20}/><span>Дзвінок</span></a>:<button disabled style={{opacity:.45}}><Phone size={20}/><span>Дзвінок</span></button>}
          {cur.phone?<a href={smsHref(cur.phone)}><MessageCircle size={20}/><span>SMS</span></a>:<button disabled style={{opacity:.45}}><MessageCircle size={20}/><span>SMS</span></button>}
          {cur.email?<a href={`mailto:${cur.email}`}><Mail size={20}/><span>Email</span></a>:<button disabled style={{opacity:.45}}><Mail size={20}/><span>Email</span></button>}
          {cur.address?<a href={mapHref(cur.address)} target="_blank" rel="noreferrer"><Navigation size={20}/><span>Маршрут</span></a>:<button disabled style={{opacity:.45}}><Navigation size={20}/><span>Маршрут</span></button>}
        </div>
        <div className="qm2-stats">
          <div className="qm2-stat"><b style={{fontSize:18}}>{money0(h.paid)}</b><span>Отримано</span></div>
          <div className="qm2-stat"><b style={{fontSize:18}}>{money0(m.spent)}</b><span>Потрачено</span></div>
          <div className="qm2-stat"><b style={{fontSize:18,color:h.balance>0.01?"var(--red-text)":undefined}}>{money0(Math.abs(h.balance))}</b><span>{h.balance>=0?"Винен":"Переплата"}</span></div>
        </div>
        <div className="qm2-space"/>
        <button className="qm2-primary" onClick={()=>onNewEstimate(cur)}><Plus size={22} strokeWidth={2.4}/>Новий естімейт</button>
        {h.sts.length>0&&<><div className="qm2-caption">Проєкти</div>
        <div className="qm2-list">{h.sts.map(x=>{const t=statementTotals(x);return <Row key={x.id} onClick={()=>onOpenStatement(x.id)} icon={<FolderKanban size={18}/>} iconBg="#007AFF" title={x.project||"Проєкт"} sub={(()=>{const pm=clientMoney([x]);return `отримано ${money0(pm.paid)} · потрачено ${money0(pm.spent)}`})()}
          end={<span className="qm2-num" style={{color:t.balance>0.01?"var(--red-text)":undefined}}>{t.balance>0.01?money(t.balance):"сплачено"}</span>}/>})}</div></>}
        {h.ests.length>0&&<><div className="qm2-caption">Естімейти</div>
        <div className="qm2-list">{h.ests.map(c=><Row key={c.id} onClick={()=>onOpenCalc(c)} icon={<FileText size={18}/>} iconBg="#5856D6" title={c.project||"Estimate"} sub={`${d(c.updatedAt)} · ${c.items?.length||0} позицій${c.shareToken?" · надіслано":""}`} end={<span className="qm2-num">{money(c.total)}</span>}/>)}
          {onShareBundle&&<Row icon={<Link2 size={18}/>} iconBg="#34C759" title={h.ests.length>1?`Одне посилання на всі ${h.ests.length} естімейти`:"Посилання клієнту"} sub={cur.bundleToken?"посилання вже є — натиск оновить цифри":undefined} chevron={false}
            onClick={bundleBusy?undefined:async()=>{setBundleBusy(true);setBundleMsg("");try{setBundleMsg(await onShareBundle(cur,h.ests))}catch(err){setBundleMsg("Не вдалося: "+(err instanceof Error?err.message:String(err)))}finally{setBundleBusy(false)}}}/>}
        </div>
        {bundleMsg&&<div className="qm2-sub" style={{fontSize:13,marginTop:6,wordBreak:"break-all"}}>{bundleMsg}</div>}
        {cur.bundleToken&&!bundleMsg&&<div className="qm2-sub" style={{fontSize:13,marginTop:6}}><a href={`/q/${cur.bundleToken}`} target="_blank" rel="noreferrer">Відкрити посилання клієнта</a></div>}</>}
        <div className="qm2-caption">Клієнт</div>
        <div className="qm2-list">
          <Row onClick={()=>setSec(sec==="contact"?"":"contact")} icon={<UserRound size={18}/>} iconBg="#8E8E93" title="Контакти й примітки" sub={[cur.phone,cur.email].filter(Boolean).join(" · ")||"не заповнено"}/>
          <Row onClick={()=>setSec(sec==="meet"?"":"meet")} icon={<Mic size={18}/>} iconBg="#FF3B30" title="Зустрічі" end={(cur.meetings||[]).length||undefined}/>
          <Row onClick={()=>setSec(sec==="survey"?"":"survey")} icon={<Ruler size={18}/>} iconBg="#FF9500" title="Огляди об’єкта" end={(cur.surveys||[]).length||undefined}/>
          <Row onClick={()=>setSec(sec==="fin"?"":"fin")} icon={<TrendingUp size={18}/>} iconBg="#30B0C7" title="Витрати й борг клієнта" end={<span className="qm2-num">{money0(m.spent)}</span>}/>
        </div>
        {sec==="fin"&&<ClientMoneyCard m={m} quoted={h.quoted}/>}
        <div className="qm2-space"/>
      </div></div>
      :<div className="screenbar noPrint"><button onClick={()=>{setOpenId(null);setDraft(null)}}>← Клієнти</button><b>{cur.name}</b><button onClick={async ()=>{if(await qmConfirm(`Видалити клієнта «${cur.name}» зі списку? Естімейти й Оплати залишаться.`)){onDelete(cur.id);setOpenId(null)}}} style={{color:"#b42318"}}>Видалити</button></div>}
      {(!apple||sec==="contact"||dirty)&&<section className="panel grid">
        <label>Ім'я<input value={e.name} onChange={x=>set({name:x.target.value})}/></label>
        <label>Телефон<input type="tel" value={e.phone||""} onChange={x=>set({phone:x.target.value})}/></label>
        <label className="wide">Адреса<input value={e.address||""} onChange={x=>set({address:x.target.value})}/></label>
        <label>Email<input type="email" value={e.email||""} onChange={x=>set({email:x.target.value})}/></label>
        <label className="wide">Примітки<textarea rows={2} value={e.notes||""} onChange={x=>set({notes:x.target.value})}/></label>
        {dirty&&<div className="actions wide"><button className="primary" onClick={()=>{onSave({...e,name:e.name.trim(),updatedAt:new Date().toISOString()});setDraft(null)}}>Зберегти</button><button className="secondary" onClick={()=>setDraft(null)}>Скасувати</button></div>}
      </section>}
      {!apple&&<div className="actions noPrint" style={{flexWrap:"wrap"}}>
        {cur.phone&&<a className="secondary" style={{textAlign:"center",textDecoration:"none",padding:12,borderRadius:13,fontWeight:800,flex:1}} href={telHref(cur.phone)}>📞 Подзвонити</a>}
        {cur.phone&&<a className="secondary" style={{textAlign:"center",textDecoration:"none",padding:12,borderRadius:13,fontWeight:800,flex:1}} href={smsHref(cur.phone)}>💬 SMS</a>}
        {cur.address&&<a className="secondary" style={{textAlign:"center",textDecoration:"none",padding:12,borderRadius:13,fontWeight:800,flex:1}} href={mapHref(cur.address)} target="_blank" rel="noreferrer">📍 Карта</a>}
        <button className="primary" style={{flex:1}} onClick={()=>onNewEstimate(cur)}>＋ Новий естімейт</button>
      </div>}
      {/* stays mounted while hidden, so switching sections does not cut a recording in progress */}
      <div className="qmSub" hidden={apple&&sec!=="meet"}><MeetingRecorder key={"m"+cur.id} client={cur} onSave={onSave} onEstimate={m=>onMeetingToEstimate?.(cur,m)}/></div>
      {(!apple||sec==="survey")&&<div className="qmSub"><section className="panel"><div className="head"><h2>📋 Огляди об'єкта</h2><button className="add" onClick={()=>{const s=newSurvey(cur.address);onSave({...cur,surveys:[s,...(cur.surveys||[])],updatedAt:new Date().toISOString()});setSurveyId(s.id)}}>＋ Огляд</button></div>
        {!(cur.surveys||[]).length&&<p className="muted" style={{fontSize:14}}>Приїхав на об'єкт → «＋ Огляд»: кімнати, розміри в дюймах, фото, що треба зробити → AI складе план → одним натиском в естімейт.</p>}
        {(cur.surveys||[]).map(s=><div key={s.id} style={{display:"flex",gap:6,alignItems:"stretch"}}>
          <div style={{flex:1,minWidth:0}}><button className="estimate" style={{width:"100%"}} onClick={()=>{setRoomId(null);setSurveyId(s.id)}}><span><b>{s.title||"Огляд"}</b><small>{s.date} · кімнат {s.rooms.length} · фото {s.rooms.reduce((a,r)=>a+r.photos.length,0)}{s.rooms.some(r=>r.plan)?" · є план":""}</small></span><span style={{alignSelf:"center"}}>›</span></button>
            {s.rooms.length>1&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:6}}>{s.rooms.map((r,i)=><button key={r.id} type="button" onClick={()=>{setRoomId(r.id);setSurveyId(s.id)}} style={{padding:"7px 11px",borderRadius:999,fontWeight:700,fontSize:13,border:"1px solid #d0d5dd",background:"#fff",color:"#175cd3"}}>{r.name||`Кімната ${i+1}`}</button>)}</div>}
          </div>
          <button type="button" title="Видалити огляд" onClick={async()=>{const photos=s.rooms.reduce((a,r)=>a+r.photos.length,0);if(!await qmConfirm(`Видалити «${s.title||"Огляд"}» (${s.date}, кімнат ${s.rooms.length}, фото ${photos})? Це назавжди.`))return;const now=clientsNow.current.find(c=>c.id===cur.id)||cur;onSave({...now,surveys:(now.surveys||[]).filter(x=>x.id!==s.id),updatedAt:new Date().toISOString()})}} style={{marginTop:9,width:44,borderRadius:14,background:"#fff0ee",color:"#b42318",fontSize:18}}>🗑</button>
        </div>)}
      </section></div>}
      {!apple&&<section className="total">
        <div><span>Оцінено (естімейти)</span><span>{money(h.quoted)}</span></div>
        <div><span>Отримано</span><span>{money(h.paid)}</span></div>
        <div><span>Матеріали за чеками</span><span>{money(h.materials)}</span></div>
        <div><span>Потрачено (матеріали + помічники)</span><span>{money(m.spent)}</span></div>
        <div><span>{m.left>=0?"Лишилось з отриманих грошей":"Вклав своїх грошей"}</span><b>{money(Math.abs(m.left))}</b></div>
        <div className="grand"><span>{h.balance>=0?"Винен зараз":"Переплата"}</span><b style={{color:h.balance>0.01?"#fda29b":undefined}}>{money(Math.abs(h.balance))}</b></div>
      </section>}
      {!apple&&<><section className="panel"><div className="head"><h2>Розрахунки (Оплати)</h2></div>
        {!h.sts.length&&<p className="empty">Ще немає.</p>}
        {h.sts.map(s=>{const t=statementTotals(s);return <button key={s.id} className="estimate" onClick={()=>onOpenStatement(s.id)}><span><b>{s.project||"Payment statement"}</b><small>{d(s.updatedAt)} · чеків {s.receipts.length} · оплат {s.payments.length}</small></span><span style={{textAlign:"right"}}><strong style={{color:t.balance>0.01?"#b42318":"#067647"}}>{money(t.balance)}</strong><small className="muted">залишок</small></span></button>})}
      </section>
      <section className="panel"><div className="head"><h2>Естімейти</h2></div>
        {!h.ests.length&&<p className="empty">Ще немає.</p>}
        {h.ests.length>0&&onShareBundle&&<div style={{margin:"6px 0 10px"}}>
          <button className="primary" style={{width:"100%"}} disabled={bundleBusy} onClick={async()=>{setBundleBusy(true);setBundleMsg("");try{setBundleMsg(await onShareBundle(cur,h.ests))}catch(err){setBundleMsg("Не вдалося: "+(err instanceof Error?err.message:String(err)))}finally{setBundleBusy(false)}}}>🔗 {h.ests.length>1?`Одне посилання на всі ${h.ests.length} естімейти`:"Посилання клієнту"}</button>
          {bundleMsg&&<p className="muted" style={{fontSize:13,marginTop:6,wordBreak:"break-all"}}>{bundleMsg}</p>}
          {cur.bundleToken&&!bundleMsg&&<p className="muted" style={{fontSize:13,marginTop:6}}>Посилання вже є — натиск оновить цифри в ньому. <a href={`/q/${cur.bundleToken}`} target="_blank" rel="noreferrer">відкрити</a></p>}
        </div>}
        {h.ests.map(c=><button key={c.id} className="estimate" onClick={()=>onOpenCalc(c)}><span><b>{c.project||"Estimate"}</b><small>{d(c.updatedAt)} · {c.items?.length||0} позицій{c.shareToken?" · 🔗":""}</small></span><strong>{money(c.total)}</strong></button>)}
      </section></>}
    </>;
  }

  if(apple){const add=()=>{const c=newClient("Новий клієнт");onSave(c);setOpenId(c.id);setDraft(c)};
    // Layout: approved demo Clients screen (redesign-v2, app/v2/(owner)/clients/page.tsx)
    return <div className="qmh"><div className="qmh-page">
      <div className="qm2-top"><span/><div className="qm2-top-actions">{topExtra}<button className="qm2-icon-btn" aria-label="Новий клієнт" onClick={add}><UserPlus size={24}/></button></div></div>
      <h1 className="qm2-large">Клієнти</h1>
      <div className="qm2-toolbar"><label className="qm2-search"><Search size={18}/><input placeholder="Пошук клієнтів" value={q} onChange={e=>setQ(e.target.value)} aria-label="Пошук клієнтів"/></label></div>
      <div className="qm2-stats two" style={{marginBottom:14}}>
        <div className="qm2-stat"><b>{clients.length}</b><span>Усього клієнтів</span></div>
        <div className="qm2-stat"><b>{rows.filter(r=>r.h.balance>0.01).length}</b><span>Винні зараз</span></div>
      </div>
      {missing.length>0&&<div className="qm2-card qm2-pad" style={{marginBottom:12}}>
        <div className="qm2-sub" style={{fontSize:14}}>В естімейтах і проєктах є імена, яких ще немає в списку: <b>{missing.join(", ")}</b></div>
        <button className="qm2-secondary" style={{marginTop:10}} onClick={()=>{for(const n of missing)onSave(newClient(n))}}>Додати всіх ({missing.length})</button>
      </div>}
      {!clients.length&&!missing.length?<div className="qm2-empty">Ще немає клієнтів. Додай першого або впиши ім'я в естімейті.</div>
      :<div className="qm2-list">{shown.map(({c,h})=><Row key={c.id} onClick={()=>setOpenId(c.id)} icon={<Avatar name={c.name||"?"}/>} iconBg="transparent" title={c.name}
        sub={[c.phone,c.address].filter(Boolean).join(" · ")||"без контактів"}
        end={h.balance>0.01?<span className="qm2-num" style={{color:"var(--red-text)",fontWeight:600}}>{money0(h.balance)}</span>:h.paid>0?<span className="qm2-num">{money0(h.paid)}</span>:undefined}/>)}</div>}
    </div></div>}
  return <>
    <section className="panel">
      <div className="head"><h1>Клієнти</h1><button className="add" onClick={()=>{const c=newClient("Новий клієнт");onSave(c);setOpenId(c.id);setDraft(c)}}>＋ Клієнт</button></div>
      <input type="search" placeholder="Пошук: ім'я, телефон, адреса" value={q} onChange={e=>setQ(e.target.value)} style={{marginTop:10}}/>
      {missing.length>0&&<div style={{marginTop:10,padding:10,background:"#eff6ff",borderRadius:12,fontSize:14}}>
        В естімейтах і Оплатах є імена, яких ще немає в списку: <b>{missing.join(", ")}</b>.
        <div className="actions" style={{marginTop:8}}><button className="primary" onClick={()=>{for(const n of missing)onSave(newClient(n))}}>Додати всіх ({missing.length})</button></div>
      </div>}
      {!clients.length&&!missing.length&&<p className="empty">Ще немає клієнтів. Додай першого або впиши ім'я в естімейті — там буде кнопка «Зберегти як клієнта».</p>}
      {shown.map(({c,h})=><button key={c.id} className="estimate" onClick={()=>setOpenId(c.id)}>
        <span><b>{c.name}</b><small>{[c.phone,c.address].filter(Boolean).join(" · ")||"без контактів"}{h.ests.length||h.sts.length?` · естімейтів ${h.ests.length}, розрахунків ${h.sts.length}`:""}</small></span>
        <span style={{textAlign:"right"}}>{h.balance>0.01?<><strong style={{color:"#b42318"}}>{money(h.balance)}</strong><small className="muted">винен</small></>:h.paid>0?<><strong>{money(h.paid)}</strong><small className="muted">отримано</small></>:<small className="muted">—</small>}</span>
      </button>)}
    </section>
  </>;
}
