// tsx tests/unit/round7.test.mjs — functional regression tests for audit round 7 (offline, no DB):
// real functions are called with concrete inputs; ClientPicker is actually rendered.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const {findClient,resolvePick,belongsTo,clientHistory}=await import("../../lib/clients.ts");
const {finishConfirmed,enterDecision,exitDecision}=await import("../../lib/geoCheck.ts");
const {default:ClientPicker}=await import("../../components/ClientPicker.tsx");
let n=0;const t=(c,m)=>{assert.ok(c,m);n++};
const now=new Date().toISOString();
const A={id:"id-a",name:"John Smith",address:"1 Oak St",createdAt:now,updatedAt:now};
const B={id:"id-b",name:"John  smith",address:"9 Elm Ave",createdAt:now,updatedAt:now};   // same name (normalized)
const C={id:"id-c",name:"Mary Lee",phone:"555-0100",createdAt:now,updatedAt:now};
const book=[A,B,C];

// ---- (1) ClientPicker / resolvePick: same names need an explicit choice; the chosen id wins ----
t(resolvePick(book,"John Smith").client===null,"two John Smiths: no automatic pick");
t(resolvePick(book,"John Smith").candidates.length===2,"both twins offered");
t(resolvePick(book,"John Smith","id-b").client?.id==="id-b","explicit id-b → B, not A");
t(resolvePick(book,"Mary Lee").client?.id==="id-c","unique name → its id");
t(resolvePick(book,"Mary","id-c").client===null,"name edited away from the picked client → id no longer applies");
t(resolvePick(book,"Nobody").candidates.length===0,"unknown name → nobody");
// the <datalist> lists every client as a suggestion; the checks below look at what the picker shows outside it
const html=(p)=>renderToStaticMarkup(React.createElement(ClientPicker,{clients:book,onChange(){},onAdd(){},...p})).replace(/<datalist[\s\S]*?<\/datalist>/,"");
const twinsHtml=html({value:"John Smith"});
t(twinsHtml.includes("Кілька клієнтів з таким ім")&&twinsHtml.includes("1 Oak St")&&twinsHtml.includes("9 Elm Ave"),"picker renders a chooser with both same-name clients");
t(!twinsHtml.includes("Зберегти «"),"no 'save as new client' offered for an existing (duplicated) name");
const pickedB=html({value:"John Smith",valueId:"id-b"});
t(pickedB.includes("9 Elm Ave")&&!pickedB.includes("1 Oak St")&&!pickedB.includes("Кілька клієнтів"),"picker with valueId shows exactly the chosen twin");
t(html({value:"Mary Lee"}).includes("555-0100"),"unique client shown with its phone");

// ---- (2) findClient: a pinned id that no longer exists never falls back to a name ----
t(findClient(book,"Mary Lee","id-deleted")===null,"deleted id → null, not 'Mary Lee' by name");
t(findClient(book,"Mary Lee","id-c")?.id==="id-c","existing id → that client");
t(findClient(book,"John Smith")===null,"legacy record, ambiguous name → null");
t(findClient(book,"Mary Lee")?.id==="id-c","legacy record, unique name → that client");

// ---- (2) clientHistory by clientId: twins' money never mixes ----
const st=(id,client,clientId,amt)=>({id,client,clientId,project:"p",labor:[],payments:[{id:id+"p",amount:amt,date:"2026-12-01"}],workLog:[],receipts:[],updatedAt:now});
const sts=[st("s1","John Smith","id-a",1000),st("s2","John Smith","id-b",50),st("s3","John Smith",undefined,7),st("s4","Mary Lee",undefined,300),st("s5","Mary Lee","id-deleted",999)];
const calcs=[{id:"e1",client:"John Smith",clientId:"id-b",total:5000,updatedAt:now,items:[]},{id:"e2",client:"John Smith",total:1,updatedAt:now,items:[]}];
const hA=clientHistory(A,calcs,sts,book), hB=clientHistory(B,calcs,sts,book), hC=clientHistory(C,calcs,sts,book);
t(hA.sts.map(s=>s.id).join()==="s1"&&hA.paid===1000,"A sees only its own statement (by id), not B's, not the ambiguous legacy one");
t(hB.sts.map(s=>s.id).join()==="s2"&&hB.ests.map(e=>e.id).join()==="e1"&&hB.quoted===5000,"B sees only its own statement and estimate");
t(hC.sts.map(s=>s.id).join()==="s4","legacy record with a unique name stays visible; record pinned to a deleted client does not move to Mary");
t(!belongsTo(A,{client:"John Smith"},book)&&belongsTo(C,{client:"Mary Lee"},book),"belongsTo: ambiguous legacy name → nobody; unique → that client");

// ---- (5) finish_geo_event: only an explicit true confirms ----
t(finishConfirmed({data:true,error:null}),"true → confirmed");
for(const d of [false,null,undefined,"true",1,{}])t(!finishConfirmed({data:d,error:null}),"not confirmed: "+JSON.stringify(d));
t(!finishConfirmed({data:true,error:{message:"x"}}),"error → not confirmed even with data");

// ---- (4) GPS event order ----
const H=3600e3,M=60e3,base=Date.parse("2026-12-10T15:00:00Z");
const E=(o)=>enterDecision({sameSite:false,openStart:null,lastExitAny:null,lastHere:null,rejoinMs:20*M,...o});
t(E({at:base-10*M,openStart:base})==="ignore_older_than_open","old offline arrival elsewhere does NOT close the newer open shift");
t(E({at:base,openStart:base})==="ignore_older_than_open","arrival at the same instant as the open shift start → ignored");
t(E({at:base+H,openStart:base})==="switch_site","newer arrival at another site closes the open one");
t(E({at:base+H,openStart:base,sameSite:true})==="already_on_site","same site → already on site");
t(E({at:base-5*M,lastExitAny:base})==="ignore_older_than_last_exit","arrival older than the last recorded exit → no shift in the past");
t(E({at:base-5*M,lastExitAny:base,lastHere:{end:base,geo:true}})==="ignore_older_than_last_exit","rejoin with a return time BEFORE the exit → refused");
t(E({at:base+10*M,lastExitAny:base,lastHere:{end:base,geo:true}})==="rejoin","return 10 min after the exit → rejoin");
t(E({at:base+25*M,lastExitAny:base,lastHere:{end:base,geo:true}})==="start","return after 25 min → new shift");
t(E({at:base+10*M,lastExitAny:base,lastHere:{end:base,geo:false}})==="start","manual shift is never reopened");
const X=(o)=>exitDecision({openStart:base,live:true,maxShiftMs:16*H,...o});
t(X({at:base-M})==="ignore_older_than_open","old exit does not close the newer shift");
t(X({at:base+M,live:false})==="settling","iOS initial-state exit seconds after arrival → ignored");
t(X({at:base+17*H})==="stale","> 16 h → owner enters hours");
t(X({at:base+8*H})==="close","normal exit closes");
console.log(`round7: ${n} checks passed (picker twins + explicit id, findClient no fallback, clientHistory by id, finish_geo_event explicit true, enter/exit order)`);
