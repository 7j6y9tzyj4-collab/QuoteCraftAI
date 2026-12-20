// Text sent to the AI is cleaned first: no phones, emails, dollar amounts, street addresses or the client's name.
// Sizes and quantities (12x24, 85 sq ft, 3 doors, 30") stay: the AI needs them to check the scope.

const PHONE=/(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const EMAIL=/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
// $1,200 · $ 85.50 · 1200 dollars · 1 200 дол. · 300 usd · 1.2k$
const MONEY=/\$\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?[kK]\b)?(?:\s?[–—-]\s?\$?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?[kK]\b)?)?|\b\d+(?:[,\s]\d{3})*(?:\.\d+)?\s?[kK]?\s?(?:\$|usd\b|dollars?\b|bucks\b|дол(?:\.|ар\p{L}*)?|баксів|бакс\p{L}*)/giu;
const STREET="(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|ct|court|blvd|boulevard|way|pl|place|pkwy|parkway|cir|circle|ter|terrace|hwy|highway|trl|trail)";
// 15654 Centennial Ct · 6100 East Ave · 123 N. Main St., Apt 4
const ADDRESS=new RegExp(`\\b\\d{2,6}\\s+(?:[NSEW]\\.?\\s+)?(?:[A-Z0-9][\\w'.-]*\\s+){0,4}${STREET}\\b\\.?(?:,?\\s*(?:apt|unit|suite|#)\\s*[\\w-]+)?`,"gi");

const esc=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");

/** clean one text; `names` are the client's name(s): each whole name and each word of 3+ letters is replaced */
export function sanitizeText(input:unknown,names:string[]=[]):string{
  let s=String(input??"");
  if(!s)return "";
  s=s.replace(EMAIL,"[email]").replace(PHONE,"[phone]").replace(ADDRESS,"[address]").replace(MONEY,"[amount]");
  const parts=new Set<string>();
  for(const n of names){
    const t=String(n||"").trim();if(!t)continue;
    parts.add(t);
    for(const w of t.split(/[\s,&/+]+|\band\b|\bі\b|\bта\b/i))if(w&&w.length>=3)parts.add(w);
  }
  for(const p of [...parts].sort((a,b)=>b.length-a.length))
    s=s.replace(new RegExp(`(?<![\\p{L}\\d])${esc(p)}(?![\\p{L}\\d])`,"giu"),"[client]");
  return s.replace(/(?:\[client\][\s,&]*(?:and|і|та)?\s*)+\[client\]/giu,"[client]");
}

/** a topic of the program's own checks, for alreadyChecked: no numbers at all */
export function topicText(s:unknown):string{
  return String(s??"").replace(/\[(amount|phone|email|address)\]/g,"").replace(/\$?\d[\d,.]*/g,"").replace(/\s+/g," ").trim().slice(0,90);
}
