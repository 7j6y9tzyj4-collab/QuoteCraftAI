// PR "GPS noise" (22.12.2026): extra GPS messages about another site and zone restarts — on the REAL worker-geo route and the
// REAL review cron, against in-memory doubles. Run through tests/unit/gps_noise.test.mjs.
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");
const W=await import("./mocks/workerView.ts");
const P=await import("./mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");
const GR=await import("../../lib/geoReview.ts");
const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const OWNER="owner-uid",ANDRIY="11111111-1111-4111-8111-111111111111";
const SEHAR={sid:"sid-sehar",client:"Sehar",address:"801 South Wilmette Avenue, Westmont",lat:41.80,lng:-87.90};
const UZMA={sid:"sid-uzma",client:"Uzma",address:"55 Uzma Road, Burr Ridge",lat:41.75,lng:-87.93};
const SITES=[SEHAR,UZMA];
const NOW=Date.now();const H=3600e3,MIN=60e3;
const iso=t=>new Date(t).toISOString();
let eidN=0;const eid=()=>`nz-${String(++eidN).padStart(8,"0")}`;
function world(){
  M.reset(true);P.pushes.length=0;delete process.env.GEO_V2_MODE;W.extraLinks.length=0;W.world.ownerFail=false;
  W.world.projects=SITES.map(s=>({sid:s.sid,client:s.client,project:"Bath",address:s.address,days:[]}));W.world.today=[];
  W.world.ownerProjects=W.world.projects;W.world.ownerToday=[];
  for(const s of SITES)M.db.t.geo_cache.push({address:s.address.toLowerCase(),lat:s.lat,lng:s.lng});
  W.world.link={token:ANDRIY,user_id:OWNER,worker:"Andriy",rate:35,projects:SITES.map(s=>s.sid),revoked:false,expo_token:"expo-x"};
  M.db.t.worker_links.push({token:ANDRIY,user_id:OWNER,worker:"Andriy",geo_device:null,revoked:false});
}
const post=async body=>{const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token:ANDRIY,device:"dev-11111111-0000000",...body})}));return {status:r.status,j:await r.json()}};
async function newEv(ev,site,at,dist,{fixDt=5000}={}){
  const e=eid();
  const a=await post({event:ev,eid:e,at:iso(at),firedAt:at,id:site.sid,appVersion:"1.0.0-gps1",live:true});
  if(fixDt!=null)await post({event:ev,eid:e,id:site.sid,supplement:true,dist,acc:8,fixAt:at+fixDt,appVersion:"1.0.0-gps1"});
  return {e,a};
}
const ownerPushes=()=>P.pushes.filter(p=>p.to==="owner:"+OWNER&&!p.title.startsWith("📱")).map(p=>p.title+" | "+p.body);
const shift=(site,start,end,verified=true)=>M.db.t.worker_shifts.push({id:"sh-"+(++eidN),token:ANDRIY,user_id:OWNER,sid:site.sid,worker:"Andriy",start_at:iso(start),end_at:end==null?null:iso(end),source:"geo",start_verified:verified});
const age=()=>M.db.t.worker_geo_events.forEach(e=>{e.created_at=iso(NOW-2*H)});

// ===== 1. a day-old exit from Uzma with no Uzma shift at that moment → diagnostics only, no push =====
{
  world();
  shift(SEHAR,NOW-34*H,NOW-26*H);                                       // he was at Sehar that day
  const r=await post({event:"exit",eid:eid(),at:iso(NOW-28*H),id:UZMA.sid,lat:UZMA.lat+0.01,lng:UZMA.lng,acc:8,fixAt:NOW-28*H,live:true});
  eq([r.status,r.j.ignored],[200,"older than a day, no matching shift"],"1: old Uzma exit acknowledged as diagnostics");
  eq(ownerPushes(),[],"1: no message about Uzma");
  ok(M.db.t.worker_geo_events.some(e=>e.decision==="old_exit_no_shift"),"1: recorded as old_exit_no_shift");
  const nv=await post({event:"exit",eid:eid(),at:iso(NOW-27*H),firedAt:NOW-27*H,id:UZMA.sid,appVersion:"1.0.0-gps1",live:true});
  eq([nv.status,ownerPushes()],[200,[]],"1 (new app): the same, no message");
}
{
  // a day-old exit that DOES belong to a shift of that site at that moment → the owner is still told to check (unchanged)
  world();
  shift(SEHAR,NOW-34*H,null);
  await post({event:"exit",eid:eid(),at:iso(NOW-28*H),id:SEHAR.sid,lat:SEHAR.lat+0.01,lng:SEHAR.lng,acc:8,fixAt:NOW-28*H,live:true});
  const m=ownerPushes();
  ok(m.length===1&&/Стара GPS-подія/.test(m[0])&&/Sehar/.test(m[0]),"1: own-site old exit → 'check' message about Sehar: "+m.join(" / "));
  eq(M.db.t.worker_shifts.map(s=>s.end_at),[null],"1: hours never changed by a day-old event");
}
{
  // a day-old ARRIVAL is not touched by this change (a real missed arrival must still be visible)
  world();
  await post({event:"enter",eid:eid(),at:iso(NOW-28*H),id:UZMA.sid,lat:UZMA.lat,lng:UZMA.lng,acc:8,fixAt:NOW-28*H,live:true});
  ok(ownerPushes().length===1&&/Стара GPS-подія/.test(ownerPushes()[0]),"1: old arrival still reported");
}

