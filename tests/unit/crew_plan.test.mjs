// PR C2: per-person crew plans — own days, hours and rates; owner on or off the job; matched by id, never by name.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const L=await import("../../lib/laborPlan.ts");
const E=await import("../../lib/estimateChecks.ts");
const C=await import("../../components/LaborPlan.tsx");
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const P=L.DEFAULT_LABOR;
const me=(d=10,h=10)=>({id:"me",name:"Я",self:true,rate:0,days:d,hoursPerDay:h});
const andriy=(d=10,h=10,rate=35)=>({id:"andriy",name:"Андрій",self:false,rate,days:d,hoursPerDay:h});
const f=(labor,crew)=>L.planForecast(labor,L.makeCrewPlan(crew,"2026-12-01T00:00:00Z"),P);

// defaults: me + Andriy $35
eq(L.teamOf(P).map(m=>[m.id,m.self,m.rate]),[["me",true,0],["andriy",false,35]],"default crew: me and Andriy $35");
eq(L.cleanTeam([{id:"a",name:"X",rate:30},{id:"a",name:"dup"},{name:"no id"}]).length,1,"unique ids only");
// me 10 h + Andriy 8 h a day, 10 days
{
  const x=f(9500,[me(10,10),andriy(10,8)]);
  eq([x.manHours,x.helperCost,x.ownerHours,x.ownerEarnings,x.ownerPerHour,x.ownerPerDay],[180,2800,100,6700,67,670],"180 man-h; Andriy 80 × 35; mine 6,700 → $67/h, $670/day");
  eq(x.revenuePerManHour,52.78,"$52.78 per man-hour");
}
// alone
{const x=f(5000,[me(10,10)]);eq([x.helperCost,x.ownerPerHour,x.ownerPresent],[0,50,true],"alone: $50/h");}
// Andriy without me — the owner's example: $47.50 × 10 h = $475; Andriy $350; remainder $125 = $12.50/h
{
  const x=f(475,[{...me(0,0)},andriy(1,10)]);
  eq([x.ownerPresent,x.remainder,x.remainderPerHelperHour,x.ownerPerHour],[false,125,12.5,0],"no owner: remainder $125, $12.50 per helper hour");
  const checks=E.laborPlanChecks({client:"",project:"",items:[{id:"l",taskId:"",name:"W",category:"x",unit:"each",quantity:1,difficulty:"standard",laborRate:475,materialRate:0,suppliesPct:0,suppliesFixed:0,minPrice:0,difficultyMultipliers:{basic:1,standard:1,difficult:1},lowMult:1,highMult:1,notes:""}],
    locationMultiplier:1,hoursPlan:L.makeCrewPlan([me(0,0),andriy(1,10)])},{prefs:P,finished:{median:null,n:0,from:"",to:""}});
  ok(!checks.some(c=>c.code==="owner-below-target"),"no 'my earnings' check when I am not on the job");
}
// three people, different rates and hours
{
  const x=f(9500,[me(10,10),andriy(10,10),{id:"t3",name:"Третій",self:false,rate:25,days:5,hoursPerDay:8}]);
  eq([x.manHours,x.helperCost,x.ownerPerHour],[240,4500,50],"100 + 100 + 40 man-h; 3,500 + 1,000; mine (9,500 − 4,500) ÷ 100");
  eq(x.people.map(p=>p.pay),[0,3500,1000],"pay per person");
}
// simple mode untouched
{const x=L.planForecast(9500,L.makeHoursPlan(2,10,10),P);eq([x.ownerPerHour,x.ownerPresent,x.people.length],[60,true,0],"simple mode as before");}
// plan vs fact per person: by id; one helper each side → matched; names never used
{
  const plan=L.makeCrewPlan([me(5,10),andriy(5,8)],"2026-12-01T00:00:00Z");
  const st=(crew,log)=>({id:"s",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:5000}],receipts:[],payments:[],crew,workLog:log});
  const log=[{id:"1",date:"12/02/2026",workerId:"pm",hours:40},{id:"2",date:"12/02/2026",workerId:"pa",hours:30}];
  const a=L.planVsFact(st([{id:"pm",name:"Я",rate:50,self:true},{id:"pa",name:"Andriy K",rate:35,teamId:"andriy"}],log),plan,P);
  eq(a.people.map(p=>[p.id,p.used,p.pct]),[["me",40,80],["andriy",30,75]],"matched by self and team id");
  const b=L.planVsFact(st([{id:"pm",name:"Я",rate:50,self:true},{id:"pa",name:"Somebody",rate:35}],log),plan,P);
  eq(b.people[1].used,30,"one helper on each side → that one");
  const two=st([{id:"pm",name:"Я",rate:50,self:true},{id:"x1",name:"Андрій",rate:35},{id:"x2",name:"Андрій",rate:35}],[...log,{id:"3",date:"12/03/2026",workerId:"x1",hours:8}]);
  eq(L.planVsFact(two,plan,P).people[1].used,null,"two helpers named «Андрій», no team id → not matched (names not used)");
  eq(L.planVsFact(st([{id:"pm",name:"Я",rate:50,self:true},{id:"pa",name:"A",rate:35,teamId:"andriy"}],log),plan,P).forecast.helperCost,1400,"forecast uses the per-person plan (40 h × $35)");
}
// screen
{
  const crewPlan=L.makeCrewPlan([me(10,10),andriy(10,8)]);
  for(const en of [false,true]){
    const h=renderToStaticMarkup(React.createElement(C.LaborPlanBox,{plan:crewPlan,prefs:P,labor:9500,median:null,en,onChange(){},lastCrew:[{id:"andriy",name:"Андрій",self:false,rate:35}]}));
    ok(h.includes(en?"Per person":"По людях")&&h.includes("$2,800")&&h.includes("$6,700")&&h.includes("$67")&&h.includes("$670"),"per-person box with pay and my earnings");
    ok(h.includes(en?"Repeat the last project":"Повторити з останнього проєкту"),"repeat last crew button");
    const no=renderToStaticMarkup(React.createElement(C.LaborPlanBox,{plan:L.makeCrewPlan([me(0,0),andriy(1,10)]),prefs:P,labor:475,median:null,en,onChange(){}}));
    ok(no.includes(en?"Business remainder":"Залишок бізнесу")&&no.includes("$125")&&no.includes("$12.50"),"without me: business remainder");
    const s=renderToStaticMarkup(React.createElement(C.LaborPrefsEditor,{prefs:P,en,onChange(){}}));
    ok(s.includes(en?"My crew for planning":"Моя бригада для планування")&&s.includes("Андрій"),"crew in settings");
  }
  const k=o=>Object.keys(o).sort();eq(k(C.LP_TEXT.uk),k(C.LP_TEXT.en),"texts uk/en parity");
}
// Codex round 1
{
  const plan=L.makeCrewPlan([me(5,10),andriy(5,8),{id:"p2",name:"B",self:false,rate:25,days:5,hoursPerDay:8}],"2026-12-01T00:00:00Z");
  const st={id:"s",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:5000}],receipts:[],payments:[],
    crew:[{id:"pm",name:"Я",rate:0,self:true},{id:"andriy",name:"Андрій",rate:35},{id:"p2",name:"B",rate:25}],
    workLog:[{id:"1",date:"12/02/2026",workerId:"andriy",hours:20},{id:"2",date:"12/02/2026",workerId:"p2",hours:10}]};
  eq(L.planVsFact(st,plan,P).people.map(p=>p.used),[0,20,10],"crew repeated from a project: matched by that project's member ids");
  const c=E.laborPlanChecks({client:"",project:"",items:[{id:"l",taskId:"",name:"W",category:"x",unit:"each",quantity:1,difficulty:"standard",laborRate:6000,materialRate:0,suppliesPct:0,suppliesFixed:0,minPrice:0,difficultyMultipliers:{basic:1,standard:1,difficult:1},lowMult:1,highMult:1,notes:""}],
    locationMultiplier:1,hoursPlan:L.makeCrewPlan([me(10,10),andriy(10,8)])},{prefs:P,finished:{median:null,n:0,from:"",to:""}}).find(x=>x.code==="owner-below-target");
  eq([c.v.perHour,c.v.perDay,c.v.targetDay],[32,320,600],"day target uses my 10 h (not the 9 h crew average)");
}
// Codex round 2: linking project crew to the planning crew
{
  const A={id:"andriy",name:"Андрій",self:false,rate:35},Z={id:"z",name:"Zero",self:false,rate:0};
  eq(L.teamLink([{id:"1",name:"Андрій"},{id:"2",name:"Андрій"}],A),{kind:"ambiguous"},"two unlinked «Андрій» → owner chooses");
  eq(L.teamLink([{id:"1",name:"Андрій"}],A),{kind:"link",id:"1"},"one match → link it");
  eq(L.teamLink([{id:"1",name:"Андрій",teamId:"andriy"}],A),{kind:"exists"},"already linked");
  eq(L.teamLink([],Z),{kind:"add",rate:0},"a zero planning rate stays 0");
  eq(L.teamLink([{id:"m",name:"Vasyl",self:true}],{id:"me",name:"Я",self:true,rate:0}),{kind:"link",id:"m"},"the owner by the self flag, whatever the name");
}
// Codex round 4: a helper linked to someone else is not taken by the fallback
{
  const plan=L.makeCrewPlan([{id:"alice",name:"Alice",self:false,rate:30,days:5,hoursPerDay:8}],"2026-12-01T00:00:00Z");
  const st={id:"s",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:2000}],receipts:[],payments:[],
    crew:[{id:"pb",name:"Bob",rate:30,teamId:"bob"}],workLog:[{id:"1",date:"12/02/2026",workerId:"pb",hours:8}]};
  eq(L.planVsFact(st,plan,P).people[0].used,null,"Bob (linked to bob) is not counted as Alice");
  eq(L.planVsFact({...st,crew:[{id:"pb",name:"Bob",rate:30}]},plan,P).people[0].used,8,"an unlinked only helper still matches");
  eq(L.planVsFact({...st,crew:[{id:"pb",name:"Bob",rate:30,teamId:"bob"},{id:"px",name:"X",rate:30}],
    workLog:[{id:"1",date:"12/02/2026",workerId:"px",hours:6}]},plan,P).people[0].used,null,"two helpers on the project (one linked) → no guessing");
}
// people added only in the estimate plan can be linked on the project
{
  const t=L.teamWithPlan(L.DEFAULT_TEAM,{crew:[me(),andriy(),{id:"p9",name:"Taras",self:false,rate:30,days:2,hoursPerDay:8}]});
  eq(t.map(x=>x.id),["me","andriy","p9"],"estimate-only helper added once, owner and Andriy not duplicated");
  eq(L.teamWithPlan(L.DEFAULT_TEAM,null).length,2,"no plan → just the team");
}
// explicit links win over project-member ids (crew repeated from a project, then corrected)
{
  const P2={...L.DEFAULT_LABOR};
  const plan2=L.makeCrewPlan([{id:"p1",name:"A",self:false,rate:30,days:1,hoursPerDay:8},{id:"p2",name:"B",self:false,rate:30,days:1,hoursPerDay:8}],"2026-12-01T00:00:00Z");
  const st2={id:"x",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:5000}],receipts:[],payments:[],
    crew:[{id:"p1",name:"A",rate:30,teamId:"p2"},{id:"p2",name:"B",rate:30,teamId:"p1"}],
    workLog:[{id:"1",date:"12/02/2026",workerId:"p1",hours:8},{id:"2",date:"12/02/2026",workerId:"p2",hours:4}]};
  const ppl=L.planVsFact(st2,plan2,P2).people;
  eq(ppl.map(p=>p.used),[4,8],"swapped links: each planned person gets only his linked worker's hours");
}
// no double count: one worker linked to a planned id that is also another member's own id (8 h, not 16 h)
{
  const plan3=L.makeCrewPlan([{id:"p2",name:"B",self:false,rate:30,days:1,hoursPerDay:8}],"2026-12-01T00:00:00Z");
  const st3={id:"w",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:5000}],receipts:[],payments:[],
    crew:[{id:"p1",name:"A",rate:30,teamId:"p2"},{id:"p2",name:"B",rate:30}],
    workLog:[{id:"1",date:"12/02/2026",workerId:"p1",hours:8},{id:"2",date:"12/02/2026",workerId:"p2",hours:8}]};
  eq(L.planVsFact(st3,plan3,L.DEFAULT_LABOR).people[0].used,8,"only the explicitly linked worker counts: 8 h, not 16 h");
  const st4={...st3,crew:[{id:"p1",name:"A",rate:30},{id:"p2",name:"B",rate:30}]};
  eq(L.planVsFact(st4,plan3,L.DEFAULT_LABOR).people[0].used,8,"nobody linked: the member with the same id counts once");
}
// GPT review: unique planned ids — repeat crew, id conflicts, swapped links, reopened old plans
{
  const D=L.DEFAULT_LABOR;const rateOf=c=>Number(c.rate)||0;
  // repeat: two members linked to the same team person + an unlinked member whose own id equals that team id
  const projCrew=[{id:"pm",name:"Я",self:true,rate:0},{id:"x1",name:"Андрій",rate:35,teamId:"andriy"},{id:"x2",name:"Андрій 2",rate:30,teamId:"andriy"},{id:"andriy",name:"Тарас",rate:25}];
  const rep=L.repeatCrew(projCrew,rateOf);
  eq(rep.length,4,"repeat: nobody lost");
  eq(new Set(rep.map(m=>m.id)).size,4,"repeat: every planned person has a unique id");
  eq(rep[1].id,"andriy","the first manual link keeps the team id");
  ok(rep[3].id!=="andriy","an unlinked member whose own id equals a link is kept apart");
  // a saved plan with duplicate ids (made before this rule) is reopened with unique ids
  const old={workers:2,days:1,hoursPerDay:8,manHours:16,at:"2026-12-01T00:00:00Z",crew:[{id:"andriy",name:"A",self:false,rate:35,days:1,hoursPerDay:8},{id:"andriy",name:"B",self:false,rate:30,days:1,hoursPerDay:8}]};
  const reopened=L.normPlan(old);
  eq(reopened.crew.map(m=>m.id),["andriy","andriy~2"],"reopened old plan: duplicate ids made unique, both people kept");
  eq(old.crew[1].id,"andriy","the stored object itself is not mutated");
  // editing one person never touches the other
  const edited=reopened.crew.map(m=>m.id==="andriy~2"?{...m,rate:40}:m);
  eq(edited.map(m=>m.rate),[35,40],"editing B leaves A unchanged");
  // makeCrewPlan never keeps duplicate ids
  eq(new Set(L.makeCrewPlan(old.crew,"2026-12-01T00:00:00Z").crew.map(m=>m.id)).size,2,"makeCrewPlan: unique ids");
  // one entry of actual hours is never counted twice, even with duplicates in an old plan
  const st={id:"u",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:5000}],receipts:[],payments:[],
    crew:[{id:"w1",name:"A",rate:35,teamId:"andriy"}],workLog:[{id:"1",date:"12/02/2026",workerId:"w1",hours:8}]};
  const pv=L.planVsFact(st,old,D).people;
  eq(pv.reduce((a,p)=>a+(p.used||0),0),8,"8 actual hours are counted once in total, not 16");
  // swapped manual links after a repeat: each planned person gets only his own worker
  const plan=L.makeCrewPlan(rep.map(m=>({...m,days:1,hoursPerDay:8})),"2026-12-01T00:00:00Z");
  const st2={...st,crew:[{id:"pm",name:"Я",self:true,rate:0},{id:"n1",name:"Тарас",rate:25,teamId:rep[1].id},{id:"n2",name:"Андрій",rate:35,teamId:rep[3].id}],
    workLog:[{id:"1",date:"12/02/2026",workerId:"n1",hours:6},{id:"2",date:"12/02/2026",workerId:"n2",hours:3}]};
  const byId=Object.fromEntries(L.planVsFact(st2,plan,D).people.map(p=>[p.id,p.used]));
  eq([byId[rep[1].id],byId[rep[3].id],byId[rep[2].id]],[6,3,null],"swapped links: 6 h and 3 h to the linked people, nothing to the unlinked one");
}
console.log(`crew plan: ${n} checks passed`);
// GPT d5d4a1a: the single-helper fallback never takes a helper who already matches another planned person
{
  const plan=L.makeCrewPlan([{id:"alice",name:"Alice",self:false,rate:30,days:1,hoursPerDay:8},{id:"bob",name:"Bob",self:false,rate:30,days:0,hoursPerDay:0}],"2026-12-01T00:00:00Z");
  const st={id:"ab",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:5000}],receipts:[],payments:[],
    crew:[{id:"bob",name:"Bob",rate:30}],workLog:[{id:"1",date:"12/02/2026",workerId:"bob",hours:8}]};
  const a=L.planVsFact(st,plan,L.DEFAULT_LABOR).people.find(p=>p.id==="alice");
  eq([a.used,a.pct],[null,null],"Alice planned 8 h, Bob (own id) worked 8 h → Alice gets nothing, not 8 h / 100%");
  const plan1=L.makeCrewPlan([{id:"alice",name:"Alice",self:false,rate:30,days:1,hoursPerDay:8}],"2026-12-01T00:00:00Z");
  const st1={...st,crew:[{id:"x9",name:"Bob",rate:30}],workLog:[{id:"1",date:"12/02/2026",workerId:"x9",hours:8}]};
  eq(L.planVsFact(st1,plan1,L.DEFAULT_LABOR).people[0].used,8,"one unlinked helper with no planned person of his own still falls back to the only planned helper");
}
console.log(`crew plan (GPT d5d4a1a): ${n} checks passed`);
