// GPS-0: phone event time is kept, late deliveries are labelled, "exit" inside the zone is drift.
import assert from "node:assert/strict";
const G=await import("../../lib/geoCheck.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};
const now=Date.parse("2026-12-18T21:32:24Z");

// --- event time ---
{
  const e=G.eventTime("2026-12-18T13:51:19.033Z",now);   // the 18 Dec case: written 7:51, received 15:32
  eq(e.at,Date.parse("2026-12-18T13:51:19.033Z"),"phone time kept");
  eq(e.lateMin,461,"7 h 41 min late");
  ok(G.isLate(e),"labelled as late");
  eq(e.tooOld,false,"not older than a day");
  ok(!G.isLate(G.eventTime(new Date(now-5*60e3).toISOString(),now)),"5 min is not late");
  ok(G.isLate(G.eventTime(new Date(now-11*60e3).toISOString(),now)),"11 min is late");
  const old=G.eventTime(new Date(now-25*3600e3).toISOString(),now);
  ok(old.tooOld,"a day-old event is flagged");
  eq(old.at,now-25*3600e3,"…and keeps its own time (not replaced by now)");
  const fut=G.eventTime(new Date(now+5*60e3).toISOString(),now);
  eq([fut.at,fut.reason],[now,"phone time in the future"],"future time → now, marked");
  eq(G.eventTime("garbage",now).reason,"no phone time","no time → now, marked");
}

// --- exit inside the site zone ---
{
  const site={lat:41.8,lng:-87.9};
  const at=now;
  const at40m={lat:41.8+40/111320,lng:-87.9,acc:10,fixAt:at+3000};       // ~40 m, accurate, fresh
  const r=G.exitInsideSite(at40m,site,120,at);
  eq([r.inside,r.dist],[true,40],"40 m ± 10 m → still on site (drift)");
  ok(!G.exitInsideSite({...at40m,acc:90},site,120,at).inside,"inaccurate fix never keeps a shift open");
  ok(!G.exitInsideSite({...at40m,fixAt:at-5*60e3},site,120,at).inside,"stale fix never keeps a shift open");
  ok(!G.exitInsideSite({...at40m,fixAt:at-90e3},site,120,at).inside,"cached on-site fix from 90 s BEFORE the exit (last-known fallback) never keeps a shift open");
  ok(G.exitInsideSite({...at40m,fixAt:at-1000},site,120,at).inside,"1 s clock jitter is fine");
  ok(G.exitInsideSite({...at40m,fixAt:at-7000},site,120,at).inside,"fix taken during the app's 8 s lookup (before `at` was stamped) counts");
  ok(!G.exitInsideSite({...at40m,fixAt:at-30e3},site,120,at).inside,"30 s before the stamp — cached, does not count");
  ok(!G.exitInsideSite({...at40m,fixAt:at+3*60e3},site,120,at).inside,"fix taken minutes after the exit does not count");
  ok(!G.exitInsideSite({...at40m,fixAt:null},site,120,at).inside,"fix without time never keeps a shift open");
  const at115={lat:41.8+115/111320,lng:-87.9,acc:10,fixAt:at};
  ok(!G.exitInsideSite(at115,site,120,at).inside,"115 m + 10 m accuracy → outside the zone: a real departure");
  const at300={lat:41.8+300/111320,lng:-87.9,acc:15,fixAt:at};
  eq(G.exitInsideSite(at300,site,120,at).inside,false,"300 m → departure");
  eq(G.exitInsideSite(null,site,120,at).reason,"no fix","no position → behaves as before");
  eq(G.exitInsideSite(at40m,null,120,at).reason,"site not geocoded","no site → behaves as before");
}
console.log(`GPS-0: ${n} checks passed`);
