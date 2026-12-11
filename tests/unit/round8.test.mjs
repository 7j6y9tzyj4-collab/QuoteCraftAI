// tsx tests/unit/round8.test.mjs — round 8 (+8b): native Sign in with Apple/Google via Authorization Code + PKCE (S256).
// One shared rule module for web and native, nonce-bound one-shot attempts, owner-mode/origin/epoch gate in the shell,
// cancellation during exchange never sets a session. Offline: fetch is stubbed; the real supabase-js PKCE client is used.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://uqzhhoknbfqzkqqmwmhc.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_test";
const R=await import("../../mobile/oauthRules.ts");
{ const fs=await import("node:fs"); const a=fs.readFileSync(new URL("../../mobile/oauthRules.ts",import.meta.url),"utf8"), b=fs.readFileSync(new URL("../../lib/oauthRules.ts",import.meta.url),"utf8");
  assert.equal(a,b,"mobile/oauthRules.ts and lib/oauthRules.ts must be identical"); }
const W=await import("../../lib/nativeOAuth.ts");
const N=await import("../../mobile/oauthCallback.ts");
const {createPkceOAuthClient}=await import("../../lib/supabase.ts");
let n=0;const t=(c,m)=>{assert.ok(c,m);n++};
const CODE="3f1c2b9e-8a7d-4c6b-9e2f-1a2b3c4d5e6f";
const CB=`quotecraft://auth-callback?code=${CODE}`;
const CH="E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";   // 43-char base64url S256 challenge
const AUTH=(q)=>`${R.SUPABASE_AUTHORIZE}?${q}`;
const GOOD=AUTH(`provider=google&redirect_to=${encodeURIComponent(R.OAUTH_RETURN)}&code_challenge=${CH}&code_challenge_method=s256&skip_http_redirect=true`);

