// 👤 Яке вже створене посилання «кабінет клієнта» можна видати знову. Чиста функція — тестується окремо.
// Правила:
//  • посилання з clientId — лише того самого клієнта;
//  • старе посилання без clientId (за ім'ям) — лише якщо таке ім'я в акаунті НЕ має кількох клієнтів (0 або 1);
//    інакше створюємо нове, щоб старе посилання іншого клієнта з тим самим ім'ям не «переїхало»;
//  • відкликані й прострочені — ніколи.
export type PortalRow={token:string;data?:{client?:string;clientId?:string}|null;revoked_at?:string|null;expires_at?:string|null};
const norm=(s:unknown)=>String(s||"").trim().toLowerCase().replace(/\s+/g," ");
export function pickPortalLink(rows:PortalRow[],clientId:string|null|undefined,name:string,clientsWithName:number,now=Date.now()):PortalRow|undefined{
  const live=rows.filter(r=>!r.revoked_at&&(!r.expires_at||new Date(r.expires_at).getTime()>now));
  if(clientId){const own=live.find(r=>r.data?.clientId===clientId);if(own)return own}
  if(clientsWithName>1)return undefined;
  return live.find(r=>!r.data?.clientId&&norm(r.data?.client)===norm(name));
}
