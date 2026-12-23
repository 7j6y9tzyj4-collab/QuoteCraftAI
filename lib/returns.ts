// ↩ Store returns: never filed by the program on its own — the owner picks the project (22.12.2026).
// The program only SUGGESTS where the material was bought. Pure functions, no writes.
import {statementStatus,OWN_ID,type Receipt,type Statement} from "./statement";
import {normNo,normStore,normDate} from "./receiptBatch";

/** the email itself says it is a refund ("Your refund…", "Return receipt"); store policy words do not count */
export function refundSubject(subject:string):boolean{
  const s=String(subject||"").replace(/\breturns?\s+(policy|policies|center|window)\b|\b(easy|free|no|hassle[- ]free)\s+returns?\b/gi," ");
  return /\b(refund(ed|s)?|returned|return)\b/i.test(s);
}
export type ReturnCheck={ret:boolean;/** not sure: it refers to an original purchase but the total is positive */doubt:boolean;amount:number};
/** is this receipt a return, and its signed amount */
export function returnCheck(r:{amount:number;origReceiptNo?:string},subject=""):ReturnCheck{
  const a=Number(r.amount)||0;
  if(a<0)return {ret:true,doubt:false,amount:a};
  if(a>0&&refundSubject(subject))return {ret:true,doubt:false,amount:-a};
  return {ret:false,doubt:a>0&&normNo(r.origReceiptNo).length>=6,amount:a};
}
const codesOf=(s?:string)=>new Set(String(s||"").toLowerCase().split(/\s+/).filter(x=>x.replace(/\D/g,"").length>=5));
const nameOf=(s:Statement)=>s.own?"Мої витрати":`${s.client||"Без імені"}${s.project?` — ${s.project}`:""}`;
export type ReturnHint={sid:string;rid:string;reason:string};
/** where the returned material was bought: the original receipt's number, else the same product codes in the same store.
 *  Two projects fit equally → no suggestion. */
export function returnHint(list:Statement[],r:{date?:string;store?:string;codes?:string;origReceiptNo?:string}):ReturnHint|null{
  const no=normNo(r.origReceiptNo);
  if(no.length>=6)for(const s of list){const o=(s.receipts||[]).find(x=>(Number(x.amount)||0)>0&&normNo(x.receiptNo)===no);
    if(o)return {sid:s.id,rid:o.id,reason:`куплено за чеком від ${o.date} у «${nameOf(s)}»`}}
  const mine=codesOf(r.codes),st=normStore(r.store||""),d=normDate(r.date||"");
  if(!mine.size||!st)return null;
  const best=new Map<string,{n:number;o:Receipt}>();
  for(const s of list)for(const o of s.receipts||[]){
    const os=normStore(o.store);
    if((Number(o.amount)||0)<=0||!o.codes||!os||!(os===st||os.includes(st)||st.includes(os)))continue;
    if(d&&normDate(o.date)>d)continue;
    const theirs=codesOf(o.codes);let n=0;for(const c of mine)if(theirs.has(c))n++;
    const b=best.get(s.id);if(n&&(!b||n>b.n||(n===b.n&&normDate(o.date)>normDate(b.o.date))))best.set(s.id,{n,o});
  }
  const top=[...best].sort((a,b)=>b[1].n-a[1].n);
  if(!top.length||(top[1]&&top[1][1].n===top[0][1].n))return null;
  const s=list.find(x=>x.id===top[0][0])!;
  return {sid:s.id,rid:top[0][1].o.id,reason:`такий товар куплено ${top[0][1].o.date} у «${nameOf(s)}»`};
}
/** projects to choose from: the suggested one first (also when finished), then the open ones, own expenses last */
export function returnTargets(list:Statement[],suggest?:string|null):Statement[]{
  const s=list.find(x=>x.id===suggest);
  const rest=list.filter(x=>x.id!==suggest);
  return [...(s?[s]:[]),...rest.filter(x=>!x.own&&x.id!==OWN_ID&&statementStatus(x)!=="done"),...rest.filter(x=>x.own||x.id===OWN_ID)];
}
export const targetLabel=nameOf;
