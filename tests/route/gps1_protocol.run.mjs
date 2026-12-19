// GPS-1: the phone delivery protocol (mobile/geoProtocol.ts) driving the REAL app/api/worker-geo/route.ts (in-memory DB doubles).
// Run through tests/unit/gps1_protocol.test.mjs (module doubles come from tests/route/tsconfig.json).
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");
const W=await import("./mocks/workerView.ts");
const PU=await import("./mocks/push.ts");
const R=await import("../../app/api/worker-geo/route.ts");
const G=await import("../../mobile/geoProtocol.ts");
const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const TOKEN="22222222-2222-4222-8222-222222222222",OWNER="owner-uid",DEV="device-bbbbbbbbbbbbbbbb",SID="sid-a";
const SITE={lat:41.8,lng:-87.9};
const at=m=>({latitude:SITE.lat+m/111195,longitude:SITE.lng});   // a raw position m metres from the site (stays in the "phone")
function world({settings=[],env}={}){
  M.reset(true);PU.pushes.length=0;if(env)process.env.GEO_V2_MODE=env;else delete process.env.GEO_V2_MODE;
  W.world.link={token:TOKEN,user_id:OWNER,worker:"Helper",rate:30,projects:[SID],revoked:false,expo_token:"x"};
  W.world.projects=[{sid:SID,client:"Client",project:"Bath",address:"1 Test Street, Westmont",days:[]}];W.world.today=[];
  M.db.t.geo_cache.push({address:"1 test street, westmont",lat:SITE.lat,lng:SITE.lng});
  M.db.t.worker_links.push({token:TOKEN,user_id:OWNER,worker:"Helper",geo_device:null,last_orphan_at:null});
  for(const s of settings)M.db.t.geo_settings.push({user_id:OWNER,person:null,shadow_outer:false,...s});
}
const shifts=()=>M.db.t.worker_shifts;
const iso=t=>new Date(t).toISOString();

// ---- a minimal phone: SQLite outbox replaced by an array, same protocol functions as the app ----
function phone(){
  const q=[];let rowid=0;let online=true;let cfg=G.parseConfig(null),regions=[];
  const http=async(body)=>{if(!online)return {status:null,body:null};
    const r=await R.POST(new NextRequest("http://x/api/worker-geo",{method:"POST",body:JSON.stringify({token:TOKEN,device:DEV,...body})}));
    return {status:r.status,body:await r.json()}};
  return {
    q,set online(v){online=v},get cfg(){return cfg},
    async sync(){const r=await R.GET(new NextRequest(`http://x/api/worker-geo?token=${TOKEN}&appVersion=1.0.0-gps1`));const j=await r.json();cfg=G.parseConfig(j);regions=G.parseRegions(j);return j},
    enqueue(eid,kind,body,now){G.assertNoCoords(body);q.push({rowid:++rowid,eid,kind,body,attempts:0,nextAt:0,state:"pending",createdAt:now})},
    sample(raw,acc,t){return G.toSample({...raw,accuracy:acc,timestamp:t},G.siteOf(regions,SID))},
    // same passes as mobile/geo.ts doFlush
    async flush(now){let off=false;for(let pass=0;pass<3&&!off;pass++){const list=G.sendable(q,now);if(!list.length)break;let acked=false;
      for(const row of list){const {status,body}=await http({...row.body,attempts:row.attempts});const v=G.classify(status,body);
      if(v==="ack"){acked=true;q.splice(q.indexOf(row),1)}else if(v==="quarantine"){row.state="quarantine";row.note=body?.code||body?.error}
      else{row.attempts++;row.nextAt=now+G.backoffMs(row.attempts-1);row.note=body?.code||"net";if(status==null){off=true;break}}}
      if(!acked)break}},
    // a geofence wake exactly as mobile/geo.ts does it
    async wake(event,firedAt,fix,eid){ // fix: {m,acc,dt} or null
      const s=fix?this.sample(at(fix.m),fix.acc,firedAt+fix.dt):null;
      if(cfg.delivery==="two_step"){
        this.enqueue(eid,"event",G.eventBody({id:SID,event,eid,firedAt,live:true,appVersion:"1.0.0-gps1"}),firedAt);
        await this.flush(firedAt);
        if(s)this.enqueue(eid,"fix",G.fixBody({id:SID,event,eid,appVersion:"1.0.0-gps1",sample:s}),firedAt+1);
      }else this.enqueue(eid,"event",G.eventBody({id:SID,event,eid,firedAt,live:true,appVersion:"1.0.0-gps1",sample:s}),firedAt);
      await this.flush(firedAt+1);
    },
  };
}
const T0=Date.now()-8*3600e3;

