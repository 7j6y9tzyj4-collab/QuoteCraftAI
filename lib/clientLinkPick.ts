// 👤 Яке вже створене посилання «кабінет клієнта» можна видати знову. Чиста функція — тестується окремо.
// Правила (жодної автоматичної переприв'язки чи зіставлення за ім'ям):
//  • лише посилання з тим самим clientId; немає такого — створюється нове (з clientId);
//  • без clientId посилання не видається (кабінет без прив'язки до клієнта нічого не показує);
//  • посилання з чужим clientId, відкликані й прострочені — ніколи.
export type PortalRow={token:string;data?:{client?:string;clientId?:string}|null;revoked_at?:string|null;expires_at?:string|null};
export function pickPortalLink(rows:PortalRow[],clientId:string|null|undefined,_name:string,now=Date.now()):PortalRow|undefined{
  if(!clientId)return undefined;
  const live=rows.filter(r=>!r.revoked_at&&(!r.expires_at||new Date(r.expires_at).getTime()>now));
  return live.find(r=>r.data?.clientId===clientId);
}
