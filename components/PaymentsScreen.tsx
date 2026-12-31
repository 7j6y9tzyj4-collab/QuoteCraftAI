"use client";
import ProjectDiscount from "@/components/ProjectDiscount";
import {PlanVsFactBox} from "@/components/LaborPlan";
import {DEFAULT_LABOR,planVsFact,teamOf,teamWithPlan,type LaborPrefs} from "@/lib/laborPlan";
import {qmConfirm,qmChoose} from "@/components/qm2/dialog";
import {returnHint,returnTargets,targetLabel} from "@/lib/returns";
import {useEffect,useMemo,useRef,useState,type DragEvent} from "react";
import {createPortal} from "react-dom";
import {Camera,Files,Plus,Search,MapPin,ClipboardPaste,CalendarDays,Clock,BarChart3,Wrench,Phone,MessageCircle,Navigation,Share,DollarSign,Package,HardHat,Image as ImageIcon,ListTodo,Receipt as ReceiptIcon,Trash2,ChevronRight,Pin,ShoppingCart,Scale,Truck,ClipboardCheck,FilePlus2,TrendingUp,CheckSquare,Info,KeyRound,Store,Star,Settings,Wallet,FileText,FileDown,Send,Link2,Globe} from "lucide-react";
import {Badge,Segmented,Row,BackBar} from "@/components/qm2/ui";
import {nativeDocScan} from "@/lib/nativeApp";
import {isMatFeeLine,matFeePctOfLine} from "@/lib/matFee";
import type {User} from "@supabase/supabase-js";
import {supabase} from "@/lib/supabase";
import {prepareReceiptFile,isPdf,isReceiptFile,filesFromDataTransfer,filesFromClipboardItems,prepareReceiptPages,joinReceiptImages} from "@/lib/receiptFile";
import {imageHash,findDuplicate,findManualMatch,hasPhoto,matchStatementByName,baseName,normDate,normNo} from "@/lib/receiptBatch";
import ReceiptBatch,{type Draft} from "@/components/ReceiptBatch";
import DateInput from "@/components/DateInput";
import ClientPicker from "@/components/ClientPicker";
import StoreLinks from "@/components/StoreLinks";
import {normName,findClient,type Client} from "@/lib/clients";
import {findCalcFor,planFromCalc} from "@/lib/priceHistory";
import {acceptedAmounts,type QuoteSnapshot} from "@/lib/sharedQuote";
import {invoiceLink} from "@/lib/invoiceLink";
import {clientPortalLink} from "@/lib/clientLink";
import ChangeOrders from "@/components/ChangeOrders";
import ClientDecisions from "@/components/ClientDecisions";
import PaymentSchedule from "@/components/PaymentSchedule";
import CrewPanel from "@/components/CrewPanel";
import GpsOwnerPanel from "@/components/GpsOwnerPanel";
import GpsDaySplit,{GpsDayPick} from "@/components/GpsDaySplit";
import {gpsDay,withDay} from "@/lib/gpsDay";
import HelperFresh,{freshRows} from "@/components/HelperFresh";
import HoursCalendar from "@/components/HoursCalendar";
import MonthEarnings from "@/components/MonthEarnings";
import VoiceLog,{type VoiceAction} from "@/components/VoiceLog";
import JobsSchedule from "@/components/JobsSchedule";
import WorkerLinks from "@/components/WorkerLinks";
import ShopList from "@/components/ShopList";
import {cardList} from "@/lib/company";
import {processInbox,withoutUnsaved,type InboxRow,type InboxResult} from "@/lib/inboxApply";
import FoldTitle from "@/components/FoldTitle";
import {useFold} from "@/lib/useFold";
import ProfitCard from "@/components/ProfitCard";
import {hoursBudget} from "@/lib/statement";
import HoursBudget from "@/components/HoursBudget";
import CrewOwed from "@/components/CrewOwed";
import MaterialsCompare from "@/components/MaterialsCompare";
import ReviewAsk from "@/components/ReviewAsk";
import SignoffBox from "@/components/SignoffBox";
import StatementPhotos from "@/components/StatementPhotos";
import {CoverThumb,ProjectHero,thumbPathOf,useSignedUrls,surveySources} from "@/components/ProjectCover";
import YearReport from "@/components/YearReport";
import MonthReceiptsButton from "@/components/MonthReceiptsButton";
import StoreImport from "@/components/StoreImport";
import type {SavedCalc} from "@/lib/calcTypes";
import {useScheduleJobs,upcomingStart,shortDate} from "@/lib/scheduleStarts";
import WorkDone,{doneSub} from "@/components/WorkDone";
import {keepDone} from "@/lib/workDone";
import {dueNowOf,recAmt,pendingDeposits,payerFor,isFresh,profitOf,normalizeCrew,jobRate,newStatement,statementTotals,OWN_ID,OWN_CATS,newOwnStatement,guessOwnCategory,crewSummary,statementStatus,onHold,STATUS_META,type StatusKey,type Statement,type Receipt,type Payment,type StatementLine} from "@/lib/statement";
import {merge3} from "@/lib/merge3";
import {buildStatementPdf,statementFileName,buildReceiptsPdf,receiptsFileName,type ReceiptPhoto} from "@/lib/statementPdf";
import {scanReceipt,shrinkImage,dataUrlToBlob,blobToDataUrl,imageSize,aiReceiptPhoto} from "@/lib/receiptImage";
/** the AI's copy of a receipt photo: from the original file; if that fails, from the shrunk copy */
/** a page from the iPhone document scanner (lib/nativeApp names them scan-<time>-<n>.jpg) */
const isScanPage=(f:File)=>/^scan-\d+-\d+\.jpg$/.test(f.name||"");
async function aiPhotoOf(f:File,fallback:string):Promise<{dataUrl:string;strips:number;dbg?:string}>{
  const u=URL.createObjectURL(f);
  const why=(e:unknown)=>String(e instanceof Error?e.message:e).replace(/[^\w.]/g,"").slice(0,30);
  try{return await aiReceiptPhoto(u)}
  catch(e1){try{const r=await aiReceiptPhoto(fallback);return {...r,dbg:"orig-failed:"+why(e1)+"|"+(r.dbg||"")}}catch(e2){return {dataUrl:fallback,strips:0,dbg:"both-failed:"+why(e1)+"|"+why(e2)}}}
  finally{URL.revokeObjectURL(u)}
}

