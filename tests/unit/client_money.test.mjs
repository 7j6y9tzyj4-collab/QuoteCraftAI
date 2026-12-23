// Client card: where the debt comes from and how much of the client's money is spent.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const {clientMoney,clientHistory}=await import("../../lib/clients.ts");
const {default:Card}=await import("../../components/ClientMoneyCard.tsx");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};
const S=(x)=>({id:"s",client:"A",clientId:"a",project:"P",labor:[{id:"l",description:"",amount:1000}],receipts:[],payments:[],crew:[{id:"me",name:"Я",rate:50,self:true},{id:"h",name:"Андрій",rate:35}],workLog:[],payouts:[],notes:"",updatedAt:"2026-12-22T00:00:00Z",...x});
const rc=(amount,x={})=>({id:"r"+amount,date:"12/20/2026",store:"Menards",items:"",amount,...x});
const pick=(m,...k)=>k.map(x=>m[x]);
const a=S({receipts:[rc(300),rc(-50)],payments:[{id:"p",date:"12/01/2026",amount:600}],workLog:[{id:"w",workerId:"h",date:"12/02/2026",hours:10},{id:"w2",workerId:"me",date:"12/02/2026",hours:10}],payouts:[{id:"o",workerId:"h",date:"12/03/2026",amount:200}],
  changes:[{id:"c1",no:1,title:"",status:"viewed",lines:[{id:"1",description:"",amount:400}],createdAt:""},{id:"c2",no:2,title:"",status:"accepted",lines:[{id:"2",description:"",amount:70}],createdAt:""}]});
const m=clientMoney([a]);
eq(pick(m,"work","matBilled","billed","paid","balance"),[1000,250,1250,600,650],"debt = work + materials − received");
eq(pick(m,"materials","helpersPaid","helpersOwed","spent","left","toCover"),[250,200,150,450,150,0],"a return lowers the spending; my own hours are not a cost; what is left covers the helper exactly");
eq(pick(m,"pending","pendingN"),[400,1],"only unconfirmed change orders");
eq(clientMoney([a]).balance,clientHistory({id:"a",name:"A",createdAt:"",updatedAt:""},[],[a]).balance,"same debt as the client list shows");
// a receipt from the helper's card, paid back in the payout, is counted once
const b=S({receipts:[rc(100,{paidBy:"Андрій"})],workLog:[{id:"w",workerId:"h",date:"12/02/2026",hours:10}],payouts:[{id:"o",workerId:"h",date:"12/03/2026",amount:450}]});
eq(pick(clientMoney([b]),"materials","helpersPaid","helpersOwed","spent"),[100,350,0,450],"helper's card receipt is not counted twice");
eq(pick(clientMoney([{...b,payouts:[]}]),"spent","helpersOwed"),[100,350],"not paid back yet: receipt spent, work owed");
// turnkey: materials are not billed but are spent
eq(pick(clientMoney([S({matMode:"included",receipts:[rc(300)]})]),"matBilled","balance","materials","left","toCover"),[0,1000,300,-300,300],"turnkey project");
eq(pick(clientMoney([a,b]),"spent","paid"),[900,600],"all projects of the client together");
const html=renderToStaticMarkup(React.createElement(Card,{m,quoted:5000}));
ok(html.includes("Разом потрачено")&&html.includes("$450.00")&&html.includes("$650.00")&&html.includes("$5,000.00"),"card shows spent, debt and the estimates note");
ok(!html.includes("Треба взяти")&&renderToStaticMarkup(React.createElement(Card,{m:clientMoney([a,b]),quoted:0})).includes("Вклав своїх грошей"),"shortage lines only when there is a shortage");
console.log(`client money: ${n} checks passed`);