// ---- 1. one rule set: web and native accept exactly the same strings ----
const corpus=[
  [CB,true,"exact callback"],
  ["quotecraft://auth-callback?error=access_denied&error_description=User%20cancelled",true,"provider error"],
  [`quotecraft://auth-callback/?code=${CODE}`,false,"trailing slash"],
  ["quotecraft://auth-callback#access_token=a&refresh_token=b",false,"implicit tokens in fragment"],
  [`${CB}#access_token=a`,false,"code + fragment"],
  [`${CB}#`,true,"Google's bare trailing # (empty fragment) is tolerated"],
  [`${CB}##`,false,"two trailing #"],
  [`${CB}#x`,false,"non-empty fragment"],
  [`${CB}#code=other`,false,"second code hidden in the fragment"],
  ["quotecraft://auth-callback#",false,"empty fragment without a code"],
  ["quotecraft://auth-callback?error=access_denied#",true,"provider error with empty fragment"],
  [`${CB}&access_token=a`,false,"unknown param"],
  [`${CB}&code=${CODE}`,false,"duplicate code"],
  [`${CB}&c%6Fde=${CODE}`,false,"encoded duplicate name (c%6Fde)"],
  [`quotecraft://auth-callback?c%6Fde=${CODE}`,false,"encoded name alone"],
  [`quotecraft://auth-callback?CODE=${CODE}`,false,"upper-case name"],
  [`${CB}&error=x`,false,"code + error (ambiguous)"],
  [`quotecraft://auth-callback?code=${CODE}&`,false,"empty trailing param"],
  ["quotecraft://auth-callback?code",false,"valueless param"],
  ["quotecraft://auth-callback?code=",false,"empty value"],
  ["quotecraft://auth-callback?code=abc+def+ghi",false,"'+' in value"],
  ["quotecraft://auth-callback?code=abc=defghijk",false,"raw '=' in value"],
  ["quotecraft://auth-callback?code=%E0%A4%A",false,"broken percent-encoding"],
  [`quotecraft://evil?code=${CODE}`,false,"other host"],
  [`quotecraft://auth-callbackX?code=${CODE}`,false,"look-alike host"],
  [`quotecraftx://auth-callback?code=${CODE}`,false,"look-alike scheme"],
  ["quotecraft://auth-callback?code=<script>",false,"bad code chars"],
  ["quotecraft://auth-callback",false,"no params"],
];
for(const [u,ok,why] of corpus){
  t(!!R.parseCallbackUrl(u)===ok,`rules: ${why}`);
  t((N.exactCallback(u)!=="")===ok,`native: ${why}`);
  t((W.parseCallback(u).ok||W.parseCallback(u).reason==="provider-error")===ok,`web: ${why}`);
}
const reqs=[
  [GOOD,true,"supabase-js shaped request"],
  [GOOD.replace("&skip_http_redirect=true",""),true,"without skip_http_redirect"],
  [GOOD.replace("s256","plain"),false,"plain method"],
  [GOOD.replace("s256","S256"),false,"method must be exactly s256"],
  [GOOD.replace(CH,CH.slice(1)),false,"challenge 42 chars"],
  [GOOD.replace(CH,CH+"A"),false,"challenge 44 chars"],
  [GOOD.replace(CH,CH.slice(0,42)+"="),false,"challenge with '='"],
  [GOOD+"&provider=apple",false,"duplicate provider"],
  [GOOD+"&pr%6Fvider=apple",false,"encoded duplicate provider"],
  [GOOD+"&scopes=email",false,"unknown param"],
  [GOOD.replace("provider=google","provider=github"),false,"other provider"],
  [GOOD.replace(encodeURIComponent(R.OAUTH_RETURN),encodeURIComponent("quotecraft://auth-callback?x=1")),false,"other redirect"],
  [GOOD.replace(encodeURIComponent(R.OAUTH_RETURN),encodeURIComponent("https://evil.example")),false,"foreign redirect"],
  [GOOD.replace("uqzhhoknbfqzkqqmwmhc.supabase.co","evil.supabase.co"),false,"other host"],
  [GOOD.replace("/authorize?","/authorize/x?"),false,"other path"],
  [GOOD+"#x",false,"fragment"],
  [GOOD.replace("skip_http_redirect=true","skip_http_redirect=false"),false,"skip_http_redirect not true"],
];
for(const [u,ok,why] of reqs){
  t(W.isPkceAuthorizeUrl(u)===ok,`web authorize: ${why}`);
  t(!!R.parseOAuthRequest("qc:oauth:"+"a".repeat(32)+":"+u)===ok,`native request: ${why}`);
}
t(R.parseOAuthRequest("qc:oauth:"+GOOD)===null,"old nonce-less message rejected");
t(R.parseOAuthRequest("qc:oauth:"+"A".repeat(32)+":"+GOOD)===null,"nonce must be lower-case hex");

// ---- 2/3. native gate: owner mode only, trusted origin, one at a time, re-checked before delivery ----
const ORIG="https://quotecraftai-app.vercel.app", TR=[ORIG,"https://quotemaister.com"];
const msg=(nonce)=>"qc:oauth:"+nonce+":"+GOOD;
const nA="a".repeat(32), nB="b".repeat(32);
const owner={mode:"owner",origin:ORIG,epoch:1};
let g=new N.NativeOAuthGate(TR);
t(g.begin(msg(nA),{...owner,mode:"worker"})===null,"worker mode cannot start OAuth");
t(g.begin(msg(nA),{...owner,mode:null})===null,"no mode cannot start OAuth");
t(g.begin(msg(nA),{...owner,origin:"https://evil.example"})===null,"foreign origin cannot start OAuth");
t(g.begin(msg(nA),owner)?.nonce===nA,"owner + our origin starts");
t(g.begin(msg(nB),owner)===null,"second parallel attempt refused (slot taken synchronously)");
t(g.finish(nB,"success",CB,owner)===null,"result for a nonce that is not pending is dropped");
t(g.finish(nA,"success",CB,owner)?.url===CB,"valid result delivered with the code URL");
t(g.finish(nA,"success",CB,owner)===null,"replayed finish dropped");
g=new N.NativeOAuthGate(TR); g.begin(msg(nA),owner);
t(g.finish(nA,"success",CB,{...owner,mode:"worker"})===null,"switched to worker mode meanwhile → dropped");
g=new N.NativeOAuthGate(TR); g.begin(msg(nA),owner);
t(g.finish(nA,"success",CB,{...owner,origin:"https://evil.example"})===null,"WebView origin changed meanwhile → dropped");
g=new N.NativeOAuthGate(TR); g.begin(msg(nA),owner);
t(g.finish(nA,"success",CB,{...owner,epoch:2})===null,"page reloaded / navigated (epoch) → dropped");
g=new N.NativeOAuthGate(TR); g.begin(msg(nA),owner); t(g.cancel()&&!g.active,"cancel clears the slot");
t(g.finish(nA,"success",CB,owner)===null,"result after cancel dropped");
g=new N.NativeOAuthGate(TR); g.begin(msg(nA),owner);
t(g.finish(nA,"success","quotecraft://auth-callback#access_token=a",owner)?.type==="rejected","token-in-fragment callback reported as rejected, URL not passed");
g=new N.NativeOAuthGate(TR); g.begin(msg(nA),owner);
t(g.finish(nA,"success",CB+"#",owner)?.type==="success","shell passes a callback that ends with Google's bare #");
g=new N.NativeOAuthGate(TR); g.begin(msg(nA),owner);
t(g.finish(nA,"cancel",undefined,owner)?.type==="cancel","user cancel passed as cancel, no URL");

