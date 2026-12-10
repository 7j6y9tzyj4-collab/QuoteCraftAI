// Клієнти: один запис — ім'я, телефон, адреса; історія збирається з естімейтів і Оплат за clientId (старі записи без id — за однозначним ім'ям).
import type {SavedCalc} from "./calcTypes";
import type {Statement} from "./statement";
import {statementTotals} from "./statement";

export type Client={id:string;name:string;phone?:string;email?:string;address?:string;notes?:string;createdAt:string;updatedAt:string;
  /** огляди об'єкта (кімнати, фото, плани) */ surveys?:import("./survey").Survey[];
  /** одне посилання клієнту на всі його естімейти (/q/<token>) */ bundleToken?:string;
  /** 🎙 записані зустрічі: підсумок, обсяг робіт, питання, текст розмови */ meetings?:import("./meeting").Meeting[]};
export const normName=(s:string)=>String(s||"").trim().toLowerCase().replace(/\s+/g," ");
export const newClient=(name="",extra:Partial<Client>={}):Client=>({id:crypto.randomUUID(),name:name.trim(),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),...extra});
/** Клієнт за незмінним id. Якщо id задано, але такого клієнта немає (видалений) — null, ІНШОГО за ім'ям не підбираємо.
 *  Без id (старі записи) — за ім'ям, лише коли таке ім'я в списку одне. Перейменування клієнта не рве зв'язок. */
export const findClient=(clients:Client[],name:string,id?:string|null)=>{
  if(id)return clients.find(c=>c.id===id)||null;
  const n=normName(name);if(!n)return null;
  const hits=clients.filter(c=>normName(c.name)===n);
  return hits.length===1?hits[0]:null; // два клієнти з однаковим ім'ям — не вгадуємо
};
/** Поле вибору клієнта: на кого саме вказує введене ім'я (+ вибраний id).
 *  id збігається з клієнтом і ім'я не змінене → цей клієнт; інакше — за ім'ям, лише якщо таке ім'я одне.
 *  candidates > 1 → однакові імена: потрібен явний вибір, client = null. */
export function resolvePick(clients:Client[],value:string,id?:string|null):{client:Client|null;candidates:Client[]}{
  const n=normName(value);
  if(id){const c=clients.find(x=>x.id===id);if(c&&normName(c.name)===n)return {client:c,candidates:[c]}}
  const hits=n?clients.filter(c=>normName(c.name)===n):[];
  return {client:hits.length===1?hits[0]:null,candidates:hits};
}
/** чи належить запис (естімейт / Оплати) цьому клієнту: за clientId; запис без clientId — за ім'ям лише якщо ім'я однозначне */
export function belongsTo(c:Client,r:{client?:string;clientId?:string},clients?:Client[]){
  if(r.clientId)return r.clientId===c.id;
  const n=normName(c.name);if(!n||normName(r.client||"")!==n)return false;
  return !clients||clients.filter(k=>normName(k.name)===n).length===1;
}

// телефон у вигляді для посилань tel:/sms:
export const telHref=(p?:string)=>{const d=String(p||"").replace(/[^\d+]/g,"");return d?`tel:${d}`:""};
export const smsHref=(p?:string,body?:string)=>{const d=String(p||"").replace(/[^\d+]/g,"");return d?`sms:${d}${body?`&body=${encodeURIComponent(body)}`:""}`:""};
export const mapHref=(a?:string)=>a?.trim()?`https://maps.apple.com/?q=${encodeURIComponent(a.trim())}`:"";

// імена, які є в естімейтах / Оплатах, але ще не в списку клієнтів
export function missingClientNames(clients:Client[],calcs:SavedCalc[],statements:Statement[]):string[]{
  const have=new Set(clients.map(c=>normName(c.name)));
  const out=new Map<string,string>();
  for(const x of [...calcs.map(c=>c.client),...statements.filter(s=>!s.own).map(s=>s.client)]){
    const n=normName(x);if(n&&!have.has(n)&&!out.has(n))out.set(n,String(x).trim());
  }
  return [...out.values()];
}

/** Історія клієнта (естімейти, Оплати, гроші) — за clientId. Записи без clientId (старі) — лише якщо ім'я однозначне серед clients. */
export function clientHistory(c:Client,calcs:SavedCalc[],statements:Statement[],clients?:Client[]){
  const ests=calcs.filter(x=>belongsTo(c,x,clients)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  const sts=statements.filter(s=>!s.own&&belongsTo(c,s,clients)).sort((a,b)=>(b.updatedAt||"").localeCompare(a.updatedAt||""));
  const r2=(v:number)=>Math.round(v*100)/100;
  let paid=0,balance=0,materials=0,labor=0;
  for(const s of sts){const t=statementTotals(s);paid+=t.paid;balance+=t.balance;materials+=t.receipts;labor+=t.labor}
  return {ests,sts,paid:r2(paid),balance:r2(balance),materials:r2(materials),labor:r2(labor),earned:r2(paid-materials),quoted:r2(ests.reduce((a,e)=>a+(Number(e.total)||0),0))};
}
