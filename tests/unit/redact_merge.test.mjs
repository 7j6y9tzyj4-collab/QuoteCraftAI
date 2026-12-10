import assert from "node:assert/strict";
const {redact}=await import("../../lib/redact.ts");
const s=redact("open https://quotemaister.com/w/6b9f75cb-a337-4102-9c84-e602db94d44b mail a.b@gmail.com tel (773) 957-7709 jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk ExponentPushToken[abc123] sk_live_ABCDEFGHIJKLMN");
for(const leak of ["6b9f75cb","a.b@gmail.com","957-7709","eyJhbGci","abc123","sk_live_ABCD"])assert(!s.includes(leak),"leak: "+leak);
const {merge3}=await import("../../lib/merge3.ts");
// concurrent edits of different fields both survive; a real conflict keeps the local change
const base={id:"1",a:1,b:1,items:[{id:"x",q:1},{id:"y",q:1}]};
const local={...base,a:2,items:[{id:"x",q:5},{id:"y",q:1}]};
const cloud={...base,b:3,items:[{id:"x",q:1},{id:"y",q:1},{id:"z",q:7}]};
const m=merge3(base,local,cloud);
assert.equal(m.a,2);assert.equal(m.b,3);assert.deepEqual(m.items.map(i=>i.id).sort(),["x","y","z"]);assert.equal(m.items.find(i=>i.id==="x").q,5);
// deletion on one side, untouched on other -> deleted; deleted locally but changed in cloud -> kept
assert.deepEqual(merge3({l:[{id:"p",v:1}]},{l:[]},{l:[{id:"p",v:1}]}).l,[]);
assert.equal(merge3({l:[{id:"p",v:1}]},{l:[]},{l:[{id:"p",v:2}]}).l.length,1);
console.log("redact + merge3: ok");
