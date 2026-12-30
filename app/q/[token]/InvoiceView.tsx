import PayButton from "./PayButton";
import CopyText from "./CopyText";
import PrintOpen from "./PrintOpen";
import type {ClientDone} from "@/lib/workDone";
/** без підключеного Stripe: картка — за окремим посиланням, з комісією Stripe */
export const CARD_NOTE="You can also pay by credit/debit card through a secure payment link (a 2.9% + $0.30 card processing fee applies) — just ask and we'll send it.";
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);

export type InvoiceData={logo?:string;company:string;contact:string;client:string;project:string;date:string;
  labor:{description:string;amount:number;/** розбивка change order, що стоїть за цим рядком */details?:{description:string;amount:number}[]}[];
  /** change orders, надіслані клієнту, але ще не погоджені — в суму не входять */pending?:{no:number;title:string;total:number;lines:{description:string;amount:number}[]}[];receipts:{date:string;store:string;items:string;amount:number;photo?:string}[];
  payments:{date:string;amount:number;method:string}[];totals:{labor:number;laborLines?:number;discount?:number;materials:number;total:number;paid:number;balance:number;matFee?:number;matFeePct?:number;fixed?:boolean;included?:boolean;matPlan?:number;matOver?:number};zelle:string;notes:string;
  /** finished work, when the owner shows it */work?:ClientDone;
  /** «Сплатити зараз»: now — скільки просимо зараз; partial — частина залишку */due?:{now:number;partial:boolean};
  /** онлайн-оплата Stripe увімкнена — токен цього рахунку */payToken?:string;paid?:boolean;/** the owner switched card payment off for this project: no card button and no card note */noCard?:boolean};

// Рахунок для клієнта: робота + матеріали за чеками − оплати = залишок. Цифри завжди свіжі з Оплат.
/** рядок без ціни: «no charge» → Included, інакше «—» (ціна буде пізніше) */
const amt=(x:{description:string;amount:number})=>x.amount?money(x.amount):/no charge/i.test(x.description)?"Included":"—";
/** one date format on the whole page: "Dec 5, 2026" (stored dates come as 12/05/2026 or 2026-12-05) */
const fmtDate=(v:string)=>{const s=String(v||"").trim();let m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);let d:Date|null=null;
  if(m)d=new Date(Number(m[3]),Number(m[1])-1,Number(m[2]));else{m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]))}
  return d&&!isNaN(d.getTime())?d.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):s};
const Chev=()=><svg className="invChev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 18 6-6-6-6"/></svg>;
const Sub=({rows}:{rows:{description:string;amount:number}[]})=><div className="invSub">{rows.map((x,j)=><div key={j}><span>{x.description}</span><span>{amt(x)}</span></div>)}</div>;

/** what is finished so far; for information, the amounts to pay are above and below */
const WorkCard=({w,paid}:{w:ClientDone;paid:number})=><><h3 className="invCaption">Completed so far</h3>
  <section className="invCard" aria-label="Completed so far">
    {w.stages.map(s=><details key={s.name} className="invRow"><summary><span className="invRowMain"><b>{s.name}</b><small>{s.lines.length} {s.lines.length===1?"item":"items"} done</small></span><span className="invNum">{money(s.done)}</span><Chev/></summary>
      <div className="invBody"><Sub rows={s.lines}/></div></details>)}
    <div className="invRow invPlain"><span className="invRowMain"><b>Completed work</b><small>{w.pct}% of the agreed work</small></span><span className="invNum"><b>{money(w.done)}</b></span></div>
    {w.materials!==undefined&&<div className="invRow invPlain"><span className="invRowMain"><b>Materials purchased</b><small>by store receipts</small></span><span className="invNum">{money(w.materials)}</span></div>}
    {w.materials!==undefined&&<div className="invRow invPlain"><span className="invRowMain"><b>Work and materials to date</b><small>Paid so far {money(paid)}</small></span><span className="invNum"><b>{money(w.done+w.materials)}</b></span></div>}
    {w.waiting.length>0&&<details className="invRow"><summary><span className="invRowMain"><b>Additional work completed</b><small style={{color:"#C93400"}}>Waiting for your approval, not in the totals above</small></span><span className="invNum">{money(w.waitingTotal)}</span><Chev/></summary>
      <div className="invBody"><Sub rows={w.waiting}/></div></details>}
  </section></>;

