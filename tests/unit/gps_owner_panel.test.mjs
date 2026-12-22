// PR #93: hours that wait although the project is already the active one — shown with a button, no project switch needed.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const {WaitingForProject,activeOf}=await import("../../components/GpsOwnerPanel.tsx");
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};
const el=(items,busy=false,onTake=()=>{})=>WaitingForProject({items,busy,onTake});
const html=(...a)=>renderToStaticMarkup(el(...a));
const items=[{id:"1",worker:"Andriy",date:"2026-12-21",hours:4},{id:"2",worker:"Andriy",date:"2026-12-22",hours:0.25}];
ok(html([])==="","nothing waits → nothing shown");
const h=html(items);
ok(h.includes("4.25 год")&&h.includes("Andriy · 12/21 · 4 год")&&h.includes("Зарахувати в цей проєкт"),"total, each entry and the button");
ok(/<button[^>]*disabled/.test(html(items,true))&&!/<button[^>]*disabled/.test(h),"disabled while saving");
let taps=0;const btn=React.Children.toArray(el(items,false,()=>taps++).props.children).find(c=>c.type==="button");btn.props.onClick();
ok(taps===1,"the button calls the action");
ok(activeOf([{id:"a",gpsPicks:["2026-12-20T00:00:00Z"]},{id:"b",gpsPicks:["2026-12-21T00:00:00Z"]}])==="b","the latest choice is the active one");
console.log(`gps owner panel: ${n} checks passed`);