// 1) shadow (default): GET → two-step; arrival: bare event + its position 8 s later → shift from the first reliable position
{
  world();const p=phone();const j=await p.sync();
  eq([p.cfg.mode,p.cfg.delivery,j.regions[0].radius],["shadow","two_step",120],"shadow → two-step, iOS zone still 120 m");
  await p.wake("enter",T0,{m:30,acc:5,dt:8000},"evt-arr-0001");
  eq([shifts().length,shifts()[0]?.start_at,p.q.length],[1,iso(T0+8000),0],"bare event + position → shift from the first reliable position; queue empty");
  ok(!("start_lat" in shifts()[0])||shifts()[0].start_lat==null,"no phone coordinates on the shift");
  // departure: bare exit + position 600 m away → closed at the exit time
  await p.wake("exit",T0+3*3600e3,{m:600,acc:10,dt:4000},"evt-dep-0001");
  eq([shifts()[0].end_at,shifts()[0].hours],[iso(T0+3*3600e3),3],"bare exit + outside position → closed at the exit time (3 h)");
}
// 2) exit drift: bare exit, position 20 m from the house → shift stays open
{
  world();const p=phone();await p.sync();
  await p.wake("enter",T0,{m:30,acc:5,dt:5000},"evt-arr-0002");
  await p.wake("exit",T0+3600e3,{m:20,acc:5,dt:3000},"evt-dep-0002");
  eq([shifts()[0].end_at??null,M.db.t.worker_inbox.length],[null,0],"exit + position 20 m → no close, no hours");
}
// 3) no network at the site (basement): events wait in the queue, keep their own times, go out later in order
{
  world();const p=phone();await p.sync();p.online=false;
  await p.wake("enter",T0,{m:40,acc:8,dt:6000},"evt-arr-0003");
  eq([shifts().length,p.q.map(r=>r.kind+":"+r.attempts)],[0,["event:1","fix:0"]],"offline: event tried once, its position waits behind it");
  p.online=true;await p.flush(T0+3600e3);
  eq([shifts().length,shifts()[0].start_at,p.q.length],[1,iso(T0+6000),0],"back online → delivered in order, original times kept");
}
// 4) the position reaches the server before its event (another device path / reorder): 409 primary_missing → waits, then resolves
{
  world();const p=phone();await p.sync();
  const s=p.sample(at(30),5,T0+5000);
  p.enqueue("evt-arr-0004","fix",G.fixBody({id:SID,event:"enter",eid:"evt-arr-0004",appVersion:"1.0.0-gps1",sample:s}),T0);  // only the fix is queued
  await p.flush(T0+1);
  eq([p.q[0].note,p.q[0].state,shifts().length],["primary_missing","pending",0],"fix first → 409 primary_missing → kept for retry");
  p.enqueue("evt-arr-0004","event",G.eventBody({id:SID,event:"enter",eid:"evt-arr-0004",firedAt:T0,live:true,appVersion:"1.0.0-gps1"}),T0-1);
  await p.flush(T0+3600e3);
  eq([shifts().length,p.q.length],[1,0],"event delivered, then its fix → resolved");
}
// 5) lost reply: the same event is delivered twice → duplicate, acknowledged, one shift
{
  world();const p=phone();await p.sync();
  await p.wake("enter",T0,{m:30,acc:5,dt:5000},"evt-arr-0005");
  p.enqueue("evt-arr-0005","event",G.eventBody({id:SID,event:"enter",eid:"evt-arr-0005",firedAt:T0,live:true,appVersion:"1.0.0-gps1"}),T0+10);
  await p.flush(T0+20);
  eq([shifts().length,p.q.length],[1,0],"re-delivery after a lost reply → duplicate acknowledged, still one shift");
}
// 6) identity mismatch (phone bug: other project on the same eid) → quarantined, not retried forever
{
  world();const p=phone();await p.sync();
  await p.wake("enter",T0,null,"evt-arr-0006");
  p.enqueue("evt-arr-0006","fix",{...G.fixBody({id:SID,event:"enter",eid:"evt-arr-0006",appVersion:"1.0.0-gps1",sample:p.sample(at(30),5,T0+5000)}),event:"exit"},T0+1);
  await p.flush(T0+2);
  eq([p.q.find(r=>r.kind==="fix")?.state,p.q.find(r=>r.kind==="fix")?.note,shifts().length],["quarantine","identity_mismatch",0],"identity mismatch → quarantine");
}
// 7) kill switch: server off → phone switches to one complete request; old acceptance limits apply
{
  world({env:"off"});const p=phone();const j=await p.sync();
  eq([p.cfg.mode,p.cfg.delivery,p.cfg.freshSec,p.cfg.maxAccM,j.regions[0].radius],["off","with_fix",300,200,120],"off → with_fix, 5 min / 200 m, 120 m zone");
  await p.wake("enter",T0,{m:40,acc:80,dt:4000},"evt-arr-0007");
  eq([shifts().length,shifts()[0]?.start_at],[1,iso(T0)],"complete request ± 80 m → opened by the old rules at the event time");
  await p.wake("exit",T0+2*3600e3,null,"evt-dep-0007");
  eq([shifts()[0].end_at??null,M.db.t.worker_geo_events.find(e=>e.eid==="evt-dep-0007")?.decision],[null,"exit_needs_review"],"off + no position → owner review, shift not closed blindly");
}
// 8) no position at all after an arrival in shadow → held, evening/morning review picks it up (no silent shift)
{
  world();const p=phone();await p.sync();
  await p.wake("enter",T0,null,"evt-arr-0008");
  eq([shifts().length,M.db.t.worker_geo_events.find(e=>e.eid==="evt-arr-0008")?.decision,p.q.length],[0,"enter_awaiting_fix",0],"no fix → held on the server, phone queue empty");
}
// 9) nothing the phone sent contains coordinates
{
  const keys=new Set();for(const rows of Object.values(M.db.t))for(const r of rows)Object.keys(r).forEach(k=>keys.add(k));
  ok(![...keys].some(k=>/^(start_)?(lat|lng)$/.test(k)&&M.db.t.worker_shifts.some(s=>s[k]!=null)),"no phone coordinates stored");
}
delete process.env.GEO_V2_MODE;
console.log(`GPS-1 phone ↔ server: ${n} checks passed (two-step arrival/departure, drift, offline queue, fix before event, lost reply, identity mismatch, kill switch, missing fix)`);
