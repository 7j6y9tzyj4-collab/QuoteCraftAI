// Regression: one departure fires "exit" for every site region; the extra exits must not
// be reported as a separate departure from another client's site (Dec 17, 2026 case).
import assert from "node:assert/strict";
const {isSiblingExit,SIBLING_EXIT_MS,exitDecision,enterDecision}=await import("../../lib/geoCheck.ts");
const t0=Date.parse("2026-12-18T00:00:21.980Z");
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};
// 1. sibling exits in the same second as the real close → ignored
ok(isSiblingExit(t0,[t0]),"same instant");
ok(isSiblingExit(t0+400,[t0]),"slightly later");
ok(isSiblingExit(t0-400,[t0]),"slightly earlier (clock skew)");
// 2. window edge
ok(isSiblingExit(t0+SIBLING_EXIT_MS,[t0]),"at the 60 s edge");
ok(!isSiblingExit(t0+SIBLING_EXIT_MS+1,[t0]),"past 60 s is a real exit");
// 3. no recent close → a real orphan exit still alerts
ok(!isSiblingExit(t0,[]),"nothing closed");
ok(!isSiblingExit(t0,[t0-2*3600e3]),"closed hours ago");
ok(!isSiblingExit(t0,[NaN]),"bad date ignored");
// 4. real arrivals/departures are untouched (decisions unchanged)
ok(exitDecision({at:t0,openStart:t0-10*3600e3,live:true,maxShiftMs:16*3600e3})==="close","real exit still closes");
ok(enterDecision({at:t0,sameSite:false,openStart:null,lastExitAny:t0-30*60e3,lastHere:null,rejoinMs:20*60e3})==="start","real arrival still starts");
console.log(`geo_sibling_exit: ${n} checks passed`);
