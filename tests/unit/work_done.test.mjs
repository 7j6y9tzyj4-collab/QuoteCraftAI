// Finished work: ticks are display only, stages come from the text of the line, the client sees only what he may.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const W=await import("../../lib/workDone.ts");
const S=await import("../../lib/statement.ts");
const {default:InvoiceView}=await import("../../app/q/[token]/InvoiceView.tsx");
const {default:WorkDone}=await import("../../components/WorkDone.tsx");
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const D="2026-12-30T14:00:00.000Z";
for(const [d,k] of [["Remove existing shower: glass door and wall tile","demo"],["Haul away demolition debris","demo"],["Powder → Pantry: Remove existing toilet","demo"],["Демонтаж плитки","demo"],
  ["Drywall repair after demolition, ready for paint","prep"],["Cap and Remove Old Tub Supply and Drain Lines","rough"],["Plumbing rough-in for new bathroom: water, drain and vent","rough"],["Install 60\" x 30\" acrylic alcove bathtub in place of the shower","rough"],
  ["Relocate Shower Valve, Head and Water Lines (soldering)","rough"],["Cement board on floor, ready for tile","prep"],["Prime Surface Under Tile","prep"],["Build Mud Shower Pan (package)","prep"],
  ["Mosaic on Shower Pan","tile"],["Tile tub surround to ceiling (3 walls)","tile"],["Additional wall tile — shower interior and steam generator box","tile"],["Bathroom Floor Tile (package)","tile"],
  ["Install sliding tub glass door","finish"],["Install new toilet","finish"],["Install New Toilet with Water and Drain Connection","finish"],["Paint door and casing (2 coats)","finish"],["Replace switches, outlets and plates","finish"],["Final cleanup","finish"],["","finish"]])eq(W.stageOf(d),k,`${d} → ${k}`);

const base=()=>({id:"s",client:"C",project:"Bath",notes:"",updatedAt:"",matMode:"receipts",
  labor:[{id:"a",description:"Remove existing toilet",amount:50},{id:"b",description:"Remove floor tile",amount:300},{id:"t",description:"Tile bathroom floor",amount:650},{id:"d",description:"Package discount",amount:-100},{id:"L",description:"Change order #1",amount:500}],
  changes:[{id:"c1",no:1,title:"",status:"accepted",laborLineId:"L",createdAt:"",lines:[{id:"c1a",description:"Rework water lines",amount:500}]},
    {id:"c2",no:2,title:"",status:"viewed",createdAt:"",lines:[{id:"c2a",description:"Center the vanity",amount:450},{id:"c2b",description:"Credit: backsplash",amount:-50}]},
    {id:"c3",no:3,title:"",status:"draft",createdAt:"",lines:[{id:"c3a",description:"SECRET draft work",amount:880}]}],
  receipts:[{id:"r",date:"12/01/2026",store:"Menards",items:"",amount:200}],payments:[{id:"p",date:"12/02/2026",amount:300,method:"Zelle"}]});
{
  const s=base();eq(W.doneItems(s).map(i=>i.id),["a","b","t","c1a","c2a","c3a"],"credits are not work; an agreed change order is listed by its own lines");
  eq(W.clientDone({...s,doneShown:true},200),undefined,"nothing ticked → nothing shown");
  const m0=S.statementTotals(s);
  const x={...s,...W.markDone(s,["a","b","c1a","c2a","c3a"],D)};
  eq(S.statementTotals(x),m0,"ticks change no total and no balance");
  const m=W.doneSummary(W.doneItems(x));eq([m.done,m.all,m.pct,m.waiting],[850,1500,56,1330],"agreed work and work waiting for approval are separate");
  eq(W.clientDone(x,200),undefined,"off until the owner turns it on");
  const c=W.clientDone({...x,doneShown:true},200);
  eq([c.done,c.pct,c.materials,c.waitingTotal],[850,56,200,450],"client: the draft is not counted");
  ok(!JSON.stringify(c).includes("SECRET"),"a draft change order never reaches the client");
  eq(W.clientDone({...x,doneShown:true,matMode:"estimate",matPlan:900},200).materials,undefined,"fixed materials price: what was really spent is not shown");
  eq(W.clientDone({...x,doneShown:true,matMode:"included"},200).materials,undefined,"materials included: receipts are not shown");
  eq(W.clientDone({...x,doneShown:true,own:true},200),undefined,"own expenses never shown");
  const back={...x,...W.markDone(x,["a"],undefined)};ok(!("done" in back.labor[0])&&back.labor[1].done===D,"untick one line only");
  eq(W.markDone(x,["a"],"2027-01-01T00:00:00Z").labor[0].done,D,"a second tick keeps the first day");
  eq(W.doneSummary([{id:"1",agreed:true,description:"",amount:9999,done:D,stage:"tile"},{id:"2",agreed:true,description:"",amount:1,stage:"tile"}]).pct,99,"100% only when everything is done");
  eq(W.keepDone([{id:"n1",description:"remove existing toilet ",amount:60},{id:"n2",description:"New",amount:1}],x.labor).map(l=>l.done),[D,undefined],"a new estimate keeps ticks on the same lines");
  const inv=w=>renderToStaticMarkup(React.createElement(InvoiceView,{d:{company:"K",contact:"",client:"C",project:"Bath",date:"12/30/2026",labor:s.labor,receipts:s.receipts,payments:s.payments,totals:m0,zelle:"",notes:"",work:w}}));
  ok(inv(c).includes("Completed so far")&&inv(c).includes("$1,050.00")&&inv(c).includes("Waiting for your approval"),"client page: stages, work + materials, additional work");
  const part=w=>renderToStaticMarkup(React.createElement(InvoiceView,{d:{company:"K",contact:"",client:"C",project:"Bath",date:"12/30/2026",labor:s.labor,receipts:s.receipts,payments:s.payments,totals:m0,zelle:"",notes:"",work:w,due:{now:100,partial:true}}}));
  ok(part(c).includes("due in stages as the work moves forward")&&part(undefined).includes("due when the work is finished"),"payment sentence: by stages only where the finished work is shown");
  ok(!inv(undefined).includes("Completed so far"),"client page without the block is as before");
  const own=renderToStaticMarkup(React.createElement(WorkDone,{st:x,onPatch(){}}));ok(own.includes("$850.00")&&own.includes("56%"),"owner sees the sum and the share");
}
console.log(`work_done: ${n} checks passed`);
