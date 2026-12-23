import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {loadLink,workerView,ownerView,type WorkerLink,type WorkerView} from "@/lib/workerView";
import {selfLive} from "@/lib/linkGuard";
import {geocode} from "@/lib/geo";
import {sendPush,sendWorkerPush} from "@/lib/push";
import {rateCheck} from "@/lib/rateLimit";
import {deviceHash,parseFix,arrivalCheckDist,bindOutcome,finishConfirmed,enterDecision,exitDecision,isSiblingExit,SIBLING_EXIT_MS,eventTime,isLate,exitInsideDist,distM,MAX_ACC_M,MAX_FIX_AGE_MS,type DistFix,type Arrival} from "@/lib/geoCheck";
import {appInfo,isReliable,parseDistFix,decideV2,confirmV2,legacyEnterGate,resolveHeld,HELD,systemRadius,pickZones,v2Diag,FINAL_CONFIRM,shiftCovers,type ShiftSpan,type Zone} from "@/lib/geo-core";
import {geoSetup,writeV2} from "@/lib/geoServer";
import {REVIEW_SENT} from "@/lib/geoReview";
import {askSplitAfterClose} from "@/lib/gpsSplit";
import {gapWindow,otherShifts,ownerTravelOn,answerGap} from "@/lib/gpsGaps";
import {decideFor,pickForShift,RetryLater} from "@/lib/gpsPick";

export const runtime="nodejs";
export const maxDuration=30;

// 📍 Геозони для застосунку помічника: телефон сам повідомляє «зайшов / вийшов» з об'єкта.
// GET  ?token=…                → зони (одна на адресу; id = sid-и проєктів за цією адресою)
// POST {token,id,event,at}     → enter: почати зміну · exit: закінчити й записати години у вхідні власника
const RADIUS=120;          // м: будинок + двір + машина біля дому
const REJOIN_MIN=20;       // вийшов і повернувся швидше — це та сама зміна (до машини, по матеріал)
const MIN_VISIT_MIN=10;    // коротше — проїздом, годин не пишемо
const MAX_SHIFT_H=16;
const n=(s:string)=>String(s||"").trim().toLowerCase();
const dtm=(iso:string)=>new Date(iso).toLocaleString("en-US",{timeZone:"America/Chicago",month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit"});
const tm=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});

async function coords(address:string){
  const key=n(address);if(key.length<5)return null;
  const {data}=await supabaseAdmin.from("geo_cache").select("lat,lng").eq("address",key).maybeSingle();
  if(data)return data.lat==null?null:{lat:data.lat as number,lng:data.lng as number};
  const g=await geocode(address);
  await supabaseAdmin.from("geo_cache").upsert({address:key,lat:g?.lat??null,lng:g?.lng??null});
  return g;
}
/** адреси об'єктів помічника → групи проєктів за однією адресою */
function groups(v:WorkerView){
  const m=new Map<string,{address:string;sids:string[]}>();
  for(const p of v.projects){const k=n(p.address);if(k.length<5)continue;const g=m.get(k)||{address:p.address,sids:[]};g.sids.push(p.sid);m.set(k,g)}
  return [...m.values()];
}
/** з кількох проєктів за адресою — ОДНЕ правило для всіх шляхів (lib/gpsPick.ts): активний проєкт на момент події →
 *  рівно один у графіку того дня → інакше години чекають вибору власника (pick). Зміна тримає перший проєкт лише технічно. */
async function pickSid(link:WorkerLink,v:WorkerView,sids:string[],at:number,opening=false){
  const holder=v.projects.find(p=>sids.includes(p.sid))?.sid||sids[0];
  const d=await decideFor({userId:link.user_id,worker:link.self?null:link.worker,sid:holder,t:at,sibs:sids});
  // opening a shift at a shared address while the choice can not be read: no shift on a technical project — the phone
  // repeats the same event (503) and it is decided once the data can be read
  if(opening&&d.readFailed&&sids.length>1)throw new RetryLater();
  return {sid:d.sid,ambiguous:!!d.pick,pick:d.pick,dec:d};
}
/** projects at the same address as this one */
const siblings=(v:WorkerView,sid:string)=>groups(v).find(g=>g.sids.includes(sid))?.sids||[sid];

export async function GET(req:NextRequest){
  const link=await loadLink(String(req.nextUrl.searchParams.get("token")||""),"gps");
  if(!link)return NextResponse.json({error:"bad link"},{status:404});
  const app=appInfo({appVersion:req.nextUrl.searchParams.get("appVersion")});
  // GPS-7a: the owner's self link exists only for the new protocol; its zones are the owner's own sites
  if(link.self&&!app.version)return NextResponse.json({error:"app update required"},{status:426});
  const v=(link.self?await ownerView(link):await workerView(link)) as WorkerView;
  // OLD app (no appVersion): exactly the old answer — the old radius, the old zone count. Its own in-zone check uses this radius,
  // so changing it would change real hours.
  if(!app.version){
    const regions:{id:string;lat:number;lng:number;radius:number}[]=[];
    for(const g of groups(v).slice(0,20)){
      const c=await coords(g.address);
      if(c)regions.push({id:g.sids.join(","),lat:c.lat,lng:c.lng,radius:RADIUS});
    }
    return NextResponse.json({regions});
  }
  // NEW app: mode + parameters from the server (switchable without reinstalling); zones ordered by today's schedule, ≤ 18 (iOS limit 20 per app)
  const g=await geoSetup(link.user_id,link.token);
  const sys=systemRadius({mode:g.mode,params:g.params,legacyRadius:RADIUS,shadowOuter:g.shadowOuter});
  const todaySids=new Set(v.today.map(j=>j.sid).filter(Boolean) as string[]);
  // a zone's id and the list order must not depend on the order of projects or on the time of day: the phone restarts its
  // zones whenever the list changes, and iOS then reports every zone again (false "left" from far sites)
  const {zones,dropped}=pickZones(groups(v).map(x=>({...x,id:[...x.sids].sort().join(","),today:x.sids.some(sid=>todaySids.has(sid))})),Date.now(),g.mode==="off"?20:g.params.maxZones);
  const regions:{id:string;lat:number;lng:number;radius:number}[]=[];
  for(const z of zones){
    const c=await coords(z.address);
    if(c)regions.push({id:z.id,lat:c.lat,lng:c.lng,radius:sys});
  }
  regions.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const p=g.mode==="off"?{...g.params,freshMs:MAX_FIX_AGE_MS,maxAccM:MAX_ACC_M}:g.params;
  return NextResponse.json({regions,mode:g.mode,delivery:g.mode==="off"?"with_fix":"two_step",domain:g.domain,legacyRadius:RADIUS,zonesDropped:dropped,
    params:{radius:p.radius,outer:p.outer,dwellMinSec:p.dwellMinSec,dwellMaxSec:p.dwellMaxSec,freshSec:Math.round(p.freshMs/1000),maxAccM:p.maxAccM}});
}