// Розрахунок з клієнтом: робота + чеки на матеріали − оплати = залишок, PDF для клієнта.
const SK="qc_statements";
/** whole dollars, as in the QuoteMaister 2.0 demo cards */
const money0=(x:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(Math.round(x||0));
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const today=()=>new Date().toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"});
const uid=()=>crypto.randomUUID();
const loadLocal=():Statement[]=>{try{return JSON.parse(localStorage.getItem(SK)||"[]")}catch{return[]}};
const METHODS=["Cash","Check","Zelle","Card","Other"];
const BUCKET="receipts";
const errText=(e:unknown)=>e instanceof Error?e.message:String(e);
const byDate=(a:Receipt,b:Receipt)=>new Date(a.date).getTime()-new Date(b.date).getTime();

// мініатюра чека: з акаунта (приватне сховище, тимчасове посилання) або локальна копія
function ReceiptThumb({r}:{r:Receipt}){
 const [src,setSrc]=useState<string|null>(r.photoData||null);
 useEffect(()=>{
   if(r.photoData){setSrc(r.photoData);return}
   if(!r.photoPath)return;
   let on=true;
   supabase.storage.from(BUCKET).createSignedUrl(r.photoPath,86400).then(({data}:{data:any})=>{if(on&&data?.signedUrl)setSrc(data.signedUrl)});
   return()=>{on=false};
 },[r.photoPath,r.photoData]);
 if(!src)return null;
 return <a href={src} target="_blank" rel="noreferrer"><img src={src} alt="receipt" style={{width:56,height:72,objectFit:"cover",borderRadius:8,border:"1px solid #d0d5dd"}}/></a>;
}

// повідомлення після дії: дублікат / увага — жовтим і помітно, решта — зеленим
function MsgBox({msg}:{msg:string}){
  const warn=/⚠|Увага|вже є|Пропущено|Не вдалося|помилк/i.test(msg);
  return <div role="status" className={"qcMsg"+(warn?" warn":"")} style={{margin:"8px 0 10px",padding:"12px 14px",borderRadius:12,fontSize:15,fontWeight:600,lineHeight:1.35,background:warn?"#fffaeb":"#ecfdf3",border:`1px solid ${warn?"#fec84b":"#abefc6"}`,color:warn?"#93370d":"#067647"}}>{msg}</div>;
}

type StatusTab="all"|"active"|"planned"|"hold"|"done";
export default function PaymentsScreen({user,calcs=[],clients:clientBook=[],onAddClient,incoming,onIncomingDone,openId:openReq,openTab,openFlash,openCal,onCalOpened,onOpened,apple=false,topExtra,en=false,laborPrefs=DEFAULT_LABOR}:{laborPrefs?:LaborPrefs;en?:boolean;apple?:boolean;topExtra?:React.ReactNode;openCal?:boolean;onCalOpened?:()=>void;openTab?:"over"|"rec"|"pay"|"crew"|"photo"|null;openFlash?:string|null;user:User|null;calcs?:SavedCalc[];clients?:Client[];onAddClient?:(c:Client)=>void;incoming?:Statement|null;onIncomingDone?:()=>void;openId?:string|null;onOpened?:()=>void}){
 const [list,setList]=useState<Statement[]>([]);
 const [openId,setOpenId]=useState<string|null>(null);
 const baseRef=useRef<Map<string,string>>(new Map());const savingRef=useRef(0);
 // ▸/▾ згортання довгих блоків у проєкті (запам'ятовується)
 const [ptab,setPtab]=useState<"over"|"rec"|"pay"|"crew"|"photo"|"work"|"co"|"hours"|"dec"|"info"|"access"|"stores"|"docs"|"profit"|"review"|"settings"|"punch">("over");
 const [openWork,setOpenWork]=useState<string|null>(null);
 const [storeF,setStoreF]=useState<string>(""); // фільтр чеків за магазином
 useEffect(()=>{setStoreF("")},[openId]);
 const [fWork,tWork,setWork]=useFold("work",true);const [fRec,tRec,setRec]=useFold("receipts",false);const [fPay,tPay,setPay]=useFold("payments",true);
 // відкрити конкретний розрахунок (з картки клієнта)
 useEffect(()=>{if(openReq){setOpenId(openReq);setPtab(openTab||"over");if(openFlash)setFlash(openFlash);onOpened?.()}},[openReq,onOpened]); // eslint-disable-line react-hooks/exhaustive-deps
 // ✨ підсвітити запис (новий від помічника): чекаємо, поки він з'явиться на сторінці, прокручуємо до нього і блимаємо жовтим
 const [flash,setFlash]=useState<string|null>(null);
 useEffect(()=>{
   if(!flash)return;let n=0;
   setOpenRec(flash); // a receipt row stays open after the highlight ends
   const t=setInterval(()=>{
     const el=document.querySelector(`[data-rid="${CSS.escape(flash)}"]`) as HTMLElement|null;
     if(el){clearInterval(t);el.scrollIntoView({behavior:"smooth",block:"center"});
       const old=el.style.boxShadow;el.style.transition="box-shadow .3s";el.style.boxShadow="0 0 0 4px #fdb022";el.style.borderRadius=el.style.borderRadius||"10px";
       setTimeout(()=>{el.style.boxShadow=old},4000);setFlash(null)}
     else if(++n>40){clearInterval(t);setFlash(null)}
   },150);
   return()=>clearInterval(t);
 },[flash,list,ptab,openId]);
 // «Мої витрати» відкрили з Головної, а запису ще нема — створюємо, але тільки коли список уже завантажений
 useEffect(()=>{if(openId===OWN_ID&&list.length>0&&(!user||cloudOk.current)&&!list.some(x=>x.id===OWN_ID))persist([newOwnStatement(),...list])},[openId,list]); // eslint-disable-line react-hooks/exhaustive-deps
 const [msg,setMsg]=useState("");
 const [busy,setBusy]=useState(false);
 // результат чека — одразу великим банером угорі екрана (не треба гортати вниз, щоб побачити «додано» чи «вже є»)
 const [toast,setToast]=useState("");
 useEffect(()=>{if(!toast||toast.startsWith("⏳"))return;const t=setTimeout(()=>setToast(""),15000);return()=>clearTimeout(t)},[toast]);
 useEffect(()=>{if(!busy&&toast.startsWith("⏳"))setToast("")},[busy,toast]);
 const cloudOk=useRef(false);
 const loaded=useRef(false);
 const fileRef=useRef<HTMLInputElement|null>(null);   // галерея, кілька фото
 const camRef=useRef<HTMLInputElement|null>(null);    // одразу камера
 const targetRef=useRef<string|null>(null);           // куди додати чек зі швидкої кнопки
 const [picking,setPicking]=useState(false);
 const [zoneOn,setZoneOn]=useState(false);
 const [withPhotos,setWithPhotos]=useState(true);
 const [statusFilter,setStatusFilter]=useState<StatusTab>("all");
 const [pq,setPq]=useState("");
 // Projects list view (this device only): grouped by client or flat, collapsed groups, pinned projects
 const [pview,setPview]=useState<{mode:"client"|"all";fold:Record<string,boolean>;pins:string[]}>({mode:"client",fold:{},pins:[]});
 useEffect(()=>{try{const v=JSON.parse(localStorage.getItem("qc-projects-view")||"null");if(v&&typeof v==="object")setPview({mode:v.mode==="all"?"all":"client",fold:v.fold&&typeof v.fold==="object"?v.fold:{},pins:Array.isArray(v.pins)?v.pins.filter((x:unknown)=>typeof x==="string"):[]})}catch{}},[]);
 const savePview=(v:typeof pview)=>{setPview(v);try{localStorage.setItem("qc-projects-view",JSON.stringify(v))}catch{}};
 const [addOpen,setAddOpen]=useState(false);
 const [openRec,setOpenRec]=useState<string|null>(null);
 const [openPay,setOpenPay]=useState<string|null>(null);
 const [recSec,setRecSec]=useState<""|"shop"|"cmp"|"est"|"fee">("");
 const [paySec,setPaySec]=useState<""|"due"|"sched"|"calc"|"docs">("");
 // opening a project or one of its sections starts at the top; `.shell.app>main` is the scroll container (globals.css)
 useEffect(()=>{if(!apple)return;try{document.querySelector(".shell.app>main")?.scrollTo(0,0);window.scrollTo(0,0)}catch{}},[ptab,openId,apple]);
 const schedJobs=useScheduleJobs(user);
 // «Заплановано»: старт у Графіку робіт ще попереду (Mubeena з понеділка) — окремий колір і вкладка
 const startOf=(s:Statement)=>upcomingStart(s,schedJobs,listRef.current);
 const stOf=(s:Statement)=>statementStatus(s,startOf(s));
 const ORDER:Record<StatusKey,number>={active:0,waiting:1,approval:2,paused:3,planned:4,done:5};
 const inTab=(s:Statement,k:StatusTab)=>{const st=stOf(s);return k==="all"||(k==="hold"?onHold(st):k==="done"?st==="done":k==="planned"?st==="planned":st==="active"||st==="waiting")};
 const [ready,setReady]=useState(false); // список з акаунта вже завантажено
 // пакет чеків: перегляд перед збереженням
 const [batch,setBatch]=useState<Draft[]|null>(null);
 const batchRef=useRef<Draft[]|null>(null);
 const [batchAsk,setBatchAsk]=useState(false);
 const [saving,setSaving]=useState(false);
 const [dragOn,setDragOn]=useState(false);
 const listRef=useRef<Statement[]>([]);
 const incomingBusy=useRef(false);
 listRef.current=list;
 const [report,setReport]=useState(false);
 const [hoursCal,setHoursCal]=useState(false);
 const [jobsCal,setJobsCal]=useState(false);
 useEffect(()=>{if(openCal){setOpenId(null);setJobsCal(true);onCalOpened?.()}},[openCal]); // eslint-disable-line react-hooks/exhaustive-deps
 const [ownMonth,setOwnMonth]=useState(()=>new Date().toLocaleDateString("sv-SE").slice(0,7)); // YYYY-MM

 // завантаження: локально одразу, потім з акаунта (таблиця user_statements)
 useEffect(()=>{
   setList(loadLocal());loaded.current=true;setReady(false);
   if(!user){setReady(true);return}
   supabase.from("user_statements").select("statements").eq("user_id",user.id).maybeSingle()
     .then(({data,error}:{data:any;error:any})=>{
       if(error){cloudOk.current=false;setReady(true);return}
       cloudOk.current=true;
       const cloud=data?.statements as Statement[]|undefined;
       if(Array.isArray(cloud)&&cloud.length){
         const fixed=normalizeCrew(cloud);
         setBase(cloud);
         if(fixed.changed){listRef.current=fixed.list;void saveCloud(fixed.list)}
         setList(fixed.list);try{localStorage.setItem(SK,JSON.stringify(fixed.list))}catch{}
       }
       setReady(true);
     });
 },[user]);

 function persist(next:Statement[]){
   next=normalizeCrew(next).list;
   listRef.current=next;
   setList(next);
   try{localStorage.setItem(SK,JSON.stringify(next))}catch{}
   if(user&&cloudOk.current)void saveCloud(next);
 }
 // ☁️ Зберігаємо в акаунт ТІЛЬКИ змінені проєкти (save_statements) — щоб телефон і комп'ютер не стирали зміни один одного
 function setBase(arr:Statement[]){const m=new Map<string,string>();for(const x of arr)m.set(x.id,JSON.stringify(x));baseRef.current=m}
 /** true — усі змінені проєкти збережені в акаунті (без помилок і без невирішених конфліктів) */
 async function saveCloud(next:Statement[],until=Infinity):Promise<boolean>{
   if(!user)return false;
   const base=baseRef.current;
   const changed=next.filter(x=>base.get(x.id)!==JSON.stringify(x));
   const deleted=[...base.keys()].filter(id=>!next.some(x=>x.id===id));
   if(!changed.length&&!deleted.length)return true;
   savingRef.current++;
   try{
     // 🔒 Compare-and-swap: кожен проєкт має номер версії (rev). Сервер приймає зміну, лише якщо rev не змінився з того часу,
     // як ми його бачили; інакше повертає конфлікт — тоді підтягуємо свіжу версію, зливаємо й пробуємо ще раз (до 3 разів).
     let todo=changed,pulledAny=false;
     for(let attempt=0;attempt<3;attempt++){
       if(todo.length){
         const {data:fresh,error:fe}=await supabase.from("user_statements").select("statements").eq("user_id",user.id).maybeSingle();
         const cloud=Array.isArray(fresh?.statements)?fresh!.statements as Statement[]:null;
         if(!fe&&cloud){
           for(let i=0;i<todo.length;i++){
             const x=todo[i];const c=cloud.find(s=>s.id===x.id);const bj=base.get(x.id);
             if(!c)continue;
             const cj=JSON.stringify(c);
             if(bj&&cj===bj)continue;
             const merged=merge3((bj?JSON.parse(bj):c) as Statement,x,c);
             if(JSON.stringify(merged)!==JSON.stringify(x)){todo[i]=merged;pulledAny=true}
             base.set(x.id,cj);
           }
         }
       }
       if(Date.now()>until)return false;   // the claim on helper records is running out (the phone slept): not saved, taken again later
       const {data:res,error}=await supabase.rpc("save_statements_cas",{p_changed:todo,p_deleted:attempt===0?deleted:[]});
       if(error){setMsg("Не вдалося зберегти в акаунт: "+error.message);return false}
       const revs=(res?.revs||{}) as Record<string,number>;const conflicts=new Set<string>((res?.conflicts||[]) as string[]);
       const saved=todo.filter(x=>!conflicts.has(x.id)).map(x=>({...x,rev:revs[x.id]??(x as any).rev}) as Statement);
       const byId=new Map(saved.map(s=>[s.id,s]));
       next=listRef.current.map(s=>byId.get(s.id)||s);
       listRef.current=next;setList(next);try{localStorage.setItem(SK,JSON.stringify(next))}catch{}
       for(const x of saved)base.set(x.id,JSON.stringify(x));
       if(attempt===0)for(const id of deleted)base.delete(id);
       todo=todo.filter(x=>conflicts.has(x.id));
       if(!todo.length)break;
       if(attempt===2){setMsg("Проєкт змінили на іншому пристрої під час збереження — онови сторінку й перевір.");return false}
     }
     if(pulledAny)setToast("🔄 Підтягнув свіжі зміни з акаунта й зберіг разом з твоїми");
     return true;
   }catch{return false}finally{savingRef.current--}
 }
 // повернувся в програму (з іншого пристрою могли щось додати) — підтягуємо свіже з акаунта
 useEffect(()=>{
   if(!user)return;
   const onVis=()=>{
     if(document.visibilityState!=="visible"||savingRef.current>0||!cloudOk.current)return;
     supabase.from("user_statements").select("statements").eq("user_id",user.id).maybeSingle().then(({data}:{data:any})=>{
       const cloud=data?.statements as Statement[]|undefined;if(!Array.isArray(cloud)||savingRef.current>0)return;
       // локальні ще не збережені зміни лишаємо, решту беремо з акаунта
       const base=baseRef.current;const local=listRef.current;
       const dirty=new Map(local.filter(x=>base.get(x.id)!==JSON.stringify(x)).map(x=>[x.id,x]));
       const merged=[...cloud.map(c=>dirty.get(c.id)||c),...local.filter(x=>dirty.has(x.id)&&!cloud.some(c=>c.id===x.id))];
       setBase(cloud);listRef.current=merged;setList(merged);try{localStorage.setItem(SK,JSON.stringify(merged))}catch{}
       if(dirty.size)void saveCloud(merged);
       void pullWorkerInbox(); // записи помічників, які не встигли зберегтися раніше, — ще раз
     });
   };
   document.addEventListener("visibilitychange",onVis);
   return()=>document.removeEventListener("visibilitychange",onVis);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[user]);
 // ---- 🎤 голосом: години, оплати, чеки без фото ----
 function applyVoice(acts:VoiceAction[]):string{
   const us=(d:string)=>{const m=String(d||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[2]}/${m[3]}/${m[1]}`:today()};
   const me=/^\s*(я|me|i|myself)?\s*$/i;
   let next=listRef.current.slice();const done:string[]=[];
   for(const a of acts){
     const s0=next.find(x=>x.id===a.project_id);if(!s0)continue;
     let s={...s0};
     if(a.type==="hours"){
       let crew=[...(s.crew||[])];
       let w=me.test(a.worker||"")?crew.find(c=>c.self):crew.find(c=>c.name.trim().toLowerCase()===a.worker.trim().toLowerCase());
       if(!w){w=me.test(a.worker||"")?{id:uid(),name:"Я",rate:0,self:true}:{id:uid(),name:a.worker.trim(),rate:0};crew=[...crew,w]}
       s={...s,crew,workLog:[...(s.workLog||[]),{id:uid(),date:us(a.date),workerId:w.id,hours:Math.round(a.hours*100)/100,note:a.note||undefined}]};
       done.push(`${a.hours} год → ${s.client}`);
     }else if(a.type==="payment"){
       s={...s,payments:[...s.payments,{id:uid(),date:us(a.date),amount:Math.round(a.amount*100)/100,method:a.method||"Zelle"}]};
       done.push(`оплата ${money(a.amount)} → ${s.client}`);
     }else{
       s={...s,receipts:[...s.receipts,{id:uid(),date:us(a.date),store:a.store||"",items:a.items||"",amount:Math.round(a.amount*100)/100}].sort(byDate)};
       done.push(`чек ${money(a.amount)} → ${s.client}`);
     }
     next=next.map(x=>x.id===s.id?{...s,updatedAt:new Date().toISOString()}:x);
   }
   persist(next);
   return done.length?"✓ Записано: "+done.join("; "):"Нічого не записано.";
 }

 // ⏱ картка «Ви на об'єкті» (застосунок, геозони) → записати години власника в проєкт
 useEffect(()=>{
   if(!ready)return;
   const take=()=>{
     const w=window as unknown as {__qcPendingHours?:{sid:string;hours:number;date:string;note:string}|null};
     const p=w.__qcPendingHours;if(!p)return;w.__qcPendingHours=null;
     if(!listRef.current.some(s=>s.id===p.sid)){setToast("⚠ Не знайшов цей проєкт — запишіть години вручну.");return}
     const text=applyVoice([{type:"hours",project_id:p.sid,date:p.date,hours:p.hours,worker:"",amount:0,method:"",store:"",items:"",note:p.note,confidence:1}]);
     setMsg(text);setToast(text);
   };
   take();window.addEventListener("qc-log-hours",take);return()=>window.removeEventListener("qc-log-hours",take);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[ready]);

 // ---- 👷 що надіслав помічник за посиланням (worker_inbox) → у розрахунки ----
 const pulling=useRef(false);
 const inboxRetry=useRef(0);
 async function pullWorkerInbox(){
   if(!user||pulling.current)return;pulling.current=true;
   try{await pullWorkerInboxInner();await pullMail();await pullStripe()}finally{pulling.current=false}
 }
 // ---- 💳 онлайн-оплати Stripe: сервер уже записав їх у проєкт; тут — страховка, якщо телефон перезаписав проєкт старою копією ----
 async function pullStripe(){
   if(!user)return;
   const {data,error}=await supabase.from("stripe_payments").select("id,sid,payment").eq("user_id",user.id).gte("created_at",new Date(Date.now()-120*864e5).toISOString());
   if(error||!data?.length)return;
   let next=listRef.current.slice();let added=0;
   for(const r of data as any[]){
     const s=next.find(x=>x.id===r.sid);if(!s||s.payments.some(p=>p.id===r.id))continue;
     const p=r.payment||{};next=next.map(x=>x.id===r.sid?{...x,payments:[...x.payments,{id:r.id,date:p.date||today(),amount:Number(p.amount)||0,method:p.method||"Card (online)"}],updatedAt:new Date().toISOString()}:x);added++;
   }
   if(added){persist(next);setMsg(`💳 Додано онлайн-оплат: ${added}.`)}
 }
 // ---- 📧 чеки з пошти (mail_receipts): впевнені — одразу в розрахунок, решта — «Розібрати» ----
 const [mailReview,setMailReview]=useState<any[]>([]);
 function addMailReceipt(lst:Statement[],row:any,sid:string,why?:string):Statement[]|null{
   if(sid===OWN_ID&&!lst.some(s=>s.id===OWN_ID))lst=[...lst,newOwnStatement()];
   const s=lst.find(x=>x.id===sid);if(!s)return null;
   const p=row.payload||{};
   if(lst.some(x=>findDuplicate({date:p.date,store:p.store,amount:Number(p.amount)||0,receiptNo:p.receiptNo},x.receipts||[])))return lst;
   const rc:Receipt={id:p.id||uid(),date:p.date||today(),store:p.store||"",items:p.items||"",amount:Number(p.amount)||0,photoPath:p.photoPath||undefined,receiptNo:p.receiptNo||undefined,card:p.card||undefined,codes:p.codes||undefined,full:p.full||undefined,paidBy:s.own?undefined:payerFor(p.card,undefined,cardList()),src:"mail",...((Number(p.amount)||0)<0?{kind:"return" as const,of:returnHint([s],p)?.rid}:{}),why:why??(row.reason||undefined),...(s.own?{category:guessOwnCategory(p.items||"")}:{})};
   return lst.map(x=>x.id===sid?{...x,receipts:[...x.receipts,rc].sort(byDate),updatedAt:new Date().toISOString()}:x);
 }
 /** зберегти й дочекатися підтвердження з акаунта; повертає збережену копію з акаунта або null */
 async function persistConfirmed(next:Statement[]):Promise<Statement[]|null>{
   next=normalizeCrew(next).list;listRef.current=next;setList(next);try{localStorage.setItem(SK,JSON.stringify(next))}catch{}
   if(!user||!cloudOk.current)return null;
   if(!(await saveCloud(next)))return null;
   const {data,error}=await supabase.from("user_statements").select("statements").eq("user_id",user.id).maybeSingle();
   return !error&&Array.isArray(data?.statements)?data!.statements as Statement[]:null;
 }
 const mailIn=(cloud:Statement[],row:any)=>{const p=row.payload||{};return cloud.some(x=>findDuplicate({date:p.date,store:p.store,amount:Number(p.amount)||0,receiptNo:p.receiptNo},x.receipts||[]))};
 async function pullMail(){
   if(!user)return;
   const {data,error}=await supabase.from("mail_receipts").select("id,sid,suggest,reason,payload,status,store").eq("user_id",user.id).is("applied_at",null).in("status",["auto","review"]).order("created_at");
   if(error||!data)return;
   let next=listRef.current.slice();const done:string[]=[];const lost:any[]=[];
   // ↩ returns always wait for the owner, also those received before this rule
   const isRet=(x:any)=>(Number(x.payload?.amount)||0)<0;
   for(const r of data.filter((x:any)=>x.status==="auto"&&!isRet(x))){const n2=addMailReceipt(next,r,r.sid);if(n2){next=n2;done.push(r.id)}else lost.push(r)}
   if(done.length){
     // позначаємо «додано» лише ті чеки, які акаунт підтвердив після збереження (без інтернету — лишаються на наступний раз)
     const cloud=await persistConfirmed(next);
     const ok=cloud?done.filter(id=>mailIn(cloud,data.find((x:any)=>x.id===id))):[];
     if(ok.length)await supabase.from("mail_receipts").update({applied_at:new Date().toISOString(),status:"applied"}).in("id",ok).is("applied_at",null);
     if(ok.length)setMsg(`📧 З пошти: ${ok.length} ${ok.length===1?"чек":"чеки"} розставлено по проєктах — видно «📧 з пошти» біля чека.`);
     if(ok.length<done.length)setMsg(`📧 ${done.length-ok.length} чек(и) з пошти ще не збережено в акаунт — нічого не втрачено, спробую ще раз.`);
   }
   setMailReview([...lost,...data.filter((x:any)=>x.status==="review"||isRet(x))]);
   window.dispatchEvent(new Event("qc-inbox-applied"));
 }
 async function chooseMail(row:any,sid:string){
   if(sid==="skip"){await supabase.from("mail_receipts").update({applied_at:new Date().toISOString(),status:"skipped"}).eq("id",row.id)}
   else{
     const n2=addMailReceipt(listRef.current.slice(),row,sid,sid===row.suggest&&row.reason?row.reason+" · підтвердив":"розставив вручну");
     if(!n2){setMsg("Проєкт не знайдено.");return}
     const cloud=await persistConfirmed(n2);
     if(!cloud||!mailIn(cloud,row)){setMsg("Чек ще не збережено в акаунт (немає зв'язку?) — спробуй ще раз.");return}
     await supabase.from("mail_receipts").update({applied_at:new Date().toISOString(),status:"applied",sid}).eq("id",row.id).is("applied_at",null);
   }
   setMailReview(x=>x.filter(r=>r.id!==row.id));
   window.dispatchEvent(new Event("qc-inbox-applied"));
 }
 /** 📍 mark a project as worked on today (GPS hours of the day) */
 function markGpsDay(sid:string,on:boolean){
   const day=gpsDay(),now=new Date().toISOString();
   persist(listRef.current.map(s=>s.id===sid?{...s,gpsDays:withDay(s.gpsDays,day,on),updatedAt:now}:s));
 }
 function moveReceipt(rid:string,from:string,to:string){
   let next=listRef.current.slice();if(to===OWN_ID&&!next.some(s=>s.id===OWN_ID))next=[...next,newOwnStatement()];
   const src=next.find(s=>s.id===from);const r=src?.receipts.find(x=>x.id===rid);const dst=next.find(s=>s.id===to);if(!src||!r||!dst)return;
   const moved:Receipt={...r,why:"перенесено вручну",...(dst.own?{category:r.category||guessOwnCategory(r.items)}:{})};
   const now=new Date().toISOString();
   next=next.map(s=>s.id===from?{...s,receipts:s.receipts.filter(x=>x.id!==rid),updatedAt:now}:s.id===to?{...s,receipts:[...s.receipts,moved].sort(byDate),updatedAt:now}:s);
   persist(next);setMsg(`↪ Чек ${r.store||""} ${money(Number(r.amount)||0)} перенесено в «${dst.client}${dst.project?` — ${dst.project}`:""}».`);
 }
 async function pullWorkerInboxInner(){
   if(!user||!cloudOk.current)return;
   const {data:links}=await supabase.from("worker_links").select("token,rate").eq("user_id",user.id);
   const rateOf=(t:string)=>Number((links||[]).find((l:any)=>l.token===t)?.rate)||0;
   // без втрат: забрати (на 10 хв) → додати → зберегти в акаунт → перевірити → лише тоді позначити доданими
   let until=0;
   const r=await processInbox({
     claim:async()=>{until=Date.now()+9*60e3;const {data,error}=await supabase.rpc("claim_inbox",{p_lease_sec:600});if(error)throw error;
       const rows=((data||[]) as (InboxRow&{claim_id:string})[]).sort((a,b)=>a.created_at.localeCompare(b.created_at));
       return {claimId:rows[0]?.claim_id??null,rows}},
     current:()=>listRef.current,
     save:async(next)=>{
       next=normalizeCrew(next).list;listRef.current=next;setList(next);try{localStorage.setItem(SK,JSON.stringify(next))}catch{}
       return saveCloud(next,until);
     },
     cloud:async()=>{const {data,error}=await supabase.from("user_statements").select("statements").eq("user_id",user.id).maybeSingle();if(error)return null;return Array.isArray(data?.statements)?data!.statements as Statement[]:null},
     finish:async(claimId,ids)=>{const {data,error}=await supabase.rpc("finish_inbox",{p_claim:claimId,p_ids:ids});if(error)throw error;return (data||[]) as string[]},
     release:async(claimId,ids)=>{await supabase.rpc("release_inbox",{p_claim:claimId,p_ids:ids})},
     helpers:{newId:uid,today,payer:(card,who)=>payerFor(card as string|undefined,who,cardList()),rateOf},
   }).catch(e=>({applied:[],returned:[],orphan:[],sum:{},error:e instanceof Error?e.message:"error"}) as InboxResult);
   if(r.applied.length)window.dispatchEvent(new Event("qc-inbox-applied"));
   if(r.error&&r.returned.length){
     const inAccount=[...baseRef.current.values()].map(x=>JSON.parse(x) as Statement);
     const back=withoutUnsaved(listRef.current,inAccount,r.returned);
     if(back.some((s,i)=>s!==listRef.current[i])){listRef.current=back;setList(back);try{localStorage.setItem(SK,JSON.stringify(back))}catch{}}
     setMsg(`Записи помічників (${r.returned.length}) поки не збережено в акаунт — нічого не втрачено, спробую ще раз автоматично.`);
     if(!inboxRetry.current)inboxRetry.current=window.setTimeout(()=>{inboxRetry.current=0;void pullWorkerInbox()},60e3); // повтор через хвилину (немає інтернету / конфлікт)
     return;
   }
   const txt=Object.entries(r.sum).map(([w,v])=>`👷 ${w}: ${[v.h?`${v.h} год`:"",v.r?`чеків ${v.r}`:"",v.p?`фото ${v.p}`:""].filter(Boolean).join(", ")}`).join("; ");
   if(txt&&r.applied.length)setMsg(txt+" — додано. Нижче в «🆕 Записали помічники» натисни рядок — відкриється потрібний проєкт і підсвітиться запис."+(Object.values(r.sum).some(v=>v.r)?" Чеки з фото перевір: чи правильно програма прочитала суму.":""));
 }
 useEffect(()=>{if(!ready||!user)return;const on=()=>void pullWorkerInbox();window.addEventListener("qc-inbox-new",on);return()=>window.removeEventListener("qc-inbox-new",on)
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[ready,user]);
 useEffect(()=>{if(ready&&user)void pullWorkerInbox()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[ready,user]);

 // ---- прийнятий естімейт → розрахунок в Оплатах ----
 type Pending={token:string;q:QuoteSnapshot&{chosenTier?:number;chosenOptions?:number[]};acceptedAt:string};
 const [pendingAcc,setPendingAcc]=useState<Pending[]>([]);
 const nrm=(x:string)=>String(x||"").trim().toLowerCase();
 function statementFromQuote(p:Pending):Statement{
   const q=p.q;const st=newStatement();
   st.client=q.client||"";st.clientId=(q as {clientId?:string}).clientId||undefined; // лише id з естімейту (явний вибір), не за іменемst.project=q.project||"";st.quoteToken=p.token;
   const calc=calcs.find(c=>c.shareToken===p.token);if(calc)st.calcId=calc.id;
   const tier=q.tiers?.length&&typeof q.chosenTier==="number"?q.tiers[q.chosenTier]:null;
   const lines=[...(tier?tier.lines:q.lines),...(q.chosenOptions||[]).map(i=>q.optional[i]).filter(Boolean)];
   // плата за закупівлю матеріалів з естімейту → у розрахунку це відсоток від фактичних чеків
   const feeLine=lines.find(l=>isMatFeeLine(l.name));if(feeLine)st.matFee=matFeePctOfLine(feeLine.name)||undefined;
   st.labor=lines.filter(l=>Number(l.labor)>0&&!isMatFeeLine(l.name)).map(l=>({id:uid(),description:l.name,amount:Math.round(Number(l.labor)*100)/100}));
   const disc=tier?Number(tier.totals.discount)||0:Number(q.totals?.discount)||0;
   if(disc>0)st.labor.push({id:uid(),description:q.totals?.discountLabel||"Package discount",amount:-Math.round(disc*100)/100});
   const a=acceptedAmounts(q);
   if(a.deposit>0)st.schedule=[{id:uid(),label:"Deposit",amount:a.deposit}];
   return st;
 }
 async function checkAccepted(){
   if(!user)return;
   const since=new Date(Date.now()-30*86400000).toISOString();
   const {data}=await supabase.from("shared_quotes").select("token,data,accepted_at").eq("user_id",user.id).eq("status","accepted").gte("accepted_at",since);
   const rows=((data||[]) as any[]).filter(r=>r.data&&!r.data.kind&&!r.data.stmtCreated&&String(r.data.client||"").trim());
   if(!rows.length){setPendingAcc([]);return}
   let list2=listRef.current.slice();let changed=false;const created:string[]=[];const ask:Pending[]=[];const mark:string[]=[];
   for(const r of rows){
     const p:Pending={token:r.token,q:r.data,acceptedAt:r.accepted_at};
     if(list2.some(s=>s.quoteToken===r.token)){mark.push(r.token);continue}
     const same=list2.find(s=>!s.own&&!s.quoteToken&&nrm(s.client)===nrm(p.q.client)&&nrm(s.project)===nrm(p.q.project));
     if(same){list2=list2.map(s=>s.id===same.id?{...s,quoteToken:r.token}:s);changed=true;mark.push(r.token);continue}
     // у клієнта вже є інші розрахунки — питаємо, щоб не задвоїти; немає — створюємо одразу
     if(list2.some(s=>!s.own&&nrm(s.client)===nrm(p.q.client))){ask.push(p);continue}
     list2=[statementFromQuote(p),...list2];changed=true;created.push(`${p.q.client} — ${p.q.project||"Estimate"}`);mark.push(r.token);
   }
   if(changed)persist(list2);
   for(const t of mark){const r=rows.find(x=>x.token===t);await supabase.from("shared_quotes").update({data:{...r.data,stmtCreated:true}}).eq("token",t)}
   setPendingAcc(ask);
   if(created.length)setMsg("✅ Клієнт прийняв — створено розрахунок: "+created.join("; ")+". Додавай чеки й оплати.");
 }
 useEffect(()=>{if(ready&&user)void checkAccepted()
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[ready,user]);
 async function resolvePending(p:Pending,create:boolean){
   if(create){const st=statementFromQuote(p);persist([st,...listRef.current]);setOpenId(st.id);setMsg("Створено з прийнятого естімейту. Додавай чеки й оплати.")}
   await supabase.from("shared_quotes").update({data:{...p.q,stmtCreated:true}}).eq("token",p.token);
   setPendingAcc(x=>x.filter(y=>y.token!==p.token));
 }

 const cur=list.find(s=>s.id===openId)||null;
 const coverUrls=useSignedUrls(user?list.map(thumbPathOf):[]);
 const curClient=cur?findClient(clientBook,cur.client,cur.clientId):null;
 const curSurvey=useMemo(()=>surveySources(curClient),[curClient]);
 // естімейт з калькулятора → розрахунок (новий або оновлюємо роботу в існуючому)
 useEffect(()=>{
   if(!incoming||!ready||incomingBusy.current)return;
   incomingBusy.current=true;   // the question below is asynchronous: never handle the same estimate twice
   void (async()=>{try{
   const same=listRef.current.find(s=>!s.own&&(incoming.quoteToken&&s.quoteToken===incoming.quoteToken)||
     (incoming.client.trim()&&s.client.trim().toLowerCase()===incoming.client.trim().toLowerCase()&&s.project.trim().toLowerCase()===incoming.project.trim().toLowerCase()));
   if(same&&await qmConfirm(`Розрахунок «${same.client||"без імені"}» вже є. Замінити в ньому роботу на цей естімейт? Чеки й оплати залишаться.`)){
     persist(listRef.current.map(s=>s.id===same.id?{...s,labor:[...keepDone(incoming.labor,s.labor),...s.labor.filter(l=>(s.changes||[]).some(c=>c.laborLineId===l.id))],quoteToken:incoming.quoteToken||s.quoteToken,calcId:incoming.calcId||s.calcId,matFee:incoming.matFee??s.matFee,updatedAt:new Date().toISOString()}:s));
     setOpenId(same.id);setMsg("Роботу оновлено з естімейту.");
   }else{
     persist([incoming,...listRef.current]);setOpenId(incoming.id);setMsg("Створено з естімейту. Додавай чеки й оплати.");
   }
   onIncomingDone?.();
   }finally{incomingBusy.current=false}})();
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[incoming,ready]);
 // 🔒 рядок «Change order #N» у «Роботі» завжди = сумі погодженого change order (щоб не розходилось)
 useEffect(()=>{
   if(!cur||!ready)return;
   let changed=false;
   const labor=cur.labor.map(l=>{const co=(cur.changes||[]).find(c=>c.status==="accepted"&&c.laborLineId===l.id);if(!co)return l;
     const tot=Math.round(co.lines.reduce((a,x)=>a+(Number(x.amount)||0),0)*100)/100;if(Math.abs((Number(l.amount)||0)-tot)<0.005)return l;changed=true;return {...l,amount:tot}});
   if(changed)patchStatement(cur.id,{labor});
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[openId,cur?.changes,ready]);
 function update(patch:Partial<Statement>){
   if(!cur)return;
   const id=cur.id;
   persist(listRef.current.map(s=>s.id===id?{...s,...patch,updatedAt:new Date().toISOString()}:s));
 }
 function patchStatement(id:string,patch:Partial<Statement>){
   persist(listRef.current.map(s=>s.id===id?{...s,...patch,updatedAt:new Date().toISOString()}:s));
 }
 function create(){const s=newStatement();persist([s,...list]);setOpenId(s.id);setMsg("")}
 function openOwn(){
   if(!list.some(s=>s.id===OWN_ID))persist([newOwnStatement(),...list]);
   setOpenId(OWN_ID);setMsg("");
 }
 function removeFiles(paths:(string|undefined)[]){
   const ps=paths.filter(Boolean) as string[];
   if(ps.length&&user)supabase.storage.from(BUCKET).remove(ps).then(()=>{});
 }
 async function remove(){
   if(!cur||!await qmConfirm(`Видалити розрахунок «${cur.client||"без імені"}»?`))return;
   removeFiles(cur.receipts.map(r=>r.photoPath));
   // the list may have been synced while the question was open — delete from the current one
   persist(listRef.current.filter(s=>s.id!==cur.id));setOpenId(null);
 }

 // рядки
 const setLine=<T extends {id:string},>(key:"labor"|"receipts"|"payments",id:string,patch:Partial<T>)=>{
   if(!cur)return;update({[key]:(cur[key] as unknown as T[]).map(x=>x.id===id?{...x,...patch}:x)} as any);
 };
 // 🏬 імпорт файлу з магазину: чеки в проєкти (і «Мої витрати», якщо треба — створюємо)
 function importStore(items:{sid:string;r:Receipt}[]){
   let next=[...listRef.current];
   if(items.some(x=>x.sid===OWN_ID)&&!next.some(s=>s.id===OWN_ID))next=[newOwnStatement(),...next];
   const now=new Date().toISOString();
   next=next.map(s=>{const add=items.filter(x=>x.sid===s.id).map(x=>x.r);return add.length?{...s,receipts:[...s.receipts,...add].sort(byDate),updatedAt:now}:s});
   persist(next);
 }
 // ↩ повернення в магазин: новий мінусовий чек, прив'язаний до цього
 function addReturn(r:Receipt){
   if(!cur)return;
   const ans=prompt(`Скільки повернули по чеку ${r.store||""} ${money(Number(r.amount)||0)}? (з податком, як на чеку повернення)`,String(Number(r.amount)||0));
   if(ans===null)return;const a=Math.round(Math.abs(Number(String(ans).replace(/[$,\s]/g,""))||0)*100)/100;if(!a)return;
   update({receipts:[...cur.receipts,{id:uid(),date:today(),store:r.store,items:`Return: ${r.items||""}`.trim(),amount:-a,kind:"return",of:r.id,paidBy:r.paidBy,card:r.card} as Receipt].sort(byDate)});
   setMsg(`↩ Додано повернення −${money(a)}. Якщо гроші пішли на іншу картку — зміни «Оплата».`);
 }
 const delLine=async(key:"labor"|"receipts"|"payments",id:string)=>{
   if(!cur)return;
   if(key==="receipts"){const r=cur.receipts.find(x=>x.id===id);if(r?.photoPath&&!await qmConfirm("Видалити чек разом з фото?"))return;removeFiles([r?.photoPath])}
   // read the lines again: the project may have been synced while the question was open
   const now=listRef.current.find(s=>s.id===cur.id)||cur;
   update({[key]:(now[key] as any[]).filter(x=>x.id!==id)} as any);
 };

 async function addReceiptPhotos(files:FileList|File[]|null,targetId?:string|null,screenshot=false){
   const target=list.find(s=>s.id===(targetId||cur?.id))||null;
   if(!target||!files?.length)return;
   if(openId!==target.id)setOpenId(target.id);
   setBusy(true);setMsg("");setToast(`⏳ Читаю чек${files.length>1?`и (${files.length})`:""}…`);
   const latest=list.find(s=>s.id===target.id)||target;
   // робоча копія чеків проєкту: сюди додаємо нові і в неї ж «вклеюємо» фото до чеків, вписаних вручну
   let receipts:Receipt[]=[...latest.receipts];
   let addedN=0,mergedN=0;const skipped:string[]=[];const attached:string[]=[];const failed:string[]=[];/** ↩ returns: filed elsewhere / not filed */const returned:string[]=[];let lastDate="";
   for(const f of Array.from(files)){
     try{
       const p=await prepareReceiptFile(f);
       const clean=screenshot||isPdf(f); // скріншот / PDF — вже «чисті», не обрізаємо
       // the AI always reads a photo at full resolution (a long receipt: in strips), never the shrunk copy;
       // a page from the iPhone document scanner is already cropped, but a long receipt is still tall and narrow
       const ai=isPdf(f)||(clean&&!isScanPage(f))?{dataUrl:p.dataUrl,strips:0}:await aiPhotoOf(f,p.dataUrl);
       const res=await fetch("/api/parse-receipt",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({photo:ai.dataUrl,strips:ai.strips,dbg:(ai as {dbg?:string}).dbg||""})});
       const d=await res.json();
       if(ai.strips)d.box=null;   // the AI's box is of the strips, not of the photo
       if(!res.ok)throw new Error(d?.error||"AI error");
       const hash=await imageHash(p.dataUrl).catch(()=>"");
       const card=String(d.card_last4||"").replace(/\D/g,"").slice(-4);
       const info={date:d.date||today(),store:d.store||"",items:d.items||"",amount:Number(d.total)||0,receiptNo:String(d.receipt_no||""),hash,card:card||undefined,codes:String(d.codes||"").slice(0,900)||undefined,full:String(d.all_items||"").slice(0,600)||undefined,paidBy:target.own?undefined:payerFor(card,undefined,cardList())};
       // обрізаємо по межах чека і зберігаємо фото (у папку проєкту pid)
       const savePhoto=async(pid:string,rid:string)=>{
       let photo:{photoPath?:string;photoData?:string}={};
       try{
         // скріншот з програми магазину — вже «чистий», не обрізаємо і не робимо сірим
         // обрізаємо з оригінального фото (повна роздільність), а не зі зменшеної копії для AI
         const orig=URL.createObjectURL(f);
         let scan=p.dataUrl;
         if(!clean){try{scan=await scanReceipt(orig,d.box||null)}catch{scan=await scanReceipt(p.dataUrl,d.box||null)}finally{URL.revokeObjectURL(orig)}}
         let saved=false;
         if(user){
           const path=`${user.id}/${pid}/${rid}.jpg`;
           const {error}=await supabase.storage.from(BUCKET).upload(path,dataUrlToBlob(scan),{contentType:"image/jpeg",upsert:true});
           if(!error){photo={photoPath:path};saved=true}
         }
         if(!saved)photo={photoData:clean?p.dataUrl:await shrinkImage(scan)};
       }catch{/* без фото, але з сумою */}
       return photo;
       };
       // ↩ повернення в магазин: сама програма не вирішує — питаємо, в який проєкт (підказка — де цей товар куплено).
       // Чек, який уже є в програмі, не питаємо: далі спрацює звичайна перевірка дублікатів.
       if(info.amount<0&&!listRef.current.some(x=>findDuplicate(info,x.receipts||[]))){
         const hint=returnHint(listRef.current,{...info,origReceiptNo:String(d.orig_receipt_no||"")});
         const opts=returnTargets(listRef.current,hint?.sid||target.id);
         setToast("");
         const pick=await qmChoose(`↩ Повернення ${info.store||""} ${money(info.amount)}. Куди зарахувати?${hint?`\nПідказка: ${hint.reason}`:""}`,opts.map(targetLabel));
         if(pick===null){returned.push(`${money(info.amount)} не зараховано — проєкт не вибрано`);continue}
         const to=opts[pick];
         const rid2=uid();const ph=await savePhoto(to.id,rid2);
         const rec:Receipt={id:rid2,...info,paidBy:to.own?undefined:payerFor(card,undefined,cardList()),kind:"return",of:hint?.sid===to.id?hint.rid:undefined,...ph};
         if(to.id===target.id){receipts.push(rec);addedN++;lastDate=normDate(info.date)||lastDate}
         else{
           const fresh=listRef.current.find(x=>x.id===to.id)||to;
           patchStatement(fresh.id,{receipts:[...(fresh.receipts||[]),rec].sort(byDate)});
           returned.push(`${money(info.amount)} → «${targetLabel(to)}»`);
         }
         continue;
       }
       // 0а) такий чек уже є в іншому проєкті, але БЕЗ фото (внесений з пошти/акаунта магазину) → просто прикріплюємо фото до нього
       const otherNoPhoto=listRef.current.filter(x=>x.id!==target.id).map(x=>({x,r:findDuplicate(info,x.receipts||[])})).find(o=>o.r&&!hasPhoto(o.r));
       if(otherNoPhoto){
         const ph=await savePhoto(otherNoPhoto.x.id,otherNoPhoto.r!.id);
         const fresh=listRef.current.find(x=>x.id===otherNoPhoto.x.id)||otherNoPhoto.x;
         patchStatement(fresh.id,{receipts:(fresh.receipts||[]).map(r=>r.id===otherNoPhoto.r!.id?{...r,hash:info.hash||r.hash,receiptNo:r.receiptNo||info.receiptNo,codes:r.codes||info.codes,full:r.full||info.full,...ph}:r)});
         attached.push(`${otherNoPhoto.r!.store||"чек"} ${money(Number(otherNoPhoto.r!.amount)||0)} → «${otherNoPhoto.x.own?"Мої витрати":otherNoPhoto.x.client||"Без імені"}»`);continue;
       }
       // 0) такий самий чек уже є в ІНШОМУ проєкті (будь-якого клієнта) → питаємо, щоб не задвоїти витрати
       const other=listRef.current.filter(x=>x.id!==target.id).map(x=>({x,r:findDuplicate(info,x.receipts||[])})).find(o=>o.r);
       if(other&&!await qmConfirm(`Цей чек уже є в іншому проєкті:\n${other.r!.date} · ${other.r!.store||"чек"} · ${money(Number(other.r!.amount)||0)}\nу «${other.x.client||"Без імені"}${other.x.project?` — ${other.x.project}`:""}».\n\nДодати його ще й сюди? (Скасувати — не додавати)`)){
         skipped.push(`${other.r!.date} · ${other.r!.store||"чек"} · ${money(Number(other.r!.amount)||0)} — уже в «${other.x.client||"Без імені"}»`);continue}
       // 1) такий чек з фото вже є → не додаємо
       const dup=findDuplicate(info,receipts);
       if(dup&&hasPhoto(dup)){skipped.push(`${dup.date} · ${dup.store||"чек"} · ${money(Number(dup.amount)||0)}`);lastDate=normDate(dup.date)||lastDate;continue}
       lastDate=normDate(info.date)||lastDate;
       // 2) є такий самий чек, вписаний вручну без фото → прикріплюємо фото до нього
       const manual=dup||findManualMatch(info,receipts);
       const rid=manual?manual.id:uid();
       const photo=await savePhoto(target.id,rid);
       if(manual){
         // дані з чека точніші за вписані вручну; категорію («Мої витрати») лишаємо
         receipts=receipts.map(r=>r.id===manual.id?{...r,...info,items:info.items||r.items,store:info.store||r.store,...photo}:r);
         mergedN++;
       }else{
         receipts.push({id:rid,...info,...photo});
         addedN++;
       }
       if((d.confidence??1)<0.7)failed.push(`${f.name}: перевір суму`);
       if(d.yearWas)failed.push(`рік прочитався як ${d.yearWas}, поставив ${info.date} — перевір дату`);
     }catch(e){failed.push(`${f.name}: ${e instanceof Error?e.message:String(e)}`)}
   }
   if(addedN||mergedN){
     // the current list: a return may have just been filed in another project
     const cur0=listRef.current;const now=cur0.find(s=>s.id===target.id)||latest;
     receipts.sort((a,b)=>new Date(a.date).getTime()-new Date(b.date).getTime());
     persist(cur0.map(s=>s.id===now.id?{...now,receipts,updatedAt:new Date().toISOString()}:s));
   }
   setBusy(false);
   const parts=addedN||(!skipped.length&&!attached.length&&!returned.length)?[`Додано чеків: ${addedN}.`]:[];
   if(returned.length)parts.push(`↩ Повернення: ${returned.join("; ")}.`);
   if(attached.length)parts.push(`📎 Чек уже був внесений — прикріпив до нього фото: ${attached.join("; ")}.`);
   if(mergedN)parts.push(`Фото прикріплено до чеків, вписаних вручну: ${mergedN}.`);
   if(skipped.length)parts.push(`⚠ Цей чек уже є — вдруге не додаю: ${skipped.join("; ")}.`);
   // «Мої витрати» показують один місяць: чек з іншого місяця — перемикаємо на його місяць, щоб його було видно
   if(target.own&&lastDate&&lastDate.slice(0,7)!==ownMonth){setOwnMonth(lastDate.slice(0,7));parts.push(`Чек за ${new Date(lastDate.slice(0,7)+"-15").toLocaleDateString("uk-UA",{month:"long",year:"numeric"})} — показую цей місяць.`)}
   const resText=parts.join(" ")+(failed.length?" Увага — "+failed.join("; "):addedN||mergedN?" Перевір суми з чеками.":"");
   setMsg(resText);setToast((addedN||mergedN?`${target.own?"Мої витрати":target.client||"Проєкт"}: `:"")+resText);
   if(fileRef.current)fileRef.current.value="";
   if(camRef.current)camRef.current.value="";
   targetRef.current=null;
 }
 // швидкий чек зі списку: вибрав клієнта → одразу камера
 // скріншот чека з програми Home Depot / Floor & Decor: скопіював → вставив
 async function pasteReceipt(id:string){
   setPicking(false);setMsg("");
   try{
     const cb=navigator.clipboard as Clipboard&{read?:()=>Promise<ClipboardItem[]>};
     if(!cb?.read)throw new Error("цей браузер не дає читати буфер кнопкою");
     const {files,types}=await filesFromClipboardItems(await cb.read());
     if(!files.length){setMsg(noClipMsg(types));return}
     await addReceiptPhotos(files,id,true);
   }catch(e){setMsg("Кнопка не змогла прочитати буфер ("+(e instanceof Error?e.message:String(e))+"). На ноутбуці: відкрий розрахунок, клікни в рамку «Вставити сюди» і натисни ⌘V.")}
 }
 function noClipMsg(types:string[]){
   const t=types.filter(x=>!x.startsWith("text/")||x==="text/html");
   return "У буфері немає картинки чи PDF"+(types.length?` (там: ${types.join(", ")})`:"")+
     (t.length?"":". Якщо копіював чек через Print → Поділитися → «Копіювати», iPhone кладе туди тільки текст — краще вибери «Зберегти у Файли» і додай через «🖼 Фото / PDF», або зроби скріншот.");
 }
 // Cmd+V / «Вставити» у відкритому розрахунку
 useEffect(()=>{
   if(!openId)return;
   const onPaste=async(e:ClipboardEvent)=>{
     const el=e.target as HTMLElement|null;
     const tag=el?.tagName;
     if(tag==="INPUT"||tag==="TEXTAREA")return;
     const inZone=!!el?.closest?.("[data-paste-zone]");
     const dt=e.clipboardData;
     // синхронно забираємо, поки буфер доступний
     const got=filesFromDataTransfer(dt);
     if(inZone)e.preventDefault();
     const {files,types}=await got;
     if(!files.length){if(inZone)setMsg(noClipMsg(types));return}
     e.preventDefault();addReceiptPhotos(files,openId,true);
   };
   window.addEventListener("paste",onPaste);
   return()=>window.removeEventListener("paste",onPaste);
 });
 // у застосунку на iPhone — сканер документів (сам обрізає краї, можна кілька чеків підряд); у браузері — звичайна камера
 function openCam(){
   const scan=nativeDocScan();
   if(!scan){camRef.current?.click();return}
   const target=targetRef.current;
   void scan.then(files=>{if(files.length)void addReceiptPhotos(files,target,true);else targetRef.current=null});
 }
 function quickReceipt(id:string){
   targetRef.current=id;setPicking(false);
   openCam();
 }

 // ---------- Пакет чеків: кілька фото / PDF (1 сторінка = 1 чек) → перегляд → «Додати всі» ----------
 function setB(fn:(d:Draft[]|null)=>Draft[]|null){batchRef.current=fn(batchRef.current);setBatch(batchRef.current)}
 const patchDraft=(key:string,patch:Partial<Draft>)=>setB(ds=>ds&&ds.map(d=>d.key===key?{...d,...patch}:d));

 // дублікати: проти чеків У ВСІХ проєктах (будь-якого клієнта) і проти попередніх чеків цього ж пакета
 function markDuplicates(){
   setB(ds=>{
     if(!ds)return ds;
     const all=listRef.current;
     const seen:Receipt[]=[];
     return ds.map(d=>{
       if(d.status!=="ok")return d.dupOf?{...d,dupOf:undefined}:d;
       let label="";
       for(const st of all){
         const r=findDuplicate(d,st.receipts||[]);
         if(r){label=`${r.date} · ${r.store||"чек"} · ${money(Number(r.amount)||0)} — у «${st.client||"Без імені"}${st.project?` — ${st.project}`:""}»`;break}
       }
       if(!label&&findDuplicate(d,seen))label="той самий чек уже є вище в цьому пакеті";
       if(!label)seen.push({id:d.key,date:d.date,store:d.store,items:"",amount:d.amount,receiptNo:d.receiptNo,hash:d.hash});
       if(label)return {...d,include:false,dupOf:label};
       return d.dupOf?{...d,dupOf:undefined,include:(Number(d.amount)||0)!==0}:d;
     });
   });
 }

 // у клієнта кілька проєктів → AI розкладає кожен чек у свій проєкт за тим, що куплено
 const sameClient=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
 function projectsFor(targetId:string){
   const t=listRef.current.find(s=>s.id===targetId);
   if(!t||t.own)return [];
   return listRef.current.filter(s=>!s.own&&sameClient(s.client,t.client));
 }
 async function autoAssign(){
   const ds=batchRef.current;if(!ds)return;
   const groups=new Map<string,Draft[]>();
   for(const d of ds){
     if(d.status!=="ok"||d.dupOf||!d.targetId||d.targetId==="new")continue;
     const projs=projectsFor(d.targetId);if(projs.length<2)continue;
     const k=projs.map(p=>p.id).sort().join(",");(groups.get(k)||groups.set(k,[]).get(k)!).push(d);
   }
   for(const [k,items] of groups){
     const projs=k.split(",").map(id=>listRef.current.find(s=>s.id===id)!).filter(Boolean);
     const projects=projs.map(p=>{
       const calc=findCalcFor(p,calcs);
       const ctx=[p.labor.map(l=>l.description).filter(Boolean).join("; "),calc?"Estimate items: "+(calc.items||[]).map(i=>i.name).slice(0,40).join("; "):"",
         p.receipts.length?"Receipts already filed: "+p.receipts.map(r=>r.items).filter(Boolean).slice(-15).join(" | "):""].filter(Boolean).join("\n");
       return {id:p.id,label:`${p.client} — ${p.project||"(no name)"}`,context:ctx};
     });
     try{
       setMsg("AI розкладає чеки по проєктах…");
       const res=await fetch("/api/receipt-assign",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({projects,receipts:items.map(d=>({key:d.key,date:d.date,store:d.store,items:d.items,amount:d.amount}))})});
       const j=await res.json();
       if(!res.ok)throw new Error(j?.error||"AI error");
       const m=new Map<string,{project_id:string;confidence:number;reason:string}>((j.assign||[]).map((a:any)=>[a.key,a]));
       setB(x=>x&&x.map(d=>{const a=m.get(d.key);return a&&!d.aiReason?.startsWith("↩")&&projs.some(p=>p.id===a.project_id)?{...d,targetId:a.project_id,aiConf:a.confidence,aiReason:a.reason}:d}));
       setMsg("");
     }catch(e){setMsg("Не вдалося розкласти по проєктах автоматично ("+errText(e)+") — вибери проєкт біля кожного чека.")}
   }
 }

 async function readDraft(key:string){
   const d=batchRef.current?.find(x=>x.key===key);if(!d)return;
   patchDraft(key,{status:"reading"});
   try{
     const ai=d.fromPdf?{dataUrl:d.dataUrl,strips:0}:await aiPhotoOf(d.file,d.dataUrl);
     const res=await fetch("/api/parse-receipt",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({photo:ai.dataUrl,strips:ai.strips,dbg:(ai as {dbg?:string}).dbg||""})});
     const j=await res.json();
     if(ai.strips)j.box=null;
     if(!res.ok)throw new Error(j?.error||"AI error");
     // фото — обрізаємо по межах чека з оригіналу; сторінка PDF (сканер Нотаток) — вже чиста
     let scan=d.dataUrl;
     if(!d.fromPdf){
       const orig=URL.createObjectURL(d.file);
       try{scan=await scanReceipt(orig,j.box||null)}catch{try{scan=await scanReceipt(d.dataUrl,j.box||null)}catch{/* лишаємо як є */}}
       finally{URL.revokeObjectURL(orig)}
     }
     // ↩ повернення: проєкт вибирає власник; програма лише підказує, де куплено
     if((Number(j.total)||0)<0){const h=returnHint(listRef.current,{date:j.date,store:j.store,codes:j.codes,origReceiptNo:j.orig_receipt_no});patchDraft(key,{targetId:"",aiConf:undefined,aiReason:h?`Підказка: ${h.reason}`:undefined})}
     if(j.yearWas)setMsg(`⚠ Рік на чеку прочитався як ${j.yearWas}, поставив ${j.date} — перевір дату.`);
     patchDraft(key,{status:"ok",date:j.date||today(),store:j.store||"",items:j.items||"",amount:Number(j.total)||0,
       receiptNo:String(j.receipt_no||""),card:String(j.card_last4||"").replace(/\D/g,"").slice(-4),confidence:typeof j.confidence==="number"?j.confidence:1,hash:await imageHash(d.dataUrl),scan,include:(Number(j.total)||0)!==0});
   }catch(e){patchDraft(key,{status:"error",error:errText(e),include:false})}
 }

 async function readAll(keys:string[]){
   let i=0;
   const worker=async()=>{while(i<keys.length&&batchRef.current){await readDraft(keys[i++])}};
   await Promise.all([worker(),worker(),worker()]);
   markDuplicates();
   await autoAssign();
 }

 // targetId: проєкт, куди скинули; null — з головної Оплат (шукаємо проєкт за назвою файлу)
 async function startBatch(files:File[],targetId:string|null){
   const fs=files.filter(isReceiptFile);
   if(!fs.length){setMsg("Тут немає фото чи PDF.");return}
   if(batchRef.current){setMsg("Спершу збережи або скасуй поточний пакет чеків.");return}
   setMsg("");setBatchAsk(!targetId);setBusy(true);
   const drafts:Draft[]=[];const errs:string[]=[];
   for(const f of fs){
     const tid=targetId||matchStatementByName(f.name,listRef.current)?.id||"";
     try{
       for(const p of await prepareReceiptPages(f))drafts.push({key:p.key,source:p.name,page:p.page,pages:p.pages,fromPdf:p.fromPdf,file:p.file,dataUrl:p.dataUrl,
         status:"wait",date:"",store:"",items:"",amount:0,receiptNo:"",confidence:1,hash:"",include:false,targetId:tid});
     }catch(e){errs.push(`${f.name}: ${errText(e)}`)}
   }
   setBusy(false);
   if(errs.length)setMsg("Не вдалося відкрити — "+errs.join("; "));
   if(!drafts.length)return;
   setB(()=>drafts);
   await readAll(drafts.map(d=>d.key));
 }

 function batchTarget(source:string,targetId:string){
   setB(ds=>ds&&ds.map(d=>d.source===source&&!(d.amount<0)?{...d,targetId,aiConf:undefined,aiReason:undefined}:d));
   markDuplicates();
   void autoAssign();
 }

 // довгий чек на 2 сторінки: приклеюємо сторінку до попередньої і читаємо ще раз
 async function joinDraft(key:string){
   const ds=batchRef.current;if(!ds)return;
   const i=ds.findIndex(d=>d.key===key);if(i<1)return;
   const prev=ds[i-1],d=ds[i];
   try{
     const merged=await joinReceiptImages(prev.dataUrl,d.dataUrl);
     setB(x=>x&&x.filter(y=>y.key!==key).map(y=>y.key===prev.key?{...y,dataUrl:merged,scan:undefined,status:"wait",dupOf:undefined}:y));
     await readDraft(prev.key);
     markDuplicates();
   }catch(e){setMsg("Не вдалося з'єднати: "+errText(e))}
 }

 async function saveBatch(){
   const ds=(batchRef.current||[]).filter(d=>d.include&&d.status==="ok");
   if(!ds.length||ds.some(d=>!d.targetId))return;
   const skipped=(batchRef.current||[]).filter(d=>d.dupOf&&!d.include).length;
   setSaving(true);
   let all=listRef.current.slice();
   const newIds:Record<string,string>={};
   const add:Record<string,Receipt[]>={};
   let noPhoto=0;
   for(let k=0;k<ds.length;k++){
     const d=ds[k];
     setMsg(`Зберігаю чеки… ${k+1} / ${ds.length}`);
     let tid=d.targetId;
     if(tid==="new"){
       if(!newIds[d.source]){const s={...newStatement(),client:baseName(d.source)};all=[s,...all];newIds[d.source]=s.id}
       tid=newIds[d.source];
     }
     const rid=uid();
     const rec:Receipt={id:rid,...((Number(d.amount)||0)<0?{kind:"return" as const}:{}),date:d.date||today(),store:d.store,items:d.items,amount:Number(d.amount)||0,receiptNo:d.receiptNo||undefined,hash:d.hash||undefined,card:d.card||undefined,paidBy:tid===OWN_ID?undefined:payerFor(d.card,undefined,cardList())};
     const img=d.scan||d.dataUrl;
     let saved=false;
     if(user){
       const path=`${user.id}/${tid}/${rid}.jpg`;
       const {error}=await supabase.storage.from(BUCKET).upload(path,dataUrlToBlob(img),{contentType:"image/jpeg",upsert:true});
       if(!error){rec.photoPath=path;saved=true}
     }
     if(!saved){try{rec.photoData=await shrinkImage(img)}catch{noPhoto++}}
     (add[tid]||=[]).push(rec);
   }
   const now=new Date().toISOString();
   persist(all.map(s=>add[s.id]?{...s,receipts:[...s.receipts,...add[s.id]].sort(byDate),updatedAt:now}:s));
   const ids=Object.keys(add);
   setB(()=>null);setSaving(false);
   if(ids.length===1)setOpenId(ids[0]);
   setMsg(`Додано чеків: ${ds.length}`+(ids.length>1?` у ${ids.length} проєкти`:"")+(skipped?`. Пропущено дублікатів: ${skipped}`:"")+(noPhoto?`. Без фото: ${noPhoto}`:"")+". Перевір суми з чеками.");
 }

 // перетягнути файли на сторінку (Mac) — той самий пакет
 const dropProps=(targetId:string|null)=>({
   onDragOver:(e:DragEvent)=>{if(Array.from(e.dataTransfer.types||[]).includes("Files")){e.preventDefault();if(!dragOn)setDragOn(true)}},
   onDragLeave:(e:DragEvent)=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDragOn(false)},
   onDrop:(e:DragEvent)=>{const fs=Array.from(e.dataTransfer.files||[]);if(!fs.length)return;e.preventDefault();setDragOn(false);startBatch(fs,targetId)},
 });

 const toastWarn=/⚠|Увага|вже є|уже є|Пропущено|Не вдалося|помилк/i.test(toast);
 const toastEl=toast&&typeof document!=="undefined"?createPortal(<div role="status" className={"noPrint qcToast"+(toast.startsWith("⏳")?" busy":toastWarn?" warn":"")} onClick={()=>setToast("")} style={{position:"fixed",left:10,right:10,top:"calc(env(safe-area-inset-top) + 10px)",zIndex:900,padding:"14px 16px",borderRadius:16,fontSize:16,fontWeight:700,lineHeight:1.35,boxShadow:"0 10px 30px rgba(16,24,40,.25)",background:toast.startsWith("⏳")?"#eff8ff":toastWarn?"#fffaeb":"#ecfdf3",border:`2px solid ${toast.startsWith("⏳")?"#84caff":toastWarn?"#fdb022":"#32d583"}`,color:toast.startsWith("⏳")?"#175cd3":toastWarn?"#93370d":"#067647"}}>{toast}{!toast.startsWith("⏳")&&<small style={{display:"block",fontWeight:500,opacity:.7,marginTop:4}}>Натисни, щоб сховати</small>}</div>,document.body):null;
 const batchView=batch&&<ReceiptBatch drafts={batch} list={list} askTarget={batchAsk} saving={saving}
   onPatch={patchDraft} onTarget={batchTarget} projectsFor={projectsFor} onJoin={joinDraft} onCancel={async ()=>{if(saving)return;if(await qmConfirm("Скасувати пакет? Нічого не буде додано.")){setB(()=>null);setMsg("")}}} onSave={saveBatch}/>;

 // фото чеків для PDF (з акаунта або локальна копія)
 async function loadPhotos(s:Statement):Promise<ReceiptPhoto[]>{
   const photos:ReceiptPhoto[]=[];
   for(const r of s.receipts){
     try{
       let dataUrl=r.photoData||"";
       if(!dataUrl&&r.photoPath){const {data}=await supabase.storage.from(BUCKET).download(r.photoPath);if(data)dataUrl=await blobToDataUrl(data)}
       if(!dataUrl)continue;
       const {w,h}=await imageSize(dataUrl);
       photos.push({label:`${r.date} · ${r.store||"Receipt"} · ${money(Number(r.amount)||0)}`,dataUrl,w,h});
     }catch{/* пропускаємо фото, яке не завантажилось */}
   }
   return photos;
 }
 async function deliver(blob:Blob,name:string,share:boolean){
   const file=new File([blob],name,{type:"application/pdf"});
   const nav=navigator as Navigator&{canShare?:(d:ShareData)=>boolean};
   if(share&&nav.share&&nav.canShare&&nav.canShare({files:[file]})){await nav.share({files:[file],title:file.name})}
   else{const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000)}
 }

 async function pdf(share:boolean){
   if(!cur)return;
   setBusy(true);
   try{
     const photos=withPhotos?await loadPhotos(cur):[];
     await deliver(await buildStatementPdf(cur,photos),statementFileName(cur),share);
   }catch(e){setMsg("Не вдалося зробити PDF: "+errText(e))}
   finally{setBusy(false)}
 }
 // усі чеки проєкту одним PDF — на iPhone відкриється «Поділитись» → «Зберегти у Файли»
 async function receiptsPdf(){
   if(!cur)return;
   setBusy(true);setMsg("Збираю чеки в PDF…");
   try{
     const photos=await loadPhotos(cur);
     const mobile=typeof matchMedia!=="undefined"&&matchMedia("(pointer:coarse)").matches;
     await deliver(await buildReceiptsPdf(cur,photos),receiptsFileName(cur),mobile);
     setMsg(`PDF з чеками: ${photos.length} шт.`);
   }catch(e){if((e as any)?.name!=="AbortError")setMsg("Не вдалося зробити PDF з чеками: "+errText(e));else setMsg("")}
   finally{setBusy(false)}
 }

 const inputs=<>
   <input ref={fileRef} type="file" accept="image/*,application/pdf,.pdf" multiple style={{display:"none"}} onChange={e=>{const fs=Array.from(e.target.files||[]);e.target.value="";startBatch(fs,cur?.id??null)}}/>
   <input ref={camRef} type="file" accept="image/*" capture="environment" style={{display:"none"}} onChange={e=>addReceiptPhotos(e.target.files,targetRef.current)}/>
 </>;

 // 🧾 Apple theme: a receipt is one compact row (photo, store, amount, date, what was bought, how it was paid);
 //    a tap opens the same editing form as before underneath it. Other themes keep the form always open.
 const payLabel=(r:Receipt):{text:string;warn?:boolean}=>{const v=r.paidBy===undefined?(r.card&&!cardList().includes(r.card)?"":"biz"):r.paidBy;
   return v===""?{text:"Хто платив?",warn:true}:v==="biz"?{text:"Бізнес-картка"}:v==="other"?{text:"Готівка / інше"}:{text:`${v} — своя картка`}};
 const recWrap=(r:Receipt,pay:{text:string;warn?:boolean;own?:boolean},form:React.ReactElement)=>{
   if(!apple)return form;
   const on=openRec===r.id||flash===r.id;const a=Number(r.amount)||0;
   return <div key={r.id} className={"qmh qmRec"+(on?" open":"")}>
     <div className="qm2-row" style={{padding:"10px 0",minHeight:60}}>
       <span className="qmRecThumb qmh-legacy">{(r.photoPath||r.photoData)?<ReceiptThumb r={r}/>:<span className="qm2-row-ico" style={{background:"#8E8E93",width:44,height:44,borderRadius:10}}><ReceiptIcon size={20}/></span>}</span>
       <button onClick={()=>setOpenRec(on?null:r.id)} aria-expanded={on} style={{display:"flex",flex:1,minWidth:0,alignItems:"center",gap:10,textAlign:"left"}}>
         <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{r.store||"Чек"}{isFresh(r)&&<> <Badge tone="orange">НОВЕ</Badge></>}{r.kind==="return"&&<> <Badge tone="gray">повернення</Badge></>}{r.kind==="deposit"&&<> <Badge tone="gray">депозит</Badge></>}</span>
           <span className="qm2-row-sub" style={{display:"block"}}>{r.items||"без опису"}</span>
           <span className="qm2-row-sub" style={{display:"block"}}>{r.date}{r.date?" · ":""}<span style={{color:pay.warn?"var(--red-text)":undefined}}>{pay.text}</span></span></span>
         <span className="qm2-num" style={{flex:"none",fontWeight:600,color:a<0?"var(--green-text)":undefined}}>{money(a)}</span>
         <ChevronRight size={18} className="qm2-chev" style={{transform:on?"rotate(90deg)":undefined}}/>
       </button>
     </div>
     {on&&<div className={"qmRecForm qmh-legacy"+(pay.own?" own":"")}>{form}</div>}
   </div>};
 const clients=list.filter(s=>!s.own);
 const ownSt=list.find(s=>s.id===OWN_ID);
 const inMonth=(r:Receipt,m:string)=>normDate(r.date).slice(0,7)===m;
 const catOf=(r:Receipt)=>r.category||guessOwnCategory(r.items);
 function ownTotal(m:string){return Math.round((ownSt?.receipts||[]).filter(r=>inMonth(r,m)).reduce((a,r)=>a+recAmt(r),0)*100)/100}

 if(!cur&&jobsCal)return <JobsSchedule user={user} list={list} apple={apple} onClose={()=>setJobsCal(false)}/>;
 if(!cur&&hoursCal)return <HoursCalendar list={list} onPatch={patchStatement} onClose={()=>setHoursCal(false)}/>;
 if(!cur&&report)return <YearReport list={list} calcs={calcs} onClose={()=>setReport(false)}/>;
 if(!cur){
   // 🧰 «Інструменти» під списком проєктів (один блок для обох режимів вигляду)
   const toolsBlock=<>
     {list.some(x=>!x.own)&&<VoiceLog list={list} onApply={applyVoice}/>}
     {!apple&&list.length>0&&<MonthEarnings list={list}/>}
     {!apple&&list.length>0&&<CrewOwed list={list}/>}
     <button className="estimate" onClick={()=>setJobsCal(true)} style={{background:"#eff8ff"}}>
       <span><b>📅 Графік робіт</b><small>Хто, з якого дня і скільки днів · найближчий вільний день</small></span>
       <span style={{textAlign:"right",alignSelf:"center"}}>›</span>
     </button>
     <button className="estimate" onClick={()=>setHoursCal(true)} style={{background:"#f0fdf4"}}>
       <span><b>🗓 Години по днях і тижнях</b><small>Календар: хто, де й скільки годин працював, підсумок тижня</small></span>
       <span style={{textAlign:"right",alignSelf:"center"}}>›</span>
     </button>
     <button className="estimate" onClick={()=>setReport(true)} style={{background:"#f5f3ff"}}>
       <span><b>📊 Річний звіт</b><small>Дохід по клієнтах і місяцях, мої витрати, CSV для бухгалтера</small></span>
       <span style={{textAlign:"right",alignSelf:"center"}}>›</span>
     </button>
     <button className="estimate" onClick={openOwn} style={{background:"#f0f9ff"}}>
       <span><b>🧰 Мої витрати</b><small>Інструменти й матеріали для себе — {new Date(ownMonth+"-15").toLocaleDateString("uk-UA",{month:"long"})}</small></span>
       <span style={{textAlign:"right"}}><strong>{money(ownTotal(ownMonth))}</strong><small className="muted">цей місяць</small></span>
     </button>
     <StoreImport list={list} onAdd={importStore}/>
     <MonthReceiptsButton list={list}/>
   </>;
   if(apple){
     // Layout and classes: approved demo Projects screen (redesign-v2, app/v2/(owner)/projects/page.tsx); data and actions are the app's own.
     const TONE:Record<StatusKey,"blue"|"orange"|"green"|"red"|"gray">={approval:"orange",paused:"gray",active:"blue",planned:"orange",waiting:"red",done:"green"};
     const n=(k:StatusTab)=>clients.filter(s=>inTab(s,k)).length;
     const qq=pq.trim().toLowerCase();
     const m0=(x:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(Math.round(x||0));
     const shown=[...clients].filter(s=>inTab(s,statusFilter)).filter(s=>!qq||[s.client,s.project,findClient(clientBook,s.client,s.clientId)?.name||"",findClient(clientBook,s.client,s.clientId)?.address||""].some(x=>String(x||"").toLowerCase().includes(qq))).sort((a,b)=>ORDER[stOf(a)]-ORDER[stOf(b)]);
     return <>{batchView}<div className="qmh"><div className="qmh-page" {...dropProps(null)} style={dragOn?{outline:"2px dashed var(--accent)",borderRadius:18}:undefined}>
       <div className="qm2-top"><span/><div className="qm2-top-actions">
         {topExtra}
         {list.length>0&&<button className="qm2-icon-btn" aria-label="Чек" disabled={busy} onClick={()=>setPicking(p=>!p)}><Camera size={24}/></button>}
         <button className="qm2-icon-btn" aria-label="Пакет чеків" disabled={busy||!!batch} onClick={()=>fileRef.current?.click()}><Files size={23}/></button>
         <button className="qm2-icon-btn" aria-label="Новий проєкт" onClick={create}><Plus size={26}/></button>
       </div></div>
       <h1 className="qm2-large">Проєкти</h1>
       <div className="qm2-toolbar">
         <label className="qm2-search"><Search size={18}/><input placeholder="Клієнт, проєкт або адреса" value={pq} onChange={e=>setPq(e.target.value)} aria-label="Пошук проєктів"/></label>
       </div>
       <div className="qm2-stats" style={{marginBottom:14}}>
         <div className="qm2-stat"><b>{n("active")}</b><span>В роботі</span></div>
         <div className="qm2-stat"><b>{n("planned")}</b><span>Заплановані</span></div>
         <div className="qm2-stat"><b>{n("done")}</b><span>Завершені</span></div>
       </div>
       <Segmented wrap label="Статус" value={statusFilter} onChange={setStatusFilter} options={[{value:"all",label:"Усі"},{value:"active",label:"В роботі"},{value:"planned",label:"Заплановані"},...(n("hold")||statusFilter==="hold"?[{value:"hold" as const,label:"Пауза / погодження"}]:[]),{value:"done",label:"Завершені"}]}/>
       {busy&&<p className="qm2-sub" style={{marginTop:10}}>Читаю…</p>}
       {picking&&<><div className="qm2-space"/><div className="qm2-list">
         <div className="qm2-row noicon"><span className="qm2-row-sub" style={{whiteSpace:"normal"}}>Для кого чек? «Фото» — камера; «Скріншот» — вставити скопійований скріншот з програми магазину.</span></div>
         {list.map(s=><div key={s.id} className="qm2-row noicon"><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{s.client||"Без імені"}</span>{s.project&&<span className="qm2-row-sub" style={{display:"block"}}>{s.project}</span>}</span>
           <button className="qm2-secondary" onClick={()=>quickReceipt(s.id)}><Camera size={16}/>Фото</button>
           <button className="qm2-secondary" onClick={()=>pasteReceipt(s.id)}><ClipboardPaste size={16}/>Скріншот</button></div>)}
       </div></>}
       <div className="qmh-legacy">{toastEl}{msg&&<MsgBox msg={msg}/>}</div>
       {(()=>{ // clients with several projects going on where somebody worked during the last week: today's projects for GPS
         const from=gpsDay(Date.now()-7*864e5);const by=new Map<string,Statement[]>();
         for(const s of clients)if(["active","waiting","paused","approval"].includes(stOf(s))){const k=s.clientId||normName(s.client);by.set(k,[...(by.get(k)||[]),s])}
         return [...by.values()].filter(g=>g.length>1&&g.some(s=>(s.workLog||[]).some(w=>normDate(w.date)>=from))).map(g=>{
           const on=g.filter(s=>(s.gpsDays||[]).includes(gpsDay()));
           return <details key={g[0].id} className="qm2-card qm2-pad" style={{marginTop:12}}>
             <summary style={{cursor:"pointer",minHeight:44,display:"flex",flexDirection:"column",justifyContent:"center"}}><b>📍 Проєкти на сьогодні · {g[0].client}</b><span className="qm2-row-sub" style={{whiteSpace:"normal"}}>{on.length?on.map(s=>s.project||"Проєкт").join(", "):"не вибрано"}</span></summary>
             <GpsDayPick sibs={g} onDay={markGpsDay}/>
           </details>})})()}
       <GpsDaySplit all={list} active={!!user}/>
       {mailReview.length>0&&<><div className="qm2-space"/><div className="qm2-card qm2-pad">
         <b>Чеки з пошти — куди? · {mailReview.length}</b>
         <div className="qm2-sub" style={{fontSize:14}}>Вибери проєкт. Синя кнопка — підказка програми. Повернення сама не зараховує.</div>
         {mailReview.map(r=>{const p=r.payload||{};const ret=(Number(p.amount)||0)<0;const targets=ret?returnTargets(list,r.suggest):[...list.filter(s=>!s.own&&stOf(s)!=="done"),...list.filter(s=>s.own)];if(!targets.some(s=>s.own))targets.push(newOwnStatement());return <div key={r.id} style={{marginTop:12,paddingTop:12,borderTop:"1px solid var(--sep)"}}>
           <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
             {p.photoPath&&<div className="qmh-legacy" style={{width:56,flex:"none"}}><ReceiptThumb r={{id:p.id,date:p.date,store:p.store,items:p.items,amount:p.amount,photoPath:p.photoPath}}/></div>}
             <div style={{flex:1,minWidth:0}}><b>{ret?"↩ Повернення · ":""}{p.store||r.store} · {money(Number(p.amount)||0)}</b><div className="qm2-row-sub" style={{whiteSpace:"normal"}}>{p.date} · {p.items}</div>{p.job&&<div className="qm2-row-sub" style={{whiteSpace:"normal",fontWeight:600}}>Job на чеку: {p.job}</div>}{r.reason&&<div className="qm2-row-sub" style={{whiteSpace:"normal"}}>{r.reason}</div>}</div>
           </div>
           <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:8}}>
             {targets.map(s=><button key={s.id} className={s.id===r.suggest?"qm2-primary":"qm2-secondary"} style={s.id===r.suggest?{width:"auto",minHeight:44,fontSize:15,borderRadius:12}:undefined} onClick={()=>chooseMail(r,s.id)}>{s.own?"Мої витрати":`${s.client}${s.project&&list.filter(x=>x.client===s.client).length>1?` — ${s.project.slice(0,24)}`:""}`}</button>)}
             <button className="qm2-secondary" onClick={()=>chooseMail(r,"skip")}>Не рахувати</button>
           </div>
         </div>})}
       </div></>}
       {pendingAcc.map(p=><div key={p.token}><div className="qm2-space"/><div className="qm2-card qm2-pad">
         <b>{p.q.client} прийняв(ла) естімейт «{p.q.project||"Estimate"}» — {money(acceptedAmounts(p.q).total)}</b>
         <div className="qm2-sub" style={{fontSize:14}}>У клієнта вже є інші розрахунки, тому питаю, щоб не задвоїти.</div>
         <div style={{display:"flex",gap:8,marginTop:10,flexWrap:"wrap"}}><button className="qm2-primary" style={{flex:1,minHeight:44}} onClick={()=>resolvePending(p,true)}><Plus size={18}/>Створити розрахунок</button><button className="qm2-secondary" style={{flex:1}} onClick={()=>resolvePending(p,false)}>Вже є / не треба</button></div>
       </div></div>)}
       <div className="qm2-space"/>
       {clients.length===0&&<div className="qm2-empty">Ще немає проєктів.</div>}
       {clients.length>0&&shown.length===0&&<div className="qm2-empty">Нічого не знайдено.</div>}
       {(()=>{
         // one stable key and colour per client: the client record's id; old records without an id fall back to the name
         const keyOf=(x:Statement)=>{const c=findClient(clientBook,x.client,x.clientId);return c?"id:"+c.id:x.clientId?"id:"+x.clientId:"name:"+normName(x.client)};
         const PAL=["#007AFF","#34C759","#FF9500","#AF52DE","#FF2D55","#00A3B4","#5856D6","#A2845E","#30B0C7","#D4572A"];
         const colorOf=(k:string)=>{let h=0;for(const ch of k)h=(h*31+ch.charCodeAt(0))>>>0;return PAL[h%PAL.length]};
         const nameOf=(x:Statement)=>findClient(clientBook,x.client,x.clientId)?.name||x.client||"Без імені";
         const ini=(nm:string)=>nm.split(/[\s&]+/).filter(Boolean).slice(0,2).map(w=>w[0]!.toUpperCase()).join("")||"?";
         const pins=new Set(pview.pins);
         const togglePin=(id:string)=>savePview({...pview,pins:pins.has(id)?pview.pins.filter(x=>x!==id):[...pview.pins,id]});
         const card=(s:Statement,withClient:boolean)=>{const t=statementTotals(s);const st=stOf(s);const m=STATUS_META[st];const start=startOf(s);const addr=findClient(clientBook,s.client,s.clientId)?.address;const pr=profitOf(s);const jr=jobRate(s);
           const pct=t.total>0?Math.min(100,Math.round(t.paid/t.total*100)):null;const pinned=pins.has(s.id);
           return <div key={s.id} className="qmProj" style={{["--cl" as string]:colorOf(keyOf(s))}}>
             <button className="qm2-pcard" onClick={()=>{setOpenId(s.id);setMsg("")}}>
               <div className="qm2-pcard-top">
                 <CoverThumb s={s} url={coverUrls[thumbPathOf(s)]}/>
                 <div style={{minWidth:0,flex:1}}>
                   <h3>{s.project||"Проєкт"}</h3>
                   {withClient&&<div className="qm2-row-sub">{nameOf(s)}</div>}
                   {addr&&<div className="qm2-row-sub" style={{display:"flex",alignItems:"center",gap:4,minWidth:0}}><MapPin size={13} style={{flex:"none"}}/><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{String(addr).trim()}</span></div>}
                 </div>
                 <Badge tone={TONE[st]}>{m.label}{st==="planned"&&start?` · з ${shortDate(start)}`:""}</Badge>
               </div>
               <div className="qm2-money3">
                 <div><span>Контракт</span><b>{m0(t.total)}</b></div>
                 <div><span>Отримано</span><b>{m0(t.paid)}</b></div>
                 <div><span>Залишок</span><b>{m0(t.balance)}</b></div>
               </div>
               {pct!==null&&<div style={{marginTop:8}}>
                 <div className="qm2-row-sub" style={{display:"flex",justifyContent:"space-between",gap:8}}><span>Оплачено{pr.cost>0&&pr.margin!==null?` · прибуток ${money0(pr.profit)} · ${pr.margin}%`:""}{st==="done"&&jr.hours>0?` · ${money0(jr.rate)}/год`:""}</span><span className="qm2-num">{pct}%</span></div>
                 <div className="qm2-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{width:`${pct}%`,background:pr.low?"var(--red)":undefined}}/></div>
               </div>}
             </button>
             <button className={"qmProjPin"+(pinned?" on":"")} aria-pressed={pinned} aria-label={pinned?"Відкріпити проєкт":"Закріпити проєкт зверху"} onClick={()=>togglePin(s.id)}><Pin size={17}/></button>
           </div>};
         const top=shown.filter(x=>pins.has(x.id));const rest=shown.filter(x=>!pins.has(x.id));
         const groups:{key:string;name:string;items:Statement[]}[]=[];
         for(const x of rest){const k=keyOf(x);const g=groups.find(y=>y.key===k);if(g)g.items.push(x);else groups.push({key:k,name:nameOf(x),items:[x]})}
         groups.sort((a,b)=>ORDER[stOf(a.items[0])]-ORDER[stOf(b.items[0])]||a.name.localeCompare(b.name));
         return <>
           {clients.length>0&&<div style={{marginBottom:12}}><Segmented label="Вигляд списку" value={pview.mode} onChange={v=>savePview({...pview,mode:v})} options={[{value:"client",label:"За клієнтами"},{value:"all",label:"Усі проєкти"}]}/></div>}
           {top.length>0&&<><div className="qmProjHead"><Pin size={15}/>Закріплені</div>{top.map(x=>card(x,true))}</>}
           {pview.mode==="all"?<>{top.length>0&&rest.length>0&&<div className="qmProjHead">Решта проєктів</div>}{rest.map(x=>card(x,true))}</>
           :groups.map(g=>{const allOf=clients.filter(x=>keyOf(x)===g.key);const owed=allOf.reduce((a,x)=>{const bal=statementTotals(x).balance;return a+(bal>0.005?bal:0)},0);
             // open unless folded by hand; a client whose listed projects are all finished starts folded; a search opens everything
             const folded=qq?false:(g.key in pview.fold?pview.fold[g.key]:g.items.every(x=>stOf(x)==="done"));const cnt=g.items.length;
             return <div key={g.key} className="qmProjGroup" style={{["--cl" as string]:colorOf(g.key)}}>
               <button className="qmProjClient" aria-expanded={!folded} onClick={()=>savePview({...pview,fold:{...pview.fold,[g.key]:!folded}})}>
                 <span className="qmProjAv" aria-hidden>{ini(g.name)}</span>
                 <span style={{flex:1,minWidth:0}}><b>{g.name}</b><span className="qm2-row-sub" style={{display:"block"}}>{cnt} {cnt===1?"проєкт":cnt<5?"проєкти":"проєктів"} · {owed>0.005?`залишок ${m0(owed)}`:"усе оплачено"}</span></span>
                 <ChevronRight size={20} className="qm2-chev" style={{transform:folded?undefined:"rotate(90deg)"}}/>
               </button>
               {!folded&&g.items.map(x=>card(x,false))}
             </div>})}
         </>})()}

       <h2 className="qm2-h2">Інструменти</h2>
       {list.some(x=>!x.own)&&<div className="qmh-legacy"><VoiceLog list={list} onApply={applyVoice}/></div>}
       <div className="qm2-list">
         <Row icon={<CalendarDays size={18}/>} iconBg="#007AFF" title="Графік робіт" sub="Хто, з якого дня і скільки днів · найближчий вільний день" onClick={()=>setJobsCal(true)}/>
         <Row icon={<Clock size={18}/>} iconBg="#34C759" title="Години по днях і тижнях" sub="Хто, де й скільки годин працював, підсумок тижня" onClick={()=>setHoursCal(true)}/>
         <Row icon={<BarChart3 size={18}/>} iconBg="#5856D6" title="Річний звіт" sub="Дохід по клієнтах і місяцях, мої витрати, CSV" onClick={()=>setReport(true)}/>
         <Row icon={<Wrench size={18}/>} iconBg="#FF9500" title="Мої витрати" sub={`Інструменти й матеріали для себе — ${new Date(ownMonth+"-15").toLocaleDateString("uk-UA",{month:"long"})}`} end={money(ownTotal(ownMonth))} onClick={openOwn}/>
       </div>
       <div className="qmh-legacy"><StoreImport list={list} onAdd={importStore}/>
       <MonthReceiptsButton list={list}/></div>
       <p className="qm2-sub" style={{fontSize:13,margin:"12px 4px 0"}}>Робота + чеки на матеріали − оплати клієнта = залишок. Пакет чеків: PDF з Нотаток, назва файлу = ім'я клієнта («Uzma.pdf») — сам знайду проєкт. {dragOn?"Відпусти — прочитаю всі чеки":"Можна перетягнути файли сюди."}</p>
     </div></div>{inputs}</>;
   }
   return <>{batchView}{!apple&&<HelperFresh list={list} onOpen={(sid,tab,id)=>{setOpenId(sid);setPtab(tab);if(id)setFlash(id);if(!apple)setTimeout(()=>document.getElementById(tab==="crew"?"crew-panel":"")?.scrollIntoView({behavior:"smooth",block:"start"}),250)}}/>}<section className="panel" {...dropProps(null)} style={dragOn?{outline:"2px dashed #2563eb",background:"#eff6ff"}:undefined}>
     <div className="head"><h1>Оплати</h1><div style={{display:"flex",gap:6,flexWrap:"wrap",justifyContent:"flex-end"}}>{list.length>0&&<button className="add" disabled={busy} onClick={()=>setPicking(p=>!p)}>{busy?"Читаю…":"📷 Чек"}</button>}<button className="add" disabled={busy||!!batch} onClick={()=>fileRef.current?.click()} title="Кілька фото або PDF з Нотаток — проєкт знайду за назвою файлу">📦 Пакет</button><button className="add" onClick={create}>＋ Новий</button></div></div>
     {picking&&<div style={{marginTop:10,padding:10,background:"#f8fafc",borderRadius:12}}>
       <small className="muted">Для кого чек? «📷 Фото» — камера; «📋 Скріншот» — вставити скопійований скріншот з програми магазину.</small>
       {list.map(s=><div key={s.id} style={{display:"grid",gridTemplateColumns:"1fr auto auto",gap:6,marginTop:6,alignItems:"center"}}>
         <b style={{fontSize:14}}>{s.client||"Без імені"}{s.project?` — ${s.project}`:""}</b>
         <button className="secondary" onClick={()=>quickReceipt(s.id)}>📷 Фото</button>
         <button className="secondary" onClick={()=>pasteReceipt(s.id)}>📋 Скріншот</button>
       </div>)}
     </div>}
     {toastEl}{msg&&<MsgBox msg={msg}/>}
     {mailReview.length>0&&<div style={{marginTop:10,padding:12,borderRadius:12,background:"#fffaeb",border:"1px solid #fedf89"}}>
       <b>🧾 Чеки з пошти — куди? · {mailReview.length}</b>
       <small className="muted" style={{display:"block"}}>Вибери проєкт. Синя кнопка — підказка програми. Повернення сама не зараховує.</small>
       {mailReview.map(r=>{const p=r.payload||{};const ret=(Number(p.amount)||0)<0;const targets=ret?returnTargets(list,r.suggest):[...list.filter(s=>!s.own&&stOf(s)!=="done"),...list.filter(s=>s.own)];if(!targets.some(s=>s.own))targets.push(newOwnStatement());return <div key={r.id} style={{marginTop:10,paddingTop:10,borderTop:"1px solid #fde68a"}}>
         <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
           {p.photoPath&&<div style={{width:56,flex:"none"}}><ReceiptThumb r={{id:p.id,date:p.date,store:p.store,items:p.items,amount:p.amount,photoPath:p.photoPath}}/></div>}
           <div style={{flex:1}}><b>{ret?"↩ Повернення · ":""}{p.store||r.store} · {money(Number(p.amount)||0)}</b><small style={{display:"block"}}>{p.date} · {p.items}</small>{p.job&&<small style={{display:"block",fontWeight:700}}>Job на чеку: {p.job}</small>}{r.reason&&<small className="muted" style={{display:"block"}}>{r.reason}</small>}</div>
         </div>
         <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:8}}>
           {targets.map(s=><button key={s.id} className={s.id===r.suggest?"primary":"secondary"} onClick={()=>chooseMail(r,s.id)} style={{padding:"8px 10px",fontSize:13}}>{s.own?"🧰 Мої витрати":`${s.client}${s.project&&list.filter(x=>x.client===s.client).length>1?` — ${s.project.slice(0,24)}`:""}`}</button>)}
           <button className="secondary" onClick={()=>chooseMail(r,"skip")} style={{padding:"8px 10px",fontSize:13}}>✕ Не рахувати</button>
         </div>
       </div>})}
     </div>}
     {pendingAcc.map(p=><div key={p.token} style={{marginTop:10,padding:12,borderRadius:12,background:"#ecfdf3",border:"1px solid #abefc6"}}>
       <b>✅ {p.q.client} прийняв(ла) естімейт «{p.q.project||"Estimate"}» — {money(acceptedAmounts(p.q).total)}</b>
       <small className="muted" style={{display:"block"}}>У клієнта вже є інші розрахунки, тому питаю, щоб не задвоїти.</small>
       <div className="actions" style={{marginTop:6}}><button className="primary" onClick={()=>resolvePending(p,true)}>＋ Створити розрахунок</button><button className="secondary" onClick={()=>resolvePending(p,false)}>Вже є / не треба</button></div>
     </div>)}
     <p className="muted" style={{marginTop:6}}>Робота + чеки на матеріали − оплати клієнта = залишок. PDF для клієнта однією кнопкою.</p>
     <p className="muted" style={{marginTop:4,fontSize:13}}>{dragOn?"Відпусти — прочитаю всі чеки":"📦 Пакет чеків: PDF з Нотаток, назва файлу = ім'я клієнта («Uzma.pdf») — сам знайду проєкт. Можна перетягнути файли сюди."}</p>
     {!apple&&<>
     {toolsBlock}
     </>}
     {clients.length>0&&<div style={{display:"flex",gap:6,marginTop:12,flexWrap:"wrap"}}>
       {([["all","Всі"],["active","В роботі"],["planned","Заплановані"],["hold","Пауза / погодження"],["done","Завершені"]] as const).map(([k,l])=>{const n=clients.filter(s=>inTab(s,k)).length;if((k==="planned"||k==="hold")&&!n)return null;return <button key={k} onClick={()=>setStatusFilter(k)} style={{borderRadius:999,padding:"7px 13px",fontWeight:700,fontSize:13,background:statusFilter===k?"#101828":"#eef2f7",color:statusFilter===k?"#fff":"#344054"}}>{l} · {n}</button>})}
     </div>}
     {clients.length===0?<p className="empty">Ще немає розрахунків.</p>:[...clients].filter(s=>inTab(s,statusFilter)).sort((a,b)=>ORDER[stOf(a)]-ORDER[stOf(b)]).map(s=>{const t=statementTotals(s);const st=stOf(s);const m=STATUS_META[st];const start=startOf(s);return(
       <button key={s.id} className="estimate" onClick={()=>{setOpenId(s.id);setMsg("")}} style={{borderLeft:`6px solid ${m.color}`,background:m.bg,opacity:st==="done"?0.85:1}}>
         <span><b>{s.client||"Без імені"}</b><small>{s.project||"Payment statement"}</small>{findClient(clientBook,s.client,s.clientId)?.address&&<small>📍 {findClient(clientBook,s.client,s.clientId)!.address}</small>}<small style={{color:m.color,fontWeight:800,marginTop:3}}>{st==="done"?"✓ ":st==="planned"?"🗓 ":"● "}{m.label}{st==="planned"&&start?` · з ${shortDate(start)}`:""}{s.status?" ✎":""}{st==="done"&&jobRate(s).hours>0?` · ${money(jobRate(s).rate)}/год`:""}</small>{(()=>{const p=profitOf(s);return p.cost>0&&p.margin!==null?<small style={{color:p.low?"#b42318":"#067647",fontWeight:700}}>💰 прибуток {money(p.profit)} · {p.margin}%{p.low?" ⚠":""}</small>:null})()}{st==="done"&&!s.reviewAsked?<small style={{color:"#b54708",fontWeight:700}}>⭐ попроси відгук у Google</small>:null}</span>
         <span style={{textAlign:"right"}}><strong>{money(t.balance)}</strong><small className="muted">залишок</small></span>
       </button>)})}
     {apple&&<><h2 style={{margin:"22px 0 6px",fontSize:20}}>Інструменти</h2>
     {toolsBlock}
     </>}
   </section>{inputs}</>;
 }

 // ---- 🧰 Мої витрати: свої інструменти й матеріали, підсумок за місяць ----
 if(cur.own){
   const rs=cur.receipts.filter(r=>inMonth(r,ownMonth)||!normDate(r.date));
   const byCat=OWN_CATS.map(c=>({c,sum:Math.round(rs.filter(r=>normDate(r.date)&&catOf(r)===c).reduce((a,r)=>a+recAmt(r),0)*100)/100}));
   const total=ownTotal(ownMonth);
   const year=ownMonth.slice(0,4);
   const yearTotal=Math.round(cur.receipts.filter(r=>normDate(r.date).startsWith(year)).reduce((a,r)=>a+recAmt(r),0)*100)/100;
   const monthName=new Date(ownMonth+"-15").toLocaleDateString("uk-UA",{month:"long",year:"numeric"});
   const summary=[`Мої витрати на роботу — ${monthName}`,...byCat.filter(x=>x.sum).map(x=>`${x.c}: ${money(x.sum)}`),`Разом: ${money(total)}`].join("\n");
   const copySummary=async()=>{try{await navigator.clipboard.writeText(summary);setMsg("Скопійовано — встав у свою таблицю.")}catch{setMsg(summary)}};
   const csv=()=>{
     const q=(v:unknown)=>`"${String(v??"").replace(/"/g,'""')}"`;
     const lines=[["Дата","Магазин","Що купив","Категорія","Сума"].map(q).join(","),
       ...rs.filter(r=>normDate(r.date)).sort((a,b)=>normDate(a.date).localeCompare(normDate(b.date))).map(r=>[r.date,r.store,r.items,catOf(r),(Number(r.amount)||0).toFixed(2)].map(q).join(",")),
       "",...byCat.map(x=>[q(""),q(""),q(""),q(x.c),x.sum.toFixed(2)].join(",")),[q(""),q(""),q(""),q("Разом"),total.toFixed(2)].join(",")];
     const blob=new Blob(["\ufeff"+lines.join("\n")],{type:"text/csv;charset=utf-8"});
     const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`Мої витрати ${ownMonth}.csv`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
   };
   return <>
     <div className="screenbar noPrint"><button onClick={()=>setOpenId(null)}>← Список</button><b>🧰 Мої витрати</b><span/></div>
     {batchView}
     <section className="panel" {...dropProps(cur.id)} style={dragOn?{outline:"2px dashed #2563eb",background:"#eff6ff"}:undefined}>
       <p className="muted" style={{marginTop:0}}>Інструменти й матеріали, які купуєш для себе (не для клієнта). Чеки — так само: фото, пакет PDF або вручну.</p>
       <label>Місяць<input type="month" value={ownMonth} onChange={e=>e.target.value&&setOwnMonth(e.target.value)}/></label>
       <div className="actions" style={{marginTop:10}}>
         <button className="primary" disabled={busy} onClick={()=>{targetRef.current=cur.id;openCam()}}>{busy?"Читаю…":"📷 Чек"}</button>
         <button className="secondary" disabled={busy||!!batch} onClick={()=>fileRef.current?.click()}>📦 Пакет (фото / PDF)</button>
         <button className="secondary" onClick={()=>{const [y,m]=ownMonth.split("-");const now=new Date();const d=now.toLocaleDateString("sv-SE").startsWith(ownMonth)?today():`${m}/01/${y}`;update({receipts:[...cur.receipts,{id:uid(),date:d,store:"",items:"",amount:0}]})}}>＋ Вручну</button>
       </div>
       {rs.length===0&&<p className="empty">За {monthName} ще нічого.</p>}
       {rs.sort((a,b)=>normDate(a.date).localeCompare(normDate(b.date))).map((r:Receipt)=>recWrap(r,{text:catOf(r),own:true},<div key={r.id} style={{display:"grid",gridTemplateColumns:"56px 1fr 42px",gap:8,marginTop:10,alignItems:"start",paddingBottom:10,borderBottom:"1px solid #f2f4f7"}}>
         <div>{(r.photoPath||r.photoData)?<ReceiptThumb r={r}/>:<span className="muted" style={{fontSize:11}}>без фото</span>}</div>
         <div style={{display:"grid",gap:6,minWidth:0}}>
           <div style={{display:"grid",gridTemplateColumns:"minmax(0,130px) minmax(0,1fr) minmax(0,100px)",gap:6}}>
             <DateInput value={r.date} style={!normDate(r.date)?{borderColor:"#f04438"}:undefined} onChange={v=>setLine<Receipt>("receipts",r.id,{date:v})}/>
             <input placeholder="Магазин" value={r.store} onChange={e=>setLine<Receipt>("receipts",r.id,{store:e.target.value})}/>
             <input type="number" inputMode={Number(r.amount)<0?undefined:"decimal"} step="0.01" value={r.amount} onChange={e=>setLine<Receipt>("receipts",r.id,{amount:Number(e.target.value)||0})}/>
           </div>
           <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 130px",gap:6}}>
             <input placeholder="Що купив" value={r.items} onChange={e=>setLine<Receipt>("receipts",r.id,{items:e.target.value})}/>
             {r.by&&<small style={{color:apple?"#636366":"#7a5af8",fontWeight:apple?400:700}}>👷 додав {r.by}</small>}
             <select value={catOf(r)} onChange={e=>setLine<Receipt>("receipts",r.id,{category:e.target.value})}>{OWN_CATS.map(c=><option key={c}>{c}</option>)}</select>
             {(r.src==="mail"||r.why)&&<small style={{color:"#175cd3",fontWeight:700}}>{r.src==="mail"?"📧 з пошти":""}{r.src==="mail"&&r.why?" · ":""}{r.why||""}</small>}
             <select value="" onChange={e=>{if(e.target.value)moveReceipt(r.id,cur.id,e.target.value)}} style={{padding:"6px 8px",fontSize:13,color:"#475467"}}><option value="">↪ Це для клієнта…</option>{list.filter(s=>!s.own).map(s=><option key={s.id} value={s.id}>{s.client}{s.project?` — ${s.project}`:""}</option>)}</select>
           </div>
           <ReceiptKind r={r} all={cur.receipts} onPatch={p=>setLine<Receipt>("receipts",r.id,p)} onReturn={()=>addReturn(r)}/>
           {!normDate(r.date)&&<small style={{color:"#b42318"}}>Виправ дату (MM/DD/YYYY), інакше чек не потрапить у місяць.</small>}
         </div>
         <button className="remove" onClick={()=>delLine("receipts",r.id)}>×</button>
       </div>))}
     </section>
     {toastEl}{msg&&<MsgBox msg={msg}/>}
     <section className="total">
       {byCat.filter(x=>x.sum).map(x=><div key={x.c}><span>{x.c}</span><span>{money(x.sum)}</span></div>)}
       <div className="grand"><span>Разом за {monthName}</span><b>{money(total)}</b></div>
       <div><span>З початку {year} року</span><span>{money(yearTotal)}</span></div>
     </section>
     <div className="actions noPrint"><button className="primary" onClick={copySummary}>📋 Скопіювати для таблиці</button><button className="secondary" onClick={csv}>⬇ CSV за місяць</button></div>
     {inputs}
   </>;
 }

 const t=statementTotals(cur);
 // ---- план / факт ----
 const linked=findCalcFor(cur,calcs);
 const plan=linked?planFromCalc(linked):null;
 const show=(k:typeof ptab)=>!apple||ptab===k;
 // Apple theme: everything that used to hang under the overview is its own page; other themes keep one long page.
 const sub=(k:typeof ptab)=>apple?ptab===k:true;
 const shopCall=async(x:any)=>{const r=await fetch("/api/shop",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...x,sid:cur.id})});const j=await r.json();if(!r.ok)throw new Error(j.error);return j};

 // totals and document actions as elements: the classic themes show them under the project, the Apple theme in «Payments»
 const shareInvoice=async()=>{if(!user)return;
     try{const link=await invoiceLink(user,cur);
       const nav=navigator as Navigator&{share?:(d:ShareData)=>Promise<void>};
       if(nav.share&&/iPhone|iPad|Android/i.test(navigator.userAgent)){try{await nav.share({text:link});setMsg("Посилання на рахунок: "+link);return}catch{}}
       try{await navigator.clipboard.writeText(link);setMsg("Посилання на рахунок скопійовано: "+link)}catch{setMsg("Посилання на рахунок: "+link)}
     }catch(e){setMsg("Не вдалося: "+(e instanceof Error?e.message:String(e)))}};
 const sharePortal=async()=>{if(!user)return;
     try{const link=await clientPortalLink(user,cur.client,cur.clientId);
       const nav=navigator as Navigator&{share?:(d:ShareData)=>Promise<void>};
       if(nav.share&&/iPhone|iPad|Android/i.test(navigator.userAgent)){try{await nav.share({text:link});setMsg("Кабінет клієнта: "+link);return}catch{}}
       try{await navigator.clipboard.writeText(link);setMsg(`Кабінет клієнта «${cur.client}» (усі його проєкти й залишки) скопійовано: `+link)}catch{setMsg("Кабінет клієнта: "+link)}
     }catch(e){setMsg("Не вдалося: "+(e instanceof Error?e.message:String(e)))}};
 const shopEl=<section className="panel"><ShopList key={cur.id} call={shopCall}/></section>;
 const estLinkEl=<section className="panel" style={{padding:"10px 14px"}}><label style={{margin:0}}><small className="muted">Естімейт цього проєкту (для порівняння матеріалів і графіка оплат)</small>
     <select value={linked?.id||(cur.calcId==="none"?"none":"")} onChange={e=>update({calcId:e.target.value||undefined})}>
       <option value="">{linked?"":"— вибери естімейт —"}</option>
       {calcs.map(c=><option key={c.id} value={c.id}>{c.client||"Без імені"}{c.project?` — ${c.project}`:""} · {money(c.total)} · {new Date(c.updatedAt).toLocaleDateString("uk-UA")}</option>)}
       <option value="none">Без естімейту</option>
     </select></label></section>;
 const feeEl=<section className="panel" style={{padding:"10px 14px"}}>
     <label style={{margin:0,display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
       <span style={{flex:1,minWidth:180}}>🛒 Закупівля й доставка матеріалів<small className="muted" style={{display:"block"}}>{t.matFeePct>0?<>Клієнт платить {t.matFeePct}% від матеріалів — зараз {money(t.matFee)}. Рахується саме від чеків.</>:"Не береться в цьому проєкті."}</small></span>
       <select value={String(Number(cur.matFee)||0)} onChange={async e=>{const v=Number(e.target.value)||0;if(v>0&&!(Number(cur.matFee)>0)&&!await qmConfirm(`Додати клієнту ${v}% від матеріалів за закупівлю й доставку?\n\nКлієнт побачить цей рядок у рахунку. Вмикай, якщо це було в естімейті або ви про це домовились.`))return;update({matFee:v||undefined})}} style={{width:110}}>
         {[0,10,15,20].concat([0,10,15,20].includes(Number(cur.matFee)||0)?[]:[Number(cur.matFee)]).map(v=><option key={v} value={v}>{v?`${v}%`:"немає"}</option>)}
       </select>
     </label>
   </section>;
 const cmpEl=<MaterialsCompare st={cur} calc={linked} planMat={plan?plan.materials:null} onPatch={update}/>;
 const hasPh=cur.receipts.some(r=>r.photoPath||r.photoData);
 const docsAppleEl=<>
         {!cur.own&&<label className="qm2-row noicon" style={{background:"var(--card)",borderRadius:18,marginBottom:10,boxShadow:"var(--shadow)"}}><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>Без оплати карткою</span><span className="qm2-row-sub" style={{display:"block"}}>У рахунку клієнта лишаються чек, Zelle, готівка</span></span><input type="checkbox" className="qm2-switch" checked={!!cur.noCard} onChange={e=>update({noCard:e.target.checked||undefined})}/></label>}
         {hasPh&&<label className="qm2-row noicon" style={{background:"var(--card)",borderRadius:18,marginBottom:10,boxShadow:"var(--shadow)"}}><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>Додати фото чеків у PDF</span></span><input type="checkbox" className="qm2-switch" checked={withPhotos} onChange={e=>setWithPhotos(e.target.checked)}/></label>}
         <div className="qm2-list">
           <Row icon={<FileDown size={18}/>} iconBg="#FF3B30" title="Завантажити PDF" onClick={busy?undefined:()=>pdf(false)}/>
           <Row icon={<Send size={18}/>} iconBg="#34C759" title="Надіслати PDF" onClick={busy?undefined:()=>pdf(true)}/>
           {user&&<Row icon={<Link2 size={18}/>} iconBg="#007AFF" title="Рахунок клієнту" sub="Посилання, завжди свіжі цифри" onClick={busy?undefined:shareInvoice}/>}
           {user&&!cur.own&&cur.client&&<Row icon={<Globe size={18}/>} iconBg="#5856D6" title="Кабінет клієнта" sub={`Усі проєкти ${cur.client} одним посиланням`} onClick={busy?undefined:sharePortal}/>}
           {hasPh&&<Row icon={<ReceiptIcon size={18}/>} iconBg="#FF9500" title="Усі чеки проєкту (PDF)" onClick={busy?undefined:receiptsPdf}/>}
         </div></>;
 const scheduleEl=<PaymentSchedule st={cur} contractTotal={plan?Math.round((plan.total+(cur.changes||[]).filter(c=>c.status==="accepted").reduce((a,c)=>a+c.lines.reduce((b,l)=>b+(Number(l.amount)||0),0),0))*100)/100:t.total} depositPct={linked?.depositPct} onPatch={update}/>;
 const totalEl=
   <section className="total">
     <div><span>Робота</span><span>{money(t.laborLines)}</span></div>
     {t.discount>0&&<div><span>Знижка</span><span>−{money(t.discount)}</span></div>}
     {t.included?<div><span>Матеріали входять у ціну <small className="muted">(чеки {money(t.receipts)} — твої витрати)</small></span><span>—</span></div>
       :t.fixed?<><div><span>Матеріали (за естімейтом)</span><span>{money(t.matPlan)}</span></div>{t.matOver>0&&<div><span>+ Матеріали понад естімейт</span><span>{money(t.matOver)}</span></div>}</>
       :<div><span>Матеріали за чеками</span><span>{money(t.materials)}</span></div>}
     {t.matFee>0&&<div><span>Закупівля й доставка матеріалів ({t.matFeePct}%)</span><span>{money(t.matFee)}</span></div>}
     <div><span>Разом</span><b>{money(t.total)}</b></div>
     <div><span>Отримано</span><span>−{money(t.paid)}</span></div>
     <div className="grand"><span>{t.balance>=0?"Залишок до оплати":"Переплата"}</span><b>{money(Math.abs(t.balance))}</b></div>
   </section>;
 const docsEl=<>
   {!cur.own&&<label className="noPrint" style={{display:"flex",gap:8,alignItems:"center",margin:"0 4px 10px"}}><input type="checkbox" style={{width:"auto"}} checked={!!cur.noCard} onChange={e=>update({noCard:e.target.checked||undefined})}/>Без оплати карткою в рахунку клієнта (чек, Zelle, готівка)</label>}
   {cur.receipts.some(r=>r.photoPath||r.photoData)&&<label className="noPrint" style={{display:"flex",gap:8,alignItems:"center",margin:"0 4px 10px"}}><input type="checkbox" style={{width:"auto"}} checked={withPhotos} onChange={e=>setWithPhotos(e.target.checked)}/>Додати фото чеків у PDF</label>}
   <div className="actions noPrint"><button className="primary" disabled={busy} onClick={()=>pdf(false)}>Завантажити PDF</button><button className="secondary" disabled={busy} onClick={()=>pdf(true)}>Надіслати PDF</button></div>
   {user&&<div className="actions noPrint" style={{marginTop:8}}><button className="secondary" disabled={busy} onClick={shareInvoice}>🔗 Рахунок клієнту (посилання, завжди свіжі цифри)</button></div>}
   {user&&!cur.own&&cur.client&&<div className="actions noPrint" style={{marginTop:8}}><button className="secondary" disabled={busy} onClick={sharePortal}>👤 Кабінет клієнта — усі проєкти {cur.client} одним посиланням</button></div>}
   {cur.receipts.some(r=>r.photoPath||r.photoData)&&<div className="actions noPrint" style={{marginTop:8}}><button className="secondary" disabled={busy} onClick={receiptsPdf}>📥 Скачати всі чеки проєкту (PDF)</button></div>}
 </>;
 return <>
   {!apple&&<div className="screenbar noPrint"><button onClick={()=>setOpenId(null)}>← {apple?"Проєкти":"Список"}</button><b>{apple?"":"Розрахунок"}</b><button onClick={remove} style={{color:"#b42318"}}>Видалити</button></div>}
   {apple&&(()=>{const p=profitOf(cur);const st=stOf(cur);const m=STATUS_META[st];
     // Layout and classes: approved demo project page (redesign-v2, components/v2/owner/ProjectDetails.tsx); data and actions are the app's own.
     const TONE:Record<StatusKey,"blue"|"orange"|"green"|"red"|"gray">={approval:"orange",paused:"gray",active:"blue",planned:"orange",waiting:"red",done:"green"};
     const c=findClient(clientBook,cur.client,cur.clientId);const title=cur.project||cur.client||"Проєкт";
     const fresh=(k:string)=>freshRows([cur]).some(f=>f.tab===k);
     const nu=(k:string)=>fresh(k)?<Badge tone="orange">НОВЕ</Badge>:undefined;
     const due=dueNowOf(cur,t);
     const TITLES:Record<typeof ptab,string>={over:"",rec:"Матеріали й чеки",pay:"Оплати",crew:"Команда й години",photo:"Фото проєкту",work:"Перелік робіт",co:"Доплати",hours:"Бюджет годин",dec:"Рішення клієнта",info:"Деталі проєкту",access:"Доступ до об’єкта",stores:"Найближчі магазини",docs:"Рахунок і PDF",profit:"Прибуток детально",review:"Відгук клієнта",settings:"Налаштування проєкту",punch:"Доробки та здача"};
     const nCo=(cur.changes||[]).length,nDec=(cur.decisions||[]).length,hb=cur.own?null:hoursBudget(cur,linked?.hoursPlan?.manHours);
     const share=async()=>{try{if(navigator.share){await navigator.share({title,text:`${title} — ${cur.client||""}`});return}}catch{return}try{await navigator.clipboard.writeText(`${title} — ${cur.client||""}`);setMsg("Скопійовано.")}catch{}};
     if(ptab!=="over")return <div className="qmh"><div className="qmh-page" style={{paddingBottom:0}}>
       <BackBar label={title} onBack={()=>setPtab("over")} right={topExtra}/>
       <h1 className="qm2-large" style={{fontSize:30}}>{TITLES[ptab]}</h1>
       <div className="qm2-sub">{cur.client||"Без імені"}{c?.address?` · ${c.address}`:""}</div>
       <div className="qm2-space"/>
     </div></div>;
     return <div className="qmh"><div className="qmh-page" style={{paddingBottom:0}}>
       <BackBar label="Проєкти" onBack={()=>setOpenId(null)} right={<>{topExtra}<Badge tone={TONE[st]}>{m.label}</Badge></>}/>
       <h1 className="qm2-large" style={{fontSize:30}}>{title}</h1>
       <div className="qm2-sub">{cur.client||"Без імені"}{c?.address?` · ${c.address}`:""}</div>
       <div className="qm2-space"/>
       {user&&<ProjectHero s={cur} update={update} onMsg={setMsg} extra={curSurvey}/>}
       <section className="qm2-fin" aria-label="Мій заробіток на проєкті">
         <div className="qm2-fin-label">Мій заробіток на проєкті</div>
         <div className="qm2-fin-big" style={p.low?{color:"#FF6961"}:undefined}>{money(p.profit)}</div>
         <div className="qm2-fin-label" style={{marginTop:2}}>{p.perHour!==null?`мої ${p.myHours} год → ${money(p.perHour)}/год`:p.margin!==null?`${p.margin}% роботи`:"робота мінус помічники"}{t.included?" · матеріали входять у ціну":""}</div>
         <div className="qm2-fin-grid">
           <div><span className="qm2-fin-label">Контракт</span><b>{money(t.total)}</b></div>
           <div><span className="qm2-fin-label">Витрати</span><b>{money(t.receipts+p.cost)}</b></div>
           <div><span className="qm2-fin-label">Отримано</span><b>{money(t.paid)}</b></div>
           <div><span className="qm2-fin-label">{t.balance>=0?"Залишок оплати":"Переплата"}</span><b style={t.balance>0.5?{color:"#FFB340"}:undefined}>{money(Math.abs(t.balance))}</b></div>
         </div>
       </section>
       <div className="qm2-actions4">
         {c?.phone?<a href={`tel:${c.phone}`}><Phone size={20}/><span>Дзвінок</span></a>:<button disabled style={{opacity:.45}}><Phone size={20}/><span>Дзвінок</span></button>}
         {c?.phone?<a href={`sms:${c.phone}`}><MessageCircle size={20}/><span>SMS</span></a>:<button disabled style={{opacity:.45}}><MessageCircle size={20}/><span>SMS</span></button>}
         {c?.address?<a href={`https://maps.apple.com/?daddr=${encodeURIComponent(c.address)}`} target="_blank" rel="noreferrer"><Navigation size={20}/><span>Маршрут</span></a>:<button disabled style={{opacity:.45}}><Navigation size={20}/><span>Маршрут</span></button>}
         <button onClick={share}><Share size={20}/><span>Поділитися</span></button>
       </div>
       <div className="qm2-space"/>
       {!addOpen?<button className="qm2-primary" onClick={()=>setAddOpen(true)}><Plus size={22} strokeWidth={2.4}/>Додати оплату або витрату</button>
       :<div className="qm2-list">
         <Row onClick={()=>{setAddOpen(false);setPtab("pay")}} icon={<DollarSign size={18}/>} iconBg="#34C759" title="Оплата від клієнта" sub="Zelle · Check · Card · Cash"/>
         <Row onClick={()=>{setAddOpen(false);setPtab("rec")}} icon={<ReceiptIcon size={18}/>} iconBg="#FF9500" title="Витрата або чек"/>
         <Row onClick={()=>{setAddOpen(false);setPtab("crew")}} icon={<HardHat size={18}/>} iconBg="#5856D6" title="Години роботи"/>
         <Row onClick={()=>setAddOpen(false)} title={<span style={{color:"var(--accent-text)"}}>Скасувати</span>} chevron={false}/>
       </div>}
       <div className="qm2-caption">Фінанси</div>
       <div className="qm2-list">
         <Row onClick={()=>setPtab("pay")} icon={<DollarSign size={18}/>} iconBg="#34C759" title="Оплати" sub={due.now>0.5?`Пора взяти ${money(due.now)}`:undefined} end={nu("pay")??cur.payments.length}/>
         <Row onClick={()=>setPtab("rec")} icon={<Package size={18}/>} iconBg="#FF9500" title="Матеріали й чеки" sub={`${cur.receipts.length} чек.`} end={nu("rec")??money(t.receipts)}/>
         <Row onClick={()=>setPtab("crew")} icon={<HardHat size={18}/>} iconBg="#5856D6" title="Команда й години" sub={p.cost>0?`помічники ${money(p.cost)}`:undefined} end={nu("crew")}/>
         <Row onClick={()=>setPtab("co")} icon={<FilePlus2 size={18}/>} iconBg="#FF2D55" title="Доплати" end={nCo||undefined}/>
         <Row onClick={()=>setPtab("profit")} icon={<TrendingUp size={18}/>} iconBg="#30B0C7" title="Прибуток детально"/>
       </div>
       <div className="qm2-caption">Робота</div>
       <div className="qm2-list">
         <Row onClick={()=>setPtab("work")} icon={<ListTodo size={18}/>} iconBg="#007AFF" title="Перелік робіт" sub={doneSub(cur)||`${cur.labor.length} рядк.`} end={money(t.laborLines)}/>
         {hb&&<Row onClick={()=>setPtab("hours")} icon={<Clock size={18}/>} iconBg="#FF9500" title="Бюджет годин" sub={`${hb.used} з ${hb.plan} год`} end={hb.level==="ok"?`${hb.pct}%`:<Badge tone={hb.level==="over"?"red":"orange"}>{hb.pct}%</Badge>}/>}
         {!cur.own&&<Row onClick={()=>setPtab("dec")} icon={<CheckSquare size={18}/>} iconBg="#5856D6" title="Рішення клієнта" end={nDec||undefined}/>}
         <Row onClick={()=>setPtab("photo")} icon={<ImageIcon size={18}/>} iconBg="#32ADE6" title="Фото проєкту" end={nu("photo")??((cur.photos||[]).length||undefined)}/>
         <Row onClick={()=>setPtab("punch")} icon={<ClipboardCheck size={18}/>} iconBg="#34C759" title="Доробки та здача" sub="Список доробок і підпис клієнта"/>
       </div>
       <div className="qm2-caption">Інформація</div>
       <div className="qm2-list">
         <Row onClick={()=>setPtab("info")} icon={<Info size={18}/>} iconBg="#8E8E93" title="Деталі проєкту" sub="Клієнт, назва, примітка в PDF"/>
         {!cur.own&&<Row onClick={()=>setPtab("access")} icon={<KeyRound size={18}/>} iconBg="#FF9500" title="Доступ до об’єкта" sub={cur.access||"не вказано"}/>}
         {!cur.own&&c?.address&&<Row onClick={()=>setPtab("stores")} icon={<Store size={18}/>} iconBg="#34C759" title="Найближчі магазини"/>}
       </div>
       <div className="qm2-caption">Документи</div>
       <div className="qm2-list">
         <Row onClick={()=>setPtab("docs")} icon={<FileText size={18}/>} iconBg="#007AFF" title="Рахунок клієнту та PDF"/>
         {!cur.own&&<Row onClick={()=>setPtab("review")} icon={<Star size={18}/>} iconBg="#FFCC00" title="Відгук клієнта" sub={cur.reviewAsked?"уже просив":undefined} end={st==="done"&&!cur.reviewAsked?<Badge tone="orange">ПОРА</Badge>:undefined}/>}
       </div>
       <div className="qm2-space"/>
       <div className="qm2-list">
         <Row onClick={()=>setPtab("settings")} icon={<Settings size={18}/>} iconBg="#8E8E93" title="Налаштування проєкту" sub={`Статус: ${m.label}`}/>
       </div>
       <div className="qm2-space"/>
     </div></div>})()}
   {apple&&ptab==="info"&&<section className="panel grid">
     <ClientPicker label="Клієнт" hideLinks value={cur.client} valueId={cur.clientId} onChange={(v,id)=>update({client:v,clientId:id})} clients={clientBook} onAdd={c=>{onAddClient?.(c);if(c.name.trim().toLowerCase()===cur.client.trim().toLowerCase())update({clientId:c.id})}}/>
     <label>Проєкт<input value={cur.project} onChange={e=>update({project:e.target.value})}/></label>
     <label>Примітка в PDF<textarea rows={3} value={cur.notes} onChange={e=>update({notes:e.target.value})}/></label>
   </section>}
   {apple&&ptab==="access"&&!cur.own&&<section className="panel"><label style={{margin:0}}>Код гаража, де ключ<input value={cur.access||""} onChange={e=>update({access:e.target.value.slice(0,300)||undefined})} placeholder="Напр.: гараж — код 1234" autoComplete="off"/></label><small className="muted" style={{display:"block",marginTop:8}}>Бачиш ти й помічник. Клієнт не бачить.</small></section>}
   {apple&&ptab==="stores"&&!cur.own&&<section className="panel qmSubPanel"><StoreLinks address={findClient(clientBook,cur.client,cur.clientId)?.address} title=""/></section>}
   {apple&&ptab==="settings"&&<><section className="panel"><label style={{margin:0}}>Статус проєкту<select value={cur.status||"auto"} onChange={e=>update({status:e.target.value==="auto"?undefined:e.target.value as StatusKey})}>
      <option value="auto">Авто — зараз: {STATUS_META[statementStatus({...cur,status:undefined},startOf(cur))].label}</option>
      {(Object.keys(STATUS_META) as StatusKey[]).map(k=><option key={k} value={k}>{STATUS_META[k].label}</option>)}
    </select></label></section>
    <div className="qmh"><div className="qm2-list"><Row onClick={remove} icon={<Trash2 size={18}/>} iconBg="#FF3B30" title={<span style={{color:"var(--red-text)"}}>Видалити проєкт</span>} chevron={false}/></div></div></>}
   {apple&&ptab==="docs"&&<div className="qmh">{docsAppleEl}</div>}
   {apple&&ptab==="work"&&<div className="qmh">
     {!cur.own&&<WorkDone st={cur} onPatch={update}/>}
     {!cur.own&&<div className="qm2-caption">Рядки і ціни</div>}
     <div className="qm2-list">
       {cur.labor.length===0&&<div className="qm2-row noicon"><span className="qm2-row-sub">Робіт ще немає.</span></div>}
       {cur.labor.map((l:StatementLine)=>{const co=(cur.changes||[]).find(c=>c.status==="accepted"&&c.laborLineId===l.id);const on=openWork===l.id&&!co;return <div key={l.id} className="qmPay">
         <button className="qm2-row noicon" onClick={co?undefined:()=>setOpenWork(on?null:l.id)} aria-expanded={co?undefined:on}>
           <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block",whiteSpace:"normal"}}>{l.description||"Без опису"}</span>{co&&<span className="qm2-row-sub" style={{display:"block"}}>з доплати #{co.no} — сума міняється там</span>}</span>
           <span className="qm2-row-end">{money(Number(l.amount)||0)}</span>
           {!co&&<ChevronRight size={18} className="qm2-chev" style={on?{transform:"rotate(90deg)"}:undefined}/>}
         </button>
         {on&&<div className="qmPayForm qmh-legacy">
           <textarea rows={2} style={{gridColumn:"1 / -1"}} placeholder="Опис (напр. Range hood installation)" value={l.description} onChange={e=>setLine<StatementLine>("labor",l.id,{description:e.target.value})}/>
           <input type="number" step="0.01" value={l.amount} onChange={e=>setLine<StatementLine>("labor",l.id,{amount:Number(e.target.value)||0})}/>
           <button className="remove" aria-label="Видалити рядок" onClick={()=>delLine("labor",l.id)}>×</button>
         </div>}
       </div>})}
       <div className="qm2-row noicon"><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block",fontWeight:600}}>Разом робота</span></span><span className="qm2-row-end" style={{fontWeight:600,color:"var(--text)"}}>{money(t.laborLines)}</span></div>
       {t.discount>0&&<div className="qm2-row noicon"><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>Знижка</span></span><span className="qm2-row-end">−{money(t.discount)}</span></div>}
     </div>
     <div className="qm2-space"/>
     <button className="qm2-primary" onClick={()=>{const id=uid();setWork(true);update({labor:[...cur.labor,{id,description:"",amount:0}]});setOpenWork(id)}}><Plus size={22} strokeWidth={2.4}/>Додати роботу</button>
   </div>}
   {!apple&&<section className="panel grid">
     <ClientPicker label={apple?"Клієнт":"Client"} hideLinks={apple} value={cur.client} valueId={cur.clientId} onChange={(v,id)=>update({client:v,clientId:id})} clients={clientBook} onAdd={c=>{onAddClient?.(c);if(c.name.trim().toLowerCase()===cur.client.trim().toLowerCase())update({clientId:c.id})}}/>
     {!cur.own&&<label className="noPrint" style={{display:"block",margin:"8px 0"}}><small className="muted">🔑 Як зайти на об’єкт (код гаража, де ключ) — бачиш ти й помічник, клієнт не бачить</small><input value={cur.access||""} onChange={e=>update({access:e.target.value.slice(0,300)||undefined})} placeholder="Напр.: гараж — код 1234" autoComplete="off"/></label>}
     {!cur.own&&<StoreLinks address={findClient(clientBook,cur.client,cur.clientId)?.address}/>}
     <label>{apple?"Проєкт":"Project"}<input value={cur.project} onChange={e=>update({project:e.target.value})}/></label>
    <label>Статус проєкту<select value={cur.status||"auto"} onChange={e=>update({status:e.target.value==="auto"?undefined:e.target.value as StatusKey})}>
      <option value="auto">Авто — зараз: {STATUS_META[statementStatus({...cur,status:undefined},startOf(cur))].label}</option>
      {(Object.keys(STATUS_META) as StatusKey[]).map(k=><option key={k} value={k}>{STATUS_META[k].label}</option>)}
    </select></label>
   </section>}

   {sub("hours")&&!cur.own&&(()=>{const pv=planVsFact(cur,linked?.hoursPlan,laborPrefs);return <>
    {pv&&<div className="qmSub"><PlanVsFactBox pvf={pv} prefs={laborPrefs} en={en}/></div>}
    <div className="qmSub"><HoursBudget st={cur} onPatch={update} estimatePlan={linked?.hoursPlan?.manHours} compact={!!pv}/></div>
   </>})()}
   {sub("profit")&&<ProfitCard st={cur}/>}

   {!apple&&!cur.own&&<section className="panel qmh"><WorkDone st={cur} onPatch={update}/></section>}
   {!apple&&<section className="panel">
     <div className="head"><FoldTitle open={fWork||apple} onToggle={tWork} title="Робота" summary={`${cur.labor.length} рядк. · ${money(t.laborLines)}`}/><button className="add" onClick={()=>{setWork(true);update({labor:[...cur.labor,{id:uid(),description:"",amount:0}]})}}>＋ Рядок</button></div>
     {(fWork||apple)&&<>
     {cur.labor.map((l:StatementLine)=>{const co=(cur.changes||[]).find(c=>c.status==="accepted"&&c.laborLineId===l.id);return <div key={l.id} style={{display:"grid",gridTemplateColumns:"1fr 120px 42px",gap:8,marginTop:8}}>
       <input placeholder="Опис (напр. Range hood installation)" value={l.description} onChange={e=>setLine<StatementLine>("labor",l.id,{description:e.target.value})}/>
       {co?<span title="Сума береться з Change order — міняй там" style={{alignSelf:"center",textAlign:"right",fontWeight:700}}>{money(Number(l.amount)||0)}<small className="muted" style={{display:"block",fontWeight:400,fontSize:11}}>🔒 з Change order #{co.no}</small></span>
         :<input type="number" step="0.01" value={l.amount} onChange={e=>setLine<StatementLine>("labor",l.id,{amount:Number(e.target.value)||0})}/>}
       {co?<span/>:<button className="remove" onClick={()=>delLine("labor",l.id)}>×</button>}
     </div>})}
     </>}
   </section>}

   {/* always mounted: it is ChangeOrders that turns a change order the client accepted into a labor line, whichever page is open */}
   <div className="qmSub" hidden={!sub("co")}><ChangeOrders key={cur.id} apple={apple} st={cur} user={user} onPatch={update} setMsg={setMsg}/></div>
   {sub("dec")&&!cur.own&&<div className="qmSub"><ClientDecisions key={"d"+cur.id} st={cur} onPatch={update}/></div>}

   {!apple&&!cur.own&&shopEl}
   {!apple&&!cur.own&&estLinkEl}
   {!apple&&!cur.own&&cur.matMode!=="included"&&feeEl}
   {!apple&&cmpEl}
   {apple&&ptab==="rec"&&<div className="qmh"><section className="qm2-fin" aria-label="Матеріали">
     <div className="qm2-fin-label">Матеріали за чеками</div>
     <div className="qm2-fin-big">{money(t.receipts)}</div>
     <div className="qm2-fin-grid">
       <div><span className="qm2-fin-label">Чеків</span><b>{cur.receipts.length}</b></div>
       {t.matFeePct>0?<div><span className="qm2-fin-label">Закупівля {t.matFeePct}%</span><b>{money(t.matFee)}</b></div>:t.included?<div><span className="qm2-fin-label">Для клієнта</span><b>входять у ціну</b></div>:null}
     </div>
   </section><div className="qm2-space"/></div>}
   {show("rec")&&batchView}
   {show("rec")&&<section className="panel" {...dropProps(cur.id)} style={dragOn?{outline:"2px dashed #2563eb",background:"#eff6ff"}:undefined}>
     <div className="head"><FoldTitle open={fRec||apple} onToggle={tRec} title="Чеки на матеріали" summary={`${cur.receipts.length} чек. · ${money(t.receipts)}${pendingDeposits(cur).length?` · ⏳ депозит ${money(pendingDeposits(cur).reduce((a,r)=>a+(Number(r.amount)||0),0))}`:""}`}/><button className="add" onClick={()=>{setRec(true);update({receipts:[...cur.receipts,{id:uid(),date:today(),store:"",items:"",amount:0}]})}}>＋ Вручну</button></div>
     <div className="actions" style={{marginTop:10}}>
       <button className="primary" disabled={busy} onClick={()=>{targetRef.current=cur.id;openCam()}}>{busy?"Читаю чеки…":"📷 Сфотографувати чек"}</button>
       <button className="secondary" disabled={busy||!!batch} onClick={()=>fileRef.current?.click()}>📦 Пакет чеків (фото / PDF)</button>
       <button className="secondary" disabled={busy} onClick={()=>pasteReceipt(cur.id)}>📋 Скріншот</button>
     </div>
     {(fRec||apple)&&<>
     <div data-paste-zone style={{position:"relative",marginTop:10,padding:"12px 10px",border:`2px dashed ${zoneOn?"#2563eb":"#cbd5e1"}`,background:zoneOn?"#eff6ff":"transparent",borderRadius:12,color:zoneOn?"#1d4ed8":"#64748b",fontSize:13,textAlign:"center"}}>
       {busy?"Читаю…":dragOn?"Відпусти — прочитаю всі чеки":zoneOn?"Тепер натисни ⌘V":"📋 Вставити сюди: клікни тут і натисни ⌘V, або перетягни файли (пакет PDF / фото)"}
       {/* порожнє редаговане поле поверх рамки — Safari на Mac дає вставити тільки в таке */}
       <div contentEditable suppressContentEditableWarning aria-label="Вставити чек"
         onInput={e=>{e.currentTarget.innerHTML=""}} onFocus={()=>setZoneOn(true)} onBlur={()=>setZoneOn(false)}
         style={{position:"absolute",inset:0,opacity:0,outline:"none",caretColor:"transparent",cursor:"pointer"}}/>
     </div>
     {(()=>{const by=new Map<string,{n:number;sum:number}>();for(const r of cur.receipts){const k=storeChain(r.store);const v=by.get(k)||{n:0,sum:0};v.n++;v.sum+=recAmt(r);by.set(k,v)}
       if(by.size<2)return null;const chips=[...by.entries()].sort((a,b)=>b[1].sum-a[1].sum);
       const chip=(k:string,label:string)=><button key={k||"all"} type="button" onClick={()=>setStoreF(storeF===k?"":k)} style={{padding:"6px 11px",borderRadius:999,fontSize:13,fontWeight:700,border:"1px solid "+(storeF===k?"#175cd3":"#d0d5dd"),background:storeF===k?"#eff8ff":"#fff",color:storeF===k?"#175cd3":"#344054",whiteSpace:"nowrap"}}>{label}</button>;
       return <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:10}}>{chip("",`Усі · ${money(t.receipts)}`)}{chips.map(([k,v])=>chip(k,`${k} · ${money(v.sum)} (${v.n})`))}</div>})()}
     {cur.receipts.filter(r=>!storeF||storeChain(r.store)===storeF).map((r:Receipt)=>recWrap(r,payLabel(r),<div key={r.id} data-rid={r.id} style={{display:"grid",gridTemplateColumns:"52px minmax(124px,1fr) 84px 36px",gap:8,marginTop:10,paddingTop:10,borderTop:"1px solid #f2f4f7",alignItems:"start",...(isFresh(r)?{background:"#fffaeb",borderRadius:10,padding:6}:{})}}>
       <div>{(r.photoPath||r.photoData)?<ReceiptThumb r={r}/>:<span className="muted" style={{fontSize:11}}>без фото</span>}</div>
       <DateInput value={r.date} onChange={v=>setLine<Receipt>("receipts",r.id,{date:v})}/>
       <input type="number" inputMode={Number(r.amount)<0?undefined:"decimal"} step="0.01" value={r.amount} onChange={e=>setLine<Receipt>("receipts",r.id,{amount:Number(e.target.value)||0})}/>
       <button className="remove" onClick={()=>delLine("receipts",r.id)}>×</button>
       <div style={{display:"grid",gap:6,gridColumn:"1/-1"}}>
         <input placeholder="Магазин" value={r.store} onChange={e=>setLine<Receipt>("receipts",r.id,{store:e.target.value})}/>
         <input placeholder="Що купив" value={r.items} onChange={e=>setLine<Receipt>("receipts",r.id,{items:e.target.value})}/>
         <ReceiptKind r={r} all={cur.receipts} onPatch={p=>setLine<Receipt>("receipts",r.id,p)} onReturn={()=>addReturn(r)}/>
         {r.by?<small style={{color:apple?"#636366":"#7a5af8",fontWeight:apple?400:700}}>👷 додав {r.by}{isFresh(r)&&<b style={{marginLeft:6,background:"#fdb022",color:"#fff",borderRadius:6,padding:"0 5px",fontSize:10}}>НОВЕ</b>}</small>:r.src!=="mail"&&<small style={{color:"#98a2b3"}}>✍️ додав ти</small>}
         {!cur.own&&(()=>{const helpers=(cur.crew||[]).filter(c=>!c.self&&c.name);const names=[...new Set([...helpers.map(c=>c.name),...(r.by?[r.by]:[]),...(r.paidBy&&r.paidBy!=="biz"&&r.paidBy!=="other"?[r.paidBy]:[])])];
           const v=r.paidBy===undefined?(r.card&&!cardList().includes(r.card)?"":"biz"):r.paidBy;
           return <label style={{display:"flex",alignItems:"center",gap:6,fontSize:13,color:v===""?"#b42318":"#475467"}}>{v===""?"⚠ Хто платив?":"Оплата:"}
             <select value={v} onChange={e=>setLine<Receipt>("receipts",r.id,{paidBy:e.target.value})} style={{flex:1,padding:"6px 8px",fontSize:13}}>
               {v===""&&<option value="">— вибери{r.card?` (картка ****${r.card})`:""} —</option>}
               <option value="biz">💼 Бізнес-картка{r.card&&cardList().includes(r.card)?` ****${r.card}`:""}</option>
               {names.map(n=><option key={n} value={n}>💳 {n} — своя картка, повернути{r.card&&!cardList().includes(r.card)?` (****${r.card})`:""}</option>)}
               <option value="other">💵 Готівка / інше</option>
             </select></label>})()}
         {(r.src==="mail"||r.why)&&<small style={{color:"#175cd3",fontWeight:700}}>{r.src==="mail"?"📧 з пошти":""}{r.src==="mail"&&r.why?" · ":""}{r.why||""}</small>}
         <select value="" onChange={e=>{if(e.target.value)moveReceipt(r.id,cur.id,e.target.value)}} style={{padding:"6px 8px",fontSize:13,color:"#475467"}}><option value="">↪ Перенести в інший проєкт…</option>{list.filter(s=>s.id!==cur.id).map(s=><option key={s.id} value={s.id}>{s.own?"🧰 Мої витрати":`${s.client}${s.project?` — ${s.project}`:""}`}</option>)}{!list.some(s=>s.own)&&<option value={OWN_ID}>🧰 Мої витрати</option>}</select>
       </div>
     </div>))}
     </>}
   </section>}

   {apple&&ptab==="rec"&&<><div className="qmh">
     <div className="qm2-caption">Ще по матеріалах</div>
     <div className="qm2-list">
       {!cur.own&&<Row onClick={()=>setRecSec(recSec==="shop"?"":"shop")} icon={<ShoppingCart size={18}/>} iconBg="#34C759" title="Список покупок"/>}
       <Row onClick={()=>setRecSec(recSec==="cmp"?"":"cmp")} icon={<Scale size={18}/>} iconBg="#5856D6" title="Порівняння з естімейтом"/>
       {!cur.own&&<Row onClick={()=>setRecSec(recSec==="est"?"":"est")} icon={<FileText size={18}/>} iconBg="#007AFF" title="Естімейт проєкту" sub={linked?(linked.project||linked.client||"вибрано"):"не вибрано"}/>}
       {!cur.own&&cur.matMode!=="included"&&<Row onClick={()=>setRecSec(recSec==="fee"?"":"fee")} icon={<Truck size={18}/>} iconBg="#FF9500" title="Закупівля й доставка" end={t.matFeePct>0?`${t.matFeePct}%`:"немає"}/>}
     </div><div className="qm2-space"/></div>
     {recSec==="shop"&&!cur.own&&shopEl}
     {recSec==="cmp"&&cmpEl}
     {recSec==="est"&&!cur.own&&estLinkEl}
     {recSec==="fee"&&!cur.own&&cur.matMode!=="included"&&feeEl}
   </>}
   {apple&&ptab==="pay"&&(()=>{const pct=t.total>0?Math.max(0,Math.min(100,Math.round(t.paid/t.total*100))):0;const due=dueNowOf(cur,t);const hasPhotos=cur.receipts.some(r=>r.photoPath||r.photoData);
     const sec=(k:typeof paySec)=>setPaySec(paySec===k?"":k);const turn=(k:typeof paySec)=>paySec===k?{transform:"rotate(90deg)"}:undefined;
     const addPay=()=>{const id=uid();setPay(true);update({payments:[...cur.payments,{id,date:today(),amount:0,method:"Zelle"}]});setOpenPay(id)};
     // Same building blocks as the home screen: money card, primary button, grouped lists. Amounts keep their cents.
     return <div className="qmh">
       <section className="qm2-fin" aria-label="Оплата проєкту">
         <div className="qm2-fin-label">{t.balance>=0?"Залишок до оплати":"Переплата"}</div>
         <div className="qm2-fin-big" style={t.balance>0.5?{color:"#FFB340"}:undefined}>{money(Math.abs(t.balance))}</div>
         <div className="qm2-fin-grid">
           <div><span className="qm2-fin-label">Загальна сума</span><b>{money(t.total)}</b></div>
           <div><span className="qm2-fin-label">Отримано</span><b>{money(t.paid)}</b></div>
         </div>
         <div style={{marginTop:14}}>
           <div className="qm2-fin-label" style={{display:"flex",justifyContent:"space-between"}}><span>Оплачено</span><span className="qm2-num">{pct}%</span></div>
           <div className="qm2-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{background:"rgba(255,255,255,0.16)"}}><i style={{width:`${pct}%`,background:"#34C759"}}/></div>
         </div>
       </section>
       <div className="qm2-space"/>
       <button className="qm2-primary" onClick={addPay}><Plus size={22} strokeWidth={2.4}/>Додати оплату</button>

       <div className="qm2-caption">Отримані платежі</div>
       <div className="qm2-list">
         {cur.payments.length===0&&<div className="qm2-row noicon"><span className="qm2-row-sub">Оплат ще не було.</span></div>}
         {cur.payments.map((p:Payment)=>{const on=openPay===p.id;return <div key={p.id} className="qmPay">
           <button className="qm2-row" onClick={()=>setOpenPay(on?null:p.id)} aria-expanded={on}>
             <span className="qm2-row-ico" style={{background:"#34C759"}}><DollarSign size={18}/></span>
             <span className="qm2-row-main"><span className="qm2-row-title qm2-num" style={{display:"block"}}>{money(Number(p.amount)||0)}</span><span className="qm2-row-sub" style={{display:"block"}}>{p.date}{p.method?` · ${p.method}`:""}</span></span>
             <ChevronRight size={18} className="qm2-chev" style={on?{transform:"rotate(90deg)"}:undefined}/>
           </button>
           {on&&<div className="qmPayForm qmh-legacy">
             <DateInput value={p.date} onChange={v=>setLine<Payment>("payments",p.id,{date:v})}/>
             <select value={p.method} onChange={e=>setLine<Payment>("payments",p.id,{method:e.target.value})}>{METHODS.map(m=><option key={m}>{m}</option>)}</select>
             <input type="number" inputMode={Number(p.amount)<0?undefined:"decimal"} step="0.01" value={p.amount} onChange={e=>setLine<Payment>("payments",p.id,{amount:Number(e.target.value)||0})}/>
             <button className="remove" aria-label="Видалити оплату" onClick={()=>delLine("payments",p.id)}>×</button>
           </div>}
         </div>})}
       </div>

       {!cur.own&&<><div className="qm2-caption">{en?"Discount":"Знижка"}</div>
       <div className="qmh-legacy qmPaySec"><ProjectDiscount st={cur} en={en} onPatch={update}/></div></>}

       <div className="qm2-caption">Рахунок і розрахунок</div>
       <div className="qm2-list">
         {!cur.own&&t.balance>0.005&&<button className="qm2-row" onClick={()=>sec("due")} aria-expanded={paySec==="due"}><span className="qm2-row-ico" style={{background:"#FF9500"}}><Wallet size={18}/></span><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>До оплати зараз</span><span className="qm2-row-sub" style={{display:"block"}}>{due.partial?"частина, решта після завершення":"весь залишок"}</span></span><span className="qm2-row-end">{money(due.now)}</span><ChevronRight size={18} className="qm2-chev" style={turn("due")}/></button>}
         <button className="qm2-row" onClick={()=>sec("sched")} aria-expanded={paySec==="sched"}><span className="qm2-row-ico" style={{background:"#FF3B30"}}><CalendarDays size={18}/></span><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>Графік оплат</span><span className="qm2-row-sub" style={{display:"block"}}>{(cur.schedule||[]).length?`етапів: ${(cur.schedule||[]).length}`:"не задано"}</span></span><ChevronRight size={18} className="qm2-chev" style={turn("sched")}/></button>
         <button className="qm2-row" onClick={()=>sec("calc")} aria-expanded={paySec==="calc"}><span className="qm2-row-ico" style={{background:"#5856D6"}}><ListTodo size={18}/></span><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>Детальний розрахунок</span><span className="qm2-row-sub" style={{display:"block"}}>робота, матеріали, отримано</span></span><ChevronRight size={18} className="qm2-chev" style={turn("calc")}/></button>
         <button className="qm2-row" onClick={()=>sec("docs")} aria-expanded={paySec==="docs"}><span className="qm2-row-ico" style={{background:"#007AFF"}}><FileText size={18}/></span><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>Рахунок клієнту та PDF</span></span><ChevronRight size={18} className="qm2-chev" style={turn("docs")}/></button>
       </div>
       {paySec==="due"&&!cur.own&&t.balance>0.005&&<div className="qmh-legacy qmPaySec"><DueNowPanel st={cur} t={t} onPatch={update}/></div>}
       {paySec==="sched"&&<div className="qmh-legacy qmPaySec">{scheduleEl}</div>}
       {paySec==="calc"&&<div className="qmh-legacy qmPaySec">{totalEl}</div>}
       {paySec==="docs"&&<><div className="qm2-space"/>{docsAppleEl}</>}
     </div>})()}
   {!apple&&show("pay")&&<section className="panel">
     <div className="head"><FoldTitle open={fPay||apple} onToggle={tPay} title="Оплати клієнта" summary={`${cur.payments.length} опл. · ${money(t.paid)}`}/><button className="add" onClick={()=>{setPay(true);update({payments:[...cur.payments,{id:uid(),date:today(),amount:0,method:"Zelle"}]})}}>＋ Оплата</button></div>
     {(fPay||apple)&&<>
     {cur.payments.map((p:Payment)=><div key={p.id} style={{display:"grid",gridTemplateColumns:"130px 1fr 110px 42px",gap:8,marginTop:8}}>
       <DateInput value={p.date} onChange={v=>setLine<Payment>("payments",p.id,{date:v})}/>
       <select value={p.method} onChange={e=>setLine<Payment>("payments",p.id,{method:e.target.value})}>{METHODS.map(m=><option key={m}>{m}</option>)}</select>
       <input type="number" inputMode={Number(p.amount)<0?undefined:"decimal"} step="0.01" value={p.amount} onChange={e=>setLine<Payment>("payments",p.id,{amount:Number(e.target.value)||0})}/>
       <button className="remove" onClick={()=>delLine("payments",p.id)}>×</button>
     </div>)}
     </>}
   </section>}

   {!apple&&show("pay")&&!cur.own&&<section className="panel"><b>{en?"Discount":"Знижка"}</b><ProjectDiscount st={cur} en={en} onPatch={update}/></section>}
   {!apple&&show("pay")&&!cur.own&&t.balance>0.005&&<DueNowPanel st={cur} t={t} onPatch={update}/>}
   {!apple&&show("pay")&&scheduleEl}

   {show("crew")&&<div id="crew-panel"><CrewPanel st={cur} all={list} onPatch={update} forceOpen={apple} apple={apple} team={teamWithPlan(teamOf(laborPrefs),linked?.hoursPlan)}/></div>}
   {show("crew")&&<GpsOwnerPanel st={cur} all={list} onPatch={update} onDay={markGpsDay}/>}
   {show("crew")&&(apple?<div className="qmh"><div className="qm2-caption">Доступ працівників</div></div>:null)}
   {show("crew")&&<div className="qmSub qmLinks"><WorkerLinks user={user} st={cur}/></div>}
   {(apple?ptab==="punch":true)&&<section className="panel"><ShopList key={"p"+cur.id} kind="punch" call={shopCall}/><SignoffBox user={user} st={cur} phone={findClient(clientBook,cur.client,cur.clientId)?.phone}/></section>}
   {sub("review")&&<div className="qmSub"><ReviewAsk st={cur} phone={findClient(clientBook,cur.client,cur.clientId)?.phone} done={stOf(cur)==="done"} onPatch={update}/></div>}
   {show("photo")&&<div className="qmSub"><StatementPhotos st={cur} onPatch={update} forceOpen={apple}/></div>}

   {!apple&&<section className="panel"><label>Примітка в PDF<textarea rows={3} value={cur.notes} onChange={e=>update({notes:e.target.value})}/></label></section>}

   {toastEl}{msg&&<MsgBox msg={msg}/>}
   {!apple&&<>{totalEl}{docsEl}</>}
   {inputs}
 </>;
}

