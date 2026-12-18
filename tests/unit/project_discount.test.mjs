// Project discount: a separate record that reduces labor only; every total comes from one function (statementTotals).
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const S=await import("../../lib/statement.ts");
const {default:InvoiceView}=await import("../../app/q/[token]/InvoiceView.tsx");
const {DISC_TEXT}=await import("../../components/ProjectDiscount.tsx");
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};

// Chris, as in the app on 17.12.2026: labor 7,598, receipts 2,352.39, paid 9,800 → balance 150.39
const chris=()=>({id:"c",client:"Chris",project:"Kitchen & closet floor tile",notes:"",updatedAt:"",matMode:"receipts",
  labor:[{id:"a",description:"Tile",amount:7598},{id:"z",description:"",amount:0}],
  receipts:[{id:"r",date:"12/14/2026",store:"Menards",items:"",amount:2352.39}],
  payments:[{id:"p1",date:"12/07/2026",amount:50,method:"Zelle"},{id:"p2",date:"12/07/2026",amount:1750,method:"Zelle"},{id:"p3",date:"12/17/2026",amount:8000,method:"Check"}]});
{
  const s=chris();const t=S.statementTotals(s);
  eq([t.laborLines,t.discount,t.labor,t.total,t.balance],[7598,0,7598,9950.39,150.39],"before: balance 150.39");
  eq(S.discountAmount(s,"balance",0),150.39,"close the balance = 150.39");
  const after={...s,discounts:[{id:"d",date:"12/17/2026",amount:150.39,kind:"balance",reason:"rounded"}]};
  const u=S.statementTotals(after);
  eq([u.laborLines,u.discount,u.labor,u.materials,u.total,u.paid,u.balance],[7598,150.39,7447.61,2352.39,9800,9800,0],"after: total 9,800, balance 0, materials unchanged");
  eq(S.statementStatus(after),"done","fully paid → done");
  eq(S.discountAmount(after,"balance",0),0,"nothing left to close");
  // profit: labor after discount; helpers' cost unchanged
  const withCrew={...after,crew:[{id:"w",name:"Андрій",rate:35}],workLog:[{id:"l",date:"12/10/2026",workerId:"w",hours:10}]};
  const p=S.profitOf(withCrew);eq([p.labor,p.cost,p.profit],[7447.61,350,7097.61],"profit uses labor after the discount, helper cost the same");
  eq(S.jobRate({...after,hours:10}).labor,7447.61,"$/hour uses labor after the discount");
}
// amount and percent; never more than labor; materials and fee never reduced
{
  const s={...chris(),matFee:10};
  eq(S.discountAmount(s,"amount",100),100,"amount");
  eq(S.discountAmount(s,"percent",5),379.9,"5% of labor 7,598");
  eq(S.discountAmount(s,"amount",99999),7598,"capped at labor");
  const big={...s,discounts:[{id:"x",date:"",amount:99999,kind:"amount"}]};
  const t=S.statementTotals(big);
  eq([t.labor,t.discount,t.materials,t.matFee],[0,7598,2352.39,235.24],"stored too-big discount still capped; materials and fee intact");
  eq(S.discountAmount(big,"amount",50),0,"no labor left → no more discount");
}
// old projects without discounts: totals to the cent as before
{
  const s=chris();delete s.discounts;const t=S.statementTotals(s);
  eq([t.labor,t.total,t.balance],[7598,9950.39,150.39],"unchanged");
  const legacy={...chris(),labor:[{id:"a",description:"Work",amount:230.85},{id:"b",description:"Discount",amount:-10.85}],receipts:[],payments:[{id:"p",date:"",amount:220,method:"Zelle"}]};
  eq(S.statementTotals(legacy).balance,0,"old negative discount lines keep working");
}
// card payment asks for the balance after the discount (same function the payment route uses)
{
  const after={...chris(),discounts:[{id:"d",date:"",amount:100,kind:"amount"}]};
  eq(S.dueNowOf(after).now,50.39,"due now = balance after discount");
}
// client invoice: one "Discount" line, reason never shown
{
  const after={...chris(),discounts:[{id:"d",date:"12/17/2026",amount:150.39,kind:"balance",reason:"SECRET-REASON"}]};
  const t=S.statementTotals(after);
  const h=renderToStaticMarkup(React.createElement(InvoiceView,{d:{company:"K&V",contact:"",client:"Chris",project:"P",date:"",labor:after.labor.filter(l=>l.amount).map(l=>({description:l.description,amount:l.amount})),
    pending:[],receipts:[],payments:after.payments.map(p=>({date:p.date,amount:p.amount,method:p.method})),totals:t,zelle:"",notes:"",due:S.dueNowOf(after,t)}}));
  ok(h.includes("Discount")&&h.includes("150.39"),"invoice shows the Discount line");
  ok(h.includes("7,598"),"work shown as listed (before the discount)");
  ok(!h.includes("SECRET-REASON"),"reason never reaches the client");
  ok(h.includes("Paid in full"),"balance 0 → paid in full");
}
{
  const k=o=>Object.keys(o).sort();eq(k(DISC_TEXT.uk),k(DISC_TEXT.en),"texts uk/en parity");
}
// owner's checks before merge
{
  const s=chris();const d={id:"d",date:"",amount:150.39,kind:"balance",reason:"private"};
  const on={...s,discounts:[d]};
  eq(S.statementTotals(on).balance,0,"discount on: balance 0");
  eq([S.dueNowOf(on).now,Math.max(0,S.statementTotals(on).balance)],[0,0],"balance 0: nothing to pay (the route refuses under $0.50)");
  const off={...on,discounts:[]};
  eq(S.statementTotals(off).balance,150.39,"discount removed: balance restored");
  eq(S.statementTotals({...on,discounts:undefined}).balance,150.39,"no discounts field: restored");
  eq(S.discountAmount(on,"balance",0),0,"closing again adds nothing");
  const twice={...on,discounts:[d,{...d,id:"d2"}]};
  eq(S.statementTotals(twice).discount,300.78,"two separate discounts count twice only if two were really added");
  ok(!JSON.stringify(S.statementTotals(on)).includes("private"),"totals carry no reason (the client sees only totals)");
}
console.log(`project discount: ${n} checks passed`);
