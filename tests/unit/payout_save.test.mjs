// Виплата помічнику з Головної (lib/payoutSave.ts): Mac і iPhone одночасно, загублена відповідь, повторне натискання.
// The fake account follows save_statements_cas: rev per project, a conflict per project, jsonb key order, unknown ids are added.
import assert from "node:assert/strict";
import {deviceStore,recordPayout,withPayouts} from "../../lib/payoutSave.ts";
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(a,m)=>{assert.ok(a,m);n++};
const jsonb=x=>Array.isArray(x)?x.map(jsonb):x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort((a,b)=>a.length-b.length||(a<b?-1:1)).filter(k=>x[k]!==undefined).map(k=>[k,jsonb(x[k])])):x;
const body=({rev,...r})=>JSON.stringify(jsonb(r));
function account(list){
  const a={list:jsonb(list),writes:0,before:null,lose:0,refuse:0,offline:false};
  a.save=(changed)=>{const conflicts=[];for(const c of changed.map(jsonb)){const i=a.list.findIndex(s=>s.id===c.id);
    if(i<0){a.list.push(c);continue}
    if((a.list[i].rev||0)!==(c.rev||0)){conflicts.push(c.id);continue}
    if(body(a.list[i])!==body(c))a.list[i]={...c,rev:(a.list[i].rev||0)+1}}
    a.writes++;return {conflicts,revs:Object.fromEntries(a.list.map(s=>[s.id,s.rev||0]))}};
  a.edit=(id,f)=>{const s=structuredClone(a.list.find(x=>x.id===id));const r=a.save([f(s)]);assert.deepEqual(r.conflicts,[])};
  a.db={read:async()=>a.offline?null:structuredClone(a.list),
    cas:async ch=>{ch=structuredClone(ch);if(a.before){const f=a.before;a.before=null;await f(ch)}
      if(a.refuse>0){a.refuse--;return {error:"network"}}
      const r=a.save(ch);if(a.lose>0){a.lose--;return {error:"Load failed"}}return r}};
  return a;
}
const ls=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>void m.set(k,v),removeItem:k=>void m.delete(k),size:()=>m.size}};
const proj=(id,x={})=>({id,rev:3,client:"Test",project:id,labor:[],crew:[{id:"w-"+id,name:"Helper",rate:35},{id:"me",name:"Я",self:true,rate:50}],payments:[{id:"pay0",date:"12/01/2026",amount:500}],receipts:[{id:"r0",date:"12/01/2026",amount:10}],workLog:[{id:"h0",date:"12/01/2026",workerId:"w-"+id,hours:20}],...x});
let k=0;const newId=()=>"id"+(++k);const today=()=>"12/31/2026";
const part=(sid,amount)=>({sid,workerId:"w-"+sid,amount,method:"Zelle"});
const pay=(a,screen,store,amount,op,parts)=>recordPayout({db:a.db,store,screen,newId,today,attempt:{op,helper:"Helper",amount,parts:parts||[part("p1",amount)]}});
const outs=(a,id="p1")=>(a.list.find(s=>s.id===id).payouts||[]).map(p=>p.amount);
const phone=s=>({...s,receipts:[...s.receipts,{id:"r-phone",date:"12/31/2026",amount:42.5,store:"HD"}],workLog:[...s.workLog,{id:"h-phone",date:"12/31/2026",workerId:"w-p1",hours:6}],payments:[...s.payments,{id:"pay-phone",date:"12/31/2026",amount:3000}],notes:"phone note"});
const times=(a,key,id)=>a.list.find(s=>s.id==="p1")[key].filter(x=>x.id===id).length;

