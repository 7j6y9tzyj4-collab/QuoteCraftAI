// GPS-7a: the owner's self link on the REAL routes (worker-geo, owner-geo/link, owner-geo/visits, cron/shifts, review) against
// in-memory doubles. Run through tests/unit/gps7a_route.test.mjs (TSX_TSCONFIG_PATH=tests/route/tsconfig.json).
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");
const W=await import("./mocks/workerView.ts");
const P=await import("./mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");
const LINK=await import("../../app/api/owner-geo/link/route.ts");
const VIS=await import("../../app/api/owner-geo/visits/route.ts");
const CRON=await import("../../app/api/cron/shifts/route.ts");
const GR=await import("../../lib/geoReview.ts");
const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const OWNER="owner-uid",OTHER="other-uid",SELF="5e1f5e1f-0000-4000-8000-00000000000a",HELPER="11111111-1111-4111-8111-111111111111";
const SITE={lat:41.8,lng:-87.9};
let eidN=0;const eid=()=>`own-${String(++eidN).padStart(8,"0")}`;
const iso=t=>new Date(t).toISOString();
const NOW=Date.now();const T0=NOW-6*3600e3;const H=3600e3,MIN=60e3;

const coordLeaks=[];
function scanCoords(){for(const [t,rows] of Object.entries(M.db.t))if(t!=="geo_cache")for(const r of rows)for(const [k,v] of Object.entries(r))
  if(/(^|_)(lat|lng|latitude|longitude)$/.test(k)&&!/^site_/.test(k)&&v!=null)coordLeaks.push(`${t}.${k}`)}
/** a world with the owner's self link (or a helper link) and two owner sites A, B */
function world({link="self",migrated=true,gps7a=migrated,settings=[]}={}){
  scanCoords();M.reset(migrated,gps7a);W.world.ownerFail=false;M.faults.select=null;P.pushes.length=0;P.pushCtl.result=1;P.pushCtl.fail=false;delete process.env.GEO_V2_MODE;
  const sites=[["sid-A","Client A","101 Alpha Street, Westmont"],["sid-B","Client B","202 Beta Street, Westmont"]];
  W.world.ownerProjects=sites.map(([sid,client,address])=>({sid,client,project:"",address,days:[]}));W.world.ownerToday=[{sid:"sid-A"}];
  W.world.projects=sites.map(([sid,client,address])=>({sid,client,project:"Bath",address,days:[]}));W.world.today=[];
  sites.forEach(([,, a],i)=>M.db.t.geo_cache.push({address:a.toLowerCase(),lat:SITE.lat+i*0.01,lng:SITE.lng}));
  if(link==="self"){
    W.world.link={token:SELF,user_id:OWNER,worker:"Я",rate:0,projects:[],revoked:false,expo_token:null,self:true,gps_domain:"renovation"};
    M.db.t.worker_links.push({token:SELF,user_id:OWNER,worker:"Я",self:true,gps_domain:"renovation",geo_device:null,revoked:false});
  }else{
    W.world.link={token:HELPER,user_id:OWNER,worker:"Andriy",rate:30,projects:["sid-A","sid-B"],revoked:false,expo_token:"expo-1"};
    M.db.t.worker_links.push({token:HELPER,user_id:OWNER,worker:"Andriy",geo_device:null,revoked:false});
  }
  if(migrated)for(const s of settings)M.db.t.geo_settings.push({user_id:OWNER,person:null,shadow_outer:false,...s});
}
const DEV="device-ownerphone-0001";
const post=async(body,token=SELF)=>{const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token,device:DEV,id:"sid-A",appVersion:"1.0.0-gps1",...body})}));return {status:r.status,j:await r.json()}};
const get=async(q,token=SELF)=>{const r=await R.GET(new NextRequest(`http://x/api/worker-geo?token=${token}${q||""}`));return {status:r.status,j:await r.json()}};
/** a two-step event: bare event, then its first position (supplement) */
async function two(event,at,dist,{id="sid-A",acc=8,token=SELF,fixDt=5000,dwell=null}={}){
  const e=eid();
  const a=await post({event,eid:e,at:iso(at),firedAt:at,id},token);
  const b=fixDt==null?null:await post({event,eid:e,id,supplement:true,dist,acc,fixAt:at+fixDt},token);
  // the phone's second, independent measurement after the dwell time (confirms an arrival)
  if(dwell!=null)await post({event,eid:e,id,supplement:true,dist:dwell,acc:8,fixAt:at+4*MIN},token);
  return {e,a,b};
}
const none=()=>({shifts:M.db.t.worker_shifts.length,inbox:M.db.t.worker_inbox.length,gaps:M.db.t.worker_gaps.length});
const ownerPushes=()=>P.pushes.filter(p=>!/GPS-облік власника/.test(p.title));

