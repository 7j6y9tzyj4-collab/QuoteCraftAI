import {supabaseAdmin} from "@/lib/supabaseAdmin";
import type {QuoteSnapshot} from "@/lib/sharedQuote";
import type {ChangeSnapshot} from "@/lib/changeOrder";
import PrintButton from "@/app/e/[token]/PrintButton";
import AcceptBox from "./AcceptBox";
import TierAccept from "./TierAccept";
import {PRELIMINARY_NOTE} from "@/lib/photoMeasurements";
import ViewPing from "./ViewPing";
import PortalBack from "./PortalBack";
import OptionsAccept from "./OptionsAccept";
import InvoiceView,{type InvoiceData,CARD_NOTE} from "./InvoiceView";
import SignoffView from "./SignoffView";
import {shopList} from "@/lib/shop";
import {clientDone} from "@/lib/workDone";
import {statementTotals,dueNowOf,type Statement} from "@/lib/statement";
import {stripeOn} from "@/lib/stripe";
import CopyText from "./CopyText";
import {clientProjects,resolveClient,belongs,invoiceTokenFor} from "@/lib/clientPortal";
import PayButton from "./PayButton";
import Room3DView from "./Room3DView";
import {ownerSettings} from "@/lib/notify";
import {acceptedAmounts} from "@/lib/sharedQuote";

export const dynamic="force-dynamic";
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);

export async function generateMetadata({params}:{params:Promise<{token:string}>}){
  const {token}=await params;
  if(!/^[0-9a-f-]{36}$/i.test(token))return {title:"Estimate"};
  const {data}=await supabaseAdmin.from("shared_quotes").select("data").eq("token",token).is("revoked_at",null).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).maybeSingle();
  const d=(data?.data||{}) as any;
  const company=d.company||"Estimate";
  const what=d.kind==="room3d"?`3D layout — ${d.project||"Room"}`:d.kind==="signoff"?`Work completion — ${d.project||"Project"}`:d.kind==="invoice"?`Invoice — ${d.project||"Project"}`:d.kind==="bundle"?"Your estimates":d.kind==="client"?`Your projects${d.client?` — ${d.client}`:""}`:d.kind==="change"?`Change Order #${d.no}${d.title?` — ${d.title}`:""}`:(d.project?`Estimate — ${d.project}`:"Estimate");
  const title=`${what} | ${company}`;
  const description=d.kind==="room3d"?"Tap to view the room in 3D.":d.kind==="client"?"All your projects, invoices and balances in one place.":d.kind==="signoff"?"Please review and confirm the completed work.":d.kind==="invoice"?`Updated invoice${d.client?` for ${d.client}`:""}.`:d.client?`Prepared for ${d.client}. Tap to review and accept.`:"Tap to review and accept.";
  return {title,description,openGraph:{title,description,siteName:company,type:"website"},twitter:{card:"summary",title,description}};
}