// Тип чека: покупка / ↩ повернення / 🔒 депозит (застава, що має повернутись)
function ReceiptKind({r,all,onPatch,onReturn}:{r:Receipt;all:Receipt[];onPatch:(p:Partial<Receipt>)=>void;onReturn:()=>void}){
  const k=r.kind||"";const a=Number(r.amount)||0;
  const returned=all.filter(x=>x.kind==="return"&&x.of===r.id).reduce((s,x)=>s+Math.abs(Number(x.amount)||0),0);
  const orig=r.of?all.find(x=>x.id===r.of):undefined;
  const td=new Date().toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"});
  const btn={padding:"5px 9px",fontSize:12,borderRadius:8} as const;
  return <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",fontSize:13}}>
    <select value={k} onChange={e=>{const v=e.target.value as ""|"return"|"deposit";onPatch({kind:v||undefined,amount:v==="return"?-Math.abs(a):Math.abs(a),...(v!=="deposit"?{back:undefined}:{}),...(v!=="return"?{of:undefined}:{})})}} style={{padding:"5px 8px",fontSize:13,color:k?"#b54708":"#475467"}}>
      <option value="">🧾 Покупка</option>
      <option value="return">↩ Повернення</option>
      <option value="deposit">🔒 Депозит (застава)</option>
    </select>
    {k===""&&a>0&&<button className="secondary" style={btn} onClick={onReturn}>↩ Повернув товар</button>}
    {k===""&&returned>0&&<small style={{color:"#b54708",fontWeight:700}}>повернено −${returned.toFixed(2)}</small>}
    {k==="return"&&<select value={r.of||""} onChange={e=>onPatch({of:e.target.value||undefined})} style={{padding:"5px 8px",fontSize:12,flex:1,minWidth:140}}>
      <option value="">до якого чека? (необов'язково)</option>
      {all.filter(x=>x.id!==r.id&&x.kind!=="return"&&x.kind!=="deposit").map(x=><option key={x.id} value={x.id}>{x.date} · {x.store||"чек"} · ${(Number(x.amount)||0).toFixed(2)}</option>)}
    </select>}
    {k==="return"&&orig&&<small className="muted">з чека {orig.store} {orig.date}</small>}
    {k==="deposit"&&(r.back
      ?<><small style={{color:"#067647",fontWeight:700}}>✓ повернули {r.back}</small><button className="secondary" style={btn} onClick={()=>onPatch({back:undefined})}>скасувати</button></>
      :<><small style={{color:"#b54708",fontWeight:700}}>⏳ чекає повернення · не йде в рахунок</small><button className="secondary" style={btn} onClick={()=>onPatch({back:td})}>✓ Гроші повернулись</button></>)}
  </div>;
}

// назва мережі для фільтра чеків: «The Home Depot #1983» → «Home Depot»
function storeChain(store?:string){
  const s=String(store||"").toLowerCase();
  if(/home\s*depot/.test(s))return "Home Depot";
  if(/menard/.test(s))return "Menards";
  if(/lowe/.test(s))return "Lowe's";
  if(/sherwin/.test(s))return "Sherwin-Williams";
  if(/floor\s*&?\s*(and\s*)?decor/.test(s))return "Floor & Decor";
  if(/amazon/.test(s))return "Amazon";
  if(/ace\b/.test(s))return "Ace Hardware";
  return "Інші";
}

// 💵 Скільки клієнт має заплатити ЗАРАЗ (робота ще не закінчена). В інвойсі: «Due now» + «решта після завершення».
function DueNowPanel({st,t,onPatch}:{st:Statement;t:ReturnType<typeof statementTotals>;onPatch:(p:Partial<Statement>)=>void}){
  const d=dueNowOf(st,t);const set=!!st.dueNow&&Number(st.dueNow.amount)>0;
  const [v,setV]=useState(set?String(st.dueNow!.amount):"");
  useEffect(()=>{setV(set?String(st.dueNow!.amount):"")},[st.id,st.dueNow?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const save=(n:number)=>onPatch({dueNow:n>0&&n<t.balance-0.005?{amount:Math.round(n*100)/100,base:t.paid,at:new Date().toISOString()}:undefined});
  return <section className="panel noPrint">
    <h2 style={{margin:"0 0 6px"}}>💵 Скільки взяти зараз</h2>
    <p className="muted" style={{margin:"0 0 12px",fontSize:14}}>Робота ще не закінчена, а гроші потрібні зараз? Впиши суму, і клієнт в інвойсі побачить, скільки платити зараз, а решту після завершення.</p>
    <div style={{display:"flex",gap:8,alignItems:"center"}}>
      <span style={{fontSize:18,fontWeight:700}}>$</span>
      <input type="number" inputMode="decimal" min={0} step="0.01" placeholder={`весь залишок ${money(t.balance)}`} value={v} onChange={e=>setV(e.target.value)} style={{flex:1,fontSize:18}}/>
      <button className="primary" onClick={()=>save(Number(v)||0)}>Зберегти</button>
    </div>
    {set&&<button className="secondary" style={{marginTop:8,width:"100%"}} onClick={()=>{setV("");save(0)}}>Прибрати — просити весь залишок</button>}
    <div style={{marginTop:12,padding:12,borderRadius:12,background:"#f2f4f7",fontSize:14}}>
      <b>Клієнт зараз бачить в інвойсі:</b>
      <div style={{display:"flex",justifyContent:"space-between",marginTop:6}}><span>Balance due (весь залишок)</span><span>{money(t.balance)}</span></div>
      {d.partial?<><div style={{display:"flex",justifyContent:"space-between",fontWeight:800,color:"#175cd3"}}><span>Due now (заплатити зараз)</span><span>{money(d.now)}</span></div>
        <div className="muted">Решта {money(t.balance-d.now)} — після завершення роботи</div></>
        :<div className="muted">Окремої суми «зараз» нема — просимо весь залишок.</div>}
    </div>
  </section>;
}
