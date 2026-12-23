// "On hold" statuses: only by hand; not counted as finished, scheduled or in progress.
import assert from "node:assert/strict";
const S=await import("../../lib/statement.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const s={id:"s",client:"A",project:"P",labor:[{id:"l",description:"",amount:100}],receipts:[],payments:[],notes:"",updatedAt:""};
eq([S.statementStatus(s),S.statementStatus(s,"2026-12-30")],["active","planned"],"automatic: as before");
for(const k of ["paused","approval"]){
  eq(S.statementStatus({...s,status:k}),k,`${k} set by hand`);
  eq(S.statementStatus({...s,status:k},"2026-12-30"),k,`${k} wins over the schedule`);
  eq(S.statementStatus({...s,status:k,payments:[{id:"p",date:"",amount:100}]}),k,`${k}: a full payment does not finish it by itself`);
}
eq(Object.keys(S.STATUS_META).filter(S.onHold),["approval","paused"],"on hold");
eq([S.STATUS_META.paused.label,S.STATUS_META.approval.label],["На паузі","Очікує погодження"],"names");
eq(S.statementStatus({...s,status:"nonsense"}),"active","an unknown status falls back to automatic");
console.log(`project status: ${n} checks passed`);
