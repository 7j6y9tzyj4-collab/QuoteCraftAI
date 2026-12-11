// tsx tests/unit/round8.test.mjs — round 8: native Sign in with Apple/Google uses Authorization Code + PKCE (S256),
// one-shot attempts bound to a nonce, strict callback structure on both sides of the bridge. Offline (fetch is stubbed).
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://uqzhhoknbfqzkqqmwmhc.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_test";
const W=await import("../../lib/nativeOAuth.ts");
const N=await import("../../mobile/oauthCallback.ts");
const {createPkceOAuthClient,SUPABASE_ORIGIN}=await import("../../lib/supabase.ts");
let n=0;const t=(c,m)=>{assert.ok(c,m);n++};
const CODE="3f1c2b9e-8a7d-4c6b-9e2f-1a2b3c4d5e6f";

// ---- web: callback must be exactly quotecraft://auth-callback?code=<code> ----
t(W.parseCallback(`quotecraft://auth-callback?code=${CODE}`).ok,"exact callback accepted");
t(W.parseCallback(`quotecraft://auth-callback/?code=${CODE}`).ok,"trailing slash tolerated");
for(const [u,why] of [
  ["quotecraft://auth-callback#access_token=a&refresh_token=b","implicit tokens in fragment"],
  [`quotecraft://auth-callback?code=${CODE}#access_token=a`,"code + fragment"],
  [`quotecraft://auth-callback?code=${CODE}&access_token=a`,"extra param"],
  [`quotecraft://auth-callback?code=${CODE}&code=${CODE}`,"duplicate code"],
  [`quotecraft://evil?code=${CODE}`,"other host"],
  [`quotecraft://auth-callback/x?code=${CODE}`,"other path"],
  [`quotecraft://user@auth-callback?code=${CODE}`,"userinfo"],
  [`https://auth-callback?code=${CODE}`,"other scheme"],
  [`quotecraftx://auth-callback?code=${CODE}`,"look-alike scheme"],
  ["quotecraft://auth-callback?code=<script>","bad code chars"],
  ["quotecraft://auth-callback","no params"],
]) t(!W.parseCallback(u).ok&&W.parseCallback(u).reason==="bad-url",why+" rejected");
t(W.parseCallback("").reason==="cancel","empty = cancel");
t(W.parseCallback("quotecraft://auth-callback?error=access_denied&error_description=User%20cancelled").reason==="provider-error","provider error surfaced");

// ---- web: the bridge result is accepted only for the active attempt, once, before timeout ----
const now=1_000_000;
t(W.claimAttempt(null,"a".repeat(32),now).reason==="no-attempt","unsolicited callback (no attempt) ignored");
const att={nonce:W.newNonce(),flowId:"flow_abcdef12",createdAt:now,used:false};
t(W.isNonce(att.nonce),"nonce is 32 hex");
t(W.claimAttempt(att,"0".repeat(32),now).reason==="wrong-attempt","foreign nonce ignored");
t(!att.used,"foreign nonce does not consume the attempt");
t(W.claimAttempt(att,att.nonce,now+1000)===null,"matching nonce claims the attempt");
t(W.claimAttempt(att,att.nonce,now+2000).reason==="used","replay of the same callback rejected");
const old={...att,used:false,createdAt:now};
t(W.claimAttempt(old,old.nonce,now+W.OAUTH_ATTEMPT_TTL_MS+1).reason==="expired","late callback (timeout) rejected");

// ---- native: request shape and exact callback ----
t(N.exactCallback(`quotecraft://auth-callback?code=${CODE}`)!=="","native: exact callback passed back");
for(const u of ["quotecraft://auth-callback#access_token=a&refresh_token=b",`quotecraft://auth-callback?code=${CODE}#x`,`quotecraft://auth-callback?code=${CODE}&x=1`,
  `quotecraft://auth-callbackX?code=${CODE}`,`quotecraft://auth-callback/?code=${CODE}`,`quotecraft://auth-callback?code=${CODE}&code=${CODE}`,"quotecraft://auth-callback?code=a b c d e f g"])
  t(N.exactCallback(u)==="","native rejects "+u.slice(0,60));
t(N.exactCallback("quotecraft://auth-callback?error=access_denied")!=="","native passes a provider error back (no tokens)");

