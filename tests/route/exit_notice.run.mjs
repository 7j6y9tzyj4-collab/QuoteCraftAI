// A departure without a position: the owner hears about it a few minutes later, once, and the shift is never touched — on the REAL
// worker-geo route and REAL review code against in-memory doubles. Run through tests/unit/exit_notice.test.mjs.
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");
const W=await import("./mocks/workerView.ts");
const P=await import("./mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");
const GR=await import("../../lib/geoReview.ts");
const L=await import("../../lib/pushLog.ts");
const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};
const OWNER="owner-uid",T="11111111-1111-4111-8111-111111111111";
const A={sid:"sid-a",client:"Site A",address:"1 Test Avenue, Westmont",lat:41.80,lng:-87.90},B={sid:"sid-b",client:"Site B",address:"2 Test Road, Burr Ridge",lat:41.75,lng:-87.93};
const NOW=Date.now(),H=3600e3,MIN=60e3,iso=t=>new Date(t).toISOString();let k=0;const eid=()=>`xn-${String(++k).padStart(8,"0")}`;
function world(link={}){
  M.reset(true);P.pushes.length=0;P.pushCtl.result=1;P.pushCtl.fail=false;delete process.env.GEO_V2_MODE;W.extraLinks.length=0;W.world.ownerFail=false;
  W.world.projects=[A,B].map(s=>({sid:s.sid,client:s.client,project:"Bath",address:s.address,days:[]}));W.world.today=[];W.world.ownerProjects=W.world.projects;W.world.ownerToday=[];
  for(const s of [A,B])M.db.t.geo_cache.push({address:s.address.toLowerCase(),lat:s.lat,lng:s.lng});
  const l={token:T,user_id:OWNER,worker:"Helper",rate:35,projects:[A.sid,B.sid],revoked:false,expo_token:"expo-x",...link};
  W.world.link=l;M.db.t.worker_links.push({...l,geo_device:null});
}
const post=async b=>{const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token:T,device:"dev-11111111-0000000",appVersion:"1.0.0-gps1",...b})}));return {status:r.status,j:await r.json()}};
const ev=async(event,site,at)=>{const e=eid();const r=await post({event,eid:e,at:iso(at),firedAt:at,id:site.sid,live:true});eq(r.status,200);return e};
const fix=(e,event,site,at,dist)=>post({event,eid:e,id:site.sid,supplement:true,dist,acc:8,fixAt:at});
const shift=(site,start)=>M.db.t.worker_shifts.push({id:"sh-"+(++k),token:T,user_id:OWNER,sid:site.sid,worker:"Helper",start_at:iso(start),end_at:null,source:"geo",start_verified:true});
const mine=()=>P.pushes.filter(p=>p.to==="owner:"+OWNER&&!p.title.startsWith("📱"));
const reason=e=>M.db.t.worker_geo_events.find(x=>x.eid===e).reason;
const age=()=>M.db.t.worker_geo_events.forEach(e=>{e.created_at=iso(NOW-2*H)});

