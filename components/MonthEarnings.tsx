"use client";
import {useMemo,useState} from "react";
import {rateOn,currentRate,isUnsetRate,type Statement} from "@/lib/statement";
import {statementTotals,statementStatus,recAmt} from "@/lib/statement";
import {normDate} from "@/lib/receiptBatch";

const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
const ym=(d:string)=>normDate(d).slice(0,7);
const isMe=(name:string,self?:boolean)=>!!self||/^(я|me|vasyl|василь)$/i.test(String(name||"").trim());

// 🛠 «Зароблено роботою» за місяць (спільний розрахунок — картка заробітку й головна).
export function workEarnings(list:Statement[],month:string){
    let earned=0,helpers=0,own=0,myHours=0,unpaid=0;
    const rows:{name:string;hours:number;share:number;earned:number;helpers:number;cash:boolean;/** one rate explaining the amount (even $0); -1 different rates; null — no multiplier (share of the work value) */rate?:number|null}[]=[];
    for(const s of list){
      if(s.own){own=r2(own+s.receipts.filter(r=>ym(r.date)===month).reduce((a,r)=>a+recAmt(r),0));continue}
      const t=statementTotals(s);const crew=s.crew||[];
      const me=new Set(crew.filter(c=>isMe(c.name,c.self)).map(c=>c.id));
      const log=s.workLog||[];const all=log.reduce((a,x)=>a+(Number(x.hours)||0),0);
      const base=r2(t.labor+t.matKeep);
      if(all>0){
        const inM=log.filter(x=>ym(x.date)===month);const hM=inM.reduce((a,x)=>a+(Number(x.hours)||0),0);
        if(!hM)continue;
        // проєкт ще в роботі: майбутні години невідомі → рахуємо за моєю ставкою (не більше вартості роботи), після завершення — точно за частками годин
        const st=statementStatus(s);const finished=st==="done"||st==="waiting";
        const owner=crew.find(c=>isMe(c.name,c.self));
        const myRate=Math.max(0,...crew.filter(c=>isMe(c.name,c.self)).map(c=>currentRate(c)));
        const denom=finished||!(myRate>0)?all:Math.max(all,base/myRate);
        const share=hM/denom;
        // by my rate (project still going): each hour at my rate in force on its day, so a later raise does not reprice past months;
        // the whole project never earns more than its work value — if dated rates exceed it, the value is split by dated amounts
        // my own entry with its own fixed rate keeps that rate; other hours at my rate in force that day
        const rateOf=(x:(typeof log)[number])=>me.has(x.workerId)?rateOn(owner,x.date,x):rateOn(owner,x.date);
        const datedOf=(xs:typeof log)=>xs.reduce((a,x)=>a+(Number(x.hours)||0)*rateOf(x),0);
        const hoursOf=(xs:typeof log)=>xs.reduce((a,x)=>a+(Number(x.hours)||0),0);
        const before=log.filter(x=>ym(x.date)<month);
        // splits are cumulative (rounded running totals), so months add up to their total exactly — never a cent over
        const partOf=(total:number,w:number,wBefore:number,wAll:number)=>wAll>0&&total!==0?r2(r2(total*(wBefore+w)/wAll)-r2(total*wBefore/wAll)):0;
        let e:number,rowRate:number|null=null;
        if(!finished&&owner){
          // project still going: hours with a rate (dated, the entry's own, even an explicit $0) earn that rate; hours before the
          // owner ever had a rate ("unset") share what is left of the work value by hours — as before rates existed.
          // The whole project never earns more than its work value.
          const unsetOf=(x:(typeof log)[number])=>me.has(x.workerId)?isUnsetRate(owner,x.date,x):isUnsetRate(owner,x.date);
          const setX=(xs:typeof log)=>xs.filter(x=>!unsetOf(x)),unX=(xs:typeof log)=>xs.filter(x=>unsetOf(x));
          const RA=datedOf(setX(log)),rB=datedOf(setX(before)),rM=datedOf(setX(inM));
          let ratedM:number,rest:number;
          if(RA>=base&&RA>0){ratedM=partOf(base,rM,rB,RA);rest=0}
          else{const cum=(x:number)=>Math.min(r2(x),base);ratedM=r2(cum(rB+rM)-cum(rB));rest=r2(base-r2(RA))}
          const uM=hoursOf(unX(inM));
          e=r2(ratedM+partOf(rest,uM,hoursOf(unX(before)),hoursOf(unX(log))));
          const rs=new Set(setX(inM).map(x=>rateOf(x)));
          // «hours × rate» only when it really explains the amount (not capped at the work value, no unset hours)
          rowRate=RA>=base||uM>0||!rs.size?null:rs.size===1?[...rs][0]:-1;
        }else e=partOf(base,hM,hoursOf(before),denom);
        const hc=r2(inM.filter(x=>!me.has(x.workerId)&&crew.length).reduce((a,x)=>a+(Number(x.hours)||0)*rateOn(crew.find(c=>c.id===x.workerId),x.date,x),0));
        const mh=r2(inM.filter(x=>me.has(x.workerId)||!crew.length).reduce((a,x)=>a+(Number(x.hours)||0),0));
        earned=r2(earned+e);helpers=r2(helpers+hc);myHours=r2(myHours+mh);if(t.balance>0.5)unpaid=r2(unpaid+t.balance);
        rows.push({name:`${s.client||"Без імені"}${s.project?` — ${s.project}`:""}`,hours:r2(hM),share:base!==0?Math.round(e/base*100):Math.round(share*100),earned:e,helpers:hc,cash:false,rate:rowRate});
      }else{
        // годин не записано — беремо роботу в місяці оплати (частка оплати, що покриває роботу)
        const g=r2(s.payments.filter(p=>ym(p.date)===month).reduce((a,p)=>a+(Number(p.amount)||0),0));
        if(!g||!(t.total>0))continue;
        const e=r2(g*base/t.total);earned=r2(earned+e);
        rows.push({name:`${s.client||"Без імені"}${s.project?` — ${s.project}`:""}`,hours:0,share:0,earned:e,helpers:0,cash:true,rate:null});
      }
    }
    const net=r2(earned-helpers-own);
    return {earned,helpers,own,net,myHours,perHour:myHours>0?r2(net/myHours):0,unpaid,rows};
}

