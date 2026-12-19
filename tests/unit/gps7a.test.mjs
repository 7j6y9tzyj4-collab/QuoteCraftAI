// GPS-7a: pure owner-visit rules, the self-link guard, and source checks that every non-GPS route refuses a self link.
import assert from "node:assert/strict";
import {readFileSync,readdirSync,statSync} from "node:fs";
import {join} from "node:path";
const G=await import("../../lib/geo-core/index.ts");
const L=await import("../../lib/linkGuard.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

// Chicago in December = UTC-6
const ct=(d,hm)=>new Date(`${d}T${hm}:00-06:00`).toISOString();
const ev=(event,at,ref="sid-A",dv)=>({event,at,assignment_ref:ref,decision_v2:dv??(event==="enter"?"arrival_candidate":"departure_candidate")});

// ---------- 6. THE main regression: 18 December ----------
{
  const r=G.selfVisits([ev("enter",ct("2026-12-18","07:50")),ev("exit",ct("2026-12-18","15:30")),ev("enter",ct("2026-12-18","17:51")),ev("exit",ct("2026-12-18","18:15"))]);
  eq(r.visits.map(v=>[v.start,v.end,v.presenceMin,v.credited]),[[ct("2026-12-18","07:50"),ct("2026-12-18","15:30"),460,7.75],[ct("2026-12-18","17:51"),ct("2026-12-18","18:15"),24,0.5]],"18.12: two separate visits, each credited by the current rounding");
  eq(r.presenceMin,484,"18.12: actual presence 484 min = 8 h 04 min");
  eq(`${Math.floor(r.presenceMin/60)} год ${String(r.presenceMin%60).padStart(2,"0")} хв`,"8 год 04 хв","shown as 8 год 04 хв");
  eq(r.credited,8.25,"18.12: credited hours shown separately (7.75 + 0.5)");
  ok(!r.visits.some(v=>v.rejoined),"15:30–17:51 is not a short break: time between visits NOT included");
}

// ---------- 2. return within 20 min — the result does not depend on when the site synced ----------
{
  const D="2026-12-21";
  const all=[ev("enter",ct(D,"07:50")),ev("exit",ct(D,"12:00")),ev("enter",ct(D,"12:15")),ev("exit",ct(D,"16:00"))];
  const at1205=G.selfVisits(all.slice(0,2)),at1630=G.selfVisits(all);
  eq([at1205.visits.length,at1205.credited],[1,4.25],"12:05 sync: the first part 7:50–12:00 = 4.25 (credited so far)");
  eq(at1630.visits.map(v=>[v.presenceMin,v.credited,v.rejoined]),[[490,8.25,true]],"16:30: one visit 7:50–16:00 = 8.25 (break under 20 min continues the visit)");
  eq(G.selfVisits(all.slice().reverse()).credited,8.25,"order of delivery does not matter");
  // a credit system that already booked the first part: only the difference is added → the same total
  const cont=G.continuationHours(Date.parse(ct(D,"16:00"))-Date.parse(ct(D,"07:50")),4.25);
  eq([cont,4.25+cont],[4,8.25],"synced before the return: 4.25 + continuation 4.0 = 8.25 — no double, same as one visit");
  eq(G.continuationHours(Date.parse(ct(D,"16:00"))-Date.parse(ct(D,"07:50")),4.25),4,"continuation uses the SERVER's credit of part 1 — an owner edit of part 1 (e.g. to 4.0) is kept, never overwritten");
  eq(G.continuationHours(30*60e3,4.25),0,"never negative");
  const late=G.selfVisits([ev("enter",ct(D,"07:50")),ev("exit",ct(D,"12:00")),ev("enter",ct(D,"12:20")),ev("exit",ct(D,"16:00"))]);
  eq(late.visits.map(v=>v.presenceMin),[250,220],"break of exactly 20 min → two visits (the current rule: rejoin only under 20 min)");
}

// ---------- credited hours = the helpers' existing rule ----------
{
  const route=ms=>{const h=ms/3600e3;return h*60<10?0:Math.min(16,Math.round(h*4)/4)};   // app/api/worker-geo finish()
  for(let m=0;m<=20*60;m+=1)if(G.creditHours(m*60e3)!==route(m*60e3)){assert.fail(`creditHours(${m} min) differs from the route rule`)}
  n++;ok(true,"creditHours equals the route's rule for every minute 0–20 h");
  eq([G.creditHours(9.9*60e3),G.creditHours(10*60e3),G.creditHours(17*3600e3)],[0,0.25,16],"<10 min → 0, 10 min → 0.25, cap 16 h");
  const src=readFileSync("app/api/worker-geo/route.ts","utf8");
  ok(/const REJOIN_MIN=20;/.test(src)&&/const MIN_VISIT_MIN=10;/.test(src)&&/const MAX_SHIFT_H=16;/.test(src)&&G.REJOIN_MIN===20&&G.MIN_VISIT_MIN===10&&G.MAX_SHIFT_H===16,"same constants as the helpers' route");
}

// ---------- visit rules ----------
{
  const D="2026-12-22";
  const r=G.selfVisits([
    ev("exit",ct(D,"06:00")),                                         // exit with nothing open
    ev("enter",ct(D,"07:00"),"sid-A","ignore_outside"),               // arrival farther than R+50 → ignored
    ev("enter",ct(D,"07:30")),ev("enter",ct(D,"07:40")),              // second arrival while there → ignored
    ev("exit",ct(D,"09:00"),"sid-A","stay_inside"),                   // drift inside the zone → ignored
    ev("enter",ct(D,"10:00"),"sid-B"),                                // moved to B without an exit → A ends 10:00
    ev("exit",ct(D,"10:05"),"sid-B","exit_unverified"),               // B: unconfirmed exit, 5 min
    ev("enter",ct(D,"13:00"),"sid-C","arrival_unverified"),           // C: arrival without a usable position, still open
  ]);
  eq(r.orphanExits,1,"exit with no open visit counted, no visit invented");
  eq(r.visits.map(v=>[v.ref,v.presenceMin,v.credited]),[["sid-A",150,2.5],["sid-B",5,0],["sid-C",0,0]],"A 7:30–10:00; B 5 min not credited; C open");
  ok(r.visits[1].short&&r.visits[1].doubtfulEnd,"short + unconfirmed exit flagged");
  ok(r.visits[2].open&&r.visits[2].unverifiedStart&&r.visits[2].end===null,"open visit: no end, no credit, flagged");
  const fx=G.selfVisits([{event:"enter",at:ct(D,"07:00"),fix_at:ct(D,"07:00").replace(":00.000Z",":40.000Z"),assignment_ref:"sid-A",decision_v2:"arrival_candidate"},ev("exit",ct(D,"08:00"))]);
  eq(fx.visits[0].start,new Date(Date.parse(ct(D,"07:00"))+40e3).toISOString(),"the first reliable signal times the arrival");
  const multi=G.selfVisits([ev("enter",ct(D,"07:00"),"sid-A,sid-X"),ev("exit",ct(D,"08:00"),"sid-X")]);
  eq(multi.visits.map(v=>[v.ref,v.presenceMin]),[["sid-A,sid-X",60]],"two projects at one address: one visit, ref kept for the owner to pick");
  eq(G.selfVisits([]),{visits:[],presenceMin:0,credited:0,orphanExits:0},"no events → nothing");
}

// ---------- 4. the link guard ----------
{
  const self={token:"t",self:true,revoked:false},helper={token:"h",revoked:false},rev={token:"r",self:true,revoked:true};
  eq([L.usableLink(self,"helper"),L.usableLink(self,"gps")],[null,self],"self: GPS only");
  eq([L.usableLink(helper,"helper"),L.usableLink(helper,"gps")],[helper,helper],"helper: both, as before");
  eq([L.usableLink(rev,"gps"),L.usableLink(null,"gps")],[null,null],"revoked / missing → null");
  eq(L.usableLink({token:"x",self:"true"},"helper")?.token,"x","only a real boolean true from the database counts as self");
}

// ---------- 4. source checks: every non-GPS route refuses a self link ----------
{
  const files=[];const walk=d=>{for(const f of readdirSync(d)){const p=join(d,f);if(statSync(p).isDirectory())walk(p);else if(/\.(ts|tsx)$/.test(f))files.push(p)}};
  walk("app");walk("lib");walk("components");
  const calls=[];
  for(const f of files){for(const line of readFileSync(f,"utf8").split("\n"))if(/\bloadLink\(/.test(line)&&!/function loadLink/.test(line))calls.push([f,line])}
  const gps=calls.filter(([,l])=>/"gps"/.test(l)).map(([f])=>f);
  ok(calls.length>=4,"loadLink calls found (GPS route ×2, helper route, portal)");
  eq([...new Set(gps)],["app/api/worker-geo/route.ts"],"only the GPS event route asks for a GPS link");
  ok(calls.filter(([f])=>f!=="app/api/worker-geo/route.ts"&&!f.startsWith("tests")).every(([,l])=>/loadLink\((String\([^)]*\)|token)\)/.test(l)),"portal, hours, receipts, photos, push: default (helper) purpose");
  const ai=readFileSync("lib/aiGuard.ts","utf8");ok(/usableLink\([^)]*"helper"\)/.test(ai),"AI on a helper's token: self link refused");
  const direct=files.filter(f=>/from\("worker_links"\)\.select\([^)]*\)\.eq\("token"/.test(readFileSync(f,"utf8")));
  eq(direct.sort(),["app/api/cron/shifts/route.ts","app/api/worker-geo/route.ts","app/api/worker/route.ts","lib/aiGuard.ts","lib/geoReview.ts","lib/workerView.ts"].sort(),"every direct token lookup is known and reviewed");
  const cron=readFileSync("app/api/cron/shifts/route.ts","utf8"),rv=readFileSync("lib/geoReview.ts","utf8");
  ok(/\.self\)continue/.test(cron)&&/\.self\)continue/.test(rv),"crons skip self links");
  ok(!/self:\s*b\??\.self|b\?\.self|body\.self/.test(readFileSync("app/api/worker-geo/route.ts","utf8")),"the GPS route never reads self from the request");
}

// ---------- migration text ----------
{
  const m=readFileSync("supabase/migrations/20261220120000_gps7a_owner_self.sql","utf8");
  ok(/revoke all on function public\.owner_self_link\(uuid, text\) from public, anon, authenticated/.test(m),"owner_self_link: server only");
  ok(/before insert or update on public\.worker_links/.test(m),"client cannot set self (trigger)");
  ok(!/update\s+(public\.)?worker_(shifts|inbox|geo_events)|delete from/i.test(m),"migration rewrites no shift / inbox / event and deletes nothing");
}
console.log(`GPS-7a core: ${n} checks passed (18.12 regression 8 h 04 min / 8.25, sync-independent return, credit = route rule, visit rules, link guard, non-GPS routes refuse self, migration scope)`);
