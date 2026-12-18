// PR B: the checks panel on screen — groups and priorities, accept labels, dismiss / bring back, seen-before-send memory,
// both languages, and that nothing of it reaches the client (link snapshot, PDF data, print).
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const {default:Panel,acceptLabel,EC_TEXT}=await import("../../components/EstimateChecks.tsx");
const E=await import("../../lib/estimateChecks.ts");
const {buildQuoteSnapshot}=await import("../../lib/sharedQuote.ts");
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};

const f=(id,level,extra={})=>({id,code:extra.code||"duplicate-line",level,kind:extra.kind||"fact",source:"estimates",n:extra.n??3,period:extra.period??{from:"2026-10-01",to:"2026-12-01"},
  lineId:extra.lineId??"",delta:extra.delta??null,action:extra.action||{type:"none"},v:extra.v||{name:"Line "+id,firstId:"x"}});
const rate=(id,lvl,r=110)=>f(id,lvl,{code:"rate-below-usual",lineId:"L"+id,delta:80,action:{type:"set-rate",lineId:"L"+id,rate:r},v:{name:"GFCI "+id,rate:70,usual:r,min:70,max:170,unit:"each",qty:2,pct:36}});
const render=(props)=>renderToStaticMarkup(React.createElement(Panel,{findings:[],dismissed:[],en:false,onAccept(){},onDismiss(){},onRestore(){},onGoto(){},undo:null,onUndo(){},...props}));

// groups and priorities
{
  const fs=[rate("a","important"),f("c1","check"),f("c2","check"),f("c3","check"),f("c4","check"),f("c5","check"),f("i1","info"),f("i2","info"),
    {...f("t","info",{code:"potential-total",kind:"forecast",delta:225,v:{from:18410,to:18635,count:2}})}];
  const h=render({findings:fs});
  ok(h.includes("Важливо · 1")&&h.includes("Перевір · 5")&&h.includes("До відома · 2"),"three groups with counts");
  ok(h.includes('data-id="a"'),"important shown");
  ok(h.includes('data-id="c3"')&&!h.includes('data-id="c4"')&&h.includes("Ще 2"),"check: first 3, the rest behind «Ще 2»");
  ok(!h.includes('data-id="i1"'),"info collapsed by default");
  ok(h.includes("+$225")&&h.includes("$18,410 → $18,635")&&h.includes("Потенційне збільшення вартості кошторису"),"potential total on top");
  ok(!h.includes('data-id="t"'),"potential total is not a card");
  ok(/class="qmEC noPrint"/.test(h)&&h.includes("data-notr"),"never printed, not machine-translated");
  ok(h.includes("Поставити $110")&&h.includes("До рядка")&&h.includes("Відхилити"),"accept / go to line / dismiss");
  ok(h.includes("Клієнт цього не бачить"),"says the client does not see it");
  const en=render({findings:fs,en:true});
  ok(en.includes("Important · 1")&&en.includes("2 more")&&en.includes("Set $110")&&en.includes("Go to line")&&!/[а-яіїєґ]/i.test(en.replace(/GFCI|Line/g,"")),"English panel");
}
// accept labels by action; no accept button without an action
{
  eq(acceptLabel(rate("a","important",8.5),false),"Поставити $8.50","set rate");
  eq(acceptLabel(f("x","check",{action:{type:"add-line",item:{}}}),true),"Add line","add line");
  eq(acceptLabel(f("x","info",{action:{type:"remove-line",lineId:"q"}}),false),"Прибрати повтор","remove duplicate");
  eq(acceptLabel(f("x","check",{action:{type:"set-discount",discountType:"percent",value:5}}),false),"Знижка 5%","discount");
  eq(acceptLabel(f("x","check"),false),null,"no action → no accept");
  const h=render({findings:[f("q","check",{code:"qty-unusual"})]});
  ok(!h.includes('class="primary"'),"no accept button when there is nothing to apply");
}
// dismissed: hidden, listed, can be brought back; returns when the evidence changes
{
  const a=rate("a","important");const memo={dismissed:{[a.id]:E.findingSig(a)},seen:{}};
  const s=E.splitDismissed([a],memo);ok(s.shown.length===0&&s.hidden.length===1,"dismissed hidden");
  const changed={...a,v:{...a.v,usual:120},action:{...a.action,rate:120}};
  ok(E.splitDismissed([changed],memo).shown.length===1,"new evidence → shown again");
  const h=render({findings:[],dismissed:[a]});
  ok(h.includes("Відхилені · 1"),"dismissed count shown");
}
// seen before sending: asked once, again only when numbers change
{
  const a=rate("a","important"),b=f("b","check");
  eq(E.unseenImportant([a,b],{dismissed:{},seen:{}}).map(x=>x.id),["a"],"only important, unseen");
  eq(E.unseenImportant([a],{dismissed:{},seen:{a:E.findingSig(a)}}).length,0,"seen → not asked again");
  eq(E.unseenImportant([{...a,delta:120}],{dismissed:{},seen:{a:E.findingSig(a)}}).length,1,"changed → asked again");
}
// memory is per account and per estimate, and survives a blocked storage
{
  const store={};globalThis.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=v},removeItem:k=>{delete store[k]}};
  E.saveCheckMemo("u1","est1",{dismissed:{a:"1"},seen:{}});
  eq(E.loadCheckMemo("u1","est1").dismissed,{a:"1"},"kept for that estimate");
  eq(E.loadCheckMemo("u1","est2").dismissed,{},"other estimate clean");
  eq(E.loadCheckMemo("u2","est1").dismissed,{},"other account clean");
  eq(E.loadCheckMemo(null,"est1"),{dismissed:{},seen:{}},"signed out: nothing");
  globalThis.localStorage={getItem(){throw new Error("blocked")},setItem(){throw new Error("blocked")}};
  eq(E.loadCheckMemo("u1","est1"),{dismissed:{},seen:{}},"blocked storage: empty, no crash");
  E.saveCheckMemo("u1","est1",{dismissed:{},seen:{}});ok(true,"blocked storage: save does not throw");
  delete globalThis.localStorage;
}
// undo line
{
  const h=render({findings:[rate("a","important")],undo:"Поставити $110"});
  ok(h.includes("Прийнято: Поставити $110")&&h.includes("Скасувати"),"undo shown after accept");
}
// nothing of the checks reaches the client: the link snapshot is built from estimate data only
{
  const item={id:"l1",taskId:"floor_tile_sqft",name:"Floor tile",category:"Tile",unit:"sqft",quantity:100,difficulty:"standard",laborRate:6,materialRate:0,suppliesPct:0,suppliesFixed:0,minPrice:0,
    difficultyMultipliers:{basic:1,standard:1,difficult:1},lowMult:0.85,highMult:1.25,notes:""};
  const snap=buildQuoteSnapshot({client:"C",project:"P",items:[item],locationMultiplier:1,includeFinish:true,totals:{labor:600,materials:0,supplies:0,finish:0,lineTotal:600,low:510,high:750},
    discount:0,discountLabel:"",grandTotal:600,notes:""});
  const txt=JSON.stringify(snap);
  ok(!/potential|usual|median|Потенційне|звичайн|findings|estimateChecks/i.test(txt),"client snapshot has no checks, history or potential total");
}
// texts uk/en parity
{
  const keys=o=>Object.keys(o).sort();
  eq(keys(EC_TEXT.uk),keys(EC_TEXT.en),"EC_TEXT parity");eq(keys(EC_TEXT.uk.group),keys(EC_TEXT.en.group),"group names parity");
}
console.log(`estimate checks UI: ${n} checks passed`);