/** Закрити зміну атомарно (одна транзакція: зміна + запис годин) і лише раз: повторна подія нічого не дублює. */
async function closeShift(id:string,endIso:string,hours:number|null,inbox:Record<string,unknown>|null):Promise<boolean>{
  const {data,error}=await supabaseAdmin.rpc("close_shift",{p_shift:id,p_end:endIso,p_hours:hours,p_inbox:inbox});
  if(error)throw error;
  return data===true;
}
/** GPS 2.0 (new app): departures inside this shift that were never confirmed by a position — the phone said "left",
 *  then "arrived" again. Whether the person really left (and for how long) is unknown, so the shift is not credited
 *  automatically: the owner gets both possible readings with the exact times. Old-app shifts never have these. */
const DOUBTFUL_EXIT=["exit_awaiting_fix","exit_needs_review","exit_superseded_by_return"];
/** A read error is NEVER "no doubtful departures" (S1): it throws → the request fails (500), the event is released
 *  and the phone retries it with the same eid. Only a database without the GPS-1s columns (code 42703, before the
 *  migration) means "the new protocol is off" → none. No row limit is applied before filtering by project. */
const SCAN_MAX=2000;
const missingColumn=(e:unknown)=>String((e as {code?:string}|null)?.code||"")==="42703";
const ACCEPTED_ENTER=/^(started|rejoined|already on site)$|_resolved_(started|rejoined|already on site)$/;
async function doubtfulExits(token:string,sid:string,fromIso:string,toIso:string){
  const {data,error}=await supabaseAdmin.from("worker_geo_events").select("eid,at,decision,reason,assignment_ref").eq("token",token).eq("event","exit")
    .in("decision",DOUBTFUL_EXIT).gt("at",fromIso).lt("at",toIso).order("at",{ascending:true}).limit(SCAN_MAX);
  if(error){if(missingColumn(error))return [];throw new Error("doubtful exits read failed")}
  if((data||[]).length>=SCAN_MAX)throw new Error("doubtful exits: too many rows");
  const onSite=(ref?:string|null)=>!!ref&&ref.split(",").includes(sid);
  const rows=((data||[]) as {eid:string;at:string;decision:string;reason?:string|null;assignment_ref?:string|null}[]).filter(r=>onSite(r.assignment_ref));   // only exits recorded for THIS project (an exit from another site never touches this shift)
  if(!rows.length)return [];
  // the return = the first ACCEPTED arrival on THIS project after the exit (S3): an arrival elsewhere, rejected or still unconfirmed does not count
  const {data:ent,error:ee}=await supabaseAdmin.from("worker_geo_events").select("at,decision,assignment_ref").eq("token",token).eq("event","enter")
    .gt("at",rows[0].at).lte("at",toIso).order("at",{ascending:true}).limit(SCAN_MAX);
  if(ee)throw new Error("returns read failed");
  if((ent||[]).length>=SCAN_MAX)throw new Error("returns: too many rows");
  const backs=((ent||[]) as {at:string;decision?:string|null;assignment_ref?:string|null}[]).filter(e=>onSite(e.assignment_ref)&&ACCEPTED_ENTER.test(String(e.decision||"")));
  return rows.map(r=>({exit:r.at,back:backs.find(b=>b.at>r.at)?.at||null,eid:r.eid,decision:r.decision,reason:r.reason??null}));
}
/** the owner has already divided this shift between projects: reopening it would write its hours a second time → a new shift instead */
async function splitAlready(token:string,shift:string):Promise<boolean>{
  const {data,error}=await supabaseAdmin.from("worker_inbox").select("payload").eq("token",token).eq("kind","hours").gte("created_at",new Date(Date.now()-3*864e5).toISOString()).limit(1000);
  if(error)throw new Error("db read failed");
  return ((data||[]) as {payload?:{splitShift?:string}|null}[]).some(r=>r.payload?.splitShift===shift);
}
async function finish(link:WorkerLink,shift:any,endIso:string,who:string,late="",wait:{pick:string[]|null;byDay:boolean}|null=null):Promise<number|null>{
  const pick=wait?.pick||null;
  const pk=pick&&pick.length>1?{pick,...(wait?.byDay?{byDay:true}:{})}:{};   // several projects and no choice → the hours wait in the inbox for the owner's choice
  const hrsRaw=(new Date(endIso).getTime()-new Date(shift.start_at).getTime())/3600e3;
  if(hrsRaw*60<MIN_VISIT_MIN){await closeShift(shift.id,endIso,0,null);return 0}
  const hours=Math.min(16,Math.round(hrsRaw*4)/4);
  const doubt=await doubtfulExits(link.token,shift.sid,shift.start_at,endIso);
  if(doubt.length){
    // no hours: a 0-hour entry with the times lands in the project's work log, so the owner can find this shift
    // in Payments even without a notification (S2); the owner enters the real hours. Break/rounding rules unchanged.
    const date=new Date(shift.start_at).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
    const gaps=doubt.map(d=>`виїзд о ${tm(d.exit)} без підтвердженої позиції${d.back?`, повернення о ${tm(d.back)}`:", повернення не підтверджено"}`).join("; ");
    const text=`Зміна ${tm(shift.start_at)}–${tm(endIso)} (${hours} год, якщо працював увесь час): ${gaps}.`;
    if(!(await closeShift(shift.id,endIso,null,{...(link.self?{self:true}:{}),...pk,date,hours:0,note:`⚠️ перевір години: ${text} Впиши години вручну.`})))return null;
    let sent=0;try{sent=await sendPush(link.user_id,{title:`👷 ${link.worker}${who?` · ${who}`:""} · перевір години`,
      body:`⚠️ ${text} Години не записано автоматично — впиши вручну.`,url:`/?screen=pay&sid=${encodeURIComponent(shift.sid)}`,tag:`shift-${shift.id}`})}catch{/* delivery failed → the review cron retries */}
    try{await sendWorkerPush(link.expo_token,{title:"⏹ Зміну закрито",body:`${who?who+": ":""}${tm(shift.start_at)}–${tm(endIso)} · години перевірить власник`,url:`/w/${link.token}`})}catch{}
    // only a delivered notification marks these departures as reported; otherwise the morning/evening review sends them (S2)
    if(sent>0)for(const d of doubt)if(!d.reason?.startsWith(REVIEW_SENT))try{await supabaseAdmin.from("worker_geo_events").update({reason:REVIEW_SENT+(d.reason||"")}).eq("token",link.token).eq("eid",d.eid).eq("decision",d.decision)}catch{}
    return null;
  }
  const date=new Date(shift.start_at).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
  // зміна + один запис годин у вхідні — однією транзакцією; якщо зміну вже закрила інша подія — нічого не дублюємо
  const closed=await closeShift(shift.id,endIso,hours,{...(link.self?{self:true}:{}),...pk,date,hours,note:`📍 авто ${tm(shift.start_at)}–${tm(endIso)} · на місці (без обіду — перевір)${shift.start_verified===false?" · ⚠️ прихід не підтверджено координатами":""}`});
  if(!closed)return hours;
  if(!link.self)await sendPush(link.user_id,{title:`👷 ${link.worker}${who?` · ${who}`:""}`,body:`⏹ Пішов о ${tm(endIso)}: ${hours} год (${tm(shift.start_at)}–${tm(endIso)}) · 📍 авто${late}${pick&&pick.length>1?wait?.byDay?" · ввечері розподілиш по проєктах":" · ⚠️ кілька проєктів за адресою — вибери активний проєкт для GPS, години чекають":""}`,url:`/?screen=pay&sid=${encodeURIComponent(shift.sid)}`,tag:`shift-${shift.id}`});
  if(pick&&pick.length>1)try{await askSplitAfterClose(link.user_id)}catch{/* the morning reminder */}
  await sendWorkerPush(link.expo_token,{title:"⏹ Зміну закрито",body:`${who?who+": ":""}${hours} год (${tm(shift.start_at)}–${tm(endIso)})`,url:`/w/${link.token}`});
  return hours;
}