// Layout only: money card on top, then Work / Materials / Payments as rows that open on tap, then how to pay.
// Every figure comes from d.totals / d.due exactly as before; nothing is recalculated here.
export default function InvoiceView({d}:{d:InvoiceData}){
  const t=d.totals;const due=d.due||{now:Math.max(0,t.balance),partial:false};const pay=due.now;
  const showRec=d.receipts.length>0&&!t.included&&(!t.fixed||(t.matOver||0)>0);
  const recList=<div className="invBody">{d.receipts.map((r,i)=><div key={i} className="invRec">
    <div className="invRecTop"><span><b>{r.store||"Receipt"}</b><small>{fmtDate(r.date)}</small></span><span className="invNum">{money(r.amount)}</span></div>
    {r.items&&<p>{r.items}</p>}
    {r.photo&&<a href={r.photo} target="_blank" rel="noreferrer">View receipt photo</a>}
  </div>)}</div>;
  return <>
    <PrintOpen/>
    <div className="invHead">
      {d.logo&&<img src={d.logo} alt="" style={{height:48,maxWidth:200,objectFit:"contain",display:"block",marginBottom:10}}/>}
      <span className="sharedEyebrow">{d.company}</span>
      <h1>{d.project||"Project"}</h1>
      <p>Invoice{d.client?<> for <strong>{d.client}</strong></>:null} · Updated {fmtDate(d.date)}</p>
    </div>

    <section className="invFin" aria-label="Invoice summary">
      <span className="invFinLabel">{t.balance<-0.005?"Credit":due.partial?"Due now":"Balance due"}</span>
      <b className="invFinBig">{money(t.balance<-0.005?Math.abs(t.balance):due.partial?due.now:Math.max(0,t.balance))}</b>
      {due.partial&&<span className="invFinLabel">{d.work?"The rest is due in stages as the work moves forward":"The rest is due when the work is finished (final invoice at the end)"}</span>}
      <div className="invFinGrid">
        <div><span className="invFinLabel">Total</span><b>{money(t.total)}</b></div>
        <div><span className="invFinLabel">Paid</span><b>{money(t.paid)}</b></div>
        {due.partial&&<div><span className="invFinLabel">Balance due</span><b>{money(Math.abs(t.balance))}</b></div>}
      </div>
    </section>
    {d.paid&&<div className="invOk">Thank you! Your payment was received. It may take a minute to show here (bank transfers take a few business days).</div>}
    {t.balance<=0.005&&<div className="invOk">Paid in full. Thank you!</div>}

    {d.work&&t.balance>0.005&&<WorkCard w={d.work} paid={t.paid}/>}
    {d.work&&t.balance>0.005&&<h3 className="invCaption">Invoice details</h3>}
    <section className="invCard">
      <details className="invRow">
        <summary><span className="invRowMain"><b>Work</b><small>{d.labor.length} {d.labor.length===1?"item":"items"}</small></span><span className="invNum">{money(t.laborLines??t.labor)}</span><Chev/></summary>
        <div className="invBody">{d.labor.map((l,i)=><div key={i} className="invLine">
          <div className="invRecTop"><span>{l.description}</span><span className="invNum">{l.amount?<>{l.amount<0?"−":""}{money(Math.abs(l.amount))}</>:amt(l)}</span></div>
          {l.details?.length?<details className="invMore"><summary>View breakdown</summary><Sub rows={l.details}/></details>:null}
        </div>)}</div>
      </details>
      {t.included?<div className="invRow invPlain"><span className="invRowMain"><b>Materials</b></span><span className="invNum">Included</span></div>
      :t.fixed?<>
        <div className="invRow invPlain"><span className="invRowMain"><b>Materials</b><small>per estimate</small></span><span className="invNum">{money(t.matPlan||0)}</span></div>
        {(t.matOver||0)>0&&(showRec?<details className="invRow"><summary><span className="invRowMain"><b>Additional materials</b><small>over the estimate · {d.receipts.length} {d.receipts.length===1?"receipt":"receipts"}</small></span><span className="invNum">{money(t.matOver||0)}</span><Chev/></summary>{recList}</details>
          :<div className="invRow invPlain"><span className="invRowMain"><b>Additional materials</b><small>over the estimate</small></span><span className="invNum">{money(t.matOver||0)}</span></div>)}
      </>
      :showRec?<details className="invRow"><summary><span className="invRowMain"><b>Materials</b><small>{d.receipts.length} store {d.receipts.length===1?"receipt":"receipts"}</small></span><span className="invNum">{money(t.materials)}</span><Chev/></summary>{recList}</details>
      :<div className="invRow invPlain"><span className="invRowMain"><b>Materials</b></span><span className="invNum">{money(t.materials)}</span></div>}
      {(t.matFee||0)>0&&<div className="invRow invPlain"><span className="invRowMain"><b>Material purchasing &amp; delivery</b><small>{t.matFeePct}% of materials</small></span><span className="invNum">{money(t.matFee||0)}</span></div>}
      {(t.discount||0)>0&&<div className="invRow invPlain"><span className="invRowMain"><b>Discount</b></span><span className="invNum">−{money(t.discount||0)}</span></div>}
      {d.payments.length>0&&<details className="invRow">
        <summary><span className="invRowMain"><b>Payments received</b><small>{d.payments.length} {d.payments.length===1?"payment":"payments"}</small></span><span className="invNum">−{money(t.paid)}</span><Chev/></summary>
        <div className="invBody">{d.payments.map((p,i)=><div key={i} className="invLine"><div className="invRecTop"><span>{fmtDate(p.date)}<small> · {p.method}</small></span><span className="invNum">−{money(p.amount)}</span></div></div>)}</div>
      </details>}
    </section>

    {(d.pending||[]).length>0&&<><h3 className="invCaption">Change orders awaiting your approval</h3>
      <section className="invCard">{d.pending!.map((c,i)=><details key={i} className="invRow">
        <summary><span className="invRowMain"><b>Change order #{c.no}{c.title?` — ${c.title}`:""}</b><small>Not included in the total until approved</small></span><span className="invNum">{money(c.total)}</span><Chev/></summary>
        <div className="invBody"><Sub rows={c.lines}/></div>
      </details>)}</section></>}

    {pay>0.005&&(d.payToken||d.zelle)&&<><h3 className="invCaption">How to pay {money(pay)}</h3>
      <section className="invCard invPay">
        {d.payToken&&<PayButton token={d.payToken} now={pay} full={Math.max(0,t.balance)}/>}
        {d.zelle&&<div className="invZelle"><span className="invRowMain"><small>Zelle</small><b style={{userSelect:"all"}}>{d.zelle}</b></span><CopyText text={d.zelle}/></div>}
        {d.zelle&&<p>Check or cash is also accepted. {d.payToken||d.noCard?"":CARD_NOTE}</p>}
      </section></>}
    {d.notes&&<p className="invNotes">{d.notes}</p>}
    {d.contact&&<p className="invNotes">{d.contact}</p>}
  </>;
}
