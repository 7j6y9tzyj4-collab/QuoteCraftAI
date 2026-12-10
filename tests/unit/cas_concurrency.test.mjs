// Concurrency: two devices edit the same record from the same base at the same time. Both changes must survive.
import assert from "node:assert/strict";
const {casSave}=await import("../../lib/casCore.ts");
function fakeDb(){
  const rows=new Map(); let hook=null;
  const db={rows,setHook(f){hook=f},from(){return q()}};
  function q(){
    const st={op:"",filters:{},payload:null};
    const api={
      select(){if(!st.op)st.op="select";return api},
      insert(p){st.op="insert";st.payload=p;return run()},
      update(p){st.op="update";st.payload=p;return api},
      eq(k,v){st.filters[k]=v;return api},
      async maybeSingle(){const r=rows.get(st.filters.id);return {data:r?{data:structuredClone(r.data),revision:r.revision}:null,error:null}},
      then(res,rej){return run().then(res,rej)}
    };
    async function run(){
      if(st.op==="insert"){if(rows.has(st.payload.id))return {error:{code:"23505"}};rows.set(st.payload.id,{data:st.payload.data,revision:0});return {error:null}}
      if(st.op==="update"){
        if(hook){const h=hook;hook=null;await h()} // інший пристрій встигає записати між нашим читанням і записом
        const r=rows.get(st.filters.id);
        if(!r||r.revision!==st.filters.revision)return {data:[],error:null};
        r.data=st.payload.data;r.revision++;return {data:[{revision:r.revision}],error:null};
      }
      return {data:null,error:null};
    }
    return api;
  }
  return db;
}
const db=fakeDb();
const base={id:"c1",name:"Test Client",phone:"1",address:"A",updatedAt:"t0"};
db.rows.set("c1",{data:structuredClone(base),revision:0});
const phone={...base,phone:"773-000"};        // телефон міняє номер
const laptop={...base,address:"123 Test St"}; // ноутбук міняє адресу
db.setHook(async()=>{const r=await casSave(db,"user_clients","u",laptop,base);assert.equal(r.error,null)});
const r=await casSave(db,"user_clients","u",phone,base);
assert.equal(r.error,null);
const saved=db.rows.get("c1");
assert.equal(saved.data.phone,"773-000","phone edit lost");
assert.equal(saved.data.address,"123 Test St","laptop edit lost");
assert.equal(saved.revision,2);
// stale writer without fresh read cannot overwrite: update with old revision touches nothing
const stale=await db.from("x").update({data:{}}).eq("id","c1").eq("revision",0).select("revision");
assert.equal(stale.data.length,0);
console.log("CAS concurrency: both concurrent edits preserved, stale write rejected");