// ---- 4/5. page controller: parallel start, cancel during start / exchange, timeout, logout, replay ----
const jwt=(claims)=>"eyJhbGciOiJIUzI1NiJ9."+Buffer.from(JSON.stringify(claims)).toString("base64url")+".sig";
const OUR=jwt({sub:"u1",session_id:"S-our"});
function harness({exchangeDelay=0,startDelay=0,setDelay=0,signOutMode="ok",revokeFails=0}={}){
  const h={posted:[],sessions:[],ui:[],revokes:[],mainSignOuts:0,current:null,timers:[],nowv:1_000_000,revokeFails};
  let release,releaseSet;
  const gate=new Promise(r=>{release=r});
  const setGate=new Promise(r=>{releaseSet=r});
  h.release=release; h.releaseSet=releaseSet;
  h.ctl=new W.NativeOAuthController({
    makeClient:()=>({auth:{
      signInWithOAuth:async()=>{ if(startDelay) await gate; return {data:{url:GOOD,flowId:"flow_abcdef12"},error:null}; },
      exchangeCodeForSession:async()=>{ if(exchangeDelay) await gate; return {data:{session:{access_token:OUR,refresh_token:"rrr"}},error:null}; },
      signOut:async()=>({}),
    }}),
    post:m=>h.posted.push(m),
    setSession:async s=>{if(setDelay) await setGate; h.sessions.push(s); h.current=W.jwtSessionId(s.access_token); return{error:null}},
    currentSessionId:async()=>{ if(h.readFails>0){h.readFails--; throw new Error("storage")} return h.forceCurrent??h.current },
    signOutMainLocal:async()=>{h.mainSignOuts++;
      if(signOutMode==="throw") throw new Error("network");
      if(signOutMode==="error-noclear") return {error:{message:"network"}};
      if(signOutMode==="error-once" && h.mainSignOuts===1) return {error:{message:"network"}};
      h.current=null; return {error:null}},
    revokeSession:async tok=>{h.revokes.push(W.jwtSessionId(tok)); if(h.revokeFails>0){h.revokeFails--;return false} return true},
    now:()=>h.nowv,
    setTimer:(fn,ms)=>{const x={fn,ms};h.timers.push(x);return x},
    clearTimer:x=>{h.timers=h.timers.filter(y=>y!==x)},
  },s=>h.ui.push(s));
  h.nonce=()=>h.posted.at(-1)?.slice(9,41);
  h.commitCancelled=async(extra)=>{ await h.ctl.start("google"); const p=h.ctl.onCallback({nonce:h.nonce(),url:CB,type:"success"});
    await new Promise(r=>setTimeout(r,0)); h.ctl.cancel(); if(extra) extra(); h.releaseSet(); return p; };
  return h;
}
let h=harness();
const [s1,s2]=await Promise.all([h.ctl.start("google"),h.ctl.start("apple")]);
t(s1==="started"&&s2==="busy","parallel sign-in: second refused before the first await");
t(h.posted.length===1&&R.parseOAuthRequest(h.posted[0]),"exactly one well-formed request posted to the shell");
t(await h.ctl.onCallback({nonce:"c".repeat(32),url:CB,type:"success"})==="ignored","foreign nonce ignored");
t(await h.ctl.onCallback(null)==="ignored","empty event ignored");
t(await h.ctl.onCallback({nonce:h.nonce(),url:CB,type:"success"})==="signed-in","matching callback signs in");
t(h.sessions.length===1,"session set once");
{ const h2=harness(); await h2.ctl.start("google"); t(await h2.ctl.onCallback({nonce:h2.nonce(),url:CB+"#",type:"success"})==="signed-in"&&h2.sessions.length===1,"callback ending with Google's bare # signs in"); }
t(await h.ctl.onCallback({nonce:h.posted[0].slice(9,41),url:CB,type:"success"})==="ignored","replay after success ignored");
t(h.timers.length===0,"timer cleared after success");