{ // today's case: arrived 7:03, "left" 8:23 without a position
  world();shift(A,NOW-90*MIN);const e=await ev("exit",A,NOW-4*MIN);
  eq(mine(),[],"nothing at the first second: the phone may still send its position");
  ok(await GR.noticeUnconfirmedExit(T,e));
  const m=mine();eq(m.length,1);ok(/Helper/.test(m[0].title)&&/схоже, виїхав/.test(m[0].title)&&/ще йде/.test(m[0].body)&&/gpsclose=/.test(m[0].url),"one clear message that opens the closing form");
  eq([M.db.t.worker_shifts[0].end_at,M.db.t.worker_inbox.length],[null,0],"the shift stays open, no hours are written");
  ok(reason(e).startsWith("[review sent] close proposed"));
  eq(await GR.noticeUnconfirmedExit(T,e),false,"not twice");age();eq(await GR.remindUnresolved(),0,"the evening review does not repeat it");eq(mine().length,1);
  await fix(e,"exit",A,NOW-3*MIN,900);ok(M.db.t.worker_shifts[0].end_at,"a position that comes later still closes the shift as before");
}
{ // the position came in time → the usual «left» message only
  world();shift(A,NOW-3*H);const e=await ev("exit",A,NOW-4*MIN);await fix(e,"exit",A,NOW-4*MIN+5000,900);
  const before=mine().length;eq(await GR.noticeUnconfirmedExit(T,e),false);eq(mine().length,before,"no extra message");
}
{ // came back before the notice (even without a position) → silence
  world();shift(A,NOW-3*H);const e=await ev("exit",A,NOW-4*MIN);await ev("enter",A,NOW-2*MIN);eq(await GR.noticeUnconfirmedExit(T,e),false);eq(mine(),[]);
}
{ // an arrival at ANOTHER site is not a return
  world();shift(A,NOW-3*H);const e=await ev("exit",A,NOW-4*MIN);await ev("enter",B,NOW-2*MIN);ok(await GR.noticeUnconfirmedExit(T,e));
}
{ // another site, no shift, the shift already closed → silence
  world();shift(A,NOW-3*H);eq(await GR.noticeUnconfirmedExit(T,await ev("exit",B,NOW-4*MIN)),false,"another site");
  world();eq(await GR.noticeUnconfirmedExit(T,await ev("exit",A,NOW-4*MIN)),false,"no shift");
  world();shift(A,NOW-3*H);const e=await ev("exit",A,NOW-4*MIN);M.db.t.worker_shifts[0].end_at=iso(NOW);eq(await GR.noticeUnconfirmedExit(T,e),false,"closed meanwhile");eq(mine(),[]);
}
{ // the owner's own phone and a revoked link are left out
  for(const x of [{self:true,self_live_since:iso(NOW-9*H)},{revoked:true}]){world();shift(A,NOW-3*H);const e=await ev("exit",A,NOW-4*MIN);Object.assign(M.db.t.worker_links[0],x);eq(await GR.noticeUnconfirmedExit(T,e),false)}
  eq(mine(),[]);
}
{ // not delivered → nothing is marked, the evening review sends it
  for(const how of ["zero","throw"]){world();shift(A,NOW-3*H);const e=await ev("exit",A,NOW-4*MIN);const was=reason(e);
    if(how==="zero")P.pushCtl.result=0;else P.pushCtl.fail=true;
    eq(await GR.noticeUnconfirmedExit(T,e),false);eq(reason(e),was,"the event is as it was");
    P.pushCtl.result=1;P.pushCtl.fail=false;age();eq(await GR.remindUnresolved(),1);ok(/закрити зміну\?/.test(mine().at(-1).title))}
}
{ // the quick notice and the review at the same moment → one message
  world();shift(A,NOW-3*H);const e=await ev("exit",A,NOW-4*MIN);age();await Promise.all([GR.noticeUnconfirmedExit(T,e),GR.remindUnresolved(),GR.noticeUnconfirmedExit(T,e)]);eq(mine().length,1);
}
// ===== the notification log =====
{
  M.reset(true);const db=M.supabaseAdmin,TOK="ExponentPushToken[abcdefghijklmnop]";
  await L.logPush(db,"u1","first",[L.ticketOf({status:"ok",id:"t1"}),L.ticketOf({status:"error",message:`"${TOK}" is not registered`,details:{error:"DeviceNotRegistered"}}),{kind:"web",state:"accepted"}],NOW-5*MIN);
  await L.logPush(db,"u1","second",[L.ticketOf({status:"ok",id:"t2"})],NOW-10e3);
  await L.logPush(db,"u2","someone else",[L.ticketOf({status:"ok",id:"t3"})],NOW-5*MIN);
  M.db.t.app_secrets.push({key:"vapid",value:{privateKey:"secret"}});
  M.db.t.app_secrets.forEach((r,i)=>{if(r.key!=="vapid")r.created_at=iso(NOW+i)});
  let asked=[];const f=async(_u,i)=>{asked.push(JSON.parse(i.body).ids);return {ok:true,json:async()=>({data:{t1:{status:"ok"}}})}};
  const a=await L.recentPushes(db,f,"u1",15,NOW);
  eq(a.map(r=>r.title),["second","first"],"only this user's, newest first");eq(asked,[["t1"]],"a fresh ticket is not asked about yet");
  eq(a[1].devices,[{kind:"iphone",state:"accepted"},{kind:"iphone",state:"failed",error:"DeviceNotRegistered"},{kind:"web",state:"accepted"}]);
  eq(a[0].devices,[{kind:"iphone",state:"sent"}],"ticket ids do not leave the server");ok(!JSON.stringify(a).includes("secret"));
  asked=[];await L.recentPushes(db,f,"u1",15,NOW);eq(asked,[],"a receipt is read once");
  const b=await L.recentPushes(db,async()=>({ok:true,json:async()=>({data:{t2:{status:"error",message:"x "+TOK}}})}),"u1",15,NOW+5*MIN);
  eq(b[0].devices,[{kind:"iphone",state:"failed",error:"x [token]"}],"the device key is never stored");
  await L.logPush(db,"u1","third",[L.ticketOf({status:"ok",id:"t4"})],NOW-30*H);M.db.t.app_secrets.at(-1).created_at=iso(NOW+99);
  eq((await L.recentPushes(db,async()=>{throw new Error("offline")},"u1",15,NOW))[0].devices[0].state,"sent","no connection to Expo: still open");
  eq((await L.recentPushes(db,f,"u1",15,NOW))[0].devices[0].state,"unknown","too old for a receipt: honestly unknown");
  eq([L.ticketOf(undefined).state,L.ticketOf(null,false).state],["unknown","failed"]);
  { // 14 days: hidden from the list at once, removed for everyone by the evening job; the keys table is otherwise untouched
    M.db.t.app_secrets=[{key:"vapid",value:{privateKey:"s"},created_at:iso(NOW-400*24*H)},...["u1","u2"].flatMap(u=>[15,13].map(d=>({key:`push:${u}:${d}`,value:{at:iso(NOW-d*24*H),title:u+"-"+d,devices:[]},created_at:iso(NOW-d*24*H)})))];
    eq((await L.recentPushes(db,f,"u1",15,NOW)).map(r=>r.title),["u1-13"]);
    await L.cleanPushLog(db,NOW);eq(M.db.t.app_secrets.map(r=>r.key),["vapid","push:u1:13","push:u2:13"]);
  }
  await L.logPush({from(){throw new Error("db down")}},"u1","x",[]);n++;
}
console.log(`exit_notice: ${n} checks passed`);