// ================= 1. zones for the owner (new app only) =================
{
  world();
  let g=await get("");
  eq(g.status,426,"self link, old app format → 426 (self exists only for the new protocol)");
  g=await get("&appVersion=1.0.0-gps1");
  eq([g.status,g.j.mode,g.j.regions.map(r=>r.id)],[200,"shadow",["sid-A","sid-B"]],"self link: zones = the owner's own sites, test mode");
  ok(g.j.regions.every(r=>r.lat!=null&&r.radius>0),"zones carry the site positions (phone needs them), nothing about the owner");
}

// ================= 2. shadow: test data only =================
{
  world();
  const r1=await two("enter",T0,20);
  eq([r1.a.status,r1.a.j,r1.b.status],[200,{ok:true,shadow:true},200],"arrival: acknowledged as test data");
  await two("exit",T0+4*H,600);
  await two("enter",T0+4.5*H,15);
  await two("exit",T0+5*H,600);
  eq(none(),{shifts:0,inbox:0,gaps:0},"shadow: NO shift, NO inbox entry, NO break for the owner");
  eq(ownerPushes(),[],"shadow: no push about hours");
  const ev=M.db.t.worker_geo_events;
  ok(ev.length===4&&ev.every(e=>e.decision==="self_shadow"&&e.status==="processed"),"every owner event recorded as self_shadow");
  ok(ev.filter(e=>e.event==="enter").every(e=>e.decision_v2==="arrival_candidate"&&e.assignment_ref==="sid-A"),"test diagnostics: new rules' verdict + project");
  ok(ev.every(e=>e.dist_m==null||typeof e.dist_m==="number"),"distance only");
}
for(const [name,setup] of [["helpers' domain switched to live",{settings:[{domain:"renovation",gps_mode:"live"}]}],["owner's own row live",{settings:[{domain:"renovation",person:SELF,gps_mode:"live"}]}],["env GEO_V2_MODE=live",{env:"live"}]]){
  world(setup);if(setup.env)process.env.GEO_V2_MODE=setup.env;
  await two("enter",T0,20);await two("exit",T0+3*H,600);
  eq(none(),{shifts:0,inbox:0,gaps:0},`${name}: still no shift / inbox / break for the owner (owner live does not exist in GPS-7a)`);
  ok(M.db.t.worker_geo_events.every(e=>e.decision==="self_shadow"),`${name}: still test data`);
}
{
  world();process.env.GEO_V2_MODE="off";   // kill switch
  await two("enter",T0,20);
  const e=M.db.t.worker_geo_events[0];
  eq([e.decision,e.decision_v2??null,none().shifts],["self_off",null,0],"kill switch: receipt only, no diagnostics, nothing else");
  delete process.env.GEO_V2_MODE;
}
{
  // an owner event that somehow carries a held decision is never resolved into a shift by a later position
  world();
  M.db.t.worker_geo_events.push({token:SELF,eid:"own-held-000777",event:"enter",at:iso(T0),decision:"enter_awaiting_fix",status:"processed",assignment_ref:"sid-A",domain:"renovation",fix_at:null});
  const r=await post({event:"enter",eid:"own-held-000777",id:"sid-A",supplement:true,dist:10,acc:5,fixAt:T0+5000});
  eq([r.status,none()],[200,{shifts:0,inbox:0,gaps:0}],"held-looking owner event + position → still no shift");
}