// ---- real supabase-js PKCE client (the same factory the page uses), fetch stubbed ----
const calls=[];
globalThis.fetch=async(url,init)=>{calls.push({url:String(url),body:init?.body?JSON.parse(init.body):null});
  const now=Math.floor(Date.now()/1000);
  return new Response(JSON.stringify({access_token:"aaa.bbb.ccc",token_type:"bearer",expires_in:3600,expires_at:now+3600,refresh_token:"rrr",
    user:{id:"00000000-0000-4000-8000-000000000001",aud:"authenticated",role:"authenticated",email:"t@example.com",app_metadata:{},user_metadata:{},created_at:"2026-12-10T00:00:00Z"}}),
    {status:200,headers:{"Content-Type":"application/json"}});};
const nonce=W.newNonce();
const c=createPkceOAuthClient(nonce);
const {data,error}=await c.auth.signInWithOAuth({provider:"google",options:{redirectTo:W.OAUTH_CALLBACK,skipBrowserRedirect:true}});
t(!error&&data?.url,"authorize URL produced");
t(W.isFlowId(data.flowId),"PKCE flow id returned");
const au=new URL(data.url);
t(au.searchParams.get("code_challenge_method")?.toLowerCase()==="s256","PKCE S256");
t(au.searchParams.get("redirect_to")===W.OAUTH_CALLBACK,"redirect is exactly the allow-listed callback (no flow id appended)");
t(W.isPkceAuthorizeUrl(data.url,SUPABASE_ORIGIN),"page-side authorize URL check passes");
t(!W.isPkceAuthorizeUrl(data.url.replace("code_challenge_method=s256","code_challenge_method=plain"),SUPABASE_ORIGIN),"plain challenge rejected");
t(!W.isPkceAuthorizeUrl(data.url.replace(encodeURIComponent(W.OAUTH_CALLBACK),encodeURIComponent("https://evil.example")),SUPABASE_ORIGIN),"foreign redirect rejected");
t(N.parseOAuthRequest("qc:oauth:"+nonce+":"+data.url)?.nonce===nonce,"native accepts this request with its nonce");
t(N.parseOAuthRequest("qc:oauth:"+data.url)===null,"native rejects the old (nonce-less) message");
t(N.parseOAuthRequest("qc:oauth:"+nonce+":"+data.url.replace("code_challenge_method=s256","code_challenge_method=plain"))===null,"native rejects non-S256");
t(N.parseOAuthRequest("qc:oauth:"+nonce+":"+data.url.replace("uqzhhoknbfqzkqqmwmhc.supabase.co","evil.supabase.co"))===null,"native rejects another host");
t(N.parseOAuthRequest("qc:oauth:"+nonce+":"+data.url.replace(encodeURIComponent(W.OAUTH_CALLBACK),encodeURIComponent("quotecraft://auth-callback?x=1")))===null,"native rejects another redirect");
t(!/access_token|refresh_token/.test(data.url),"no tokens in the authorize URL");

const ex=await c.auth.exchangeCodeForSession(CODE,{flowId:data.flowId});
t(!ex.error&&ex.data?.session?.refresh_token==="rrr","code exchanged for a session");
const tok=calls.find(x=>x.url.includes("/token?grant_type=pkce"));
t(tok&&tok.body.auth_code===CODE,"exchange sends the one-time code");
const challenge=createHash("sha256").update(tok.body.code_verifier).digest("base64url");
t(challenge===au.searchParams.get("code_challenge"),"verifier matches the S256 challenge sent to the browser");
const again=await c.auth.exchangeCodeForSession(CODE,{flowId:data.flowId});
t(again.error,"the same code/verifier cannot be exchanged twice (verifier removed)");
const other=createPkceOAuthClient(W.newNonce());
const foreign=await other.auth.exchangeCodeForSession(CODE,{flowId:data.flowId});
t(foreign.error,"another attempt's client has no verifier for this flow");
t(typeof localStorage==="undefined"||!Object.keys(localStorage).some(k=>k.startsWith("qm-oauth")),"verifier never written to persistent storage");

console.log(`round8: ${n} checks passed (PKCE S256 code flow, exact callback both sides, nonce-bound one-shot attempts, timeout, replay, unsolicited callbacks)`);
