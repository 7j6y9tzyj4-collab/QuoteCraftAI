// Two mistakes the receipt reader keeps making (22.12.2026): a misread year, and a client's purchase filed as ours.
// Pure functions, no writes.

/** The AI misreads a faint year ("12/18/2016" for 2026). A date two or more calendar years back, or in the future,
 *  gets the latest year in which that day has already come. Last year's receipts are left as printed. */
export function fixReceiptYear(date:string,today:Date=new Date()):{date:string;/** the year as it was read, only when it was changed */yearWas?:number}{
  const s=String(date||"").trim();
  const us=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/),iso=s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!us&&!iso)return {date};
  const [y,m,d]=(us?[us[3],us[1],us[2]]:[iso![1],iso![2],iso![3]]).map(Number);
  // two days of tolerance: the server runs in UTC
  const limit=today.getTime()+2*864e5,at=(yy:number)=>new Date(yy,m-1,d,12);
  const real=(yy:number)=>{const x=at(yy);return x.getMonth()===m-1&&x.getDate()===d};
  const now=today.getFullYear();
  if(y>now-2&&at(y).getTime()<=limit)return {date};
  const yy=[now,now-1].find(c=>real(c)&&at(c).getTime()<=limit);
  if(!yy||yy===y)return {date};
  const p=(n:number)=>String(n).padStart(2,"0");
  return {date:us?`${p(m)}/${p(d)}/${yy}`:`${yy}-${p(m)}-${p(d)}`,yearWas:y};
}

/** Floor & Decor emails an "e-receipt" each time goods of a paid order are handed over. It carries the order number
 *  (SB…/RB…) and no card; the purchase itself has a transaction number and a card. Not a purchase. */
export const isOrderPickup=(r:{store?:string;receiptNo?:string;card?:string})=>
  /floor\s*(&|and)\s*decor/i.test(String(r.store||""))&&!String(r.card||"").trim()&&/^(SB|RB)\d{10,}$/i.test(String(r.receiptNo||"").replace(/[\s#-]/g,""));

/** paid with a card that is not one of the owner's (a client's card); unknown when the owner listed no cards */
export const isForeignCard=(card:string|undefined,mine:string[])=>/^\d{4}$/.test(String(card||""))&&mine.length>0&&!mine.includes(String(card));
