// Що входить у резервну копію QuoteMaister. КОЖНА таблиця бази має бути тут: або копіюється, або з причиною, чому ні
// (tests/unit/backup.test.mjs звіряє список зі схемою — нова таблиця без рішення не пройде перевірку).
export type CopyRule={copy:true;/** unique order for paging */key:string[];/** rows by the user's worker links, not by user_id */byLinks?:true;
  /** the table may not exist yet (its migration is not applied) */optional?:true;/** columns left out of the copy */drop?:string[];/** rows without a user go to the common file */orphans?:true;/** no user at all: common file only */common?:true};
export type TableRule=CopyRule|{copy:false;why:string};
const CLEANING="K&V Cleaning: окрема програма з власною копією (bucket kvc-backups)";
export const TABLE_RULES:Record<string,TableRule>={
  user_prices:{copy:true,key:["user_id"]},user_calc_prices:{copy:true,key:["user_id"]},user_calc_estimates:{copy:true,key:["id"]},
  user_statements:{copy:true,key:["user_id"]},user_settings:{copy:true,key:["user_id"]},user_clients:{copy:true,key:["id"]},user_note_templates:{copy:true,key:["user_id"]},
  estimates:{copy:true,key:["id"]},shared_quotes:{copy:true,key:["token"]},shared_quote_versions:{copy:true,key:["id"]},site_leads:{copy:true,key:["id"]},
  worker_links:{copy:true,key:["token"]},worker_inbox:{copy:true,key:["id"]},
  // точні координати телефону в копію не кладемо; відстань, час і години — кладемо
  worker_shifts:{copy:true,key:["id"],drop:["start_lat","start_lng","end_lat","end_lng"]},
  worker_gaps:{copy:true,key:["id"]},worker_geo_events:{copy:true,key:["token","eid"],byLinks:true},
  mail_receipts:{copy:true,key:["id"]},shop_items:{copy:true,key:["id"]},scan_inbox:{copy:true,key:["token"]},
  stripe_payments:{copy:true,key:["id"]},stripe_events:{copy:true,key:["id"],common:true},
  calc_lessons:{copy:true,key:["id"]},feedback:{copy:true,key:["id"],orphans:true},ai_usage:{copy:true,key:["month"],orphans:true},
  geo_settings:{copy:true,key:["id"],optional:true},geo_mode_log:{copy:true,key:["id"],optional:true},
  app_secrets:{copy:false,why:"секретні ключі: у копію не кладемо, після втрати створюються нові"},
  push_subs:{copy:false,why:"ключі пристроїв для сповіщень: телефон реєструється знову сам"},
  scan_devices:{copy:false,why:"ключі доступу пристроїв: прив'язуються знову"},
  geo_cache:{copy:false,why:"кеш координат адрес: рахується знову"},
  i18n:{copy:false,why:"кеш перекладів: створюється знову"},
  rate_hits:{copy:false,why:"лічильник частоти запитів"},
  kvc_teams:{copy:false,why:CLEANING},kvc_members:{copy:false,why:CLEANING},kvc_leads:{copy:false,why:CLEANING},kvc_jobs:{copy:false,why:CLEANING},
  kvc_expenses:{copy:false,why:CLEANING},kvc_push_subs:{copy:false,why:CLEANING},
};
export const COPY_TABLES=Object.entries(TABLE_RULES).filter((e):e is [string,CopyRule]=>e[1].copy);

// «Скачати резервну копію» з телефона: те, що користувач може прочитати сам (решта — лише в нічній копії)
export const BACKUP_TABLES=["user_prices","user_calc_prices","user_calc_estimates","user_statements","user_settings","shared_quotes","user_note_templates","estimates","site_leads","user_clients","worker_links","worker_inbox","mail_receipts"] as const;

// шляхи фото у bucket receipts (чеки з Оплат + фото заявок із сайту)
export function photoPathsOf(tables:Record<string,any[]>):string[]{
  const out=new Set<string>();
  for(const row of tables.user_statements||[])for(const s of (row?.statements||[]))for(const r of (s?.receipts||[]))if(r?.photoPath)out.add(String(r.photoPath));
  for(const row of tables.site_leads||[])for(const p of (row?.photos||[]))if(p)out.add(String(p));
  return [...out];
}

export const chicagoDate=(d=new Date())=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Chicago"}).format(d); // YYYY-MM-DD
