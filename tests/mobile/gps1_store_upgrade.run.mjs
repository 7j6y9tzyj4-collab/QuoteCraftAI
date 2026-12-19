// S4: a phone that already has the GPS-1 queue from an earlier build (no `misses` column) keeps every row after the update.
import assert from "node:assert/strict";
const SQ=await import("./mocks/expo-sqlite.ts");
const d=await SQ.openDatabaseAsync("qc_geo_v1.db");
await d.execAsync(`CREATE TABLE outbox (rowid INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, eid TEXT NOT NULL, kind TEXT NOT NULL,
  seq REAL NOT NULL, body TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, fired_at INTEGER NOT NULL,
  fix_state TEXT, hold INTEGER NOT NULL DEFAULT 0, note TEXT);`);
await d.runAsync("INSERT INTO outbox (who,eid,kind,seq,body,attempts,next_at,state,created_at,fired_at) VALUES ('w','evt-old-000000001','fix',1,'{\"id\":\"sid-A\",\"event\":\"enter\",\"eid\":\"evt-old-000000001\"}',3,0,'pending',1,1)");
const S=await import("../../mobile/geoStore.ts");
const rows=await S.rows();
let n=0;
assert.deepEqual(rows.map(r=>[r.eid,r.attempts,r.misses]),[["evt-old-000000001",3,0]]);n++;
await S.reschedule(rows[0].rowid,4,5,"x",2);
assert.equal((await S.rows())[0].misses,2);n++;
console.log(`GPS-1 queue upgrade: ${n} checks passed (old queue kept, primary_missing counter added)`);