// ================= 3. redelivery and the shadow → live switch =================
{
  world();
  const a=await two("enter",T0,20);const x=await two("exit",T0+3*H,600);
  // the same events again (phone retry), then after the settings say "live", then old events that were still queued
  const again=await post({event:"enter",eid:a.e,at:iso(T0),firedAt:T0});
  eq(again.j.ignored,"duplicate event","same eid again → duplicate, nothing new");
  M.db.t.geo_settings.push({user_id:OWNER,person:null,domain:"renovation",gps_mode:"live",shadow_outer:false});
  await post({event:"exit",eid:x.e,at:iso(T0+3*H),firedAt:T0+3*H});
  await two("enter",T0+3.2*H,20);await two("exit",T0+5*H,600);          // late-delivered old events
  eq(none(),{shifts:0,inbox:0,gaps:0},"after the switch: replayed / late old events create nothing");
  eq(M.db.t.worker_geo_events.length,4,"one row per eid");
}
{
  // crons: an (impossible) open owner shift is never closed or credited, owner events are never reviewed as hours
  world();process.env.CRON_SECRET="cron-secret-0123456789";
  M.db.t.worker_shifts.push({id:"own-shift",token:SELF,user_id:OWNER,sid:"sid-A",worker:"Я",start_at:iso(NOW-20*H),end_at:null});
  const r=await CRON.GET(new NextRequest("http://x/api/cron/shifts",{headers:{authorization:"Bearer cron-secret-0123456789"}}));
  eq([r.status,M.db.t.worker_shifts[0].end_at,M.db.t.worker_shifts[0].hours??null,P.pushes.length],[200,null,null,0],"shifts cron: owner link skipped (no close, no hours, no push)");
  M.db.t.worker_geo_events.push({token:SELF,eid:"own-held-000001",event:"exit",decision:"exit_awaiting_fix",status:"processed",reason:null,at:iso(NOW-H),created_at:iso(NOW-H)});
  eq(await GR.remindUnresolved(),0,"review cron: owner events never reviewed as hours");
  eq(P.pushes.length,0,"review cron: no push");
}

// ================= 4. the self link is a GPS token only (server-side) =================
{
  world();
  eq(await W.loadLink(SELF),null,"helper purpose (portal, hours, receipts, photos, push) → self link refused");
  ok(await W.loadLink(SELF,"gps"),"GPS purpose → self link accepted");
  W.world.link.revoked=true;
  eq([await W.loadLink(SELF),await W.loadLink(SELF,"gps")],[null,null],"revoked self link refused everywhere");
  world({link:"helper"});
  ok(await W.loadLink(HELPER)&&await W.loadLink(HELPER,"gps"),"helper link: both purposes, as before");
  // a client-sent "self" flag is ignored: the helper stays a helper
  const r=await two("enter",T0,20,{token:HELPER});
  await post({event:"enter",eid:eid(),at:iso(T0),firedAt:T0,self:true},HELPER);
  ok(M.db.t.worker_geo_events.every(e=>e.decision!=="self_shadow"&&e.decision!=="self_off"),"body.self=true from a helper → still a helper event");
  ok(r.a.status===200,"helper processed normally");
}
{
  // owner and helper at the same site, same time: the helper keeps the old accounting, the owner none
  world({link:"helper"});
  M.db.t.worker_links.push({token:SELF,user_id:OWNER,worker:"Я",self:true,geo_device:null,revoked:false});
  const helperLink=W.world.link;
  const legacyEnter=at=>({event:"enter",eid:eid(),at:iso(at),lat:SITE.lat+20/111195,lng:SITE.lng,acc:8,fixAt:at,id:"sid-A"});
  const h1=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token:HELPER,device:"device-helper-000001",...legacyEnter(T0)})}));
  W.world.link={token:SELF,user_id:OWNER,worker:"Я",rate:0,projects:[],revoked:false,self:true};
  await two("enter",T0+60e3,20);
  W.world.link=helperLink;
  eq([h1.status,M.db.t.worker_shifts.length,M.db.t.worker_shifts[0]?.token],[200,1,HELPER],"same site: one shift — the helper's");
}

