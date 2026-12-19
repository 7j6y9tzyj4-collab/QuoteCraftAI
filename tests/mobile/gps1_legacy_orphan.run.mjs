// GPS-1: the old app's queue left by a signed-out old app is bound to nobody at the first start ("orphan")
// and is never sent under a link that signs in later. Separate process: binding runs once at module load.
import assert from "node:assert/strict";
const SS=await import("./mocks/expo-secure-store.ts");
SS.store.set("qc_geo_queue",JSON.stringify([{id:"sid-A",event:"enter",at:"2026-12-15T13:50:00.000Z",lat:41.8,lng:-87.9,acc:10,eid:"legacy-0000000001"}]));
const posts=[];globalThis.fetch=async(u,i={})=>{posts.push(String(u));if(String(u).includes("/api/worker")&&!String(u).includes("worker-geo"))globalThis.__lastWorkerBody=i.body;return new Response('{"ok":true}',{status:200})};
const G=await import("../../mobile/geo.ts");          // app start, nobody signed in
await G.bindLegacyQueue();
assert.equal(SS.store.get("qc_geo_queue_owner"),"orphan","no link at the first start → orphan");
SS.store.set("qc_worker_token","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");   // B signs in later
await G.flushEvents();
assert.equal(posts.filter(u=>u.includes("/api/worker-geo")).length,0,"orphan old queue is not sent under B");
assert.ok(SS.store.has("qc_geo_queue"),"…and not deleted");
await G.reportGeoStatus("on");
const rep=JSON.parse(globalThis.__lastWorkerBody||"null");
assert.equal(rep?.health?.legacy,"orphan","GPS health reports the orphan old queue");
console.log("GPS-1 old queue owner binding: 4 checks passed (orphan, not sent under another link, kept, shown in GPS health)");
process.exit(0);