// Оплати → «💰 Мій заробіток за місяць»: отримано від клієнтів − чеки (матеріали й мої витрати) − виплати помічникам = на руках.
export default function MonthEarnings({list}:{list:Statement[]}){
  const now=new Date();
  const [month,setMonth]=useState(`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`);
  const [open,setOpen]=useState(false);
  // 💵 «Гроші на руках» (за датою оплати) або 🛠 «Зароблено роботою» (вартість роботи ділиться між місяцями за годинами)
  const [mode,setModeS]=useState<"cash"|"work">(()=>{try{return localStorage.getItem("qc_earn_mode")==="work"?"work":"cash"}catch{return "cash"}});
  const setMode=(m:"cash"|"work")=>{setModeS(m);try{localStorage.setItem("qc_earn_mode",m)}catch{}};
  const shift=(k:number)=>{const [y,m]=month.split("-").map(Number);const d=new Date(y,m-1+k,1);setMonth(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`)};
  const v=useMemo(()=>{
    let got=0,mat=0,own=0,paidOut=0,myHours=0,owed=0;
    const rows:{name:string;got:number;mat:number;out:number;hours:number}[]=[];
    for(const s of list){
      const g=r2(s.payments.filter(p=>ym(p.date)===month).reduce((a,p)=>a+(Number(p.amount)||0),0));
      const m=r2(s.receipts.filter(r=>ym(r.date)===month).reduce((a,r)=>a+recAmt(r),0));
      const crew=s.crew||[];
      const me=new Set(crew.filter(c=>isMe(c.name,c.self)).map(c=>c.id));
      const o=r2((s.payouts||[]).filter(p=>ym(p.date)===month&&!me.has(p.workerId)).reduce((a,p)=>a+(Number(p.amount)||0),0));
      const h=r2((s.workLog||[]).filter(w=>ym(w.date)===month&&(me.has(w.workerId)||!crew.length)).reduce((a,w)=>a+(Number(w.hours)||0),0));
      if(s.own){own=r2(own+m);continue}
      got=r2(got+g);mat=r2(mat+m);paidOut=r2(paidOut+o);myHours=r2(myHours+h);
      const bal=statementTotals(s).balance;if(bal>0.5)owed=r2(owed+bal);
      if(g||m||o||h)rows.push({name:`${s.client||"Без імені"}${s.project?` — ${s.project}`:""}`,got:g,mat:m,out:o,hours:h});
    }
    const net=r2(got-mat-own-paidOut);
    return {got,mat,own,paidOut,net,myHours,perHour:myHours>0?r2(net/myHours):0,owed,rows};
  },[list,month]);
  const w=useMemo(()=>workEarnings(list,month),[list,month]);
  const label=new Date(month+"-15").toLocaleDateString("uk-UA",{month:"long",year:"numeric"});
  const line=(t:string,n:number,neg=false)=><div style={{display:"flex",justifyContent:"space-between",fontSize:14}}><span>{t}</span><span>{neg&&n>0?"−":""}{money(n)}</span></div>;
  return <div style={{marginTop:12,padding:14,borderRadius:16,background:"var(--card,#fff)",border:"1px solid var(--sep,rgba(60,60,67,.12))"}}>
    <div style={{display:"flex",alignItems:"center",gap:8}}>
      <button className="secondary" style={{padding:"4px 10px"}} onClick={()=>shift(-1)}>‹</button>
      <b style={{flex:1,textAlign:"center"}}>💰 Мій заробіток · {label}</b>
      <button className="secondary" style={{padding:"4px 10px"}} onClick={()=>shift(1)}>›</button>
    </div>
    <div style={{display:"flex",gap:6,marginTop:8}}>
      {(["cash","work"] as const).map(m=><button key={m} onClick={()=>setMode(m)} style={{flex:1,padding:"8px 6px",borderRadius:10,fontWeight:600,fontSize:14,minHeight:44,background:mode===m?"var(--accent-fill,#0071e3)":"var(--card-2,#f2f2f7)",color:mode===m?"#fff":"var(--text,#1d1d1f)",border:"none"}}>{m==="cash"?"💵 Гроші на руках":"🛠 Зароблено роботою"}</button>)}
    </div>
    {mode==="work"?<>
      <div style={{textAlign:"center",fontSize:32,fontWeight:700,letterSpacing:"-0.02em",color:w.net<0?"var(--red-text,#c5221f)":"var(--text,#1d1d1f)",margin:"6px 0"}}>{money(w.net)}</div>
      <div style={{textAlign:"center",fontSize:13,color:"var(--text-2,#636366)"}}>зароблено роботою цього місяця{w.myHours>0?` · ${w.myHours} год · ${money(w.perHour)}/год`:""}</div>
      <div style={{display:"grid",gap:3,marginTop:10}}>
        {line("Робота, виконана цього місяця",w.earned)}
        {w.helpers>0&&line("Години помічників (нараховано)",w.helpers,true)}
        {w.own>0&&line("Мої витрати (інструменти)",w.own,true)}
        {w.unpaid>0&&<div style={{display:"flex",justifyContent:"space-between",fontSize:14,marginTop:4,paddingTop:4,borderTop:"1px solid var(--sep,rgba(60,60,67,.12))"}}><span>Клієнти по цих проєктах ще винні</span><b style={{color:"var(--orange-text,#9a5700)"}}>{money(w.unpaid)}</b></div>}
      </div>
      {w.rows.length>0&&<div style={{marginTop:8,display:"grid",gap:6}}>
        {w.rows.map(r=><div key={r.name} style={{fontSize:13,padding:"10px 12px",background:"var(--card-2,#f2f2f7)",borderRadius:12}}>
          <b>{r.name}</b>
          <div style={{display:"flex",justifyContent:"space-between",gap:10,color:"var(--text-2,#636366)"}}><span>{r.cash?"годин не записано — за оплатою":r.rate===-1?`${r.hours} год · різні ставки · в роботі`:typeof r.rate==="number"?`${r.hours} год × ${money(r.rate)} · в роботі`:`${r.hours} год · ${r.share}% вартості роботи`}{r.helpers?` · помічники −${money(r.helpers)}`:""}</span><b>{money(r.earned)}</b></div>
        </div>)}
      </div>}
      <small className="muted" style={{display:"block",marginTop:6}}>Завершені проєкти: вартість роботи ділиться між місяцями за записаними годинами. Проєкти в роботі: години × твоя ставка (у «Команда й години»), а коли закінчиш — програма доведе до повної суми. Чеки на матеріали не враховуються — їх повертає клієнт. Для податків дивись «💵 Гроші на руках».</small>
    </>:<>
    <div style={{textAlign:"center",fontSize:32,fontWeight:700,letterSpacing:"-0.02em",color:v.net<0?"var(--red-text,#c5221f)":"var(--text,#1d1d1f)",margin:"6px 0"}}>{money(v.net)}</div>
    <div style={{textAlign:"center",fontSize:13,color:"var(--text-2,#636366)"}}>на руках{v.myHours>0?` · ${v.myHours} год · ${money(v.perHour)}/год`:""}</div>
    <div style={{display:"grid",gap:3,marginTop:10}}>
      {line("Отримано від клієнтів",v.got)}
      {line("Матеріали за чеками (клієнтські)",v.mat,true)}
      {v.own>0&&line("Мої витрати (інструменти)",v.own,true)}
      {v.paidOut>0&&line("Виплати помічникам",v.paidOut,true)}
      {v.owed>0&&<div style={{display:"flex",justifyContent:"space-between",fontSize:14,marginTop:4,paddingTop:4,borderTop:"1px solid var(--sep,rgba(60,60,67,.12))"}}><span>Ще винні клієнти (усі проєкти)</span><b style={{color:"var(--orange-text,#9a5700)"}}>{money(v.owed)}</b></div>}
    </div>
    {v.rows.length>0&&<button className="secondary" style={{marginTop:8,width:"100%",fontSize:13}} onClick={()=>setOpen(o=>!o)}>{open?"Сховати":"По проєктах"} ({v.rows.length})</button>}
    {open&&<div style={{marginTop:6,display:"grid",gap:6}}>
      {v.rows.map(r=><div key={r.name} style={{fontSize:13,padding:"10px 12px",background:"var(--card-2,#f2f2f7)",borderRadius:12}}>
        <b>{r.name}</b>
        <div style={{display:"flex",justifyContent:"space-between",gap:10,color:"var(--text-2,#636366)"}}><span>{r.hours?`${r.hours} год · `:""}отримано {money(r.got)}{r.mat?` · чеки −${money(r.mat)}`:""}{r.out?` · помічникам −${money(r.out)}`:""}</span><b style={{whiteSpace:"nowrap",color:r.got-r.mat-r.out<0?"var(--red-text,#c5221f)":"var(--text,#1d1d1f)"}}>{money(r2(r.got-r.mat-r.out))}</b></div>
      </div>)}
      <small className="muted">Мінус по проєкту в роботі — це матеріали, куплені наперед; клієнт поверне їх у розрахунку.</small>
    </div>}
    </>}
  </div>;
}
