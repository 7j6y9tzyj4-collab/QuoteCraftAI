// ↩ Returns by email on the REAL receipts-mail route + lib/mailAssign.ts: never filed automatically; purchases unchanged.
import assert from "node:assert/strict";
const M=await import("./mocks/supabaseAdmin.ts");const P=await import("./mocks/push.ts");const A=await import("./mocks/parseReceiptAI.ts");
const R=await import("../../app/api/receipts-mail/route.ts");const {NextRequest}=await import("next/server");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};
const U="owner-uid-000000000000000000",KEY="11111111-1111-4111-8111-111111111111";
const d=new Date(Date.now()-864e5),iso=d.toLocaleDateString("sv-SE"),us=`${iso.slice(5,7)}/${iso.slice(8,10)}/${iso.slice(0,4)}`;
const st=(id,client,project,receipts=[])=>({id,client,project,labor:[{id:"l",description:"x",amount:100}],receipts,payments:[],crew:[],workLog:[]});
function world(){M.reset(true);P.pushes.length=0;A.read.text=null;A.read.pdf=null;
  M.db.t.user_settings=[{user_id:U,mail_key:KEY,schedule:[{sid:"master",client:"Sehar",start:iso,days:1,sat:true}]}];
  M.db.t.user_statements=[{user_id:U,statements:[st("master","Sehar","Master"),st("chris","Chris","Kitchen",[{id:"r1",date:us,store:"Home Depot",amount:134.51,receiptNo:"H1234-55667",codes:"1002345 887766",items:"Ditra"}])]}];
  M.db.t.user_calc_estimates=[];M.db.t.mail_receipts=[]}
let id=0;const mail=async(b)=>{const r=await R.POST(new NextRequest("http://x/api/receipts-mail",{method:"POST",body:JSON.stringify({key:KEY,id:"m"+(++id),from:"a@homedepot.com",subject:"Your receipt",html:"<p>x</p>",...b})}));eq(r.status,200,"200");return {j:await r.json(),row:M.db.t.mail_receipts.at(-1)}};
const pdf="A".repeat(400);
// a Sunday has no scheduled work: the schedule rule is tested only on other days
const sunday=new Date(iso+"T12:00:00").getDay()===0;
{ // purchase: as before
  if(!sunday){world();A.read.text={date:us,store:"Home Depot",total:50,items:"Drywall"};const {row}=await mail({});eq([row.status,row.sid],["auto","master"],"purchase by schedule → automatic, as before")}
  world();A.read.text={date:us,store:"Home Depot",total:50,items:"Drywall",job:"Chris"};const {row}=await mail({});eq([row.status,row.sid],["auto","chris"],"purchase with a job name → automatic, as before");
  ok(!("ret" in row.payload),"no return mark");
}
{ // a return: same schedule and even a job name → the owner is asked
  world();A.read.text={date:us,store:"Home Depot",total:-54.98,items:"Return: MDF",job:"Chris"};const {row}=await mail({});
  eq([row.status,row.sid,row.suggest,row.payload.amount],["review",null,"chris",-54.98],"return → review, only a suggestion");
  ok(/Повернення/.test(P.pushes[0].title)&&/Куди зарахувати/.test(P.pushes[0].body),"the owner is asked");
  world();A.read.text={date:us,store:"Home Depot",total:-54.98,items:"Return: MDF"};const r2=(await mail({})).row;
  eq([r2.status,r2.sid,r2.suggest],["review",null,null],"nothing to go by → asked without a suggestion (the schedule is not used)");
}
{ // a refund email read with a plus sign
  world();A.read.text={date:us,store:"Home Depot",total:54.98,items:"MDF",job:"Chris"};const {row}=await mail({subject:"Your refund from The Home Depot"});
  eq([row.status,row.sid,row.payload.amount],["review",null,-54.98],"refund by the subject → minus, asked");ok(/сума з мінусом/.test(row.reason),"and says so");
}
{ // the return carries the number of the ORIGINAL purchase: not a duplicate of it
  world();A.read.pdf={date:us,store:"Home Depot",total:-134.51,receipt_no:"H1234-55667",orig_receipt_no:"H1234-55667",codes:"1002345",items:"Ditra"};const {row}=await mail({pdf});
  eq([row.status,row.suggest],["review","chris"],"same number, opposite sign → asked, suggests the project of the purchase");ok(/куплено за чеком/.test(row.reason),"reason names the purchase");
  // the same return already filed → not asked twice
  M.db.t.user_statements[0].statements[0].receipts.push({id:"x",date:us,store:"Home Depot",amount:-134.51});
  const again=(await mail({pdf})).row;eq(again.status,"skipped","a return already filed is a duplicate");
}
{ // refers to an original receipt but the total is positive → checked by the owner
  world();A.read.pdf={date:us,store:"Home Depot",total:20,orig_receipt_no:"H9999-11111",items:"x",job:"Chris"};const {row}=await mail({pdf});
  eq([row.status,row.payload.amount],["review",20],"doubtful → review, amount as printed");ok(/схоже на повернення/.test(row.reason),"warned");
}
{ // Floor & Decor hands over goods of a paid order: an e-receipt with the order number and no card
  const fd={from:"no-reply@flooranddecor.com",subject:"Your e-Receipt is Enclosed"};
  world();A.read.text={date:us,store:"Floor & Decor",total:132.89,receipt_no:"SB013297613922977",items:"Tile",job:"Chris"};const a=(await mail(fd)).row;
  eq([a.status,a.sid],["skipped",null],"pickup of a paid order → never filed");ok(/не покупка/.test(a.reason),"and says why");eq(P.pushes.length,0,"no push");
  world();A.read.text={date:us,store:"Floor & Decor",total:239.64,receipt_no:"1013605613967543",card_last4:"8295",items:"Tile",job:"Chris"};eq((await mail(fd)).row.status,"auto","a real purchase there is filed as before");
}
{ // the owner's cards are listed: a client's card is asked about, his own is filed as before
  const buy=async(card,cards)=>{world();M.db.t.user_settings[0].company=cards?{cards}:null;A.read.text={date:us,store:"Home Depot",total:50,items:"Tile",job:"Chris",card_last4:card};return (await mail({})).row};
  const c=await buy("3671","7416, 8295");eq([c.status,c.sid,c.suggest],["review",null,"chris"],"a card that is not his → asked");ok(/3671 не твоя/.test(c.reason)&&/не твоя/.test(P.pushes[0].body),"names the card");
  eq((await buy("8295","7416, 8295")).status,"auto","his card → automatic");
  eq((await buy("","7416, 8295")).status,"auto","no card read → automatic, as before");
  eq((await buy("3671","")).status,"auto","no cards in the profile → as before");
}
{ // the owner marked the projects he worked on that day (GPS): several → he is asked, even with a client name on the receipt; one → it
  const day=async(ids,job)=>{world();const L=M.db.t.user_statements[0].statements;L.push(st("bonus","Sehar","Bonus"));for(const s of L)if(ids.includes(s.id))s.gpsDays=[iso];
    A.read.text={date:us,store:"Home Depot",total:50,items:"Tile",job};return (await mail({})).row};
  const two=await day(["master","bonus"],"sehar");eq([two.status,two.sid],["review",null],"two projects that day → asked");ok(/кілька проєктів/.test(two.reason),"says why");
  const one=await day(["bonus"],"sehar");eq([one.status,one.sid],["auto","bonus"],"one project that day → it");
  const other=await day(["master","bonus"],"Chris");eq([other.status,other.sid],["auto","chris"],"a job name of another client still decides");
}
console.log(`receipts-mail returns: ${n} checks passed`);process.exit(0);
