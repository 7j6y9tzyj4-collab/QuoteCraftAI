// GPS-7a: pure owner-visit rules, the self-link guard, and source checks that every non-GPS route refuses a self link.
import assert from "node:assert/strict";
import {readFileSync,readdirSync,statSync} from "node:fs";
import {join} from "node:path";
const G=await import("../../lib/geo-core/index.ts");
const L=await import("../../lib/linkGuard.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

// Chicago in December = UTC-6
const ct=(d,hm)=>new Date(`${d}T${hm}:00-06:00`).toISOString();
/** defaults = a fully confirmed event (arrival confirmed by the second position after the dwell; departure outside R + 50) */
const ev=(event,at,ref="sid-A",dv,cv)=>({event,at,assignment_ref:ref,decision_v2:dv!==undefined?dv:(event==="enter"?"arrival_candidate":"departure_candidate"),
  confirm_v2:cv!==undefined?cv:(event==="enter"&&dv===undefined?"arrival_confirmed":null)});

// ---------- 6. THE main regression: 18 December ----------
{
  const r=G.selfVisits([ev("enter",ct("2026-12-18","07:50")),ev("exit",ct("2026-12-18","15:30")),ev("enter",ct("2026-12-18","17:51")),ev("exit",ct("2026-12-18","18:15"))]);
  eq(r.visits.map(v=>[v.start,v.end,v.status,v.presenceMin,v.credited]),[[ct("2026-12-18","07:50"),ct("2026-12-18","15:30"),"confirmed",460,7.75],[ct("2026-12-18","17:51"),ct("2026-12-18","18:15"),"confirmed",24,0.5]],"18.12: two separate confirmed visits, each credited by the current rounding");
  eq(r.confirmed.presenceMin,484,"18.12: actual presence 484 min = 8 h 04 min");
  eq(`${Math.floor(r.confirmed.presenceMin/60)} год ${String(r.confirmed.presenceMin%60).padStart(2,"0")} хв`,"8 год 04 хв","shown as 8 год 04 хв");
  eq(r.confirmed.credited,8.25,"18.12: credited hours shown separately (7.75 + 0.5)");
  ok(!r.visits.some(v=>v.rejoined)&&r.confirmed.breakMin===0,"15:30–17:51 is not a short break: time between visits NOT included");
  eq([r.review,r.unconfirmedEvents],[{visits:0,presenceMin:0,possibleCredited:0},[]],"nothing to review");
}

// ---------- GPT review of b164dff: doubtful arrival / departure never credit hours ----------
{
  const D="2026-12-23";
  const a=G.selfVisits([ev("enter",ct(D,"07:50"),"sid-A","possible_arrival","not_confirmed"),ev("exit",ct(D,"09:50"))]);
  eq(a.visits.map(v=>[v.status,v.presenceMin,v.credited,v.possibleCredited,v.reasons]),[["review",120,0,2,["arrival not confirmed"]]],"1) 118 m arrival, second position 600 m (not_confirmed) → review: possible 2 h, credited 0");
  eq([a.confirmed.credited,a.review.possibleCredited,a.review.presenceMin],[0,2,120],"1) confirmed 0 · possible 2 h on review");
  const b=G.selfVisits([ev("enter",ct(D,"07:50")),ev("exit",ct(D,"09:50"),"sid-A","exit_unverified")]);
  eq(b.visits.map(v=>[v.status,v.presenceMin,v.credited,v.possibleCredited,v.reasons]),[["review",120,0,2,["departure not confirmed"]]],"2) exit without a position → review: possible 2 h, credited 0");
  eq(b.confirmed,{visits:0,presenceMin:0,breakMin:0,credited:0},"2) nothing confirmed");
  const c=G.selfVisits([ev("enter",ct(D,"07:50"),"sid-A","arrival_candidate",null),ev("exit",ct(D,"09:50"))]);
  eq([c.visits[0].status,c.confirmed.credited],["review",0],"arrival inside R but its second (dwell) position never came → review, not credited");
  for(const cv of ["needs_manual","stale_second_fix","new_candidate","not_confirmed"])
    eq(G.selfVisits([ev("enter",ct(D,"07:50")),{...ev("exit",ct(D,"09:50")),confirm_v2:cv}]).confirmed.credited,0,`exit with a negative check (${cv}) → not credited`);
  for(const dv of ["uncertain_exit","exit_unverified",null])
    eq(G.selfVisits([ev("enter",ct(D,"07:50")),ev("exit",ct(D,"09:50"),"sid-A",dv)]).visits[0].status,"review",`exit ${dv??"without a decision"} → review`);
  const late=G.selfVisits([ev("enter",ct(D,"07:50"),"sid-A","possible_arrival",null),ev("enter",ct(D,"07:55")),ev("exit",ct(D,"09:50"))]);
  eq(late.visits.map(v=>[v.status,v.start,v.end,v.credited,v.possibleCredited]),[["review",ct(D,"07:50"),ct(D,"07:55"),0,0],["confirmed",ct(D,"07:55"),ct(D,"09:50"),2,0]],"a later confirmed arrival starts a NEW confirmed interval; the doubtful 5 min stay on review");
}

// ---------- GPT review of 56ab0e2: each interval keeps its own reliability ----------
{
  const D="2026-12-24";
  // 1) doubtful arrival, then a new independent confirmed arrival → only the confirmed part is credited
  const s1=G.selfVisits([ev("enter",ct(D,"07:50"),"sid-A","possible_arrival","not_confirmed"),ev("enter",ct(D,"09:50")),ev("exit",ct(D,"11:50"))]);
  eq(s1.visits.map(v=>[v.status,v.start,v.end,v.credited,v.possibleCredited]),[["review",ct(D,"07:50"),ct(D,"09:50"),0,2],["confirmed",ct(D,"09:50"),ct(D,"11:50"),2,0]],"S1: 7:50–9:50 on review, 9:50–11:50 confirmed");
  eq([s1.confirmed.credited,s1.review.possibleCredited],[2,2],"S1: 2 confirmed hours (not 4) + 2 possible on review");
  // 2) confirmed visit, doubtful return within 15 min → the confirmed visit is not extended
  const s2=G.selfVisits([ev("enter",ct(D,"07:50")),ev("exit",ct(D,"09:50")),ev("enter",ct(D,"10:05"),"sid-A","possible_arrival","not_confirmed"),ev("exit",ct(D,"11:50"))]);
  eq(s2.visits.map(v=>[v.status,v.start,v.end,v.credited,v.possibleCredited,v.breakMin]),[["confirmed",ct(D,"07:50"),ct(D,"09:50"),2,0,0],["review",ct(D,"10:05"),ct(D,"11:50"),0,1.75,0]],"S2: confirmed 7:50–9:50 = 2; the doubtful return 10:05–11:50 stays on review, not merged");
  eq([s2.confirmed.credited,s2.confirmed.breakMin],[2,0],"S2: no short break invented");
  // 3) doubtful exit, confirmed return 15 min later → the doubtful departure is not erased by the later confirmed exit
  const s3=G.selfVisits([ev("enter",ct(D,"07:50")),ev("exit",ct(D,"09:50"),"sid-A","exit_unverified"),ev("enter",ct(D,"10:05")),ev("exit",ct(D,"11:50"))]);
  eq(s3.visits.map(v=>[v.status,v.start,v.end,v.credited,v.possibleCredited,v.breakMin]),[["review",ct(D,"07:50"),ct(D,"09:50"),0,2,0],["confirmed",ct(D,"10:05"),ct(D,"11:50"),1.75,0,0]],"S3: 7:50–9:50 on review (departure not confirmed), 10:05–11:50 confirmed");
  eq([s3.confirmed.credited,s3.review.possibleCredited],[1.75,2],"S3: 1.75 confirmed + 2 possible");
  // the short-break rule still joins FULLY confirmed intervals
  const ok=G.selfVisits([ev("enter",ct(D,"07:50")),ev("exit",ct(D,"09:50")),ev("enter",ct(D,"10:05")),ev("exit",ct(D,"11:50"))]);
  eq(ok.visits.map(v=>[v.status,v.presenceMin,v.breakMin,v.credited]),[["confirmed",225,15,4]],"all confirmed: one visit, presence 3 h 45, break 15, credited 4 (current rule)");
  // a doubtful interval between two confirmed ones splits them: no join across doubt
  const mid=G.selfVisits([ev("enter",ct(D,"07:50")),ev("exit",ct(D,"09:00")),ev("enter",ct(D,"09:05"),"sid-A","possible_arrival",null),ev("exit",ct(D,"09:10")),ev("enter",ct(D,"09:15")),ev("exit",ct(D,"10:00"))]);
  eq(mid.visits.map(v=>v.status),["confirmed","review","confirmed"],"no join across a doubtful interval");
}
// ---------- 2. return within 20 min — the result does not depend on when the site synced ----------
{
  const D="2026-12-21";
  const all=[ev("enter",ct(D,"07:50")),ev("exit",ct(D,"12:00")),ev("enter",ct(D,"12:15")),ev("exit",ct(D,"16:00"))];
  const at1205=G.selfVisits(all.slice(0,2)),at1630=G.selfVisits(all);
  eq([at1205.visits.length,at1205.confirmed.credited],[1,4.25],"12:05 sync: the first part 7:50–12:00 = 4.25 (credited so far)");
  eq(at1630.visits.map(v=>[v.presenceMin,v.breakMin,v.credited,v.rejoined]),[[475,15,8.25,true]],"16:30: one visit 7:50–16:00 — actual presence 7 h 55 min, short break 15 min, credited 8.25 (the current rule counts a short break)");
  eq([at1630.confirmed.presenceMin,at1630.confirmed.breakMin,at1630.confirmed.credited],[475,15,8.25],"presence and credited are separate numbers, the short break shown");
  eq(G.selfVisits(all.slice().reverse()).confirmed.credited,8.25,"order of delivery does not matter");
  // a credit system that already booked the first part: only the difference is added → the same total
  const cont=G.continuationHours(Date.parse(ct(D,"16:00"))-Date.parse(ct(D,"07:50")),4.25);
  eq([cont,4.25+cont],[4,8.25],"synced before the return: 4.25 + continuation 4.0 = 8.25 — no double, same as one visit");
  eq(G.continuationHours(Date.parse(ct(D,"16:00"))-Date.parse(ct(D,"07:50")),4.25),4,"continuation uses the SERVER's credit of part 1 — an owner edit of part 1 (e.g. to 4.0) is kept, never overwritten");
  eq(G.continuationHours(30*60e3,4.25),0,"never negative");
  const late=G.selfVisits([ev("enter",ct(D,"07:50")),ev("exit",ct(D,"12:00")),ev("enter",ct(D,"12:20")),ev("exit",ct(D,"16:00"))]);
  eq(late.visits.map(v=>v.presenceMin),[250,220],"break of exactly 20 min → two visits (the current rule: rejoin only under 20 min)");
  eq(late.confirmed.breakMin,0,"time between two visits is not a break inside a visit");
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
    ev("enter",ct(D,"07:00"),"sid-A","ignore_outside",null),          // arrival farther than R+50 → not a visit
    ev("enter",ct(D,"07:30")),ev("enter",ct(D,"07:40")),              // second arrival while there → ignored
    ev("exit",ct(D,"09:00"),"sid-A","stay_inside"),                   // drift inside the zone → ignored
    ev("enter",ct(D,"10:00"),"sid-B"),                                // moved to B without an exit → A ends 10:00, departure unconfirmed
    ev("exit",ct(D,"10:05"),"sid-B"),                                 // B: 5 min
    ev("enter",ct(D,"13:00"),"sid-C","arrival_unverified",null),      // C: arrival without a usable position, still open
  ]);
  eq(r.unconfirmedEvents.map(e=>e.reason),["departure with no visit open","arrival outside the site zone"],"events that form no visit are listed separately");
  eq(r.visits.map(v=>[v.ref,v.status,v.presenceMin,v.credited,v.possibleCredited]),[["sid-A","review",150,0,2.5],["sid-B","confirmed",5,0,0],["sid-C","review",0,0,0]],"A: no exit → review (possible 2.5 h); B 5 min confirmed but under 10 min → 0; C open");
  ok(r.visits[1].short&&r.visits[2].open&&r.visits[2].end===null,"short / open flagged");
  ok(r.visits[0].reasons.includes("left without a departure event (arrived elsewhere)")&&r.visits[2].reasons.includes("arrival not confirmed"),"review reasons given");
  const fx=G.selfVisits([{...ev("enter",ct(D,"07:00")),fix_at:new Date(Date.parse(ct(D,"07:00"))+40e3).toISOString()},ev("exit",ct(D,"08:00"))]);
  eq(fx.visits[0].start,new Date(Date.parse(ct(D,"07:00"))+40e3).toISOString(),"the first reliable signal times the arrival");
  const multi=G.selfVisits([ev("enter",ct(D,"07:00"),"sid-A,sid-X"),ev("exit",ct(D,"08:00"),"sid-X")]);
  eq(multi.visits.map(v=>[v.ref,v.status,v.presenceMin,v.credited,v.possibleCredited,!!v.pickProject]),[["sid-A,sid-X","review",60,0,1,true]],"two projects at one address: confirmed times, but credited 0 until the owner picks the project");
  eq(G.selfVisits([]),{visits:[],confirmed:{visits:0,presenceMin:0,breakMin:0,credited:0},review:{visits:0,presenceMin:0,possibleCredited:0},unconfirmedEvents:[]},"no events → nothing");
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
  eq(direct.sort(),["app/api/cron/shifts/route.ts","app/api/worker-geo/route.ts","app/api/worker/route.ts","lib/aiGuard.ts","lib/geoReview.ts","lib/workerView.ts",
    // PR 2 (22.12.2026): both read only the `self` flag of a link already known from its gap / shift row (to mark the owner's
    // own hours for "Me"); neither authorizes anything by token
    "lib/gpsGaps.ts","app/api/gps-owner/route.ts"].sort(),"every direct token lookup is known and reviewed");
  const cron=readFileSync("app/api/cron/shifts/route.ts","utf8"),rv=readFileSync("lib/geoReview.ts","utf8");
  ok(/\.self&&!\(link as \{self_live_since\?:string\|null\}\)\.self_live_since\)\)?continue/.test(cron)&&/\.self&&!\(link as \{self_live_since\?:string\|null\}\)\.self_live_since\)\)continue/.test(rv),"crons skip the owner's link while it is in test mode");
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