{ // the required case: Mac has an old copy, the phone adds a receipt and hours, Mac records a payout
  const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);const st=ls(),store=deviceStore("u",st);
  a.edit("p1",phone);
  const r=await pay(a,mac,store,200,"A");
  ok(r.ok,"saved");eq([times(a,"receipts","r-phone"),times(a,"workLog","h-phone"),times(a,"payments","pay-phone"),outs(a)],[1,1,1,[200]],"receipt, hours, payment and payout: each exactly once");
  eq([a.list[0].notes,a.list[0].receipts.length,a.list[0].workLog.length],["phone note",2,2],"nothing older is lost");
  eq(JSON.stringify(jsonb(r.list)),JSON.stringify(a.list),"the Mac screen shows exactly what is in the account, revisions included");
  eq(st.size(),0,"nothing left pending");
  a.edit("p1",s=>({...s,payments:[...s.payments,{id:"later",amount:1}]}));eq(outs(a),[200],"the next save of the phone keeps the payout");
}
{ // the phone saves between our read and our write → conflict → retry
  const a=account([proj("p1")]);const mac=structuredClone(a.list);a.before=()=>a.edit("p1",phone);
  const r=await pay(a,mac,deviceStore("u",ls()),200,"A");
  ok(r.ok);eq([times(a,"receipts","r-phone"),times(a,"workLog","h-phone"),outs(a)],[1,1,[200]],"conflict → merged, once each");
}
{ // several projects, a conflict in one of them only
  const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);a.before=()=>a.edit("p1",phone);
  const r=await pay(a,mac,deviceStore("u",ls()),300,"A",[part("p1",200),part("p2",100)]);
  ok(r.ok);eq([outs(a,"p1"),outs(a,"p2"),times(a,"receipts","r-phone")],[[200],[100],1],"each part once");
}
{ // the answer is lost, the check read works → success without a second press
  const a=account([proj("p1")]);a.lose=1;const r=await pay(a,structuredClone(a.list),deviceStore("u",ls()),200,"A");
  ok(r.ok);eq(outs(a),[200],"recognised as recorded");
}
{ // the answer AND the connection are lost → press again → once; also after closing the app
  for(const reopen of [false,true]){
    const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);const st=ls();let store=deviceStore("u",st);
    const cas=a.db.cas;a.db.cas=async c=>{const r=await cas(c);a.offline=true;return {error:"Load failed",r}};
    const parts=[part("p1",150),part("p2",50)];
    const r1=await pay(a,mac,store,200,"A",parts);ok(!r1.ok&&/двічі не запишеться/.test(r1.message),"says it is safe to repeat");eq(st.size(),1,"the attempt is kept on the device");
    a.offline=false;a.db.cas=cas;if(reopen)store=deviceStore("u",st);
    const r2=await pay(a,mac,store,200,"A",[part("p1",999)]); // the split may be computed anew: the kept one is used
    ok(r2.ok);eq([outs(a,"p1"),outs(a,"p2")],[[150],[50]],"recorded once"+(reopen?" after reopening":""));eq(st.size(),0);
  }
}
{ // not sent at all → press again → once
  const a=account([proj("p1")]);const store=deviceStore("u",ls());a.refuse=1;const mac=structuredClone(a.list);
  ok(!(await pay(a,mac,store,200,"A")).ok);eq(outs(a),[]);ok((await pay(a,mac,store,200,"A")).ok);eq(outs(a),[200],"retry records once");
}
{ // half of it saved, then the connection is gone → the retry adds only the missing part
  const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);const store=deviceStore("u",ls());const parts=[part("p1",150),part("p2",50)];
  a.before=()=>{a.edit("p2",s=>({...s,notes:"x"}));const read=a.db.read;let c=0;a.db.read=async()=>{c++;a.db.read=read;return null}};
  const r1=await pay(a,mac,store,200,"A",parts);ok(!r1.ok);eq([outs(a,"p1"),outs(a,"p2")],[[150],[]],"half is there");
  ok((await pay(a,mac,store,200,"A",parts)).ok);eq([outs(a,"p1"),outs(a,"p2"),a.list[1].notes],[[150],[50],"x"],"only the missing half was added");
}
{ // the payout got through but the person did not see it, opens the form anew: no silent second payout
  const a=account([proj("p1")]);const mac=structuredClone(a.list);const store=deviceStore("u",ls());const cas=a.db.cas;
  a.db.cas=async c=>{await cas(c);a.offline=true;return {error:"x"}};await pay(a,mac,store,200,"A");a.offline=false;a.db.cas=cas;
  const r=await pay(a,mac,store,200,"B");ok(!r.ok&&/уже записана/.test(r.message));eq(outs(a),[200],"stopped");
  ok((await pay(a,r.list,store,200,"B")).ok,"a deliberate second payout after seeing the first is allowed");eq(outs(a),[200,200]);
}
{ // the same form, another amount after a lost answer
  const a=account([proj("p1")]);const mac=structuredClone(a.list);const store=deviceStore("u",ls());const cas=a.db.cas;
  a.db.cas=async c=>{await cas(c);a.offline=true;return {error:"x"}};await pay(a,mac,store,200,"A");a.offline=false;a.db.cas=cas;
  ok(!(await pay(a,mac,store,250,"A")).ok);eq(outs(a),[200],"the new amount is not added on top");
}
{ // a request that is still on its way when the person records another payout: the late one must not land
  const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);const store=deviceStore("u",ls());let late;const cas=a.db.cas;
  a.db.cas=async c=>{late=structuredClone(c);return {error:"timeout"}};await pay(a,mac,store,200,"A",[part("p1",100),part("p2",100)]);a.db.cas=cas;
  ok((await pay(a,mac,store,50,"B")).ok);
  const r=a.save(late);eq(r.conflicts.sort(),["p1","p2"],"the late request is refused in every project");eq([outs(a,"p1"),outs(a,"p2")],[[50],[]]);
}
{ // …or lands exactly between our read and our write
  const a=account([proj("p1")]);const mac=structuredClone(a.list);const store=deviceStore("u",ls());let late;const cas=a.db.cas;
  a.db.cas=async c=>{late=structuredClone(c);return {error:"timeout"}};await pay(a,mac,store,200,"A");a.db.cas=cas;
  a.before=()=>{a.save(late)};const r=await pay(a,mac,store,200,"B");ok(!r.ok);eq(outs(a),[200],"not doubled");
}
{ // the phone has already recorded a payout to this helper that the Mac does not show
  const a=account([proj("p1")]);const mac=structuredClone(a.list);const store=deviceStore("u",ls());
  a.edit("p1",s=>({...s,payouts:[{id:"ph",date:"12/31/2026",workerId:"w-p1",amount:200}]}));
  const r=await pay(a,mac,store,200,"A");ok(!r.ok&&/іншому пристрої/.test(r.message));eq(outs(a),[200]);
  ok((await pay(a,r.list,store,75,"A")).ok);eq(outs(a),[200,75],"after a look, another payout goes through");
}
{ // both devices press at the same moment: two separate payouts, both kept, once each
  const a=account([proj("p1")]);const scr=structuredClone(a.list);
  const [x,y]=await Promise.all([pay(a,scr,deviceStore("u",ls()),100,"M"),pay(a,scr,deviceStore("u",ls()),60,"P")]);
  ok(x.ok&&y.ok);eq(outs(a).sort((p,q)=>p-q),[60,100]);
}
{ // the project or the helper is gone on another device: nothing is brought back
  const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);const st=ls();a.list=a.list.filter(s=>s.id!=="p1");
  ok(!(await pay(a,mac,deviceStore("u",st),200,"A")).ok);eq([a.list.length,st.size()],[1,0],"a deleted project does not return");
  const b=account([proj("p1")]);const m2=structuredClone(b.list);b.edit("p1",s=>({...s,crew:s.crew.slice(1)}));
  ok(!(await pay(b,m2,deviceStore("u",ls()),200,"A")).ok);eq(outs(b),[]);
}
{ // an endless conflict stops honestly and stays repeatable
  const a=account([proj("p1")]);const mac=structuredClone(a.list);const store=deviceStore("u",ls());const cas=a.db.cas;let c=0;
  a.db.cas=async ch=>{a.edit("p1",s=>({...s,notes:"n"+(++c)}));return cas(ch)};
  ok(!(await pay(a,mac,store,200,"A")).ok);eq(outs(a),[]);a.db.cas=cas;ok((await pay(a,mac,store,200,"A")).ok);eq(outs(a),[200]);
}
{ // review P1: the replacement's own first request fails (also with the app closed in between) — the old late request still cannot land
  for(const fail of [1,2])for(const reopen of [false,true]){
    const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);const st=ls();let store=deviceStore("u",st);let late;const cas=a.db.cas;
    a.db.cas=async c=>{late=structuredClone(c);return {error:"timeout"}};await pay(a,mac,store,200,"A",[part("p1",100),part("p2",100)]);
    let c=0;a.db.cas=async ch=>++c===fail?{error:"network"}:cas(ch);   // fail 1 — closing the old one, 2 — writing the new one
    ok(!(await pay(a,mac,store,50,"B")).ok,"the failure is reported");if(reopen)store=deviceStore("u",st);
    const kept=deviceStore("u",st).get();eq(kept.op,fail===1?"A":"B","the old payout is remembered until it is closed for good");
    ok((await pay(a,mac,store,50,"B")).ok);
    eq(a.save(late).conflicts.sort(),["p1","p2"],"the late request is refused in every project");eq([outs(a,"p1"),outs(a,"p2")],[[50],[]],"only the new payout, once");eq(st.size(),0);
  }
}
{ // …the old request lands while it is being closed: found, finished, the new one waits for a look
  const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);const store=deviceStore("u",ls());let late;const cas=a.db.cas;
  a.db.cas=async c=>{late=structuredClone(c);return {error:"timeout"}};await pay(a,mac,store,200,"A",[part("p1",100),part("p2",100)]);a.db.cas=cas;
  a.before=()=>{a.edit("p1",s=>({...s,notes:"x"}));a.save(late)};   // only its p2 part gets in
  const r=await pay(a,mac,store,50,"B");ok(!r.ok);eq([outs(a,"p1"),outs(a,"p2")],[[100],[100]],"the old payout is whole, the new one is not added");
}
{ // review P2: a part is saved, then the project (or the helper) of the rest is deleted — later payouts are not blocked
  for(const gone of ["project","helper"])for(const same of [false,true]){
    const a=account([proj("p1"),proj("p2"),proj("p3"),proj("p4")]);const mac=structuredClone(a.list);const st=ls();const store=deviceStore("u",st);
    const parts=[part("p1",100),part("p2",70),part("p4",30)];
    a.before=()=>{a.edit("p2",s=>({...s,notes:"x"}));a.edit("p4",s=>({...s,notes:"x"}));const read=a.db.read;a.db.read=async()=>{a.db.read=read;return null}};
    ok(!(await pay(a,mac,store,200,"A",parts)).ok);eq([outs(a,"p1"),outs(a,"p2"),outs(a,"p4")],[[100],[],[]]);
    if(gone==="project")a.list=a.list.filter(s=>s.id!=="p2");else a.edit("p2",s=>({...s,crew:s.crew.slice(1)}));
    const r=same?await pay(a,mac,deviceStore("u",st),200,"A",parts):await pay(a,mac,deviceStore("u",st),40,"B",[part("p3",40)]);
    ok(!r.ok&&/записано \$130\.00, а \$70\.00 — ні/.test(r.message),"says what is recorded and what is not");
    eq([outs(a,"p1"),outs(a,"p4"),outs(a,"p3"),st.size()],[[100],[30],[],0],"what could be written is written once; nothing left pending");
    eq(a.list.some(s=>s.id==="p2"),gone==="helper","a deleted project does not return");if(gone==="helper")eq(outs(a,"p2"),[]);
    ok((await pay(a,r.list,deviceStore("u",st),40,"B",[part("p3",40)])).ok,"the next payout goes through");eq(outs(a,"p3"),[40]);
  }
}
{ // nothing saved, one project deleted: the late request cannot save the other part after the payout is closed
  const a=account([proj("p1"),proj("p2")]);const mac=structuredClone(a.list);const st=ls();const store=deviceStore("u",st);let late;const cas=a.db.cas;
  a.db.cas=async c=>{late=structuredClone(c);return {error:"timeout"}};const parts=[part("p1",100),part("p2",100)];await pay(a,mac,store,200,"A",parts);a.db.cas=cas;
  a.list=a.list.filter(s=>s.id!=="p2");ok(!(await pay(a,mac,store,200,"A",parts)).ok);eq(st.size(),0);
  ok(a.save(late.filter(s=>s.id==="p1")).conflicts.includes("p1"));eq(outs(a,"p1"),[]);
}
{ // no connection: nothing is sent; old payouts without an id are kept
  const a=account([proj("p1")]);a.offline=true;ok(!(await pay(a,a.list,deviceStore("u",ls()),200,"A")).ok);eq(a.writes,0);
  const base=proj("p1",{payouts:[{amount:5,workerId:"w-p1"}]});const cloud={...base,rev:4,payouts:[...base.payouts,{amount:7,workerId:"w-p1"}]};
  eq(withPayouts(base,cloud,[{id:"z",amount:1}],"t").payouts.map(p=>p.amount),[5,7,1],"a payout without an id from another device is not lost");
}
{ // one tab does not erase the unfinished payout of another
  const st=ls();const A=deviceStore("u",st),B=deviceStore("u",st);const op=o=>({op:o,helper:"Helper",amount:1,method:"",parts:[]});
  A.set(op("a"));B.set(op("b"));A.set(null);eq(deviceStore("u",st).get()?.op,"b");B.set(null);eq(st.size(),0);
}
console.log(`payout_save: ${n} checks passed`);
