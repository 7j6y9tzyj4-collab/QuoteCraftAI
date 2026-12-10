import {normName} from "./clients";
// Правила кабінету клієнта (чисті функції — тестуються окремо, tests/unit/round4.test.mjs).
export const sameClient=(a:string,b:string)=>normName(a)===normName(b);
/** чи належить запис (проєкт / естімейт / зміна) цьому кабінету.
 *  Лише посилання з clientId і лише записи з тим самим clientId. Старі посилання без clientId нічого не показують
 *  автоматично — жодного зіставлення різних клієнтів за однаковим ім'ям (навіть коли обидва без clientId).
 *  Такі посилання власник прив'язує вручну (supabase/manual/pin_legacy_client_link.sql). */
export function belongs(rec:{client?:string;clientId?:string|null},who:{id:string|null;ambiguous:boolean},_name:string){
  if(who.ambiguous||!who.id)return false;
  return !!rec.clientId&&rec.clientId===who.id;
}
