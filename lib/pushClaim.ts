// 🔔 Хто може записати push-токен Expo (iPhone) на свій акаунт. Чиста функція — тестується окремо.
// Токен Expo — це конкретний телефон. Перехопити чужий токен = отримувати чужі сповіщення,
// тому переписати запис іншого акаунта можна лише з того самого телефона (той самий хеш id пристрою).
export type ExpoRow={user_id:string;sub?:{expo?:string;device?:string}|null}|null;
export type ExpoDecision="insert"|"refresh"|"rebind"|"conflict";
export function expoClaim(existing:ExpoRow,uid:string,deviceHash:string):ExpoDecision{
  if(!existing)return "insert";
  if(existing.user_id===uid)return "refresh";
  const bound=existing.sub?.device||"";
  if(bound&&deviceHash&&bound===deviceHash)return "rebind"; // той самий телефон, інший акаунт (вийшов і зайшов іншим)
  return "conflict";
}