// ================= 5. /api/owner-geo/link =================
const linkReq=jwt=>LINK.POST(new NextRequest("http://x/api/owner-geo/link",{method:"POST",headers:jwt?{authorization:"Bearer "+jwt}:{}}));
{
  world({link:"helper"});
  eq((await linkReq(null)).status,401,"no sign-in → 401");
  eq((await linkReq("garbage")).status,401,"bad sign-in → 401");
  const a=await (await linkReq("jwt:"+OWNER)).json(),b=await (await linkReq("jwt:"+OWNER)).json(),c=await (await linkReq("jwt:"+OTHER)).json();
  ok(/^[0-9a-f-]{36}$/.test(a.token)&&a.token===b.token,"owner gets one service GPS token (idempotent)");
  ok(c.token&&c.token!==a.token,"another account gets its own, never the owner's");
  const row=M.db.t.worker_links.find(l=>l.token===a.token);
  eq([row.self,row.user_id,row.projects],[true,OWNER,[]],"the server marks it self; no helper projects");
  world({migrated:true,gps7a:true});M.db.migrated=false;
  eq((await linkReq("jwt:"+OWNER)).status,404,"database without the GPS-7a migration → not available (no error)");
}

// ================= 6. /api/owner-geo/visits (test intervals, read only) =================
const visits=async(jwt,day)=>{const r=await VIS.GET(new NextRequest(`http://x/api/owner-geo/visits?day=${day}`,{headers:jwt?{authorization:"Bearer "+jwt}:{}}));return {status:r.status,j:await r.json()}};
const dayStart=()=>Date.parse(new Date(NOW-30*H).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"})+"T13:50:00Z");   // 7:50 Chicago (winter)
const dayOf=t=>new Date(t).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
{
  world();
  // one day: a confirmed visit with a short break, then a confirmed visit at B
  const D=dayStart();
  await two("enter",D,20,{dwell:15});
  await two("exit",D+250*MIN,600);                    // 12:00
  await two("enter",D+265*MIN,15,{dwell:15});         // 12:15 — back within 20 min → same visit
  await two("exit",D+490*MIN,600);                    // 16:00
  await two("enter",D+601*MIN,30,{id:"sid-B",dwell:20});   // 17:51 at B
  await two("exit",D+625*MIN,600,{id:"sid-B"});       // 18:15
  ok(M.db.t.worker_geo_events.filter(e=>e.event==="enter").every(e=>e.confirm_v2==="arrival_confirmed"),"the dwell measurement confirms each arrival on the real route");
  const before=JSON.stringify(M.db.t);
  const v=await visits("jwt:"+OWNER,dayOf(D));
  eq([v.status,v.j.test,v.j.visits.length],[200,true,2],"two visits that day");
  eq(v.j.visits.map(x=>[x.ref,x.status,x.presenceMin,x.breakMin,x.credited,!!x.rejoined]),[["sid-A","confirmed",475,15,8.25,true],["sid-B","confirmed",24,0,0.5,false]],"visit 1 = 7:50–16:00 (presence 7 h 55 min + 15 min short break, credited 8.25), visit 2 = 17:51–18:15");
  eq([v.j.confirmed.presenceMin,v.j.confirmed.breakMin,v.j.confirmed.credited,v.j.review.visits],[499,15,8.75,0],"presence, short breaks and credited shown separately; time between visits not counted");
  eq(JSON.stringify(M.db.t),before,"read only: nothing written");
  eq(none(),{shifts:0,inbox:0,gaps:0},"still nothing in shifts / inbox / breaks");
  eq((await visits(null,dayOf(D))).status,401,"no sign-in → 401");
  eq((await visits("jwt:"+OTHER,dayOf(D))).j.visits,[],"another account sees nothing of the owner's");
  eq((await visits("jwt:"+OWNER,"19-12-2026")).status,400,"bad day → 400");
}
{
  // GPT 1: arrival at 118 m (possible), second position 600 m (not confirmed), exit at 600 m → review only
  world();const D=dayStart();
  await two("enter",D,118,{dwell:600});
  await two("exit",D+120*MIN,600);
  const e=M.db.t.worker_geo_events.find(x=>x.event==="enter");
  eq([e.decision_v2,e.confirm_v2],["possible_arrival","not_confirmed"],"GPT 1 reproduced on the real route");
  const v=(await visits("jwt:"+OWNER,dayOf(D))).j;
  eq(v.visits.map(x=>[x.status,x.presenceMin,x.credited,x.possibleCredited]),[["review",120,0,2]],"GPT 1: possible 2 h for review, credited 0");
  eq([v.confirmed.credited,v.review.possibleCredited],[0,2],"GPT 1: confirmed 0 · on review 2");
}
{
  // GPT 2: confirmed arrival at 20 m, exit without any position → review only
  world();const D=dayStart();
  await two("enter",D,20,{dwell:15});
  await two("exit",D+120*MIN,null,{fixDt:null});
  const x=M.db.t.worker_geo_events.find(r=>r.event==="exit");
  eq(x.decision_v2,"exit_unverified","GPT 2 reproduced on the real route");
  const v=(await visits("jwt:"+OWNER,dayOf(D))).j;
  eq(v.visits.map(r=>[r.status,r.presenceMin,r.credited,r.possibleCredited,r.reasons]),[["review",120,0,2,["departure not confirmed"]]],"GPT 2: possible 2 h for review, credited 0");
}
{
  // an arrival whose dwell measurement never came → review; an exit with nothing open → unconfirmed event
  world();const D=dayStart();
  await two("exit",D-60*MIN,600);
  await two("enter",D,20);
  await two("exit",D+60*MIN,600);
  const v=(await visits("jwt:"+OWNER,dayOf(D))).j;
  eq([v.visits.map(r=>r.status),v.confirmed.credited,v.unconfirmedEvents.map(e=>e.reason)],[["review"],0,["departure with no visit open"]],"no dwell confirmation → review; stray exit listed separately");
}

{
  // GPT review of 56ab0e2 — the three scenarios on the real route: each interval keeps its own reliability
  const run=async steps=>{world();const D=dayStart();for(const [t,ev,dist,o] of steps)await two(ev,D+t*MIN,dist,o||{});return (await visits("jwt:"+OWNER,dayOf(D))).j};
  const pick=v=>v.visits.map(x=>[x.status,x.presenceMin,x.credited,x.possibleCredited,x.breakMin]);
  const s1=await run([[0,"enter",118,{dwell:600}],[120,"enter",20,{dwell:15}],[240,"exit",600]]);
  eq(pick(s1),[["review",120,0,2,0],["confirmed",120,2,0,0]],"S1: doubtful 7:50 arrival on review; the new confirmed 9:50 arrival credits 2 h, not 4");
  const s2=await run([[0,"enter",20,{dwell:15}],[120,"exit",600],[135,"enter",118,{dwell:600}],[240,"exit",600]]);
  eq(pick(s2),[["confirmed",120,2,0,0],["review",105,0,1.75,0]],"S2: a doubtful return does not extend the confirmed visit");
  const s3=await run([[0,"enter",20,{dwell:15}],[120,"exit",null,{fixDt:null}],[135,"enter",20,{dwell:15}],[240,"exit",600]]);
  eq(pick(s3),[["review",120,0,2,0],["confirmed",105,1.75,0,0]],"S3: the later confirmed exit does not erase the earlier doubtful departure");
  const all=await run([[0,"enter",20,{dwell:15}],[120,"exit",600],[135,"enter",20,{dwell:15}],[240,"exit",600]]);
  eq(pick(all),[["confirmed",225,4,0,15]],"all confirmed: the short-break rule still joins them (credited 4, break 15 min)");
}

// ================= 6b. owner sites: every project at an address; a read error is retried, never a lost event =================
{
  const OS=await import("../../lib/ownerSites.ts");
  world();
  const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
  M.db.t.user_statements=[{user_id:OWNER,statements:[
    {id:"p1",client:"Sehar",project:"Master bath",address:"1 Same Street, Westmont",status:"active",labor:[],receipts:[],payments:[]},
    {id:"p2",client:"Sehar",project:"Kitchen",address:"1 same street, westmont",status:"active",labor:[],receipts:[],payments:[]},
    {id:"p3",client:"Other",project:"Bath",address:"9 Other Street, Westmont",status:"active",labor:[],receipts:[],payments:[]}]}];
  M.db.t.user_clients=[];M.db.t.user_settings=[{user_id:OWNER,schedule:{jobs:[{sid:"p2",client:"Sehar",start:today,days:1}]}}];
  const sites=await OS.ownerSites(OWNER);
  const same=sites.find(x=>x.address.toLowerCase().startsWith("1 same"));
  eq(same?.sids,["p1","p2"],"two projects at one address (both scheduled today) → both listed for the owner's GPS (the visit then asks which one)");
  const z=OS.ownerZoneProjects(sites);
  eq(z.projects.filter(p=>p.address===same.address).map(p=>p.sid),["p1","p2"],"the owner's GPS view lists every project at the address (one zone, both ids)");
  eq(same.sid,"p1","the reminders keep their one project (old rule: the first one scheduled today) — unchanged");
  for(const t of ["user_statements","user_clients","user_settings"]){
    M.faults.select=tb=>tb===t;
    let threw=false;try{await OS.ownerSites(OWNER)}catch{threw=true}
    ok(threw,`${t} read error → throws (never "no sites")`);
  }
  M.faults.select=null;
}
{
  // on the GPS route: a temporary read error → 5xx, the event is NOT consumed; the phone's retry with the same eid is processed
  world();W.world.ownerFail=true;
  const e=eid();
  const r1=await post({event:"enter",eid:e,at:iso(T0),firedAt:T0});
  ok(r1.status>=500,`site list unreadable → ${r1.status} (retry), not 400 bad event`);
  eq(M.db.t.worker_geo_events.length,0,"nothing claimed, the eid stays free");
  W.world.ownerFail=false;
  const r2=await post({event:"enter",eid:e,at:iso(T0),firedAt:T0});
  eq([r2.status,r2.j.shadow,M.db.t.worker_geo_events.length],[200,true,1],"retry with the same eid → processed once");
  W.world.ownerFail=true;
  eq((await get("&appVersion=1.0.0-gps1").catch(()=>({status:500}))).status>=500,true,"zones: read error → 5xx, not an empty zone list");
  W.world.ownerFail=false;
}

// ================= 7. before the GPS-7a migration: helpers exactly as before =================
{
  world({link:"helper",gps7a:false});
  const legacyEnter=(at,extra={})=>({event:"enter",eid:eid(),at:iso(at),lat:SITE.lat+20/111195,lng:SITE.lng,acc:8,fixAt:at,id:"sid-A",...extra});
  const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token:HELPER,device:"device-helper-000001",...legacyEnter(T0)})}));
  eq([r.status,M.db.t.worker_shifts.length],[200,1],"no self column yet: the helper's arrival still opens his shift");
  M.db.t.worker_geo_events.push({token:HELPER,eid:"help-held-000001",event:"exit",decision:"exit_awaiting_fix",status:"processed",reason:null,assignment_ref:"sid-A",at:iso(NOW-H),created_at:iso(NOW-H)});
  eq(await GR.remindUnresolved(),1,"no self column yet: the review still reaches the helper's held event");
  eq((await visits("jwt:"+OWNER,"2026-12-18")).status,404,"no self column yet: test intervals not available (no error)");
}

scanCoords();
eq(coordLeaks,[],"no coordinates stored anywhere");
console.log(`GPS-7a routes: ${n} checks passed (owner zones, shadow only — no shift/inbox/hours/push in any mode, kill switch, replay after the live switch, crons skip the owner, self link = GPS token only, owner+helper on one site, self link endpoint, test intervals read only, no coordinates)`);
