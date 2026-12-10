import {normName} from "./clients";
// Правила кабінету клієнта (чисті функції — тестуються окремо, tests/unit/round4.test.mjs).
export const sameClient=(a:string,b:string)=>normName(a)===normName(b);
/** чи належить запис (проєкт / естімейт / зміна) цьому кабінету.
 *  Посилання з clientId — лише записи з тим самим clientId.
 *  Старе посилання без clientId — лише записи без clientId з тим самим ім'ям: прив'язаний до клієнта запис
 *  через старе посилання не видно ніколи (навіть якщо клієнта видалили й створили іншого з таким самим ім'ям). */
export function belongs(rec:{client?:string;clientId?:string|null},who:{id:string|null;ambiguous:boolean},name:string){
  if(who.ambiguous)return false;
  if(who.id)return !!rec.clientId&&rec.clientId===who.id;
  return !rec.clientId&&sameClient(rec.client||"",name);
}
