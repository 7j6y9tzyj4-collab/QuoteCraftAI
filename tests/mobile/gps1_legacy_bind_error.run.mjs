// GPS-1 R3: a read error during the first binding must never bind the old queue to someone who signs in later.
import assert from "node:assert/strict";
const SS=await import("./mocks/expo-secure-store.ts");
const P=await import("../../mobile/geoProtocol.ts");
const A="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",B="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
SS.store.set("qc_worker_token",A);
SS.store.set("qc_geo_queue",JSON.stringify([{id:"sid-A",event:"enter",at:"2026-12-15T13:50:00.000Z",lat:41.8,lng:-87.9,acc:10,eid:"legacy-0000000001"}]));
SS.fail.get.add("qc_geo_queue");SS.fail.get.add("qc_geo_queue_owner");     // the keychain fails at the first start
const posts=[];globalThis.fetch=async(u,i={})=>{posts.push({u:String(u),b:i.body?JSON.parse(i.body):null});return new Response('{"ok":true}',{status:200})};
const G=await import("../../mobile/geo.ts");            // app start: candidate = A (read once)
await G.bindLegacyQueue();
assert.equal(SS.store.has("qc_geo_queue_owner"),false,"binding not decided while the keychain fails");
await G.clearToken();await G.setToken(B);                  // A signs out, B signs in
SS.fail.get.clear();
await G.flushEvents();                                     // retries the binding with the SAME startup candidate
assert.equal(SS.store.get("qc_geo_queue_owner"),P.ownerKey(A),"old queue bound to A (the startup link), never to B");
assert.equal(posts.filter(p=>p.u.includes("/api/worker-geo")).length,0,"nothing sent under B");
assert.ok(SS.store.has("qc_geo_queue"),"old queue kept");
// GPS health shows it as another person's old queue
await G.reportGeoStatus("on");
const h=posts.find(p=>p.u.includes("/api/worker"))?.b?.health;
assert.equal(h?.legacy,"other_person","health reports the old queue as another person's");
console.log("GPS-1 old queue binding after a read error: 5 checks passed (bound to the startup link, not to a later sign-in, nothing sent, kept, reported)");
process.exit(0);
