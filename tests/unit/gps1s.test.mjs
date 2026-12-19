// GPS-1s: the shared GPS 2.0 core (lib/geo-core) — zones, decisions, confirmations, modes, legacy guard, zone picking.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const C=await import("../../lib/geo-core/index.ts");
const G=await import("../../lib/geoCheck.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};
const t0=Date.parse("2026-12-18T23:51:00Z");
const P100=C.paramsFor("renovation"),P130=C.paramsFor("renovation",{radius:130});
const f=(dist,acc,dt=0)=>({dist,acc,fixAt:t0+dt});

// --- parameters: R and R + 50 move together ---
eq([P100.radius,P100.outer],[100,150],"default R 100, outer 150");
eq([P130.radius,P130.outer],[130,180],"R 130 → outer 180 (R + 50)");
eq(C.paramsFor("renovation",{radius:20}).radius,60,"R clamped to ≥ 60");
eq(C.paramsFor("renovation",{radius:900}).outer,350,"R clamped to ≤ 300 → outer 350");
eq(C.paramsFor("renovation",{radius:"abc"}).radius,100,"bad R → default");
eq(P100.maxZones,18,"≤ 18 zones (iOS 20 per app)");
eq(C.paramsFor("cleaning").radius,100,"cleaning has its own defaults block");

// --- the 118 m case (18 Dec evening) ---
eq(C.zoneOf(f(118,10),t0,P100),"uncertain","118 ± 10, R 100 → uncertain (manual confirmation)");
eq(C.zoneOf(f(118,10),t0,P130),"in","118 ± 10, R 130 → inside (128 ≤ 130)");
eq(C.zoneOf(f(118,30),t0,P130),"uncertain","118 ± 30, R 130 → uncertain (148 > 130, 88 ≤ 180)");
eq(C.zoneOf(f(118,70),t0,P130),"unknown","± 70 m → not a reliable signal");
eq(C.zoneOf(f(118,10,-3*60e3),t0,P130),"unknown","3-minute-old position → not reliable");
eq(C.zoneOf(f(240,30),t0,P100),"out","240 − 30 > 150 → outside");
eq(C.zoneOf(f(170,30),t0,P100),"uncertain","170 − 30 = 140 ≤ 150 → still uncertain");
eq(C.zoneOf(null,t0,P100),"unknown","no position → unknown");

// --- decisions of the new logic ---
eq(C.decideV2("enter",f(40,10),t0,P100).decision,"arrival_candidate","inside → candidate, waits for dwell");
eq(C.decideV2("enter",f(118,10),t0,P100).decision,"possible_arrival","uncertain → possible arrival");
eq(C.decideV2("enter",f(400,10),t0,P100).decision,"ignore_outside","far → ignored");
eq(C.decideV2("enter",null,t0,P100).decision,"arrival_unverified","no position → unverified, never silently started");
eq(C.decideV2("enter",f(40,10,-5000),t0,P100).firstSignalAt,t0-5000,"arrival time = first reliable signal");
eq(C.decideV2("exit",f(900,20),t0,P100).decision,"departure_candidate","reliably outside → departure candidate");
eq(C.decideV2("exit",f(900,20,7000),t0,P100).firstSignalAt,t0+7000,"departure time = first reliable signal outside");
eq(C.decideV2("exit",f(40,10),t0,P100).decision,"stay_inside","exit inside R → drift");
eq(C.decideV2("exit",f(200,60),t0,P100).decision,"uncertain_exit","one jump with poor accuracy → shift stays open");
eq(C.decideV2("exit",null,t0,P100).decision,"exit_unverified","silence / no position never confirms a departure");

// --- confirmation needs a NEW measurement, and a plausible first signal ---
const conf=(ev,first,next,firstZone)=>C.confirmV2({event:ev,first,firstZone:firstZone??C.zoneOf(first,first?.fixAt??t0,P100),next,nextAt:t0+10*60e3,prm:P100}).result;
eq(conf("enter",f(40,10),f(30,10)),"stale_second_fix","same timestamp → not a second measurement");
eq(conf("enter",f(40,10),f(30,10,-60e3)),"stale_second_fix","older timestamp → not a second measurement");
eq(conf("enter",f(40,10),f(30,10,2*60e3)),"wait_dwell","newer but sooner than 3 min → keep waiting");
eq(conf("enter",f(40,10),f(30,10,4*60e3)),"arrival_confirmed","newer, inside, after 4 min → confirmed");
eq(conf("enter",f(118,10),f(60,10,4*60e3)),"arrival_confirmed","uncertain first, inside later → confirmed");
eq(conf("enter",f(500,5),f(20,5,230e3)),"new_candidate","GPT #4: first 500 m (rejected) → a later inside position is a NEW candidate, not a confirmation");
eq(conf("enter",f(40,90),f(20,5,230e3)),"new_candidate","first unreliable → new candidate");
eq(conf("enter",f(40,10),f(130,10,4*60e3)),"not_confirmed","second position uncertain → not confirmed");
eq(conf("enter",f(40,10),null),"needs_manual","iOS gave no second position → manual confirmation");
eq(conf("enter",f(40,10),f(30,90,4*60e3)),"needs_manual","inaccurate second position → manual");
eq(conf("enter",f(40,10),f(30,10,15*60e3)),"needs_manual","second position time in the future → manual");
eq(conf("exit",f(300,10),f(800,20,60e3)),"departure_confirmed","second outside → departure confirmed");
eq(conf("exit",f(300,10),f(50,10,60e3)),"not_confirmed","came back inside → no departure (jump)");
eq(conf("exit",f(40,10),f(800,20,60e3)),"new_candidate","exit first inside (drift) → a later outside position is a new candidate");
ok(C.FINAL_CONFIRM.includes("arrival_confirmed")&&!C.FINAL_CONFIRM.includes("wait_dwell")&&!C.FINAL_CONFIRM.includes("stale_second_fix"),"interim results stay open for the next measurement");

// --- modes and the kill switch ---
eq(C.resolveMode({rows:[],domain:"renovation"}),"shadow","no settings → test mode");
eq(C.resolveMode({rows:[],domain:"renovation",fallback:"off"}),"off","settings unreadable → off");
eq(C.resolveMode({rows:[{domain:"renovation",gps_mode:"live"}],domain:"renovation",envOverride:"off"}),"off","env kill switch wins");
eq(C.resolveMode({rows:[{domain:"renovation",gps_mode:"off"}],domain:"renovation",envOverride:"live"}),"off","env can never force live");
eq(C.resolveMode({rows:[{domain:"renovation",gps_mode:"shadow"},{domain:"renovation",person:"tok",gps_mode:"off"}],domain:"renovation",person:"tok"}),"off","person row overrides domain row");
eq(C.resolveMode({rows:[{domain:"cleaning",gps_mode:"live"}],domain:"renovation"}),"shadow","another domain's row does not apply");
eq(C.resolveMode({rows:[{domain:"renovation",gps_mode:"turbo"}],domain:"renovation"}),"off","unknown value → off");

// --- iOS region radius for the new app ---
eq(C.systemRadius({mode:"shadow",params:P100,legacyRadius:120}),120,"shadow default → old 120 m (real hours cannot change)");
eq(C.systemRadius({mode:"shadow",params:P100,legacyRadius:120,shadowOuter:true}),150,"shadow + opt-in → 150");
eq(C.systemRadius({mode:"off",params:P100,legacyRadius:120,shadowOuter:true}),120,"off → 120");
eq(C.systemRadius({mode:"live",params:P130,legacyRadius:120}),180,"live → R + 50");

// --- legacy guard: a larger iOS region opens a real shift only on solid proof inside the old zone ---
const gate=(r,fx)=>C.legacyEnterGate({appRegionRadius:r,legacyRadius:120,fix:fx});
eq(gate(120,f(140,10)),"proceed","same region as old app → old behaviour exactly");
eq(gate(120,null),"proceed","same region, no position → old behaviour exactly");
eq(gate(150,f(140,10)),"defer","larger region, 140 ± 10 → held");
eq(gate(150,f(145,30)),"defer","GPT #6: 145 ± 30 (only possibly inside) → held");
eq(gate(150,f(105,10)),"proceed","105 + 10 ≤ 120 → solid proof → proceed");
eq(gate(150,f(60,70)),"defer","inaccurate position → held");
eq(gate(150,null),"defer","larger region, no position → held");
const lfc=(fx,now=t0+5*60e3,win=60*60e3)=>C.legacyFixClass({fix:fx,eventAt:t0,now,windowMs:win,legacyRadius:120});
eq(lfc(f(35,5,220e3)),"inside","35 ± 5 later → inside the old zone");
eq(lfc(f(145,30,220e3)),"unclear","145 ± 30 → unclear, not proof");
eq(lfc(f(400,20,60e3)),"outside","400 ± 20 → outside");
eq(lfc(f(35,70,60e3)),"unusable","inaccurate → unusable");
eq(lfc(f(35,5,-60e3)),"unusable","measured before the event → unusable");
eq(lfc(f(35,5,20*60e3)),"unusable","in the future vs now → unusable");
eq(lfc(f(35,5,20*60e3),t0+30*60e3,10*60e3),"too_late","after the window → too late");

// --- zones by schedule ---
{
  const now=t0;const list=[{id:"a",today:false},{id:"b",today:true,start:now+3600e3},{id:"c",today:true,start:now-3600e3,end:now+3600e3},{id:"d",today:true}];
  eq(C.pickZones(list,now,18).zones.map(z=>z.id),["c","b","d","a"],"current → later today → today → rest");
  const many=Array.from({length:25},(_,i)=>({id:"z"+i}));
  const r=C.pickZones(many,now,18);eq([r.zones.length,r.dropped],[18,7],"25 zones → 18 kept, 7 reported");
}

// --- payloads: old vs new app ---
eq(C.appInfo({}).version,null,"old app: no version");
eq(C.appInfo({appVersion:"2.0.0",firedAt:t0,supplement:true}),{version:"2.0.0",firedAt:t0,supplement:true},"new app fields");
eq(C.appInfo({appVersion:"<script>"}).version,null,"bad version string rejected");
eq(C.parseDistFix({lat:41.8,lng:-87.9,acc:10}),null,"coordinates are not a distance");
eq(C.parseDistFix({dist:"118",acc:"10",fixAt:t0}),{dist:118,acc:10,fixAt:t0},"distance parsed");
eq(C.parseDistFix({dist:-5,acc:10}),null,"negative distance rejected");
const d=C.v2Diag(C.decideV2("enter",f(40,10),t0,P100),{app:C.appInfo({appVersion:"2.0.0",firedAt:t0}),domain:"cleaning",assignment:"job-1"});
ok(!Object.keys(d).some(k=>/lat|lng/.test(k)),"diagnostics carry no coordinates");
eq([d.domain,d.assignment_ref,d.app_version],["cleaning","job-1","2.0.0"],"domain and assignment recorded");

// --- distance-based checks give the same answers as the coordinate-based ones (old app = new app) ---
{
  const site={lat:41.8,lng:-87.9};let same=0;
  for(const m of [0,30,60,99,118,121,150,180,260,400,1300,1500])for(const acc of [5,10,30,65,120,250])for(const dt of [-400e3,-60e3,0,5e3,200e3]){
    const fx={lat:site.lat+m/111195,lng:site.lng,acc,fixAt:t0+dt};const df={dist:Math.round(G.distM(fx,site)),acc,fixAt:t0+dt};
    assert.deepEqual(G.arrivalCheckDist(df,120,t0),G.arrivalCheck(fx,site,120,t0));
    assert.deepEqual(G.exitInsideDist(df,120,t0),G.exitInsideSite(fx,site,120,t0));same++;
  }
  ok(same===360,`360 position cases: distance checks = coordinate checks`);
}

// --- the core is portable (for a separate K&V Cleaning app): no imports at all ---
{
  const src=readFileSync(new URL("../../lib/geo-core/index.ts",import.meta.url),"utf8");
  ok(!/^\s*import\s/m.test(src)&&!/require\(/.test(src),"lib/geo-core has no imports");
  ok(!/supabase|statement|estimate|payroll/i.test(src.replace(/\/\/.*$/gm,"")),"no business or database code in the core");
}
// --- route source: old answer kept, coordinates not written ---
{
  const r=readFileSync(new URL("../../app/api/worker-geo/route.ts",import.meta.url),"utf8");
  ok(/start_lat:null,start_lng:null/.test(r),"shift insert writes no phone coordinates");
  ok(/if\(!app\.version\)\{[\s\S]*?radius:RADIUS[\s\S]*?return NextResponse\.json\(\{regions\}\)/.test(r),"old app GET branch unchanged (regions, RADIUS)");
  ok(/if\(eid&&!resumed\)\{/.test(r),"a supplement never registers a second event");
  ok(/\.eq\("decision",held\)/.test(r),"a held event is claimed by compare-and-set on its decision");
}

{
  const ctx={event:"enter",mode:"shadow",assigned:true,firstAt:t0,primaryFixAt:null,now:t0+3600e3,legacyRadius:120,fix:f(30,5,8*60e3)};
  eq(C.resolveHeld(ctx).at,t0+8*60e3,"bare entry is not proof of presence");
  eq(C.resolveHeld({...ctx,assigned:false}).action,"review","removed assignment");
  eq(C.resolveHeld({...ctx,mode:"off"}).action,"review","kill switch");
  eq(C.resolveHeld({...ctx,fix:f(30,5,11*60e3)}).action,"review","outside time window");
  eq(C.resolveHeld({...ctx,fix:f(30,80,60000)}).action,"wait","imprecise");
  eq(C.resolveHeld({...ctx,event:"exit"}).action,"ignore_inside","exit on site");
  eq(C.resolveHeld({...ctx,primaryFixAt:ctx.fix.fixAt}).action,"stale","duplicate fix");
}

console.log(`GPS-1s core: ${n} checks passed (R/R+50, 118 m cases, new-timestamp confirmation, silence ≠ exit, modes + kill switch, legacy guard, zones ≤ 18, old = new distance checks, portable core)`);
