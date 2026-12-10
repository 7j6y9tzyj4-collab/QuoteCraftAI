// HTTP security tests against a deployed copy of the app (preview, never production by default).
//   node tests/http/security.test.mjs https://<preview-url>
// Fixtures (created by tests/http/fixtures.sql, removed by tests/http/fixtures_cleanup.sql):
//   worker link  a0d17e57-0000-4000-8000-00000000a001  (projects: __audit_test__, no open shift → exit events never notify anyone)
//   shared link  ...b001 revoked,  ...b002 expired   (data contains canaries LEAK-CANARY-1/2 that must never be served)
// Every check only uses requests that cannot send a push notification or change real data.
export async function run(BASE, log=console.log, SITE_SID=""){
  const W="a0d17e57-0000-4000-8000-00000000a001", REV="a0d17e57-0000-4000-8000-00000000b001", EXP="a0d17e57-0000-4000-8000-00000000b002";
  const res=[];const ok=(name,pass,detail="")=>{res.push({name,pass,detail});log(`${pass?"PASS":"FAIL"}  ${name}${detail?"  — "+detail:""}`)};
  const post=(p,b,h={})=>fetch(BASE+p,{method:"POST",headers:{"Content-Type":"application/json",...h},body:typeof b==="string"?b:JSON.stringify(b)});
  const rnd=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>x.toString(16).padStart(2,"0")).join("");
  const D1="dev-audit-fixed-device-0001", D2="dev-"+rnd(); // D1 is pre-bound by fixtures.sql (hash only)
  const SITE=SITE_SID;

  // ---- malicious / expired / revoked shared links ----
  for(const [label,tok] of [["revoked link page",REV],["expired link page",EXP]]){
    const r=await fetch(BASE+"/q/"+tok);const t=await r.text();
    ok(label+" does not render the estimate",!/LEAK-CANARY|audit-test (revoked|expired)/.test(t)&&/no longer valid|not found/i.test(t),`HTTP ${r.status}`);
  }
  for(const bad of [crypto.randomUUID(),"' or 1=1--","..%2F..%2F..%2Fetc%2Fpasswd","%00","x".repeat(4000),"<script>alert(1)</script>"]){
    const r=await fetch(BASE+"/q/"+encodeURIComponent(bad).replace(/%25/g,"%"));const t=await r.text();
    ok(`malicious token ${JSON.stringify(bad.slice(0,24))} → no data, no crash`,r.status<500&&!/LEAK-CANARY|root:x:0|<script>alert\(1\)/.test(t),`HTTP ${r.status}`);
  }
  for(const [p,b] of [["/api/quote-accept",{token:EXP,name:"x"}],["/api/quote-accept",{token:REV,name:"x"}],["/api/pay",{token:EXP}],["/api/pay",{token:REV}],
                      ["/api/signoff-sign",{token:EXP,name:"x",sig:"x"}],["/api/quote-accept",{token:"1' or '1'='1",name:"x"}],["/api/pay",{token:{"$ne":null}}]]){
    const r=await post(p,b);const t=await r.text();
    ok(`${p} refuses ${typeof b.token==="string"&&b.token.length===36?(b.token===EXP?"expired":"revoked"):"malformed"} token`,r.status>=400&&r.status<500&&!/LEAK-CANARY|checkout\.stripe/.test(t),`HTTP ${r.status}`);
  }

  // view beacon: same neutral answer for any token (does not reveal whether a link exists) and no side effect on a dead link
  { const r=await post("/api/quote-view",{token:REV});const t=await r.text();
    ok("/api/quote-view on revoked link: neutral no-op answer",r.status===200&&t.trim()==='{"ok":true}',t.slice(0,60)); }

  // ---- owner-only APIs without a valid session (cross-tenant entry points) ----
  for(const [p,b] of [["/api/share-link",{action:"revoke",token:REV}],["/api/share-link",{action:"rotate",token:REV}],["/api/billing",{action:"checkout"}],["/api/push",{expoToken:"ExponentPushToken[auditTest0000001]"}]]){
    const r1=await post(p,b);const r2=await post(p,b,{Authorization:"Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIyMzlkMzk0MSJ9.forged"});
    ok(`${p} ${b.action||"register"}: no session → 401, forged JWT → 401`,r1.status===401&&r2.status===401,`${r1.status}/${r2.status}`);
  }

  // ---- Stripe webhook: unsigned / forged signature ----
  const evt=JSON.stringify({id:"evt_audit_"+rnd(),type:"checkout.session.completed",data:{object:{id:"cs_test",amount_total:100,metadata:{uid:"x",alloc:"x"}}}});
  { const r1=await post("/api/stripe-webhook",evt);const r2=await post("/api/stripe-webhook",evt,{"stripe-signature":`t=${Math.floor(Date.now()/1000)},v1=${"0".repeat(64)}`});
    ok("stripe webhook: unsigned and forged signatures rejected",r1.status===400&&r2.status===400,`${r1.status}/${r2.status}`); }

  // ---- GPS events: device binding, replay, missing ids, bad link, rate limit ----
  const geo=b=>post("/api/worker-geo",{token:W,id:"__audit_test__",event:"exit",at:new Date().toISOString(),...b});
  { const r=await post("/api/worker-geo",{token:crypto.randomUUID(),id:"__audit_test__",event:"exit",device:D1,eid:rnd()});ok("geo: unknown link → 404",r.status===404,`HTTP ${r.status}`); }
  const E1=rnd();
  { const r=await geo({device:D1,eid:E1});const j=await r.json().catch(()=>({}));ok("geo: bound device accepted",r.status===200&&j.ok===true,JSON.stringify(j)); }
  { const r=await geo({device:D1,eid:E1});const j=await r.json().catch(()=>({}));ok("geo: replayed event id ignored",r.status===200&&j.ignored==="duplicate event",JSON.stringify(j)); }
  { const r=await geo({device:D2,eid:rnd()});ok("geo: other device rejected",r.status===403,`HTTP ${r.status}`); }
  { const r=await geo({eid:rnd()});ok("geo: legacy event without device rejected once bound",r.status===403,`HTTP ${r.status}`); }
  { const r=await geo({device:D1});ok("geo: event without id rejected once bound",r.status===400,`HTTP ${r.status}`); }
  { const r=await post("/api/worker-geo",{token:W,id:"someone-elses-project",event:"exit",device:D1,eid:rnd()});ok("geo: project not on this link rejected",r.status===400,`HTTP ${r.status}`); }
  if(SITE){ // 'enter' with coordinates far from the job site (spoofed / stale) → rejected before any shift is opened
    const r=await post("/api/worker-geo",{token:W,id:SITE,event:"enter",at:new Date().toISOString(),device:D1,eid:rnd(),lat:34.0522,lng:-118.2437,acc:10,fixAt:Date.now()}); // fresh + accurate fix → must be rejected (a stale fix would only be "unverified")
    ok("geo: 'arrived' 2,800 km from the site rejected",r.status===422,`HTTP ${r.status}`); }
  { const r=await geo({device:"short",eid:rnd()});ok("geo: malformed device id treated as missing → rejected",r.status===403,`HTTP ${r.status}`); }
  { const rs=await Promise.all(Array.from({length:34},()=>geo({device:D1,eid:rnd()})));const n429=rs.filter(r=>r.status===429).length;
    ok("geo: rate limit (30/min) enforced",n429>0,`${n429} of 34 got 429`); }

  // ---- push token: bound device only ----
  { const r=await post("/api/worker",{token:W,action:"push_token",expoToken:"ExponentPushToken[auditTest"+rnd().slice(0,10)+"]",device:D2});ok("push token from another device rejected",r.status===403,`HTTP ${r.status}`); }
  { const r=await post("/api/worker",{token:W,action:"push_token",expoToken:"ExponentPushToken[auditTest"+rnd().slice(0,10)+"]"});ok("push token without device rejected once bound",r.status===403,`HTTP ${r.status}`); }

  const failed=res.filter(x=>!x.pass);
  log(`${res.length-failed.length}/${res.length} passed`);
  return {passed:res.length-failed.length,total:res.length,failed};
}
if(typeof process!=="undefined"&&process.argv?.[1]?.endsWith("security.test.mjs")){
  const BASE=process.argv[2];if(!BASE){console.error("usage: node tests/http/security.test.mjs <base-url>");process.exit(2)}
  run(BASE.replace(/\/$/,""),console.log,process.argv[3]||"").then(r=>process.exit(r.failed.length?1:0));
}