// ===== 2. review cron: an unconfirmed arrival at Uzma while the Sehar shift is on → diagnostics, not a reminder =====
{
  world();
  await newEv("enter",SEHAR,NOW-6*H,20);                                // confirmed Sehar shift, still open
  await newEv("enter",UZMA,NOW-5*H,null,{fixDt:null});                 // bare arrival at Uzma, no position → held
  ok(M.db.t.worker_geo_events.some(e=>e.event==="enter"&&e.assignment_ref==="sid-uzma"&&e.decision==="enter_awaiting_fix"),"2: the Uzma arrival is held");
  eq(M.db.t.worker_shifts.filter(s=>!s.end_at).map(s=>s.sid),["sid-sehar"],"2: Sehar stays open");
  P.pushes.length=0;age();
  eq(await GR.remindUnresolved(),0,"2: no morning/evening reminder about Uzma");
  eq(ownerPushes(),[],"2: no message");
  ok(/^\[review sent\] on a shift at another site/.test(M.db.t.worker_geo_events.find(e=>e.assignment_ref==="sid-uzma").reason||""),"2: marked once as diagnostics");
  eq(await GR.remindUnresolved(),0,"2: not repeated");
}
{
  // the Sehar shift had ended BEFORE the Uzma arrival → nothing explains it: a real missed arrival is still reported
  world();
  shift(SEHAR,NOW-9*H,NOW-6*H);
  await newEv("enter",UZMA,NOW-5*H,null,{fixDt:null});
  P.pushes.length=0;age();
  eq(await GR.remindUnresolved(),1,"2: missed arrival with no shift on → reminded");
  ok(/перевір години/.test(ownerPushes().join(" ")),"2: the 'check hours' reminder");
}
{
  // the other-site shift ended within minutes of the arrival (he really moved) → still reported
  world();
  shift(SEHAR,NOW-9*H,NOW-5*H+10*MIN);
  await newEv("enter",UZMA,NOW-5*H,null,{fixDt:null});
  age();
  eq(await GR.remindUnresolved(),1,"2: other-site shift ended soon after → the arrival is still reported");
}
{
  // an unconfirmed arrival at Sehar while the Sehar shift is already on → already recorded, no reminder
  world();
  shift(SEHAR,NOW-9*H,null);
  await newEv("enter",SEHAR,NOW-5*H,null,{fixDt:null});
  age();
  eq(await GR.remindUnresolved(),0,"2: arrival already recorded → no reminder");
}
{
  // the unchanged R-2 rule: a doubtful exit of his own open shift is still reminded
  world();
  await newEv("enter",SEHAR,NOW-6*H,20);
  await newEv("exit",SEHAR,NOW-4*H,null,{fixDt:null});age();
  eq(await GR.remindUnresolved(),1,"2: own-site doubtful exit → reminded (unchanged)");
}

// ===== 3. zones: stable ids and order, whatever the order of projects =====
{
  world();
  const SEHAR2={...SEHAR,sid:"sid-a-second"};
  const get=async()=>{const r=await R.GET(new NextRequest(`http://x/api/worker-geo?token=${ANDRIY}&appVersion=1.0.0-gps1`));return (await r.json()).regions.map(x=>x.id)};
  W.world.projects=[SEHAR,UZMA,SEHAR2].map(s=>({sid:s.sid,client:s.client,project:"Bath",address:s.address,days:[]}));
  const a=await get();
  W.world.projects=[...W.world.projects].reverse();
  const b=await get();
  eq(a,b,"3: the same zones in the same order when the projects come in another order");
  ok(a.includes("sid-a-second,sid-sehar"),"3: a shared address → sorted project ids in the zone id: "+a.join(" | "));
  eq([...a].sort(),a,"3: zones listed in a stable (sorted) order");
  // the old app keeps exactly its old answer
  const old=await (await R.GET(new NextRequest(`http://x/api/worker-geo?token=${ANDRIY}`))).json();
  ok(old.regions.some(x=>x.id==="sid-a-second,sid-sehar"||x.id==="sid-sehar,sid-a-second"),"3: old app still served");
  // with no schedule, hours of a shared address still go to the first project in the owner's list (unchanged by the id order)
  W.world.projects=[SEHAR,SEHAR2].map(s=>({sid:s.sid,client:s.client,project:"Bath",address:s.address,days:[]}));
  M.db.t.worker_shifts.length=0;
  await post({event:"enter",eid:eid(),at:iso(NOW-H),firedAt:NOW-H,id:"sid-a-second,sid-sehar",appVersion:"1.0.0-gps1",live:true,dist:20,acc:8,fixAt:NOW-H+2000});
  await post({event:"enter",eid:M.db.t.worker_geo_events.at(-1).eid,id:"sid-a-second,sid-sehar",supplement:true,dist:20,acc:8,fixAt:NOW-H+5000,appVersion:"1.0.0-gps1"});
  eq(M.db.t.worker_shifts.map(s=>s.sid),["sid-sehar"],"3: shared address → the same project as before (first in the list), not the alphabetically first id");
}
console.log(`gps_noise route: ${n} checks passed`);