h=harness(); t(await h.ctl.onCallback({nonce:"d".repeat(32),url:CB})==="ignored","unsolicited callback (no attempt) ignored");

h=harness({startDelay:1});
const pStart=h.ctl.start("google"); h.ctl.cancel(); h.release();
t(await pStart==="cancelled"&&h.posted.length===0,"cancel during start: nothing posted to the shell");

h=harness({exchangeDelay:1}); await h.ctl.start("google");
const pEx=h.ctl.onCallback({nonce:h.nonce(),url:CB,type:"success"});
h.ctl.cancel();               // e.g. SIGNED_OUT / pagehide / unmount while exchanging
h.release();
t(await pEx==="discarded","cancel during exchangeCodeForSession → result discarded");
t(h.sessions.length===0,"…and no session is set");
t(h.revokes.length===1&&h.revokes[0]==="S-our","…and the orphan session is revoked on the server by its own token");

h=harness({exchangeDelay:1}); await h.ctl.start("google"); const first=h.nonce();
const pEx2=h.ctl.onCallback({nonce:first,url:CB,type:"success"});
t(await h.ctl.start("apple")==="busy","parallel sign-in while exchanging is refused");
h.ctl.cancel(); t(await h.ctl.start("apple")==="started","after cancel a new attempt may start");
h.release();
t(await pEx2==="discarded"&&h.sessions.length===0,"superseded exchange never sets a session");

// ---- round 8c: setSession race (lock held through commit; cancel → rollback of OUR session only) ----
h=harness({setDelay:1}); await h.ctl.start("google");
const pC=h.ctl.onCallback({nonce:h.nonce(),url:CB,type:"success"});
await new Promise(r=>setTimeout(r,0));
t(h.ctl.busy===true,"busy during setSession");
t(await h.ctl.start("apple")==="busy","parallel sign-in during setSession refused");
h.ctl.cancel();                                   // logout / pagehide / unmount while committing
t(h.ctl.busy===true,"lock still held after cancel until setSession resolves");
h.releaseSet();
t(await pC==="discarded","cancelled commit reported as discarded, not signed-in");
t(h.revokes.length===1&&h.revokes[0]==="S-our","our session revoked on the server by its own token");
t(h.mainSignOuts===1&&h.current===null,"the session installed after cancel is cleared locally");
t(h.ctl.busy===false&&h.ui.at(-1).loading===false&&!h.ui.at(-1).message,"lock released, spinner off, no error after clean rollback");

h=harness({setDelay:1});
t(await h.commitCancelled(()=>{h.forceCurrent="S-newer"})==="discarded","cancelled commit with a newer session current → discarded");
t(h.mainSignOuts===0,"newer session is NOT signed out locally");
t(h.revokes.every(x=>x==="S-our"),"server revoke targets only our session id, never the newer one");

h=harness({setDelay:1});
t(await h.commitCancelled(()=>{h.forceCurrent="S-our"; })==="discarded"&&h.mainSignOuts>=1,"refreshed token of OUR session still recognised by session_id");

