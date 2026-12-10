// Прибирає з тексту для логів секрети й особисті дані: токени посилань, JWT, ключі, email, телефони.
export function redact(x:unknown):string{
  const s=typeof x==="string"?x:(()=>{try{return JSON.stringify(x)}catch{return String(x)}})();
  return s
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g,"[jwt]")
    .replace(/\b(sk|pk|rk|whsec)_(live|test)?_?[A-Za-z0-9]{10,}/g,"[key]")
    .replace(/ExponentPushToken\[[^\]]+\]/g,"[push-token]")
    .replace(/\/(w|q)\/[0-9a-f-]{20,}/gi,"/$1/[token]")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,"[uuid]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,"[email]")
    .replace(/\+?\d[\d\s().-]{8,}\d/g,"[phone]");
}