export async function POST(req:NextRequest){
  let claimed:{token:string;eid:string;from:string}|null=null; // a deferred arrival claimed by a supplement — released again if processing fails
  let saved:{token:string;eid:string}|null=null; // id події — якщо обробка впаде, знімаємо його, щоб телефон міг повторити
  try{
    const b=await req.json();
    const link=await loadLink(String(b?.token||""),"gps");
    if(!link)return NextResponse.json({error:"bad link"},{status:404});
    const app=appInfo(b);
    // GPS-7a: the owner's self link — new protocol only; its projects are the owner's own sites (decided on the server)
    if(link.self&&!app.version)return NextResponse.json({error:"app update required"},{status:426});
    const selfView=link.self?await ownerView(link):null;
    const allowed=[...(selfView?selfView.projects.map(p=>p.sid):link.projects)];
    // the site of the person's OWN open shift stays valid even if it left the list during the visit (paid in full, schedule day
    // over, removed from the link) — otherwise its exit would be refused (400), lost, and the shift left open
    if(b?.event==="exit"){
      const {data:os,error:oe}=await supabaseAdmin.from("worker_shifts").select("sid").eq("token",link.token).is("end_at",null).limit(1);
      if(oe)return NextResponse.json({error:"try again"},{status:503});
      const openSid=(os||[])[0]?.sid as string|undefined;
      if(openSid&&!allowed.includes(openSid))allowed.push(openSid);
    }
    const requested=String(b?.id||"").split(",").filter(Boolean);
    let sids=requested.filter(x=>allowed.includes(x));
    let event:""|"enter"|"exit"=b?.event==="enter"?"enter":b?.event==="exit"?"exit":"";

    if(!(app.supplement?requested:sids).length||!event)return NextResponse.json({error:"bad event"},{status:400});
    // захист: частота подій з одного посилання. Облік недоступний → 503 (телефон повторить), а не «пропустити» і не 4xx (подія загубилась би)
    const rs=await rateCheck(`geo:${link.token}`,30,60);
    if(rs==="limited")return NextResponse.json({error:"too many events"},{status:429});
    if(rs==="error")return NextResponse.json({error:"try again"},{status:503});
    // прив'язка до пристрою: перший телефон стає «своїм» (атомарно в базі, у базі лише хеш id); інші телефони — 403
    const dev=deviceHash(b?.device);
    const {data:dl,error:dle}=await supabaseAdmin.from("worker_links").select("geo_device").eq("token",link.token).maybeSingle();
    if(dle)return NextResponse.json({error:"try again"},{status:503});
    let bound=(dl as {geo_device?:string|null}|null)?.geo_device||null;
    if(bound&&!dev)return NextResponse.json({error:"device required"},{status:403});
    // 🔒 старі події (без device/eid — стара версія застосунку) приймаємо лише поки телефон не прив'язаний.
    //    GEO_REQUIRE_DEVICE=1 (Vercel env) вимикає старі події для всіх, коли всі помічники оновились.
    if(!bound&&!dev&&process.env.GEO_REQUIRE_DEVICE==="1")return NextResponse.json({error:"app update required"},{status:426});
    let newlyBound=false;
    if(!bound&&dev){
      const {data:won,error:be}=await supabaseAdmin.rpc("bind_geo_device",{p_token:link.token,p_device_hash:dev});
      if(be)return NextResponse.json({error:"try again"},{status:503});
      // прив'язка не підтверджена (посилання відкликане / інший телефон встиг першим) — подію не обробляємо
      const bo=bindOutcome(won,dev);
      if(bo!=="ok")return NextResponse.json({error:bo==="mismatch"?"device mismatch":"link not available"},{status:403});
      bound=dev;newlyBound=true;
    }
    if(bound&&bound!==dev)return NextResponse.json({error:"device mismatch"},{status:403});
    if(newlyBound&&link.self)await sendPush(link.user_id,{title:"📱 GPS-облік власника",body:"Твій телефон прив'язано до твого GPS-обліку (тестовий режим: години не записуються).",url:"/?screen=pay"});
    else if(newlyBound)await sendPush(link.user_id,{title:`📱 ${link.worker}`,body:"Телефон помічника прив'язано до його посилання. Якщо це не його телефон — створи нове посилання.",url:"/",tag:`bind-${link.token}`}).catch(()=>{});
    // захист від повтору: кожна подія має свій id, повторно її не обробляємо
    const eid=typeof b?.eid==="string"&&/^[A-Za-z0-9-]{8,64}$/.test(b.eid)?b.eid:"";
    if(bound&&!eid)return NextResponse.json({error:"event id required"},{status:400});
    // ---- GPS 2.0: a later position for an event already received (same eid) ----
    // Never a second event. The event keeps the identity it was received with (link, bound device, type, project(s), domain):
    // a supplement only adds a position. It (a) adds diagnostics and (b) resolves a real event that the new two-step
    // protocol held back (no position yet / possibly outside the old zone) — once, atomically, and only while the new logic is on.
    let resumed:{kind:"enter"|"exit";firstAt:number;at:number;fix:DistFix;sids:string[]}|null=null;
    if(app.supplement){
      if(!eid)return NextResponse.json({error:"event id required"},{status:400});
      const {data:row,error:re0}=await supabaseAdmin.from("worker_geo_events").select("event,at,decision,status,dist_m,acc_m").eq("token",link.token).eq("eid",eid).maybeSingle();
      if(re0)return NextResponse.json({error:"try again"},{status:503});
      if(!row)return NextResponse.json({error:"event not received yet",code:"primary_missing"},{status:409});            // the phone keeps it and retries later
      const r0=row as {event?:string;at?:string|null;decision?:string|null;status?:string|null;dist_m?:number|null;acc_m?:number|null};
      if(r0.status!=="processed")return NextResponse.json({error:"event still being processed",code:"primary_pending"},{status:409});
      const ev:"enter"|"exit"=r0.event==="exit"?"exit":"enter";
      // identity stored with the event (new columns). Missing → nothing can be resolved automatically.
      const idq=await supabaseAdmin.from("worker_geo_events").select("assignment_ref,domain,fix_at,zone,confirm_v2").eq("token",link.token).eq("eid",eid).maybeSingle();
      const idr=idq.error?null:(idq.data as {assignment_ref?:string|null;domain?:string|null;fix_at?:string|null;zone?:string|null;confirm_v2?:string|null}|null);
      const storedRef=idr?.assignment_ref||null;
      if(event!==ev||(storedRef&&requested.join(",")!==storedRef))return NextResponse.json({error:"event identity mismatch",code:"identity_mismatch"},{status:409});
      const storedSids=storedRef?storedRef.split(",").filter(x=>allowed.includes(x)):[];
      const firstAt=r0.at?Date.parse(String(r0.at)):null;
      const next=parseDistFix(b);
      const g=await geoSetup(link.user_id,link.token);
      const nowMs=Date.now();
      // the SAME measurement sent again (the previous attempt failed after its diagnostics were written, e.g. a read
      // timeout while closing the shift): an idempotent retry of one eid, not a second measurement (S1)
      const sameFix=!!(idr?.fix_at&&next?.fixAt!=null&&Date.parse(idr.fix_at)===next.fixAt&&r0.dist_m===next.dist&&r0.acc_m===next.acc);
      // (a) diagnostics of the new logic
      if(!sameFix&&g.mode!=="off"&&idr&&firstAt!=null&&storedSids.length===requested.length){
        if(!idr.fix_at){
          // the event came without a position: this one is its first signal (judged at the event time)
          const d2=decideV2(ev,next,firstAt,g.params);
          try{await supabaseAdmin.from("worker_geo_events").update({...v2Diag(d2),fix_at:next?.fixAt!=null?new Date(next.fixAt).toISOString():null,dist_m:next?next.dist:null,acc_m:next?next.acc:null})
            .eq("token",link.token).eq("eid",eid).is("fix_at",null)}catch{}
        }else if(!FINAL_CONFIRM.includes(idr.confirm_v2 as never)){
          const first:DistFix|null=r0.dist_m!=null&&r0.acc_m!=null?{dist:r0.dist_m,acc:r0.acc_m,fixAt:Date.parse(idr.fix_at)}:null;
          const c=confirmV2({event:ev,first,firstZone:(idr.zone as Zone)||null,next,nextAt:nowMs,prm:g.params});
          // compare-and-set on the previous result: interim results stay open for the next measurement, two requests never both win
          try{const q=supabaseAdmin.from("worker_geo_events").update({confirm_v2:c.result,confirm_reason_v2:c.reason}).eq("token",link.token).eq("eid",eid);
            await (idr.confirm_v2==null?q.is("confirm_v2",null):q.eq("confirm_v2",idr.confirm_v2))}catch{}
        }
      }
      // (b) a held real event
      const held=r0.decision||"";
      if(HELD.includes(held)&&(!link.self||(firstAt!=null&&selfLive(link,firstAt)))){   // an owner event is resolved only once the owner's real hours are on
        const setDecision=async(to:string)=>{const {data:cl,error:ce}=await supabaseAdmin.from("worker_geo_events").update({decision:to}).eq("token",link.token).eq("eid",eid).eq("decision",held).select("eid");
          if(ce)throw ce;return (cl||[]).length>0};
        const result=resolveHeld({event:ev,mode:g.mode,firstAt,primaryFixAt:idr?.fix_at&&!sameFix?Date.parse(idr.fix_at):null,
          assigned:storedSids.length===requested.length&&idr?.domain===g.domain,fix:next,now:nowMs,legacyRadius:RADIUS});
        if(result.action==="review"){await setDecision(ev+"_needs_review");return NextResponse.json({ok:true,review:true})}
        if(result.action==="stale")return NextResponse.json({ok:true,supplemented:true,ignored:"position not newer than the event's own"});
        if(result.action==="ignore_inside"){await setDecision("exit_ignored_inside_site");return NextResponse.json({ok:true,ignored:"exit while the phone is inside the site zone"})}
        if(result.action!=="apply")return NextResponse.json({ok:true,supplemented:true});
        if(ev==="exit"){
          // came back before the position arrived (a later arrival was already received) → like a quick return: the shift stays open
          const {data:back,error:be2}=await supabaseAdmin.from("worker_geo_events").select("eid").eq("token",link.token).eq("event","enter").gt("at",new Date(result.firstAt).toISOString()).limit(1);
          if(be2)return NextResponse.json({error:"try again"},{status:503});
          if((back||[]).length){await setDecision("exit_superseded_by_return");return NextResponse.json({ok:true,ignored:"returned before the exit was confirmed"})}
        }
        if(await setDecision(held+"_resolving")){
          resumed={kind:ev,firstAt:result.firstAt,at:result.at,fix:result.fix,sids:storedSids};
          claimed={token:link.token,eid,from:held};
        }
      }
      if(!resumed)return NextResponse.json({ok:true,supplemented:true});
      sids=resumed.sids;event=resumed.kind;
    }
    if(eid&&!resumed){
      // pending → processed: подія позначається обробленою лише ПІСЛЯ обробки; якщо сервер впав посередині,
      // «pending» через 2 хв забирає повтор з телефона (не вважається дублікатом)
      const evAt=Date.parse(String(b?.at||""));
      const {data:st,error:ge}=await supabaseAdmin.rpc("begin_geo_event",{p_token:link.token,p_eid:eid,p_event:event,p_at:Number.isFinite(evAt)?new Date(evAt).toISOString():null});
      if(ge)return NextResponse.json({error:"try again"},{status:503});
      if(st==="duplicate")return NextResponse.json({ok:true,ignored:"duplicate event"});
      if(st==="busy")return NextResponse.json({error:"event is being processed, try again"},{status:503});
      if(st!=="new"&&st!=="retry")return NextResponse.json({error:"try again"},{status:503});
      saved={token:link.token,eid};
      // прибирання: id подій старші 30 днів більше не потрібні (телефон не повторює події, старші за добу)
      if(Math.random()<0.02)await supabaseAdmin.from("worker_geo_events").delete().lt("created_at",new Date(Date.now()-30*864e5).toISOString());
    }
    // координати з події (новий застосунок): перевіряємо, що «прийшов» справді біля об'єкта
    const diag:Record<string,string|number|boolean|null>={};
    let v2fields:Record<string,string|number|null>={};   // GPS 2.0 test-mode diagnostics (written separately, best effort)
    // подію обробили (будь-яке рішення, навіть «проігноровано» чи 422) — позначаємо її processed
    // телефон отримує «ок» лише коли подію позначено processed; інакше 503 — подія лишається в черзі телефона,
    // а повтор (після 2 хв «pending») обробляється ідемпотентно (зміна вже відкрита/закрита, перерва вже записана)
    const done=async(r:NextResponse)=>{
      // GPS-0 diagnostics (best effort; distance/accuracy only, never raw coordinates)
      const tgt=saved||(resumed&&eid?{token:link.token,eid}:null);   // a resumed (deferred) arrival records its outcome on its own row
      if(tgt)try{
        if(diag.decision==null&&!saved)diag.decision="resolved";
        if(diag.decision==null){const j:any=await r.clone().json().catch(()=>null);
          diag.decision=j?.ignored||(j?.started?"started":j?.rejoined?"rejoined":j?.closedForReview?"closed_for_review":j?.hours!=null?"closed":j?.stale?"stale":j?.orphanExit?"orphan_exit":j?.error||"ok")}
        if(!saved&&diag.decision==="resolved"){const j:any=await r.clone().json().catch(()=>null);
          diag.decision=`${claimed?.from||"held"}_resolved_${j?.started?"started":j?.closedForReview?"closed_for_review":j?.hours!=null?"closed":j?.ignored||j?.error||"ok"}`.slice(0,120)}
        const {error}=await supabaseAdmin.from("worker_geo_events").update(diag).eq("token",tgt.token).eq("eid",tgt.eid);
        if(error)throw error;
      }catch(err){
        // An unresolved event is operational state: never acknowledge it if it cannot be found by reconciliation.
        const decision=String(diag.decision);
        if(HELD.includes(decision)||decision.endsWith("_needs_review"))throw err;
      }
      if(saved)await writeV2(saved.token,saved.eid,v2fields);
      if(saved){const res=await supabaseAdmin.rpc("finish_geo_event",{p_token:saved.token,p_eid:saved.eid,p_ok:true});
        // успіх лише коли база явно підтвердила (true = рядок події справді позначено processed)
        if(!finishConfirmed(res)){console.error("finish_geo_event not confirmed");return NextResponse.json({error:"not confirmed, try again"},{status:503})}}
      return r};
    // помилка читання бази ≠ «нічого не знайдено»: кидаємо, щоб не відкрити/закрити зміну навмання (→ 500, телефон повторить)
    const must=<T,>(res:{data:T;error:unknown})=>{if(res.error)throw new Error("db read failed");return res.data};
    const fix=parseFix(b);   // OLD app: coordinates — turned into a distance here, in memory only, never stored
    // the phone's own time is kept (never silently replaced by "now"); late deliveries are labelled for the owner
    const now=Date.now();const et=eventTime(resumed?new Date(resumed.at).toISOString():b?.at,now);const at=et.at;
    const atIso=new Date(at).toISOString();
    const late=isLate(et)?` · отримано о ${tm(new Date(now).toISOString())} (записано о ${tm(atIso)})`:"";
    diag.late_min=et.lateMin;diag.live=b?.live===true;
    if(et.reason)diag.reason=et.reason;
    const v=(selfView||await workerView(link)) as WorkerView;
    const addr=v.projects.find(p=>sids.includes(p.sid)&&n(p.address).length>=5)?.address||"";
    const site=fix&&addr?await coords(addr):null;
    // one distance for both app versions: old → computed from its coordinates; new → the phone's own distance (no coordinates sent)
    const distFix:DistFix|null=resumed?resumed.fix:fix&&site?{dist:Math.round(distM(fix,site)),acc:fix.acc,fixAt:fix.fixAt}:fix?null:parseDistFix(b);
    if(distFix){diag.acc_m=Math.round(distFix.acc);if(distFix.fixAt!=null)diag.fix_age_s=Math.round(Math.abs(at-distFix.fixAt)/1000)}
    else if(fix){diag.acc_m=Math.round(fix.acc);if(fix.fixAt!=null)diag.fix_age_s=Math.round(Math.abs(at-fix.fixAt)/1000)}
    // GPS 2.0 in test mode: what the new rules would decide — diagnostics only, the real decision below is the old one
    const gs=await geoSetup(link.user_id,link.token);
    const appRegion=app.version?systemRadius({mode:gs.mode,params:gs.params,legacyRadius:RADIUS,shadowOuter:gs.shadowOuter}):RADIUS;
    if(gs.mode!=="off"&&!resumed){
      const d2=decideV2(event,distFix,at,gs.params);
      v2fields={...v2Diag(d2,{app,domain:gs.domain,assignment:sids.join(",")}),fix_at:distFix?.fixAt!=null?new Date(distFix.fixAt).toISOString():null};
      const att=Number(b?.attempts);if(Number.isInteger(att)&&att>=0&&att<1000)v2fields.attempts=att;
      if(gs.mode==="live")v2fields.reason_v2=`${v2fields.reason_v2||""} · live not enabled in this version: real decision by the old rules`;
    }else if(!resumed&&app.version){
      // off mode: no new-rule diagnostics, but the event still records WHICH site it is about — a doubtful exit from another
      // site must never be counted against the open shift (doubtfulExits matches by site)
      v2fields={assignment_ref:sids.join(","),domain:gs.domain};
    }
    // The owner's events are TEST DATA until the owner's real hours are switched on (worker_links.self_live_since, set by the
    // server with the owner's permission): diagnostics and test intervals only — never a shift, an inbox entry, hours in "Me",
    // pay, statistics or a push, whatever the mode. Events older than that moment stay test data. From then on the owner is
    // counted exactly like a helper (same rules, his own shifts, hours into "Me").
    if(link.self&&!selfLive(link,at)){
      diag.decision=gs.mode==="off"?"self_off":"self_shadow";
      diag.reason="owner GPS (GPS-7a): test only — no shift, no hours";
      return await done(NextResponse.json({ok:true,shadow:true}));
    }
    const name=(sid:string)=>v.projects.find(p=>p.sid===sid)?.client||"";
    /** the same rule at the shift's start → the project list when its hours must wait for the owner's choice */
    const ambiguousOf=async(sh:{sid:string;start_at:string})=>{const sib=siblings(v,sh.sid);if(sib.length<2)return null;
      const {dec}=await pickSid(link,v,sib,Date.parse(sh.start_at));return {pick:pickForShift(dec,sh.sid),byDay:dec.byDay===true}};
    const openRows=must(await supabaseAdmin.from("worker_shifts").select("*").eq("token",link.token).is("end_at",null).order("start_at",{ascending:false}).limit(1));
    const open=(openRows||[])[0] as any;

    // a day-old event (sat in the phone queue) never changes hours — the owner is told to check instead
    if(et.tooOld){
      // a day-old DEPARTURE with no shift of this site on at that moment (e.g. a false exit from another site) is diagnostics
      // only — never a message about that site
      if(event==="exit"){
        const sh=must(await supabaseAdmin.from("worker_shifts").select("sid,start_at,end_at").eq("token",link.token).in("sid",sids).lte("start_at",atIso).order("start_at",{ascending:false}).limit(50));
        if(!shiftCovers(at,(sh||[]) as ShiftSpan[],sids)){
          diag.decision="old_exit_no_shift";diag.reason="older than a day; no shift of this site at that moment";
          return await done(NextResponse.json({ok:true,ignored:"older than a day, no matching shift"}));
        }
      }
      const sid=(await pickSid(link,v,sids,at)).sid;
      await sendPush(link.user_id,{title:`👷 ${link.worker}${name(sid)?` · ${name(sid)}`:""}`,body:`🟠 Стара GPS-подія: ${event==="exit"?"«пішов»":"«прибув»"} ${dtm(atIso)}, дійшла лише зараз. Години не змінено — перевір.`,url:`/?screen=pay&sid=${encodeURIComponent(sid)}`,tag:`old-${link.token}-${sid}`});
      return done(NextResponse.json({ok:true,ignored:"older than a day"}));
    }

    // Two-step transport is independent of the shadow classifier and the iOS radius.
    // A bare event from a new phone cannot safely be processed as a legacy event.
    // GPS-1 phones in off mode send a complete distance sample in one request.
    // Use legacy sample limits for both directions only there. Bare two-step events still need review.
    const limits=gs.mode==="off"?{...gs.params,maxAccM:MAX_ACC_M,freshMs:MAX_FIX_AGE_MS}:gs.params;
    if(app.version&&!resumed&&(!isReliable(distFix,at,limits)||distFix.fixAt!>now+60_000)){
      const review=gs.mode==="off";
      diag.decision=event+(review?"_needs_review":"_awaiting_fix");
      diag.reason="new app: missing or unreliable position";
      return await done(NextResponse.json(review?{ok:true,review:true}:{ok:true,awaiting:true}));
    }
    if(resumed&&gs.mode==="off"){
      diag.decision=event+"_needs_review";
      return await done(NextResponse.json({ok:true,review:true}));
    }

    if(event==="exit"){
      // GPS-0: the phone's own fresh, accurate position clearly inside the zone → drift, not a departure
      const place=exitInsideDist(distFix,RADIUS,at);
      if(place.dist!=null)diag.dist_m=place.dist;
      if(!open||!sids.includes(open.sid)){
        // the same phone just closed a shift elsewhere (one departure fires exit for every site) — not a second departure
        const closedNear=async()=>{const r=must(await supabaseAdmin.from("worker_shifts").select("end_at").eq("token",link.token)
          .gte("end_at",new Date(at-SIBLING_EXIT_MS).toISOString()).lte("end_at",new Date(at+SIBLING_EXIT_MS).toISOString()).limit(5));
          return isSiblingExit(at,((r||[]) as {end_at:string}[]).map(x=>new Date(x.end_at).getTime()))};
        if(!open&&await closedNear())return done(NextResponse.json({ok:true,ignored:"sibling exit of a closed shift"}));
        // A departure without a matching open arrival is DIAGNOSTICS ONLY: no "left" message to the owner, no shift change.
        // (A departure from another site — e.g. Uzma while working at Sehar — must never notify or close anything.)
        if(!open){diag.decision=place.inside?"orphan_exit_inside_site":"orphan_exit";return done(NextResponse.json({ok:true,orphanExit:true}))}
        return done(NextResponse.json({ok:true,ignored:"no open shift here"}));
      }
      // «вийшов» через секунди після «прийшов» без справжнього перетину — це стартове визначення стану iOS, не від'їзд
      // подія з черги офлайн, старша за початок поточної зміни, — стосується минулого, цю зміну не закриває
      const xd=exitDecision({at,openStart:new Date(open.start_at).getTime(),live:b?.live===true,maxShiftMs:MAX_SHIFT_H*3600e3});
      if(xd==="ignore_older_than_open")return done(NextResponse.json({ok:true,ignored:"event older than the open shift"}));
      if(xd==="settling")return done(NextResponse.json({ok:true,ignored:"settling"}));
      if(xd==="stale"){
        if(!(await closeShift(open.id,atIso,null,null)))return done(NextResponse.json({ok:true,ignored:"already closed"}));
        await sendPush(link.user_id,{title:`👷 ${link.worker} · ${name(open.sid)}`,body:"⚠️ Зміна довша за 16 год — вихід не зафіксовано. Впиши години вручну.",url:`/?screen=pay&sid=${encodeURIComponent(open.sid)}`});
        return done(NextResponse.json({ok:true,stale:true}));
      }
      if(place.inside){diag.decision="exit_ignored_inside_site";diag.reason=place.reason;return done(NextResponse.json({ok:true,ignored:"exit while the phone is inside the site zone"}))}
      const hours=await finish(link,open,atIso,name(open.sid),late,await ambiguousOf(open));
      return done(NextResponse.json(hours==null?{ok:true,closedForReview:true}:{ok:true,hours}));
    }

    // ---- enter ----
    // «прийшов» з координатами далеко від об'єкта (підробка / стара подія) — зміну не відкриваємо
    const chk:Arrival=arrivalCheckDist(distFix,RADIUS,at);
    if(chk.dist!=null)diag.dist_m=chk.dist;
    // NEW app with a larger iOS region than the old one: an arrival from beyond the old zone does not open a real shift
    // (the old app would not have fired there). It is held and resumed only by a newer position inside the old zone.
    if(!resumed&&legacyEnterGate({appRegionRadius:appRegion,legacyRadius:RADIUS,fix:distFix})==="defer"){
      diag.decision="deferred_outside_legacy";diag.reason=`new app region ${appRegion} m; ${distFix?`${distFix.dist} ± ${distFix.acc} m`:"no position"} is not clearly inside the old ${RADIUS} m zone`;
      return await done(NextResponse.json({ok:true,deferred:true}));
    }
    if(!chk.ok){console.warn("geo enter rejected:",chk.reason);return done(NextResponse.json({error:"location does not match the site"},{status:422}))}
    // an arrival at ANOTHER site never closes the open shift without a confirming position (verified: fresh, accurate, near that
    // site). An unverified one is diagnostics only — the right shift stays open.
    if(open&&!sids.includes(open.sid)&&!chk.verified){diag.decision="enter_elsewhere_unverified";diag.reason=chk.reason||"arrival elsewhere not confirmed";
      return done(NextResponse.json({ok:true,ignored:"unconfirmed arrival at another site"}))}
    // порядок подій: стара подія з офлайн-черги не закриває новішу зміну і не відкриває зміну «в минулому»
    const lastAnyRows=open?[]:must(await supabaseAdmin.from("worker_shifts").select("end_at").eq("token",link.token).not("end_at","is",null).order("end_at",{ascending:false}).limit(1));
    const lastRows=open?[]:must(await supabaseAdmin.from("worker_shifts").select("*").eq("token",link.token).in("sid",sids).not("end_at","is",null).order("end_at",{ascending:false}).limit(1));
    const last=(lastRows||[])[0] as any;
    // A newer visit supersedes the candidate even when the supplement itself is newer still.
    if(resumed&&(open?Date.parse(open.start_at):Date.parse(lastAnyRows?.[0]?.end_at))>resumed.firstAt){
      diag.decision="enter_needs_review";
      return await done(NextResponse.json({ok:true,review:true}));
    }
    const ed=enterDecision({at,sameSite:!!open&&sids.includes(open.sid),openStart:open?new Date(open.start_at).getTime():null,
      lastExitAny:(lastAnyRows||[])[0]?new Date((lastAnyRows as any[])[0].end_at).getTime():null,
      lastHere:last?{end:new Date(last.end_at).getTime(),geo:last.source==="geo"}:null,rejoinMs:REJOIN_MIN*60e3});
    if(ed==="ignore_older_than_open")return done(NextResponse.json({ok:true,ignored:"event older than the open shift"}));
    if(ed==="already_on_site")return done(NextResponse.json({ok:true,ignored:"already on site"}));
    if(ed==="ignore_older_than_last_exit")return done(NextResponse.json({ok:true,ignored:"event older than the last recorded exit"}));
    if(ed==="switch_site"){
      // відкрита зміна на іншому об'єкті (вихід звідти не дійшов) — закриваємо її цим моментом (подія новіша за її початок)
      if((at-new Date(open.start_at).getTime())/3600e3>MAX_SHIFT_H)await closeShift(open.id,atIso,null,null);
      else await finish(link,open,atIso,name(open.sid),"",await ambiguousOf(open));
    }else if(ed==="rejoin"&&!(await splitAlready(link.token,last.id))){
      // щойно вийшов і повернувся — та сама зміна. Одна транзакція в базі; база ще раз перевіряє, що повернення не раніше виходу
      const {data:reopened,error:re}=await supabaseAdmin.rpc("reopen_shift",{p_shift:last.id,p_token:link.token,p_at:atIso});
      if(re)throw re;
      if(reopened===true)return done(NextResponse.json({ok:true,rejoined:true}));
    }
    // повернувся на той самий об'єкт того ж дня після перерви ≥20 хв (обід, за матеріалом) → питаємо помічника, чи рахувати перерву.
    // Час, коли ця людина була на зміні на ІНШОМУ об'єкті, у перерву не входить (ніколи не рахується двічі).
    let gapMin=0,gapId="";
    if(!open){
      const prevRows=must(await supabaseAdmin.from("worker_shifts").select("id,sid,end_at,source").eq("token",link.token).in("sid",sids).not("end_at","is",null).order("end_at",{ascending:false}).limit(1));
      const prev=(prevRows||[])[0] as any;
      if(prev&&prev.source==="geo"){
        const w=gapWindow(Date.parse(prev.end_at),at,await otherShifts(link.token,sids,prev.end_at,atIso));
        if(w){
          const fromIso=new Date(w.from).toISOString();
          // ідемпотентно: повтор тієї ж події не створює другий запис перерви (унікальний ключ token + from_at)
          const {data:gi,error:ge2}=await supabaseAdmin.from("worker_gaps").upsert({token:link.token,user_id:link.user_id,sid:prev.sid,worker:link.worker,from_at:fromIso,to_at:atIso},{onConflict:"token,from_at",ignoreDuplicates:true}).select("id,token");
          if(ge2)throw ge2;
          if((gi||[]).length){gapMin=Math.round((at-w.from)/60e3);gapId=String((gi as any[])[0].id||"")}   // питання — лише коли перерву записано вперше
        }
      }
    }
    const pk=await pickSid(link,v,sids,at,true);const sid=pk.sid;
    const {data:row,error}=await supabaseAdmin.from("worker_shifts").insert({token:link.token,user_id:link.user_id,sid,worker:link.worker,start_at:atIso,start_dist_m:chk.dist??0,start_lat:null,start_lng:null,start_acc:distFix?distFix.acc:fix?.acc??null,site_lat:site?.lat??null,site_lng:site?.lng??null,start_verified:chk.verified,source:"geo"}).select("id").single();
    // дві події «прийшов» одночасно (стартова перевірка + iOS) — друга натикається на унікальний індекс: зміна вже йде
    if(error&&(error as any).code==="23505")return done(NextResponse.json({ok:true,ignored:"already on site"}));
    if(error)throw error;
    if(!link.self)await sendPush(link.user_id,{title:`👷 ${link.worker}${name(sid)?` · ${name(sid)}`:""}`,body:`▶ Прибув о ${tm(atIso)} · 📍 авто${late}${pk.ambiguous&&!pk.dec.byDay?" · ⚠️ кілька проєктів за адресою — вибери активний проєкт для GPS":""}`,url:`/?screen=pay&sid=${encodeURIComponent(sid)}`,tag:`shift-${row.id}`});
    // the owner's own trips between visits: counted automatically when he switched that on (no question to him)
    if(gapMin&&link.self&&gapId&&await ownerTravelOn(link.user_id)){await answerGap({token:link.token,gapId,count:true,by:"auto"});gapMin=0}
    if(gapMin&&!link.self)await sendWorkerPush(link.expo_token,{title:"🔁 Повернувся — час пішов знову",body:`Тебе не було ${gapMin} хв. Відкрий і скажи: це за матеріалом (рахувати) чи обід/особисте?`,url:`/w/${link.token}`});
    else if(!gapMin)await sendWorkerPush(link.expo_token,{title:"📍 Ти на об'єкті — час пішов",body:`${name(sid)||"Об'єкт"} · з ${tm(atIso)}`,url:`/w/${link.token}`});
    return done(NextResponse.json({ok:true,started:true}));
  }catch(e){
    // помилка обробки — знімаємо «pending», щоб повтор з телефона одразу обробив подію
    if(saved)await supabaseAdmin.rpc("finish_geo_event",{p_token:saved.token,p_eid:saved.eid,p_ok:false});
    if(claimed)try{await supabaseAdmin.from("worker_geo_events").update({decision:claimed.from}).eq("token",claimed.token).eq("eid",claimed.eid).eq("decision",`${claimed.from}_resolving`)}catch{}
    if(e instanceof RetryLater)return NextResponse.json({error:"try again"},{status:503});
    return NextResponse.json({error:e instanceof Error?e.message:"error"},{status:500});
  }
}
