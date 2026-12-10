// tsx tests/unit/safeFetch.test.mjs — runs offline (local TLS server only)
import assert from "node:assert/strict";
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
// throwaway self-signed cert generated per run (no key material is committed)
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sf-"));const KEY=path.join(dir,"k.pem"),CRT=path.join(dir,"c.pem");
execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-keyout",KEY,"-out",CRT,"-days","1","-subj","/CN=test.example","-addext","subjectAltName=DNS:test.example"],{stdio:"ignore"});
const sf=await import("../../lib/safeFetch.ts");
const {assertPublicUrl,safeFetch,pinnedLookup,privateIp,requestOptions,_getOnceForTest}=sf;
let n=0;const ok=()=>{n++;};

// 1) URL / address rejections
const bad=["http://example.com/a.png","https://127.0.0.1/x","https://[::1]/x","https://localhost/x","https://169.254.169.254/latest/meta-data","https://user:pw@example.com/","https://example.com:8443/x","https://10.0.0.5/","https://printer.local/","https://a.localhost/","https://x.home.arpa/"];
for(const u of bad){await assert.rejects(()=>assertPublicUrl(u),undefined,u);ok()}
await assert.rejects(()=>assertPublicUrl("https://evil.com/x.ics",/(^|\.)google\.com$/),undefined,"allow-list");ok();
for(const ip of ["10.1.1.1","172.20.0.1","192.168.1.1","169.254.169.254","100.64.0.1","0.0.0.0","::1","fd00::1","fe80::1","::ffff:127.0.0.1","::ffff:10.0.0.1","64:ff9b::a00:1","2001:db8::1"]){assert.equal(privateIp(ip),true,ip);ok()}
for(const ip of ["8.8.8.8","142.250.190.78","2606:4700::1111"]){assert.equal(privateIp(ip),false,ip);ok()}

// 2) DNS rebinding: resolver answers public first, private second.
//    The socket's lookup is the ONLY resolution, so the private answer is never connected to.
{
  let calls=0;const rebind=async()=>{calls++;return calls===1?[{address:"93.184.216.34",family:4}]:[{address:"127.0.0.1",family:4}]};
  // old pattern would be: assertPublicUrl (call 1, public) then fetch (call 2, private) -> SSRF.
  await assertPublicUrl("https://rebind.test/",undefined,rebind);
  const lk=pinnedLookup(rebind);
  const r=await new Promise(res=>lk("rebind.test",{},(e,a)=>res({e,a})));
  assert.ok(r.e&&/private/.test(r.e.message),"second resolution (private) must be refused by the socket lookup");ok();
  // mixed answer set is refused entirely
  const mixed=async()=>[{address:"93.184.216.34",family:4},{address:"10.0.0.1",family:4}];
  const r2=await new Promise(res=>pinnedLookup(mixed)("m.test",{all:true},(e,a)=>res({e,a})));
  assert.ok(r2.e,"mixed public+private refused");ok();
  // all:true returns exactly the validated list
  const pub=async()=>[{address:"93.184.216.34",family:4},{address:"2606:2800:220:1::1",family:6}];
  const r3=await new Promise(res=>pinnedLookup(pub)("p.test",{all:true},(e,a)=>res({e,a})));
  assert.equal(r3.a.length,2);ok();
  const r4=await new Promise(res=>pinnedLookup(pub)("p.test",{family:6},(e,a,f)=>res({e,a,f})));
  assert.equal(r4.a,"2606:2800:220:1::1");assert.equal(r4.f,6);ok();
}

// 3) safeFetch end-to-end against a server reached via a rebinding name: no connection is made.
{
  let hits=0;
  const srv=https.createServer({key:fs.readFileSync(KEY),cert:fs.readFileSync(CRT)},(q,s)=>{hits++;s.end("secret")});
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));const port=srv.address().port;
  await assert.rejects(()=>safeFetch("https://test.example/x",{_resolve:async()=>[{address:"127.0.0.1",family:4}],_port:port}),/private/);ok();
  assert.equal(hits,0,"server must never be contacted");ok();

  // 4) TLS is preserved: same request options, only the lookup swapped to reach the local test server.
  const testLookup=(h,o,cb)=>{if(typeof o==="function")cb=o;o?.all?cb(null,[{address:"127.0.0.1",family:4}]):cb(null,"127.0.0.1",4)};
  const u=new URL("https://test.example/x");
  const opts=requestOptions(u,{});
  assert.equal(opts.servername,"test.example");assert.equal(opts.rejectUnauthorized,true);assert.equal(opts.agent,false);ok();
  // untrusted self-signed cert -> rejected
  await assert.rejects(()=>_getOnceForTest(u,{_port:port},{lookup:testLookup}),e=>/self.signed|certificate/i.test(e.message));ok();
  // trusted CA + right hostname -> works
  const got=await _getOnceForTest(u,{_port:port,_ca:fs.readFileSync(CRT)},{lookup:testLookup});
  assert.equal(got.buf.toString(),"secret");ok();
  // trusted CA but wrong hostname -> rejected (hostname verification on)
  await assert.rejects(()=>_getOnceForTest(new URL("https://other.example/x"),{_port:port,_ca:fs.readFileSync(CRT)},{lookup:testLookup}),e=>/altnames|hostname|does not match/i.test(e.message));ok();
  srv.close();
}
console.log(`safeFetch: ${n} checks passed (rejections, DNS-rebinding pinning, TLS verification)`);
