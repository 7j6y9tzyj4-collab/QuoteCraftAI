// PR D: the AI review checks scope only. No prices, sums or personal data reach it; it does not judge money.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const {sanitizeText,topicText}=await import("../../lib/aiSanitize.ts");
const {SYSTEM,reviewData}=await import("../../lib/calcReview.ts");
let n=0;const eq=(a,b,m)=>{assert.equal(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

// sanitizer
eq(sanitizeText("Call (630) 555-1234 or 630.555.1234"),"Call [phone] or [phone]");
eq(sanitizeText("mail sehar.a+x@gmail.com now"),"mail [email] now");
eq(sanitizeText("deposit $1,200, rest 3400 dollars, 500 дол., 2k$, 300 usd"),"deposit [amount], rest [amount], [amount], [amount], [amount]");
eq(sanitizeText("tile ~$3–5/sq ft (~$285–475), Range $800–1,000, door 56–60\""),"tile ~[amount]/sq ft (~[amount]), Range [amount], door 56–60\"","price ranges removed whole, size ranges kept");
eq(sanitizeText("at 15654 Centennial Ct, Orland Park"),"at [address], Orland Park");
eq(sanitizeText("6100 East Ave, Apt 4"),"[address]");
eq(sanitizeText("Sehar & Asad want matte; Asad likes it",["Sehar & Asad"]),"[client] want matte; [client] likes it");
for(const keep of ["Tile 12x24 85 sq ft","3 doors","niche 30\" wide","2 coats","4 x 3 PVC reducer","shower 60x32","9 ft ceiling"])eq(sanitizeText(keep),keep,"keeps sizes: "+keep);
eq(sanitizeText("Kalina tile",["Kal"]),"Kalina tile","short name parts (<3 letters) and inside words are not replaced");
eq(topicText("possibly missing: Waterproofing 85 sq ft $1,250"),"possibly missing: Waterproofing sq ft");

// prompt
ok(!/too low|market|cheap|underpric/i.test(SYSTEM.replace(/Never judge prices[^\n]*/,"")),"no price/market judgement asked");
ok(/Never judge prices, rates, discounts, totals or profit/.test(SYSTEM),"explicit ban");
ok(/alreadyChecked were already raised .* do not repeat them/.test(SYSTEM),"no repeats");
ok(/Suggest, never decide/.test(SYSTEM),"suggest only");
ok(/kind \('missing_scope', 'quantity_mismatch', 'sequence' or 'reminder'\)/.test(SYSTEM),"kinds");

// data sent: even if a client sends prices, they are dropped
const d=reviewData({project:"Sehar & Asad master bath at 15654 Centennial Ct",client:"Sehar & Asad",notes:"Deposit $2,000. Call 630-555-1234.",measurements:"floor 85 sq ft",
  totals:{labor:7000,total:9800},
  lines:[{name:"Install tile",qty:85,unit:"sq ft",difficulty:"normal",labor:1200,materials:300,finish:900,total:2400,note:"Asad wants 12x24, budget $3k",optional:false,customerSupplies:true}],
  alreadyChecked:["possibly missing: Waterproofing 85 sq ft","duplicate: Install toilet $250"]});
const js=JSON.stringify(d);
ok(!/labor|materials|finish|total/i.test(Object.keys(d.lines[0]).join(",")+Object.keys(d).join(",")),"no money fields: "+Object.keys(d.lines[0]));
ok(!/\$|2,000|3k|1250|7000|9800|630|Sehar|Asad|Centennial/i.test(js),"nothing private or money: "+js);
ok(/12x24/.test(js)&&d.lines[0].qty===85&&/85 sq ft/.test(d.measurements),"sizes kept");
eq(JSON.stringify(d.alreadyChecked),JSON.stringify(["possibly missing: Waterproofing sq ft","duplicate: Install toilet"]),"topics without numbers");

// route and UI
const R=readFileSync("app/api/calc-review/route.ts","utf8"),U=readFileSync("components/CalcEditBox.tsx","utf8"),A=readFileSync("components/QuoteCraftApp.tsx","utf8");
ok(/const data=reviewData\(b\)/.test(R)&&!/totals:b\?\.totals/.test(R),"route builds data itself");
ok(/sanitizeText\(lessonsPrompt\(/.test(R),"saved lessons cleaned too");
ok(/required:\["kind","level","line","text","fix"\]/.test(R),"answer schema has kind and line");
ok(!/labor:Math\.round|total:Math\.round|totals:/.test(U.slice(U.indexOf("async function check"),U.indexOf("async function check")+1200)),"client sends no sums");
ok(/Думка AI · /.test(U)&&/reminder:"нагадування"/.test(U),"shown as AI opinion with its type; old answers = reminder");
ok(/reviewChecked=useMemo/.test(A)&&A.indexOf("reviewChecked=useMemo")<A.indexOf("if(authLoading&&!user)"),"hook above early returns");
console.log(`pr_d_review: ${n} checks passed`);