export default async function SharedQuotePage({params,searchParams}:{params:Promise<{token:string}>;searchParams:Promise<Record<string,string|undefined>>}){
  const {token}=await params;const sp=await searchParams;
    const ok=/^[0-9a-f-]{36}$/i.test(token);
  const {data,error}=ok
    ?await supabaseAdmin.from("shared_quotes").select("data,status,accepted_at,accepted_name,user_id").eq("token",token).is("revoked_at",null).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).maybeSingle()
    :{data:null,error:null};
  if(error||!data){
    return <main className="shared"><div className="sharedCard" style={{textAlign:"center"}}><h1>Estimate not found</h1><p>This link is no longer valid.</p></div></main>;
  }
  const settings=await ownerSettings(data.user_id);
  const zelle=settings?.zelle||"";
  const logo=String(settings?.company?.logo||"");
  if((data.data as any)?.kind==="room3d"){
    const rd=data.data as any;
    return <main className="shared"><ViewPing token={token}/><PortalBack token={token}/><div className="sharedCard">
      {logo&&<img src={logo} alt="" style={{maxHeight:48,maxWidth:180,marginBottom:6}}/>}
      <div style={{color:"#636366",fontSize:13}}>{rd.company}{rd.contact?` · ${rd.contact}`:""}</div>
      <h1 style={{margin:"6px 0 10px"}}>{rd.project||"Room"} — 3D layout</h1>
      <Room3DView room={rd.room}/>
    </div></main>;
  }
  if((data.data as any)?.kind==="signoff"){
    const so=data.data as any;const accepted=data.status==="accepted";
    const items=accepted&&Array.isArray(so.items)?so.items:(await shopList(data.user_id,String(so.sid),"punch")).map(i=>({text:i.text,done:i.done}));
    return <main className="shared"><ViewPing token={token}/><PortalBack token={token}/><div className="sharedCard"><SignoffView token={token} d={{company:so.company||"",contact:so.contact||"",logo,client:so.client||"",project:so.project||"",items,
      signed:accepted?{name:data.accepted_name||"",at:String(so.signedAt||data.accepted_at||""),sig:String(so.sig||"")}:null}}/></div></main>;
  }
  if((data.data as any)?.kind==="invoice"){
    const inv=data.data as any;
    const {data:row}=await supabaseAdmin.from("user_statements").select("statements").eq("user_id",data.user_id).maybeSingle();
    const st=((row?.statements||[]) as Statement[]).find(x=>x.id===inv.sid);
    if(!st)return <main className="shared"><div className="sharedCard" style={{textAlign:"center"}}><h1>Invoice not found</h1><p>Please contact us for an updated invoice.</p></div></main>;
    const paths=(st.receipts.map(r=>r.photoPath).filter(Boolean) as string[]).filter(p=>p.startsWith(`${data.user_id}/`)); // лише файли власника цього посилання
    const signed=new Map<string,string>();
    if(paths.length){const {data:su}=await supabaseAdmin.storage.from("receipts").createSignedUrls(paths,3600);for(const x of su||[])if(x.path&&x.signedUrl)signed.set(x.path,x.signedUrl)}
    const t=statementTotals(st);
    const d:InvoiceData={company:inv.company,contact:inv.contact,client:st.client,project:st.project,date:new Date().toLocaleDateString("en-US"),
      labor:st.labor.filter(l=>Number(l.amount)||String(l.description||"").trim()).map(l=>{const co=(st.changes||[]).find(c=>c.laborLineId===l.id&&c.status==="accepted");
        return {description:l.description,amount:Number(l.amount)||0,details:co?co.lines.filter(x=>Number(x.amount)||String(x.description||"").trim()).map(x=>({description:x.description,amount:Number(x.amount)||0})):undefined}}),
      pending:(st.changes||[]).filter(c=>c.status==="sent"||c.status==="viewed").map(c=>({no:c.no,title:c.title,total:c.lines.reduce((a,x)=>a+(Number(x.amount)||0),0),lines:c.lines.filter(x=>Number(x.amount)).map(x=>({description:x.description,amount:Number(x.amount)||0}))})),
      receipts:[...st.receipts].filter(r=>Number(r.amount)&&r.kind!=="deposit").map(r=>({date:r.date,store:r.store,items:r.items,amount:Number(r.amount)||0,photo:r.photoPath?signed.get(r.photoPath):undefined})),
      payments:st.payments.map(p=>({date:p.date,amount:Number(p.amount)||0,method:p.method})),totals:t,zelle:settings?.zelle||"",notes:st.notes||"",logo,
      work:clientDone(st,t.receipts),due:dueNowOf(st,t),payToken:stripeOn()&&!st.noCard?token:undefined,noCard:!!st.noCard,paid:sp?.paid==="1"};
    return <main className="shared"><ViewPing token={token}/><PortalBack token={token}/><div className="invPage"><InvoiceView d={d}/></div></main>;
  }
  if((data.data as any)?.kind==="client"){
    const c=data.data as any;
    // старе посилання без clientId — нічого не показуємо автоматично (за ім'ям не зіставляємо); власник прив'язує його вручну
    if(!c.clientId)return <main className="shared"><div className="sharedCard" style={{textAlign:"center"}}><h1>Estimate not found</h1><p>This link is no longer valid.</p></div></main>;
    const who=await resolveClient(data.user_id,c.client,c.clientId);
    const list=(await clientProjects(data.user_id,c.client,c.clientId)).filter(x=>x.t.total>0.005||x.t.paid>0.005);
    const toks=await Promise.all(list.map(x=>invoiceTokenFor(data.user_id,x.s,c.company||"",c.contact||"")));
    const {data:open}=await supabaseAdmin.from("shared_quotes").select("token,data,status").eq("user_id",data.user_id).in("status",["sent","viewed"]);
    const waiting=((open||[]) as any[]).filter(r=>{const k=r.data?.kind;return k!=="invoice"&&k!=="client"&&k!=="bundle"&&k!=="room3d"&&belongs(r.data||{},who,c.client||"")});
    const bal=list.reduce((a,x)=>a+Math.max(0,x.t.balance),0);const now=list.reduce((a,x)=>a+x.due.now,0);
    // card payment is offered only when the owner has not switched it off for any of the open projects
    const noCard=list.some(x=>x.s.noCard&&x.t.balance>0.005);const card=stripeOn()&&!noCard;
    const active=list.filter(x=>x.t.balance>0.005);const done=list.filter(x=>x.t.balance<=0.005);
    // finished work of the open projects the owner shows; information only, the amounts to pay come from `due` / `t`
    const works=active.flatMap(x=>{const w=clientDone(x.s,x.t.receipts);return w?[{x,w}]:[]});const workMat=works.reduce((a,{w})=>a+(w.materials||0),0);
    const row=(x:typeof list[number],i:number,tok:string)=><a key={i} href={`/q/${tok}`} className="invRow invPlain invLink">
      <span className="invRowMain"><b>{x.s.project||"Project"}</b><small>Total {money(x.t.total)} · Paid {money(x.t.paid)}</small></span>
      <span className="invNum">{x.t.balance>0.005?<>{money(x.due.now)}<small>{x.due.partial?`due now · balance ${money(x.t.balance)}`:"balance due"}</small></>:<span style={{color:"#1B7A34"}}>Paid</span>}</span><svg className="invChev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 18 6-6-6-6"/></svg>
    </a>;
    return (
      <main className="shared"><ViewPing token={token}/><PortalBack token={token} hub/>
        <div className="invPage">
          <div className="invHead">
            {logo&&<img src={logo} alt="" style={{height:48,maxWidth:200,objectFit:"contain",display:"block",marginBottom:10}}/>}<span className="sharedEyebrow">{c.company}</span>
            <h1>Your projects</h1>
            <p>{c.client?<><strong>{c.client}</strong> · </>:null}Updated {new Date().toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",year:"numeric"})}</p>
          </div>
          {list.length>0&&<section className="invFin" aria-label="Summary">
            <span className="invFinLabel">{now<bal-0.005?"Due now":"Total balance"}</span>
            <b className="invFinBig">{money(now<bal-0.005?now:bal)}</b>
            {now<bal-0.005&&<><span className="invFinLabel">{works.length>0?"The rest is due in stages as the work moves forward":"The rest is due when the work is finished"}</span>
              <div className="invFinGrid"><div><span className="invFinLabel">Total balance</span><b>{money(bal)}</b></div></div></>}
          </section>}
          {sp?.paid==="1"&&<div className="invOk">Thank you! Your payment was received. It may take a minute to show here (bank transfers take a few business days).</div>}
          {waiting.length>0&&<><h3 className="invCaption">Waiting for your approval</h3><section className="invCard">
            {waiting.map((r:any)=><a key={r.token} href={`/q/${r.token}`} className="invRow invPlain invLink">
              <span className="invRowMain"><b>{r.data?.kind==="change"?`Change order #${r.data.no}${r.data.title?` — ${r.data.title}`:""}`:r.data?.kind==="signoff"?`Work completion — ${r.data.project||""}`:`Estimate — ${r.data?.project||""}`}</b><small style={{color:"#C93400"}}>Review and approve</small></span><svg className="invChev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 18 6-6-6-6"/></svg></a>)}
          </section></>}
          {works.length>0&&<><h3 className="invCaption">Completed so far</h3><section className="invCard">
            {works.map(({x,w})=><div key={x.s.id} className="invRow invPlain"><span className="invRowMain"><b>{x.s.project||"Project"}</b><small>{w.pct}% of the agreed work{w.waitingTotal>0?` · plus ${money(w.waitingTotal)} of additional work waiting for your approval`:""}</small></span><span className="invNum">{money(w.done)}</span></div>)}
            {workMat>0&&<div className="invRow invPlain"><span className="invRowMain"><b>Materials purchased</b><small>by store receipts</small></span><span className="invNum">{money(workMat)}</span></div>}
            <div className="invRow invPlain"><span className="invRowMain"><b>{workMat>0?"Work and materials to date":"Completed work"}</b><small>Paid so far {money(works.reduce((a,{x})=>a+x.t.paid,0))}</small></span><span className="invNum"><b>{money(works.reduce((a,{w})=>a+w.done,0)+workMat)}</b></span></div>
          </section></>}
          {active.length>0&&<><h3 className="invCaption">Open invoices</h3><section className="invCard">{active.map((x,i)=>row(x,i,toks[list.indexOf(x)]))}</section></>}
          {now>0.005&&(card||zelle)&&<><h3 className="invCaption">How to pay {money(now)}</h3>
            <section className="invCard invPay">
              {card&&<PayButton token={token} now={now} full={bal}/>}
              {zelle&&<div className="invZelle"><span className="invRowMain"><small>Zelle</small><b style={{userSelect:"all"}}>{zelle}</b></span><CopyText text={zelle}/></div>}
              {zelle&&<p>Check or cash is also accepted. {card||noCard?"":CARD_NOTE}</p>}
            </section></>}
          {done.length>0&&<><h3 className="invCaption">Paid in full</h3><section className="invCard">{done.map((x,i)=>row(x,i,toks[list.indexOf(x)]))}</section></>}
          {!list.length&&<p className="invNotes">No invoices yet.</p>}
          {c.contact&&<p className="invNotes">{c.contact}</p>}
        </div>
      </main>
    );
  }
  if((data.data as any)?.kind==="bundle"){
    const b=data.data as any;
    const toks:string[]=(b.tokens||[]).filter((x:string)=>/^[0-9a-f-]{36}$/i.test(x));
    const {data:rows}=toks.length?await supabaseAdmin.from("shared_quotes").select("token,data,status").in("token",toks):{data:[] as any[]};
    const list=toks.map(t=>(rows||[]).find((r:any)=>r.token===t)).filter(Boolean) as any[];
    const sum=list.reduce((a,r)=>a+(r.status==="accepted"?acceptedAmounts(r.data).total:(r.data?.tiers?.length?r.data.tiers[1]?.totals.total||0:r.data?.totals?.total||0)),0);
    return (
      <main className="shared"><ViewPing token={token}/><PortalBack token={token} hub/>
        <div className="invPage">
          <div className="invHead">
            {logo&&<img src={logo} alt="" style={{height:48,maxWidth:200,objectFit:"contain",display:"block",marginBottom:10}}/>}<span className="sharedEyebrow">{b.company}</span>
            <h1>Your estimates</h1>
            {b.client&&<p>Prepared for <strong>{b.client}</strong></p>}
          </div>
          {list.length>1&&<section className="invFin" aria-label="All estimates"><span className="invFinLabel">All estimates together</span><b className="invFinBig">{money(sum)}</b></section>}
          <p className="invNotes">Each part of the project has its own estimate. Open one to see the details, choose add-ons and accept it — you can accept them separately.</p>
          <section className="invCard">
            {list.map((r:any)=>{const q=r.data;const tot=r.status==="accepted"?acceptedAmounts(q).total:(q?.tiers?.length?q.tiers[1]?.totals.total:q?.totals?.total);
              return <a key={r.token} href={`/q/${r.token}`} className="invRow invPlain invLink">
                <span className="invRowMain"><b>{q?.project||"Estimate"}</b>
                  <small style={{color:r.status==="accepted"?"#1B7A34":"#636366"}}>{r.status==="accepted"?"Accepted":q?.optional?.length?`${q.optional.length} optional add-on${q.optional.length>1?"s":""}`:"Tap to review"}</small></span>
                <span className="invNum">{q?.tiers?.length&&r.status!=="accepted"?"from ":""}{money(q?.tiers?.length&&r.status!=="accepted"?Math.min(...q.tiers.map((x:any)=>x.totals.total)):tot)}</span><svg className="invChev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 18 6-6-6-6"/></svg>
              </a>})}
          </section>
          {b.contact&&<p className="invNotes">{b.contact}</p>}
        </div>
      </main>
    );
  }
  if((data.data as any)?.kind==="change"){
    const c=data.data as ChangeSnapshot;
    return (
      <main className="shared"><ViewPing token={token}/><PortalBack token={token}/>
        <div className="invPage">
          <div className="invHead invHeadRow">
            <div>
              {logo&&<img src={logo} alt="" style={{height:48,maxWidth:200,objectFit:"contain",display:"block",marginBottom:10}}/>}<span className="sharedEyebrow">{c.company}</span>
              <h1>Change Order #{c.no}{c.title?` — ${c.title}`:""}</h1>
              <p>{c.client?<><strong>{c.client}</strong> · </>:null}{c.project?<>{c.project} · </>:null}{c.date}</p>
            </div>
            <PrintButton/>
          </div>
          <section className="invFin" aria-label="Change order total"><span className="invFinLabel">Change order total</span><b className="invFinBig">{money(c.total)}</b></section>
          <h3 className="invCaption">Additional work</h3>
          <section className="invCard"><div className="invBody">{c.lines.map((l,i)=><div key={i} className="invLine"><div className="invRecTop"><span>{l.description}</span><span className="invNum">{money(l.amount)}</span></div></div>)}</div></section>
          {c.notes&&<p className="invNotes" style={{fontSize:14,color:"#1D1D1F"}}>{c.notes}</p>}
          <div className="sharedCard invAccept"><AcceptBox token={token} change accepted={data.status==="accepted"} acceptedName={data.accepted_name||""} acceptedAt={data.accepted_at||""} acceptedSig={String((c as any).sig||"")}/></div>
          {c.contact&&<p className="invNotes">{c.contact}</p>}
        </div>
      </main>
    );
  }
  const q=data.data as QuoteSnapshot;
  const t=q.totals;
  const showFinish=q.lines.some(l=>l.finish>0);
  const m0=(n:number)=>n>0?money(n):"—";
  return (
    <main className="shared"><ViewPing token={token}/><PortalBack token={token}/>
      <div className="invPage">
        <div className="invHead invHeadRow">
          <div>
            {logo&&<img src={logo} alt="" style={{height:48,maxWidth:200,objectFit:"contain",display:"block",marginBottom:10}}/>}<span className="sharedEyebrow">{q.company}</span>
            <h1>{q.project||"Estimate"}</h1>
            <p>Estimate{q.client?<> for <strong>{q.client}</strong></>:null} · {q.date}</p>
          </div>
          <PrintButton/>
        </div>
        {!q.tiers?.length&&<section className="invFin" aria-label="Estimate total">
          <span className="invFinLabel">Estimate total</span><b className="invFinBig">{money(t.total)}</b>
          {(t.deposit||0)>0&&<div className="invFinGrid"><div><span className="invFinLabel">Required deposit ({t.depositPct}%)</span><b>{money(t.deposit||0)}</b></div></div>}
        </section>}
        {q.measurementNotes&&<div style={{margin:"12px 0 0",padding:12,borderRadius:12,background:"rgba(255,149,0,0.14)",fontSize:14}}><strong>{PRELIMINARY_NOTE}</strong><p style={{whiteSpace:"pre-wrap",margin:"8px 0 0",color:"#636366"}}>Approximate dimensions: {q.measurementNotes}</p></div>}

        {q.tiers?.length?<div className="sharedCard invAccept"><TierAccept token={token} tiers={q.tiers} chosen={q.chosenTier} zelle={zelle} accepted={data.status==="accepted"} acceptedName={data.accepted_name||""} acceptedAt={data.accepted_at||""} acceptedSig={String((q as any).sig||"")}/></div>:<>
        <h3 className="invCaption">Scope of work</h3>
        <section className="invCard"><div className="invBody">
          {q.lines.map((l,i)=><div key={i} className="invLine">
            <div className="invRecTop"><span><b>{l.name}</b><small>{l.qty} {l.unit}</small></span><span className="invNum"><b>{money(l.total)}</b></span></div>
            {l.note&&<p className="invLineNote">{l.note}</p>}
            <p className="invLineNote">Labor {m0(l.labor)} · Materials {m0(l.materials)}{showFinish?<> · Finish {m0(l.finish)}</>:null}</p>
          </div>)}
        </div></section>
        <section className="invCard">
          <div className="invRow invPlain"><span className="invRowMain"><b>Labor</b></span><span className="invNum">{money(t.labor)}</span></div>
          <div className="invRow invPlain"><span className="invRowMain"><b>Materials</b></span><span className="invNum">{money(t.materials)}</span></div>
          {t.finish>0&&<div className="invRow invPlain"><span className="invRowMain"><b>Finish allowance</b><small>basic grade</small></span><span className="invNum">{money(t.finish)}</span></div>}
          {t.discount>0&&<><div className="invRow invPlain"><span className="invRowMain"><b>Subtotal</b></span><span className="invNum">{money(t.subtotal)}</span></div>
            <div className="invRow invPlain"><span className="invRowMain"><b>{t.discountLabel}</b></span><span className="invNum">−{money(t.discount)}</span></div></>}
        </section>
        </>}

        <div className="sharedCard invAccept">
        {q.tiers?.length?(q.optional.length>0&&<>
          <h3 style={{marginTop:24}}>Optional items (not included in the total)</h3>
          <table className="sharedTable"><tbody>
            {q.optional.map((l,i)=><tr key={i}><td><strong>{l.name}</strong>{l.note&&<div className="sharedNote">{l.note}</div>}</td><td style={{whiteSpace:"nowrap"}}>{l.qty} {l.unit}</td><td style={{textAlign:"right"}}>{money(l.total)}</td></tr>)}
          </tbody></table>
        </>):<OptionsAccept token={token} optional={q.optional} baseTotal={t.total} depositPct={t.depositPct||0} accepted={data.status==="accepted"} acceptedName={data.accepted_name||""} acceptedAt={data.accepted_at||""} chosen={q.chosenOptions} zelle={zelle} acceptedSig={String((q as any).sig||"")}/>}

        </div>
        {q.notes&&<><h3 className="invCaption">Notes &amp; exclusions</h3><p className="invNotes" style={{fontSize:14,color:"#1D1D1F",marginTop:0}}>{q.notes}</p></>}
        {q.contact&&<p className="invNotes">{q.contact}</p>}

      </div>
    </main>
  );
}