// ---- round 8d: signOut / revoke failures ----
h=harness({setDelay:1,signOutMode:"error-noclear"});
t(await h.commitCancelled()==="discarded","signOut returns an error → still discarded");
t(h.revokes[0]==="S-our","…our session was revoked server-side first");
t(h.mainSignOuts===2,"…local clear retried once, result verified");
t(h.ui.at(-1).loading===false&&/Вийти/.test(h.ui.at(-1).message||""),"…user told to sign out if our session is still local");
t(!h.ctl.busy,"…lock released");

h=harness({setDelay:1,signOutMode:"error-once"});
t(await h.commitCancelled()==="discarded"&&h.current===null&&h.mainSignOuts===2,"signOut error once → retry clears our session");
t(!h.ui.at(-1).message,"…no warning when the retry succeeded");

h=harness({setDelay:1,signOutMode:"throw"});
t(await h.commitCancelled()==="discarded"&&!h.ctl.busy,"signOut throws (network) → handled, lock released");

h=harness({setDelay:1,revokeFails:2});
t(await h.commitCancelled()==="discarded","server revoke fails (network) → discarded");
t(h.current===null,"…local session still cleared");
t(h.timers.some(x=>x.ms===W.REVOKE_RETRY_MS[0]),"…server revoke retry scheduled with backoff");
const rt=h.timers.find(x=>x.ms===W.REVOKE_RETRY_MS[0]); rt.fn(); await new Promise(r=>setTimeout(r,0));
t(h.timers.some(x=>x.ms===W.REVOKE_RETRY_MS[1]),"…second failure → next backoff step");
h.timers.find(x=>x.ms===W.REVOKE_RETRY_MS[1]).fn(); await new Promise(r=>setTimeout(r,0));
t(h.revokes.length===3&&h.revokeFails===0&&!h.timers.some(x=>x.ms===W.REVOKE_RETRY_MS[2]),"…third try succeeds, retries stop");

h=harness({exchangeDelay:1,revokeFails:1}); await h.ctl.start("google");
const pX=h.ctl.onCallback({nonce:h.nonce(),url:CB,type:"success"}); h.ctl.cancel(); h.release();
t(await pX==="discarded"&&h.sessions.length===0&&h.revokes[0]==="S-our"&&h.timers.length===1,"cancel during exchange: never installed, revoke retried after network error");

h=harness({setDelay:1}); h.readFails=99;
t(await h.commitCancelled()==="discarded","currentSessionId() fails → still discarded");
t(h.mainSignOuts===0,"…no blind sign-out when the current session can't be read");
t(/перевірити/.test(h.ui.at(-1).message||"")&&!h.ctl.busy,"…reported as UNKNOWN state (not as 'no session'), lock released");
t(h.revokes[0]==="S-our","…our session still revoked server-side by its own token");
h=harness({setDelay:1}); h.readFails=1;
t(await h.commitCancelled()==="discarded"&&/перевірити/.test(h.ui.at(-1).message||""),"single read failure is not treated as absence");

t(W.jwtSessionId(OUR)==="S-our"&&W.jwtSessionId("garbage")===null&&W.jwtSessionId("a.b.c")===null,"session_id parsing is defensive");

h=harness({setDelay:1}); await h.ctl.start("google");
const pF=h.ctl.onCallback({nonce:h.nonce(),url:CB,type:"success"});
await new Promise(r=>setTimeout(r,0)); h.releaseSet();
t(await pF==="signed-in"&&h.mainSignOuts===0&&h.current==="S-our"&&h.revokes.length===0,"uncancelled delayed commit signs in normally");
t(!h.ctl.busy,"lock released after a normal commit");

