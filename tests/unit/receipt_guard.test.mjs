// Misread year, pickup of a paid order, a card that is not the owner's.
import assert from "node:assert/strict";
const G=await import("../../lib/receiptGuard.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const T=new Date(2026,11,22,21),J=new Date(2027,0,3,12);
eq(G.fixReceiptYear("12/18/2016",T),{date:"12/18/2026",yearWas:2016},"the real case");
eq(G.fixReceiptYear("2023-09-12",T),{date:"2026-09-12",yearWas:2023},"ISO");
eq(G.fixReceiptYear("12/18/2016",J),{date:"12/18/2026",yearWas:2016},"read in January → last December");
eq(G.fixReceiptYear("12/30/2027",J),{date:"12/30/2026",yearWas:2027},"future → last December");
for(const d of ["12/22/2026","12/23/2026","03/05/2025","","unclear","13/45/2016"])eq(G.fixReceiptYear(d,T),{date:d},`unchanged: ${d}`);
eq(G.fixReceiptYear("02/29/2016",T),{date:"02/29/2016"},"no such day in recent years → left as read");
const p=(x)=>G.isOrderPickup({store:"Floor & Decor",receiptNo:"RB013297613922978",...x});
eq([p({}),p({card:"8295"}),p({receiptNo:"1013204613928793"}),p({store:"Home Depot"})],[true,false,false,false],"pickup");
eq([G.isForeignCard("3671",["8295"]),G.isForeignCard("8295",["8295"]),G.isForeignCard("",["8295"]),G.isForeignCard("3671",[])],[true,false,false,false],"card");
console.log(`receipt guard: ${n} checks passed`);
