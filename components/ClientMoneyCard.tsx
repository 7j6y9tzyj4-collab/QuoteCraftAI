"use client";
import type {ReactNode} from "react";
import type {ClientMoney} from "@/lib/clients";

// Картка клієнта: скільки потрачено з його грошей і з чого складається борг (22.12.2026).
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);

function Line({label,value,bold,color}:{label:ReactNode;value:string;bold?:boolean;color?:string}){
  return <div className="qm2-row noicon" style={bold?{fontWeight:600}:undefined}>
    <span className="qm2-row-main wrap"><span className="qm2-row-title" style={{display:"block",fontWeight:bold?600:400}}>{label}</span></span>
    <span className="qm2-row-end qm2-num" style={{color:color||"var(--text)",fontWeight:bold?700:500}}>{value}</span>
  </div>;
}

export default function ClientMoneyCard({m,quoted}:{m:ClientMoney;quoted:number}){
  const RED="var(--red-text)",GREEN="var(--green-text)";
  return <>
    <div className="qm2-caption">Потрачено на клієнта</div>
    <div className="qm2-list">
      <Line label="Матеріали за чеками" value={money(m.materials)}/>
      {(m.helpersPaid>0||m.helpersOwed>0)&&<Line label="Виплачено помічникам" value={money(m.helpersPaid)}/>}
      <Line label="Разом потрачено" value={money(m.spent)} bold/>
      <Line label={m.left>=0?"Лишилось з отриманих грошей":"Вклав своїх грошей"} value={money(Math.abs(m.left))} bold color={m.left>=0?GREEN:RED}/>
      {m.helpersOwed>0.005&&<Line label="Ще винен помічникам" value={money(m.helpersOwed)}/>}
      {m.toCover>0.005&&<Line label="Треба взяти, щоб покрити витрати" value={money(m.toCover)} bold color={RED}/>}
    </div>
    {m.toCover>0.005&&<div className="qm2-sub" style={{fontSize:13,marginTop:6}}>Без оплати твоєї роботи — це лише матеріали й помічники.</div>}
    <div className="qm2-caption">Чому стільки винен</div>
    <div className="qm2-list">
      <Line label="Робота за проєктами" value={money(m.work)}/>
      <Line label="+ Матеріали в рахунку" value={money(m.matBilled)}/>
      <Line label="− Отримано" value={money(m.paid)}/>
      <Line label={m.balance>=0?"= Винен зараз":"= Переплата"} value={money(Math.abs(m.balance))} bold color={m.balance>0.005?RED:GREEN}/>
      {m.pendingN>0&&<Line label={`Доплати без підтвердження (${m.pendingN}) — ще не в борзі`} value={money(m.pending)}/>}
    </div>
    {quoted>0&&<div className="qm2-sub" style={{fontSize:13,marginTop:6}}>Усі естімейти разом — {money(quoted)}. Там план з матеріалами наперед і роботи, які ще не почато, тому ця сума не збігається з боргом.</div>}
  </>;
}