h=harness(); await h.ctl.start("google"); const nn=h.nonce(); h.nowv+=W.OAUTH_ATTEMPT_TTL_MS+1;
t(await h.ctl.onCallback({nonce:nn,url:CB,type:"success"})==="cancelled"&&h.sessions.length===0,"late callback after TTL rejected");
h=harness(); await h.ctl.start("google"); const nt=h.nonce(); h.timers[0].fn();
t(!h.ctl.busy&&h.ui.at(-1).loading===false,"timeout timer clears the attempt and loading");
t(await h.ctl.onCallback({nonce:nt,url:CB})==="ignored","callback after timeout ignored");
h=harness(); await h.ctl.start("google");
t(await h.ctl.onCallback({nonce:h.nonce(),url:"",type:"cancel"})==="cancelled"&&!h.ctl.busy,"user cancel clears state");
h=harness(); await h.ctl.start("google");
t(await h.ctl.onCallback({nonce:h.nonce(),url:"quotecraft://auth-callback#access_token=a",type:"success"})==="error"&&h.sessions.length===0,"tokens-in-fragment never become a session");
h=harness(); h.ctl.cancel(); t(h.ui.length===0,"cancel with nothing active changes nothing");
h=new (class{})(); // exceptions are handled:
const hx=harness(); hx.ctl=new W.NativeOAuthController({makeClient:()=>{throw new Error("boom")},post:()=>{},setSession:async()=>({error:null}),currentSessionId:async()=>null,signOutMainLocal:async()=>({error:null}),revokeSession:async()=>true,now:()=>0,setTimer:()=>0,clearTimer:()=>{}},s=>hx.ui.push(s));
t(await hx.ctl.start("google")==="failed"&&hx.ui.at(-1).loading===false&&!hx.ctl.busy,"exception while starting is handled");

// ---- real supabase-js PKCE client (the factory the page uses), fetch stubbed ----
const calls=[];
const origFetch=globalThis.fetch;
globalThis.fetch=async(url,init)=>{calls.push({url:String(url),body:init?.body?JSON.parse(init.body):null});
  const now=Math.floor(Date.now()/1000);
  return new Response(JSON.stringify({access_token:"aaa.bbb.ccc",token_type:"bearer",expires_in:3600,expires_at:now+3600,refresh_token:"rrr",
    user:{id:"00000000-0000-4000-8000-000000000001",aud:"authenticated",role:"authenticated",email:"t@example.com",app_metadata:{},user_metadata:{},created_at:"2026-12-10T00:00:00Z"}}),
    {status:200,headers:{"Content-Type":"application/json"}});};
const logs=[];const origLog=console.log,origWarn=console.warn,origErr=console.error;
console.log=console.warn=console.error=(...a)=>logs.push(a.map(String).join(" "));
const c=createPkceOAuthClient(W.newNonce());
const {data,error}=await c.auth.signInWithOAuth({provider:"google",options:{redirectTo:W.OAUTH_CALLBACK,skipBrowserRedirect:true}});
const au=new URL(data.url);
const ex=await c.auth.exchangeCodeForSession(CODE,{flowId:data.flowId});
const tok=calls.find(x=>x.url.includes("/token?grant_type=pkce"));
const again=await c.auth.exchangeCodeForSession(CODE,{flowId:data.flowId});
const foreign=await createPkceOAuthClient(W.newNonce()).auth.exchangeCodeForSession(CODE,{flowId:data.flowId});
console.log=origLog;console.warn=origWarn;console.error=origErr;globalThis.fetch=origFetch;
t(!error&&W.isPkceAuthorizeUrl(data.url)&&R.parseOAuthRequest("qc:oauth:"+"e".repeat(32)+":"+data.url),"real supabase-js URL passes both web and native checks");
t(au.searchParams.get("redirect_to")===W.OAUTH_CALLBACK,"redirect exactly the allow-listed callback");
t(!ex.error&&ex.data?.session?.refresh_token==="rrr"&&tok.body.auth_code===CODE,"code exchanged for a session");
t(createHash("sha256").update(tok.body.code_verifier).digest("base64url")===au.searchParams.get("code_challenge"),"verifier matches the S256 challenge");
t(again.error&&foreign.error,"verifier single-use; another attempt's client cannot exchange");
t(!logs.some(l=>l.includes(CODE)||l.includes(tok.body.code_verifier)||l.includes("rrr")||l.includes("aaa.bbb.ccc")),"no code / verifier / token in logs");

console.log(`round8: ${n} checks passed (shared web/native rules incl. encoded duplicates + S256 format; owner-only, origin & epoch re-check in the shell; parallel start; cancel during start/exchange; timeout; replay; exceptions; real PKCE round trip; no secrets logged)`);
