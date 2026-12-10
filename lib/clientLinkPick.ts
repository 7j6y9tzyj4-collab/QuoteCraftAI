// 👤 Яке вже створене посилання «кабінет клієнта» можна видати знову. Чиста функція — тестується окремо.
// Правила (жодної автоматичної переприв'язки старих публічних посилань):
//  • є clientId → лише посилання з тим самим clientId; немає — створюємо нове;
//  • немає clientId (старий проєкт) → лише старе посилання без clientId з тим самим ім'ям; clientId йому НЕ дописуємо;
//  • посилання з чужим clientId, відкликані й прострочені — ніколи.
export type PortalRow={token:string;data?:{client?:string;clientId?:string}|null;revoked_at?:string|null;expires_at?:string|null};
const norm=(s:unknown)=>String(s||"").trim().toLowerCase().replace(/\s+/g," ");
export function pickPortalLink(rows:PortalRow[],clientId:string|null|undefined,name:string,now=Date.now()):PortalRow|undefined{
  const live=rows.filter(r=>!r.revoked_at&&(!r.expires_at||new Date(r.expires_at).getTime()>now));
  if(clientId)return live.find(r=>r.data?.clientId===clientId);
  return live.find(r=>!r.data?.clientId&&norm(r.data?.client)===norm(name));
}
