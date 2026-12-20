// Long receipts: the AI gets the paper cropped at full resolution (tall ones in numbered strips), not the shrunk whole photo.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};
const R=readFileSync("app/api/parse-receipt/route.ts","utf8"),P=readFileSync("lib/parseReceiptAI.ts","utf8"),I=readFileSync("lib/receiptImage.ts","utf8"),S=readFileSync("components/PaymentsScreen.tsx","utf8");
ok(/maxDuration=60/.test(R),"route has a time limit");
ok(/Math\.max\(0,Math\.min\(4,Math\.floor\(Number\(body\?\.strips\)\|\|0\)\)\)/.test(R),"strips clamped 0..4");
ok(/parseReceiptAI\(photo,strips,dbg\)/.test(R),"strips passed on");
ok(/timeout:55000,maxRetries:0/.test(P),"OpenAI call ends before the function limit");
ok(P.includes("max_tokens:short?700:2000")&&P.includes('if(ch?.finish_reason==="length"){completion=await ask(true)'),"a run-away answer is retried short");
ok(/strips>1\?`Read this receipt\. It is ONE long receipt cut into \$\{strips\} strips/.test(P),"prompt explains the strips");
ok(/export async function aiReceiptPhoto/.test(I)&&/box=whiteBox\(img\)\|\|/.test(I),"crop by the white paper first");
ok(/ratio>2\.4\?Math\.max\(2,Math\.min\(4,/.test(I),"only tall receipts are cut, into 2-4 strips");
ok(/dataUrl\.length>limit&&q>0\.45/.test(I),"stays under the route's size limit");
ok((S.match(/await aiPhotoOf\(/g)||[]).length===2,"both scan paths use it");
ok((S.match(/if\(ai\.strips\)(d|j)\.box=null/g)||[]).length===2,"the AI's box of the strips is not used to crop the photo");
ok(/isPdf\(f\)\|\|\(clean&&!isScanPage\(f\)\)/.test(S)&&/const isScanPage=\(f:File\)=>\/\^scan-/.test(S),"scanner pages are read at full resolution too");
console.log(`long_receipt: ${n} checks passed`);
