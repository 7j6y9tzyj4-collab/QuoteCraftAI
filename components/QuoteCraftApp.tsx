"use client";
import {qmAlert,qmChoose,qmConfirm} from "@/components/qm2/dialog";
import HelperFresh from "@/components/HelperFresh";
import {upsertMerged} from "@/lib/upsertMerged";
import {useDeferredValue,useEffect,useMemo,useRef,useState} from "react";
import type {Estimate,EstimateStatus,Item,PriceRule,Unit} from "@/lib/types";
import {prepareJobPhoto,type JobPhoto} from "@/lib/jobPhotos";
import PhotoMeasurements from "@/components/PhotoMeasurements";
import {PRELIMINARY_NOTE} from "@/lib/photoMeasurements";
import PriceEditor from "@/components/PriceEditor";
import PaymentsScreen from "@/components/PaymentsScreen";
import SiteLeads from "@/components/SiteLeads";
import BackupPanel from "@/components/BackupPanel";
import AwaitingReplies from "@/components/AwaitingReplies";
import PaymentsDue from "@/components/PaymentsDue";
import PushSetup,{registerSW} from "@/components/PushSetup";
import {syncOwnerGeo} from "@/lib/nativeApp";
import OnSiteCard from "@/components/OnSiteCard";
import {MAT_FEE_DEFAULT,syncMatFee,isMatFeeItem,matFeePctOfLine} from "@/lib/matFee";
import CalcEditBox from "@/components/CalcEditBox";
import ViewSettings from "@/components/ViewSettings";
import AutoTranslate from "@/components/AutoTranslate";
import Onboarding from "@/components/Onboarding";
import Subscription from "@/components/Subscription";
import CompanyProfile from "@/components/CompanyProfile";
import AiUsage from "@/components/AiUsage";
import FeedbackAdmin from "@/components/FeedbackAdmin";
import LessonsPanel from "@/components/LessonsPanel";
import NavIcon from "@/components/NavIcon";
import QuoteVersions from "@/components/QuoteVersions";
import AppleHome from "@/components/AppleHome";
import {useUiPrefs,TABS} from "@/lib/uiPrefs";
import MailReceiptsSetup from "@/components/MailReceiptsSetup";
import {useWorkerInbox,WorkerInboxBanner} from "@/components/WorkerInbox";
import RegionPrices from "@/components/RegionPrices";
import OwnerSettings,{EMPTY_PREFS,type OwnerPrefs} from "@/components/OwnerSettings";
import {timeHint} from "@/lib/jobStats";
import ClientPicker from "@/components/ClientPicker";
import ClientsScreen from "@/components/ClientsScreen";
import {type Client,findClient} from "@/lib/clients";
import {surveyToPrompt,type Survey} from "@/lib/survey";
import TiersPanel,{TierToggles} from "@/components/TiersPanel";
import {tierSummary,type Tiers} from "@/lib/tiers";
import UpdateButton from "@/components/UpdateButton";
import HelpPanel from "@/components/HelpPanel";
import {Plus,Search,Copy,Trash2,Archive,Link2,Send,FileDown,ShoppingCart,Printer,Calculator,Inbox,Brain,Languages,Building2,Wallet,SunMoon,Bell,CreditCard,Sparkles,DatabaseBackup,ShieldCheck,SplitSquareHorizontal,User as UserIcon,SlidersHorizontal,StickyNote,Lightbulb,FileText,SearchCheck,FilePlus2,ChevronRight,History} from "lucide-react";
import BeforeAfterTool from "@/components/BeforeAfterTool";
import {Row,BackBar,Badge} from "@/components/qm2/ui";
import PriceHistory from "@/components/PriceHistory";
import {rateObservations,rateIntel,rateProposals,rateKey,belowUsual,saveRate,copyProvenance,loadDismissed,saveDismissed,type RateProposal,type PricePort} from "@/lib/priceIntel";
import {RateHistorySheet,RateProposalCard} from "@/components/PriceIntel";
import {LaborPlanBox,LaborPrefsEditor} from "@/components/LaborPlan";
import {DEFAULT_LABOR,finishedRates,validPlan,normPlan,repeatCrew,type HoursPlan} from "@/lib/laborPlan";
import EstimateChecksPanel,{acceptLabel as ecAcceptLabel} from "@/components/EstimateChecks";
import {estimateChecks,laborPlanChecks,estimateLabor,applyCheckAction,findingSig,loadCheckMemo,saveCheckMemo,splitDismissed,unseenImportant,checkText,type CheckDraft,type CheckMemo,type Finding} from "@/lib/estimateChecks";
import {validPrice,bounds,categoryOf} from "@/lib/priceCatalog";
import {estimateTotals,itemTotal,itemMaterialRate,itemFinishRate} from "@/lib/estimateTotals";
import ServicePicker from "@/components/ServicePicker";
import {defaults} from "@/lib/defaults";
import {supabase,createPkceOAuthClient,revokeSupabaseSession} from "@/lib/supabase";
import {NativeOAuthController,jwtSessionId} from "@/lib/nativeOAuth";
import {switchCacheOwner} from "@/lib/cacheOwner";
import type {User} from "@supabase/supabase-js";
import type {CalcTask,CalcItem,CalcDifficulty,CalcAIItem,CalcDraft,SavedCalc} from "@/lib/calcTypes";
import {buildCalcPdf,buildShoppingPdf,pdfFileName} from "@/lib/calcPdf";
import {companyName,companyContact,ownerFirst,setCompany,cleanCompany} from "@/lib/company";
import {buildShoppingList} from "@/lib/shoppingList";
import {calcDefaults} from "@/lib/calcPricing";
import {legacyIdMap} from "@/lib/catalog";
import {computeCalcLine,computeCalcTotals,computeOptionalTotal,dedupeCategoryMinimums} from "@/lib/calcEngine";
import {buildQuoteSnapshot,type QuoteStatus} from "@/lib/sharedQuote";
import {newStatement,currentRate,type Statement} from "@/lib/statement";
import WorkerPreviewRows from "@/components/WorkerPreviewRows";

const EK="qc-estimates-v1",PK="qc-prices-v1",CK="qc-calc-pricing-v1",CKO="qc-calc-overrides-v1",CDK="qc-calc-draft-v1",CSK="qc-calc-saved-v1";
// Одна таблиця цін: Calculator бере ставки з Prices (праця = rate, матеріали = materialRate),
// а решту параметрів (складність, діапазон) — з каталогу. Окремих цін калькулятора більше нема.
type CalcOverride={laborRate:number;materialRate:number};
type CalcOverrides=Record<string,CalcOverride>;
const tasksFromPrices=(prices:PriceRule[]):CalcTask[]=>{
 const byId=new Map(prices.map(p=>[p.id,p]));
 const fromCatalog=calcDefaults.map(t=>{
  const p=byId.get(t.id);
  return p?{...t,laborRate:Number(p.rate)||0,materialRate:typeof p.materialRate==="number"?p.materialRate:t.materialRate,finishRate:typeof p.finishRate==="number"?p.finishRate:(t.finishRate||0),suppliesPct:0,suppliesFixed:0}:t;
 });
 const custom=prices.filter(p=>!calcDefaults.some(t=>t.id===p.id)).map(p=>({
  id:p.id,category:categoryOf(p),name:p.name,unit:p.unit,laborRate:Number(p.rate)||0,materialRate:p.materialRate||0,finishRate:p.finishRate||0,suppliesPct:0,suppliesFixed:0,minPrice:0,
  difficultyMultipliers:{basic:0.9,standard:1,difficult:1.2},lowMult:0.9,highMult:1.15,notes:"",source:"Власна позиція з Prices."
 }));
 return fromCatalog.concat(custom);
};
// Ціни, збережені під старим id, переносимо на новий і накладаємо на повний
// каталог: так нові роботи зʼявляються самі, а власні ставки й додані вручну
// позиції зберігаються.
const mergeSavedPrices=(saved:PriceRule[]|null|undefined):PriceRule[]=>{
 const byId:Record<string,PriceRule>={};
 // Спершу позиції під старими id, потім під актуальними: якщо збережено обидві,
 // діє ставка з актуального id (власна), а стара копія лише зливається.
 const saved_=saved||[];
 saved_.filter(p=>legacyIdMap[p.id]).forEach(p=>{const id=legacyIdMap[p.id];byId[id]={...p,id}});
 saved_.filter(p=>!legacyIdMap[p.id]).forEach(p=>{byId[p.id]={...p}});
 const merged=defaults.map(d=>{
  const own=byId[d.id];
  // матеріали й оздоблення — з каталогу (ціни магазинів), якщо власник не змінював їх вручну
  return own?{...d,rate:own.rate,rateMin:own.rateMin,rateMax:own.rateMax,
   ...(own.materialOwn&&typeof own.materialRate==="number"?{materialRate:own.materialRate,materialOwn:true}:{}),
   ...(own.finishOwn&&typeof own.finishRate==="number"?{finishRate:own.finishRate,finishOwn:true}:{})}:d;
 });
 const custom=Object.values(byId).filter(p=>!defaults.some(d=>d.id===p.id));
 return merged.concat(custom);
};

// Каталоги зводили в один, і частина робіт змінила id. Правки, збережені під
// старим id, переносимо на новий, інакше вони б мовчки перестали діяти.
const migrateOverrides=(ov:CalcOverrides|null|undefined):CalcOverrides=>{
 const out:CalcOverrides={};
 Object.entries(ov||{}).forEach(([id,v])=>{out[legacyIdMap[id]||id]=v});
 return out;
};
// Старі окремі ціни калькулятора (localStorage / user_calc_prices) один раз переносимо у Prices.
const applyLegacyCalcOverrides=(prices:PriceRule[],ov:CalcOverrides):PriceRule[]=>{
 const m=migrateOverrides(ov);
 if(!Object.keys(m).length)return prices;
 return prices.map(p=>m[p.id]?{...p,rate:m[p.id].laborRate,rateMin:Math.min(p.rateMin??m[p.id].laborRate,m[p.id].laborRate),rateMax:Math.max(p.rateMax??m[p.id].laborRate,m[p.id].laborRate)}:p);
};
const missingCalcTable=(e:{code?:string;message?:string}|null)=>!!e&&(e.code==="42P01"||/user_calc_prices/.test(e.message||""));
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const fresh=():Estimate=>({id:crypto.randomUUID(),client:"",project:"",address:"",items:[],discount:0,tax:0,deposit:25,createdAt:new Date().toISOString(),status:"draft",includeFinish:true});
const load=<T,>(k:string,f:T):T=>{try{return JSON.parse(localStorage.getItem(k)||JSON.stringify(f))}catch{return f}};
const unitLabel=(u:Unit)=>({each:"each",sqft:"sq ft",hour:"hour",linear_ft:"linear ft",room:"room"}[u]);
const DEFAULT_CALC_NOTES="Additional conditions: This estimate includes labor and an editable allowance for basic installation materials (adhesive/thinset, waterproof boards, floor underlayment boards, shower pan/base, drain and plumbing rough materials, grout, silicone, sealants and small consumables). Final material cost may change based on product choice, final layout and conditions found after demolition.\n\nFinish materials (tile, vanity, faucet, mirror, shower glass/door, light fixtures, fan, accessories) are either shown above as a basic-grade allowance or purchased by the customer; the final amount follows the customer's actual selection and receipts. Appliances, permits, dumpster/disposal, and any hidden damage behind walls or under the floor are separate unless specifically included above. Small consumables (fasteners, sealant, putty, etc.) are purchased by the contractor and reimbursed by the customer based on receipts. Payment can be made in cash, by check, or via Zelle.\n\nAny additional work beyond this estimate will be billed separately; the customer will be informed in advance to approve the cost before proceeding. Final labor may change if ductwork, plumbing, electrical, rotten subfloor, mold, or other hidden issues are found after demolition. Prices are valid for 30 days.\n\nMaterial purchasing & delivery: when this line is shown above, it covers shopping, pick-up, delivery to the job site and returns of unused materials. It is a percentage of the materials, and the final amount is based on the actual store receipts.\n\nDebris removal and disposal is billed at the end of the project based on the actual volume, unless it is specifically included above.";
// Шаблони нотаток: власник зберігає свої абзаци й вставляє їх у кошторис однією кнопкою.
type NoteTemplate={id:string;name:string;text:string};
const NTK="qc_note_templates";
const DEFAULT_NOTE_TEMPLATES:NoteTemplate[]=[
 {id:"std",name:"Стандартні умови",text:DEFAULT_CALC_NOTES},
 {id:"per-item",name:"Ціни по пунктах + матеріали по чеках",text:"Pricing: all prices are per item as listed. Any additional work requested or found necessary will be added to the estimate, and any listed work that is not performed will be deducted from it. The customer will approve any change before it is done.\n\nMaterials: material amounts shown are estimates. The contractor purchases the materials needed for the job, and the final material cost is billed based on the actual store receipts, which will be provided to the customer."},
 {id:"wallpaper",name:"Шпалери: стан стін (якщо треба)",text:"Wallpaper removal: the condition of the walls under the existing wallpaper is unknown until it is removed. If the drywall surface is damaged during removal (torn paper facing, old adhesive, or no primer underneath), repair will be charged additionally: spot repair with sealer and joint compound at $1.25 per sq ft of damaged area, or a full skim coat at $2.25 per sq ft. The customer will be informed and approve before this work begins."},
 {id:"hidden",name:"Приховані умови в стінах",text:"Hidden conditions: plumbing, electrical, vent pipes or framing found inside the walls, and any hidden damage behind walls or under the floor, are not included and will be discussed with the customer before any extra work."},
 {id:"payment",name:"Оплата і термін дії",text:"Not included: permits, disposal/dumpster, and any work not listed above.\n\nPayment can be made in cash, by check, or via Zelle. Prices are valid for 30 days."},
];
const missingNotesTable=(e:{code?:string;message?:string}|null)=>!!e&&(e.code==="42P01"||e.code==="PGRST205"||/user_note_templates/.test(e.message||""));
const freshCalcDraft=():CalcDraft=>({items:[],client:"",project:"",locationMultiplier:1,notes:DEFAULT_CALC_NOTES,discountType:"percent",discountValue:0});

type AIItem={
  serviceId:string;
  description:string;
  quantity:number;
  unit:Unit;
  note:string|null;
  confidence:number;
  explicitRate?:number|null;
};

export default function QuoteCraftApp(){
 const [screen,setScreen]=useState<"home"|"new"|"saved"|"prices"|"calc"|"pay"|"clients">("home");
 // a new tab opens at its top, as on iOS. `.shell.app>main` is the scroll container (globals.css), not the window.
 useEffect(()=>{try{document.querySelector(".shell.app>main")?.scrollTo(0,0);window.scrollTo(0,0)}catch{}},[screen]);
 const [all,setAll]=useState<Estimate[]>([]);
 const [prices,setPrices]=useState<PriceRule[]>(defaults);
 const [cur,setCur]=useState<Estimate>(fresh());
 const [prompt,setPrompt]=useState("");
 const [photos,setPhotos]=useState<JobPhoto[]>([]);
 const [photoBusy,setPhotoBusy]=useState(false);
 const [questions,setQuestions]=useState<string[]>([]);
 const jobRevision=useRef(0);
 const photoInput=useRef<HTMLInputElement>(null);
 useEffect(()=>{
   jobRevision.current++;
   setPhotos([]);setQuestions([]);setPrompt("");
   return ()=>{
     jobRevision.current++;
     if(mediaRecorderRef.current?.state==="recording")mediaRecorderRef.current.stop();
   };
 },[cur.id]);
 const [thinking,setThinking]=useState(false);
 const [listening,setListening]=useState(false);
 const [message,setMessage]=useState("");
 const [user,setUser]=useState<User|null>(null);
 // позначка «це власник» на цьому пристрої — його перегляди посилань клієнта не рахуються
 useEffect(()=>{if(user?.id)document.cookie=`qc_owner=${user.id}; max-age=31536000; path=/; SameSite=Lax; Secure`},[user?.id]);
 const [email,setEmail]=useState("");
 const [password,setPassword]=useState("");
 const [authLoading,setAuthLoading]=useState(true);
 const [recoveryMode,setRecoveryMode]=useState(false);
 const [newPassword,setNewPassword]=useState("");
 const [transcribing,setTranscribing]=useState(false);
 const recognitionRef=useRef<any>(null);
 const baseRef=useRef("");
 const finalRef=useRef("");
 const mediaRecorderRef=useRef<MediaRecorder|null>(null);
 const audioChunksRef=useRef<Blob[]>([]);

 const [calcItems,setCalcItems]=useState<CalcItem[]>([]);
 const [calcClient,setCalcClient]=useState("");
 // незмінний id клієнта — лише коли власник явно вибрав клієнта (поле «Клієнт», «＋ Зберегти клієнта», картка клієнта); за іменем не вгадуємо
 const [calcClientId,setCalcClientId]=useState("");
 const pickCalcClient=(v:string,id?:string)=>{setCalcClient(v);setCalcClientId(id||"")}; // id — лише з поля вибору (явний вибір / однозначне ім'я)
 const [calcProject,setCalcProject]=useState("");
 // 🔄 повернувся в програму → підтягнути свіже з акаунта (клієнти, естімейти, проєкти, графік)
 const [syncTick,setSyncTick]=useState(0);
 useEffect(()=>{let last=Date.now();const f=()=>{if(document.visibilityState!=="visible"||Date.now()-last<20000)return;last=Date.now();setSyncTick(x=>x+1);window.dispatchEvent(new Event("qc-sync"))};document.addEventListener("visibilitychange",f);window.addEventListener("focus",f);return()=>{document.removeEventListener("visibilitychange",f);window.removeEventListener("focus",f)}},[]);
 const [calcShareToken,setCalcShareToken]=useState<string>("");
 const [ownerPrefs,setOwnerPrefs]=useState<OwnerPrefs>(EMPTY_PREFS);
 // Оплати для головної («Чекають оплати») — свіжі щоразу, коли повертаєшся на головну
 useEffect(()=>{
   if(!user||(screen!=="home"&&screen!=="clients"))return;
   let on=true;
   supabase.from("user_statements").select("statements").eq("user_id",user.id).maybeSingle().then(({data}:{data:any})=>{if(on&&Array.isArray(data?.statements))setPayStatements(data.statements)});
   return()=>{on=false};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[screen,user?.id,syncTick]);
 const [calcQuote,setCalcQuote]=useState<{status:QuoteStatus;viewed_at:string|null;accepted_at:string|null;accepted_name:string|null;chosenTier?:number;chosenOptions?:number[]}|null>(null);
 const [payIncoming,setPayIncoming]=useState<Statement|null>(null);
 const [prefsOpen,setPrefsOpen]=useState(false);
 const [moreSec,setMoreSec]=useState("");
 const [estQ,setEstQ]=useState("");const [estArch,setEstArch]=useState(false); // 🍏 «Ще»: який розділ відкрито ("" — меню)
 const [calcTpl,setCalcTpl]=useState(false);
 // Apple estimate screen: the one open section, the AI window, the sum details, and a counter that asks CalcEditBox to run its review
 const [calcSec,setCalcSec]=useState<string|null>(null);const [calcAi,setCalcAi]=useState(false);const [calcSum,setCalcSum]=useState(false);const [reviewTick,setReviewTick]=useState(0);
 const [openItem,setOpenItem]=useState<string|null>(null);const itemsN=useRef(0);
 // a single item added by hand opens for editing; a whole AI-built list stays compact
 useEffect(()=>{if(calcItems.length===itemsN.current+1)setOpenItem(calcItems[calcItems.length-1].id);itemsN.current=calcItems.length},[calcItems]);
 const [shareMsg,setShareMsg]=useState<{link:string;text:string;busy:boolean}|null>(null); // 💬 повідомлення клієнту до посилання
 const {ui,save:saveUi}=useUiPrefs(user);
 // Appearance (Apple layout): Light, Dark or System. System follows the device through prefers-color-scheme, so the
 // iOS schedule switches the app while it is open. The attribute on <html> drives app/qm2-dark.css.
 useEffect(()=>{
  const tell=(dark:boolean)=>{try{(window as unknown as {ReactNativeWebView?:{postMessage:(m:string)=>void}}).ReactNativeWebView?.postMessage(dark?"qc:dark:1":"qc:dark:0")}catch{}};
  if(ui.theme!=="apple"){document.documentElement.removeAttribute("data-qm-dark");tell(false);return}
  const mq=window.matchMedia("(prefers-color-scheme: dark)");const mode=ui.appearance||"system";
  const apply=()=>{const dark=mode==="dark"||(mode==="system"&&mq.matches);document.documentElement.toggleAttribute("data-qm-dark",dark);tell(dark)};
  apply();mq.addEventListener("change",apply);
  return()=>{mq.removeEventListener("change",apply);document.documentElement.removeAttribute("data-qm-dark")};
 },[ui.theme,ui.appearance]);
 useEffect(()=>{ // токен до всіх запитів /api/* — для обліку AI і лімітів
   const w=window as any;if(w.__qcFetch)return;w.__qcFetch=true;const orig=window.fetch.bind(window);
   window.fetch=async(input:RequestInfo|URL,init?:RequestInit)=>{
     try{const url=typeof input==="string"?input:input instanceof URL?input.href:input.url;
       if(/^\/api\//.test(url)||url.startsWith(location.origin+"/api/")){const h=new Headers(init?.headers||(input instanceof Request?input.headers:undefined));
         if(!h.has("authorization")){const {data:{session}}=await supabase.auth.getSession();if(session)h.set("authorization",`Bearer ${session.access_token}`)}
         return orig(input,{...init,headers:h})}}catch{}
     return orig(input,init)};
 },[]);
 const [,setCompanyTick]=useState(0); // профіль компанії → кеш lib/company (для PDF, посилань, повідомлень)
 const [needSetup,setNeedSetup]=useState(false); // 🚀 новий майстер: профіль ще не заповнено
 useEffect(()=>{if(!user)return;supabase.from("user_settings").select("company").eq("user_id",user.id).maybeSingle().then(({data}:{data:any})=>{const c=cleanCompany(data?.company);setCompany(c);setCompanyTick(t=>t+1);setNeedSetup(!c.name.trim())})},[user]); // Prices → ⚙ Налаштування зверху
 const [payOpenId,setPayOpenId]=useState<string|null>(null);
 const [payOpenCal,setPayOpenCal]=useState(false);
 const [payOpenTab,setPayOpenTab]=useState<"over"|"rec"|"pay"|"crew"|"photo"|null>(null);
 const [payOpenFlash,setPayOpenFlash]=useState<string|null>(null); // id запису, який підсвітити (новий від помічника) // відкрити розрахунок з картки клієнта
 // 👷 нове від помічника (позначка) + відкриття з push-сповіщення (/?screen=pay&sid=…)
 const {sum:inbox}=useWorkerInbox(user);
 // застосунок на iPhone: передаємо адреси активних проєктів — він нагадає «Ви приїхали до клієнта»
 useEffect(()=>{if(!user?.id)return;const t=setTimeout(()=>{void supabase.auth.getSession().then(({data})=>{if(data.session)void syncOwnerGeo(data.session.access_token)})},4000);return()=>clearTimeout(t)},[user?.id]);
 useEffect(()=>{void registerSW();
   try{const q=new URLSearchParams(location.search);if(q.get("screen")==="pay"){const sid=q.get("sid");const gc=q.get("gpsclose"),ga=q.get("at");if(sid&&gc&&ga)try{sessionStorage.setItem("qc_gpsclose",JSON.stringify({sid,shift:gc,at:ga}))}catch{}const tb=q.get("tab");if(sid){if(tb==="crew"||tb==="rec"||tb==="pay"||tb==="photo")setPayOpenTab(tb);else if(tb==="shop")setPayOpenTab("over");setPayOpenId(sid)}setScreen("pay");history.replaceState(null,"","/")}}catch{}
 },[]);
 useEffect(()=>{if(screen==="pay"&&inbox.total)window.dispatchEvent(new Event("qc-inbox-new"))},[screen,inbox.total]);
 // ---- клієнти (таблиця user_clients, по рядку на клієнта; локальна копія qc_clients) ----
 const [clients,setClients]=useState<Client[]>([]);
 const clientBase=useRef(new Map<string,Client>()); // які клієнти зараз в акаунті (щоб не затирати чужі зміни)
 const calcBase=useRef(new Map<string,SavedCalc>());
 const [payStatements,setPayStatements]=useState<Statement[]>([]); // список Оплат для історії клієнта
 useEffect(()=>{try{setClients(JSON.parse(localStorage.getItem("qc_clients")||"[]"))}catch{}},[]);
 useEffect(()=>{
   if(!user)return;
   let on=true;
   supabase.from("user_clients").select("id,data,updated_at").eq("user_id",user.id).then(({data,error}:{data:any[]|null;error:any})=>{
     if(!on||error||!data)return;
     const cloud:Client[]=data.map(r=>({...(r.data as Client),id:r.id,updatedAt:r.updated_at}));
     for(const r of data)clientBase.current.set(r.id,r.data as Client);
     setClients(local=>{
       const map=new Map<string,Client>();
       for(const c of cloud)map.set(c.id,c);
       for(const l of local){const c=map.get(l.id);if(!c||new Date(l.updatedAt)>new Date(c.updatedAt)){map.set(l.id,l);pushClient(l)}}
       const next=[...map.values()];
       try{localStorage.setItem("qc_clients",JSON.stringify(next))}catch{}
       return next;
     });
   });
   supabase.from("user_statements").select("statements").eq("user_id",user.id).maybeSingle().then(({data}:{data:any})=>{if(on&&Array.isArray(data?.statements))setPayStatements(data.statements)});
   return()=>{on=false};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[user,screen==="clients",syncTick]);
 function pushClient(c:Client){
   if(!user)return;
   upsertMerged("user_clients",user.id,c,clientBase.current.get(c.id))
     .then(({data:m,error}:{data:Client;error:any})=>{
       if(!error){clientBase.current.set(m.id,m);if(m!==c)setClients(prev=>{const next=prev.map(x=>x.id===m.id?m:x);try{localStorage.setItem("qc_clients",JSON.stringify(next))}catch{}return next})}if(error&&/user_clients/.test(error.message))setMessage("Клієнти збережені на цьому пристрої. Щоб бачити на телефоні — потрібна таблиця user_clients (Claude зробить).")});
 }
 function saveClient(c:Client){
   setClients(prev=>{const next=[c,...prev.filter(x=>x.id!==c.id)];try{localStorage.setItem("qc_clients",JSON.stringify(next))}catch{}return next});
   pushClient(c);
 }
 function deleteClient(id:string){
   setClients(prev=>{const next=prev.filter(x=>x.id!==id);try{localStorage.setItem("qc_clients",JSON.stringify(next))}catch{}return next});
   if(user)supabase.from("user_clients").delete().eq("id",id).then(()=>{});
 }
 const [calcLocationMultiplier,setCalcLocationMultiplier]=useState(1);
 // Пакетна знижка — на працю, як у кошторисах власника (матеріали не знижуються)
 const [calcDiscountType,setCalcDiscountType]=useState<"percent"|"amount">("percent");
 const [calcDiscountValue,setCalcDiscountValue]=useState(0);
 // базове оздоблення (плитка, прилади за цінами магазинів) — у сумі за замовчуванням
 const [calcIncludeFinish,setCalcIncludeFinish]=useState(true);
 const [calcNotes,setCalcNotes]=useState(DEFAULT_CALC_NOTES);
 const [calcSavedId,setCalcSavedId]=useState("");
 const [calcDepositPct,setCalcDepositPct]=useState(25);
 // 🛒 плата за закупівлю й доставку матеріалів: нові естімейти — 15%; у старих (уже відправлених) її нема
 const [calcMatFeePct,setCalcMatFeePct]=useState(MAT_FEE_DEFAULT);
 const [calcMeasurementNotes,setCalcMeasurementNotes]=useState("");
 const [calcTiers,setCalcTiers]=useState<Tiers|undefined>(undefined);
 const [calcHoursPlan,setCalcHoursPlan]=useState<HoursPlan|undefined>(undefined);
 const [calcPhotos,setCalcPhotos]=useState<JobPhoto[]>([]);
 const [calcPhotoBusy,setCalcPhotoBusy]=useState(false);
 const calcPhotoInput=useRef<HTMLInputElement|null>(null);
 const [calcSaved,setCalcSaved]=useState<SavedCalc[]>([]);
 const calcSavedNow=useRef(calcSaved);calcSavedNow.current=calcSaved;
 const [calcSavedAt,setCalcSavedAt]=useState("");
 const [noteTemplates,setNoteTemplates]=useState<NoteTemplate[]>(DEFAULT_NOTE_TEMPLATES);
 const [noteTplName,setNoteTplName]=useState("");
 const notesRef=useRef<HTMLTextAreaElement|null>(null);
 const notesCloudOk=useRef(false);
 useEffect(()=>{setNoteTemplates(load<NoteTemplate[]>(NTK,DEFAULT_NOTE_TEMPLATES))},[]);
 const [calcPrompt,setCalcPrompt]=useState("");
 const [calcThinking,setCalcThinking]=useState(false);
 const [calcListening,setCalcListening]=useState(false);
 const [calcTranscribing,setCalcTranscribing]=useState(false);
 const [calcMessage,setCalcMessage]=useState("");
 const calcRecognitionRef=useRef<any>(null);
 const calcBaseRef=useRef("");
 const calcFinalRef=useRef("");
 const calcMediaRecorderRef=useRef<MediaRecorder|null>(null);
 const calcAudioChunksRef=useRef<Blob[]>([]);

 useEffect(()=>{
   setAll(load(EK,[]));
   const savedPrices=mergeSavedPrices(load<PriceRule[]|null>(PK,null));
   setPrices(savedPrices);
   try{localStorage.setItem(PK,JSON.stringify(savedPrices))}catch{}
   // одноразове перенесення старих локальних цін калькулятора у Prices
   const localOv=load<CalcOverrides|null>(CKO,null);
   if(localOv&&Object.keys(localOv).length){
     const migrated=applyLegacyCalcOverrides(savedPrices,localOv);
     setPrices(migrated);
     try{localStorage.setItem(PK,JSON.stringify(migrated));localStorage.removeItem(CKO);localStorage.removeItem(CK)}catch{}
   }
   const draft=load<CalcDraft>(CDK,freshCalcDraft());
   setCalcItems(draft.items||[]);
   setCalcClient(draft.client||"");setCalcClientId((draft as {clientId?:string}).clientId||"");
   setCalcProject(draft.project||"");
   setCalcLocationMultiplier(draft.locationMultiplier??1);
   setCalcDiscountType(draft.discountType??"percent");
   setCalcDiscountValue(Number(draft.discountValue)||0);
   setCalcIncludeFinish(draft.includeFinish!==false);
   setCalcNotes(draft.notes??DEFAULT_CALC_NOTES);
   setCalcShareToken(draft.shareToken||"");
   setCalcSavedId(draft.savedId||"");
   setCalcDepositPct(draft.depositPct??25);
   setCalcMatFeePct(draft.matFeePct??(draft.items?.length?0:MAT_FEE_DEFAULT));
   setCalcMeasurementNotes(draft.measurementNotes||"");
   setCalcHoursPlan(validPlan(draft.hoursPlan)?normPlan(draft.hoursPlan):undefined);
   setCalcSaved(load<SavedCalc[]>(CSK,[]));
 },[]);

 useEffect(()=>{
   const draft:CalcDraft={items:calcItems,client:calcClient,...(calcClientId?{clientId:calcClientId}:{}),project:calcProject,locationMultiplier:calcLocationMultiplier,notes:calcNotes,discountType:calcDiscountType,discountValue:calcDiscountValue,includeFinish:calcIncludeFinish,shareToken:calcShareToken||undefined,savedId:calcSavedId||undefined,depositPct:calcDepositPct,hoursPlan:calcHoursPlan,matFeePct:calcMatFeePct,measurementNotes:calcMeasurementNotes||undefined};
   localStorage.setItem(CDK,JSON.stringify(draft));
 },[calcItems,calcClient,calcClientId,calcProject,calcLocationMultiplier,calcNotes,calcDiscountType,calcDiscountValue,calcIncludeFinish,calcShareToken,calcSavedId,calcDepositPct,calcMatFeePct,calcMeasurementNotes,calcHoursPlan]);
 // рядок «Material purchasing & delivery» завжди дорівнює відсотку від оцінки матеріалів
 useEffect(()=>{const next=syncMatFee(calcItems,calcMatFeePct,calcLocationMultiplier,calcIncludeFinish);if(next!==calcItems)setCalcItems(next)},[calcItems,calcMatFeePct,calcLocationMultiplier,calcIncludeFinish]);

 const calcTasks=useMemo(()=>tasksFromPrices(prices),[prices]);
 // Пакетні групи («повний ремонт») — першими у списку, решта — у порядку каталогу
 const calcCategories=useMemo(()=>{
   const all=Array.from(new Set(calcTasks.map(t=>t.category)));
   const pkg=all.filter(c=>/повний ремонт/i.test(c));
   return [...pkg,...all.filter(c=>!pkg.includes(c))];
 },[calcTasks]);
 const calcTotalsValue=useMemo(()=>computeCalcTotals(calcItems,calcLocationMultiplier,calcIncludeFinish),[calcItems,calcLocationMultiplier,calcIncludeFinish]);
 const calcOptionalTotal=useMemo(()=>computeOptionalTotal(calcItems,calcLocationMultiplier,calcIncludeFinish),[calcItems,calcLocationMultiplier,calcIncludeFinish]);
 const calcDiscount=useMemo(()=>{
   const v=Math.max(0,Number(calcDiscountValue)||0);
   const raw=calcDiscountType==="percent"?calcTotalsValue.labor*v/100:v;
   return Math.min(Math.round(raw*100)/100,calcTotalsValue.labor);
 },[calcDiscountType,calcDiscountValue,calcTotalsValue.labor]);
 const calcGrandTotal=Math.max(0,calcTotalsValue.lineTotal-calcDiscount);
 const calcDeposit=Math.round(calcGrandTotal*(Number(calcDepositPct)||0))/100;
 const calcDiscountLabel=calcDiscountType==="percent"?`Package discount (${calcDiscountValue}% of labor)`:"Package discount";
 // your own usual labor price per unit for each job, from your other saved estimates (a hint only — nothing is changed)
 // Personal Price Intelligence (lib/priceIntel.ts): history is "the other estimates" (the open one left out);
 // price-list suggestions rest on everything saved. Rejections are kept per account on this device.
 const [piDismissed,setPiDismissed]=useState<Record<string,string>>({});
 const [piOpen,setPiOpen]=useState<{key:string;name:string;unit:string}|null>(null);
 const [piBusy,setPiBusy]=useState(false);
 const piUid=user?.id||null;
 useEffect(()=>{setPiDismissed(loadDismissed(piUid));setPiOpen(null)},[piUid]);
 const piIntel=useMemo(()=>rateIntel(rateObservations(calcSaved,{excludeId:calcSavedId,statements:payStatements}),prices),[calcSaved,calcSavedId,payStatements,prices]);
 const piAll=useMemo(()=>piUid?rateProposals(rateObservations(calcSaved,{statements:payStatements}),prices,piDismissed):[],[piUid,calcSaved,payStatements,prices,piDismissed]);
 const piHere=useMemo(()=>{const keys=new Set(calcItems.map(i=>rateKey(i.taskId,i.unit)));return piAll.filter(x=>keys.has(x.key))},[piAll,calcItems]);
 // Smart estimate checks (lib/estimateChecks.ts): the program's own findings from the owner's estimates and price list.
 // Owner-only; nothing changes until a tap. Dismissed / already-seen findings are kept per account and estimate on this device.
 const ecDraft=useMemo<CheckDraft>(()=>({id:calcSavedId||null,copyOf:calcSaved.find(x=>x.id===calcSavedId)?.copyOf,client:calcClient,project:calcProject,items:calcItems,
   locationMultiplier:calcLocationMultiplier,includeFinish:calcIncludeFinish,discountType:calcDiscountType,discountValue:calcDiscountValue,tiers:calcTiers,matFeePct:calcMatFeePct}),
   [calcSavedId,calcSaved,calcClient,calcProject,calcItems,calcLocationMultiplier,calcIncludeFinish,calcDiscountType,calcDiscountValue,calcTiers,calcMatFeePct]);
 const ecDeferred=useDeferredValue(ecDraft);
 const laborPrefs=ui.labor||DEFAULT_LABOR;
 const finished=useMemo(()=>{const f=finishedRates(payStatements);return {...f,n:f.rates.length}},[payStatements]);
 // the crew of the most recently updated project, for «repeat the last project's crew» (team id when known, else its own id)
 const lastCrew=useMemo(()=>{const s=[...payStatements].filter(x=>!x.own&&(x.crew||[]).length).sort((a,b)=>String(b.updatedAt||"").localeCompare(String(a.updatedAt||"")))[0];
   return repeatCrew(s?.crew||[],currentRate)},[payStatements]);
 const ecAll=useMemo(()=>ecDeferred.items.length?[...estimateChecks(ecDeferred,{saved:calcSaved,prices,statements:payStatements}),
   ...laborPlanChecks({...ecDeferred,hoursPlan:calcHoursPlan},{prefs:laborPrefs,finished})]:[],[ecDeferred,calcSaved,prices,payStatements,calcHoursPlan,laborPrefs,finished]);
 // topics the program's checks already raised, for the AI review (names only, no numbers; money checks are not sent)
 const reviewChecked=useMemo(()=>{const nm=(id:string)=>calcItems.find(i=>i.id===id)?.name||"";
   return ecAll.map(f=>{const n=String(f.v?.name||nm(f.lineId)||"");
     return f.code==="duplicate-line"?"duplicate: "+nm(f.lineId):f.code==="companion-missing"?"possibly missing: "+n:f.code==="qty-unusual"?"unusual quantity: "+n:f.code==="unit-mismatch"?"unit mismatch: "+nm(f.lineId):""}).filter(t=>t&&!/:\s*$/.test(t))},[ecAll,calcItems]);
 // memory per saved estimate; an unsaved draft keeps it in memory only and hands it over when first saved
 const ecKey=calcSavedId||null;
 const [ecMemo,setEcMemo]=useState<CheckMemo>({dismissed:{},seen:{}});
 const ecPrevKey=useRef<string|null>(null);const ecMemoRef=useRef(ecMemo);ecMemoRef.current=ecMemo;
 const ecCarryTo=useRef<string|null>(null); // set only by the first save of the open draft
 useEffect(()=>{
   const prev=ecPrevKey.current;ecPrevKey.current=ecKey;
   if(!ecKey){setEcMemo({dismissed:{},seen:{}});return}
   // carried over only when this very draft was just saved; opening another estimate loads that estimate's own memory
   const cur=ecMemoRef.current;const carried=prev===null&&ecCarryTo.current===ecKey;ecCarryTo.current=null;
   if(carried){saveCheckMemo(piUid,ecKey,cur);return}
   setEcMemo(loadCheckMemo(piUid,ecKey));
 },[piUid,ecKey]);
 const ecSplit=useMemo(()=>splitDismissed(ecAll,ecMemo),[ecAll,ecMemo]);
 const [ecUndo,setEcUndo]=useState<{label:string;items:CalcItem[];discountType:"percent"|"amount";discountValue:number;after:CalcItem[];afterDisc:string}|null>(null);
 useEffect(()=>{setEcUndo(null)},[ecKey]);
 // Undo is only for the change just accepted: any other edit afterwards retires it (nothing else is ever overwritten)
 useEffect(()=>{if(ecUndo&&(calcItems!==ecUndo.after||calcDiscountType+":"+calcDiscountValue!==ecUndo.afterDisc))setEcUndo(null)},[calcItems,calcDiscountType,calcDiscountValue]); // eslint-disable-line react-hooks/exhaustive-deps
 const ecSetMemo=(m:CheckMemo)=>{setEcMemo(m);if(ecKey)saveCheckMemo(piUid,ecKey,m)};
 function ecAccept(f:Finding){
   const next=applyCheckAction(ecDraft,f.action);
   const dt=f.action.type==="set-discount"?f.action.discountType:calcDiscountType,dv=f.action.type==="set-discount"?f.action.value:calcDiscountValue;
   setEcUndo({label:ecAcceptLabel(f,ui.lang==="en")||"",items:calcItems,discountType:calcDiscountType,discountValue:calcDiscountValue,after:next.items,afterDisc:dt+":"+dv});
   setCalcItems(next.items);
   if(f.action.type==="set-discount"){setCalcDiscountType(dt);setCalcDiscountValue(dv)}
 }
 function ecUndoLast(){if(!ecUndo)return;setCalcItems(ecUndo.items);setCalcDiscountType(ecUndo.discountType);setCalcDiscountValue(ecUndo.discountValue);setEcUndo(null)}
 const ecDismiss=(f:Finding)=>ecSetMemo({...ecMemo,dismissed:{...ecMemo.dismissed,[f.id]:findingSig(f)}});
 const ecRestore=(f:Finding)=>{const d={...ecMemo.dismissed};delete d[f.id];ecSetMemo({...ecMemo,dismissed:d})};
 function ecGoto(lineId:string){
   setOpenItem(lineId);
   setTimeout(()=>{const el=document.getElementById("qcli-"+lineId);if(el)el.scrollIntoView({behavior:"smooth",block:"center"})},60);
 }
 const ecMarkSeen=(fs:Finding[])=>{if(!fs.length)return;const seen={...ecMemo.seen};for(const f of fs)seen[f.id]=findingSig(f);ecSetMemo({...ecMemo,seen})};
 // the checks were on screen: what is shown counts as seen (asked about again before sending only when its numbers change)
 useEffect(()=>{if(screen==="calc"&&calcSec==="ai"&&calcItems.length>0){const u=unseenImportant(ecSplit.shown,ecMemo);if(u.length)ecMarkSeen(u)}},[screen,calcSec,ecSplit]); // eslint-disable-line react-hooks/exhaustive-deps
 /** before the estimate goes to the client: unseen important findings are named once; true = go on sending */
 async function ecBeforeSend():Promise<boolean>{
   const u=unseenImportant(ecSplit.shown,ecMemo);if(!u.length)return true;
   ecMarkSeen(u);const en=ui.lang==="en";
   const list=u.slice(0,3).map(f=>"• "+checkText(f,en).title).join("\n");
   const pick=await qmChoose(en?`${u.length} important finding${u.length>1?"s":""} before sending:\n${list}`:`Перед надсиланням — важливих зауважень: ${u.length}\n${list}`,
     en?["Review","Send anyway"]:["Переглянути","Надіслати все одно"]);
   if(pick===1)return true;
   if(pick===0){setCalcSec("ai");setTimeout(()=>document.querySelector(".qmEC")?.scrollIntoView({behavior:"smooth",block:"start"}),80)}
   return false;
 }
 const calcTime=useMemo(()=>timeHint(Math.max(0,calcTotalsValue.labor-calcDiscount),calcProject,calcItems.filter(i=>!i.optional),payStatements),[calcTotalsValue.labor,calcDiscount,calcProject,calcItems,payStatements]);
 const calcMinShort=ownerPrefs.min_job_price>0&&calcGrandTotal>0&&!calcItems.some(i=>i.taskId==="min_job")?Math.round((ownerPrefs.min_job_price-calcGrandTotal)*100)/100:0;
 function addMinJobLine(){
   if(calcMinShort<=0)return;
   const pct=calcDiscountType==="percent"?Math.min(99,Math.max(0,Number(calcDiscountValue)||0)):0;
   const loc=Number(calcLocationMultiplier)||1;
   const rate=Math.round(calcMinShort/(1-pct/100)/loc*100)/100;
   setCalcItems(items=>[...items,{id:crypto.randomUUID(),taskId:"min_job",name:"Small Job Minimum Charge",category:"Інше",unit:"each" as CalcItem["unit"],quantity:1,difficulty:"standard",laborRate:rate,materialRate:0,suppliesPct:0,suppliesFixed:0,minPrice:0,difficultyMultipliers:{basic:1,standard:1,difficult:1},lowMult:1,highMult:1.1,notes:"",note:"Minimum charge for a small job (setup, travel, protection, cleanup).",laborOwn:true}]);
 }

 function applyCalcTask(item:CalcItem,task:CalcTask):CalcItem{
   return{
     ...item,
     taskId:task.id,
     name:task.name,
     laborOwn:undefined,
     finishOwn:undefined,
     category:task.category,
     unit:task.unit,
     laborRate:task.laborRate,
     materialRate:task.materialRate,
     finishRate:task.finishRate||0,
     suppliesPct:task.suppliesPct,
     suppliesFixed:task.suppliesFixed,
     minPrice:task.minPrice,
     difficultyMultipliers:task.difficultyMultipliers,
     lowMult:task.lowMult,
     highMult:task.highMult,
     notes:task.notes
   };
 }

 function updateCalcItem(id:string,patch:Partial<CalcItem>){
   setCalcItems(items=>items.map(it=>{
     if(it.id!==id)return it;
     let next={...it,...patch};
     if(patch.taskId&&patch.taskId!==it.taskId){
       const task=calcTasks.find(t=>t.id===patch.taskId);
       if(task)next=applyCalcTask(next,task);
     }
     return next;
   }));
 }

 function removeCalcItem(id:string){
   setCalcItems(items=>items.filter(it=>it.id!==id));
 }
 // ▲▼ — переставити рядок вище/нижче (порядок іде в PDF і в посилання клієнту)
 function moveCalcItem(id:string,dir:-1|1){
   setCalcItems(items=>{const i=items.findIndex(it=>it.id===id);const j=i+dir;if(i<0||j<0||j>=items.length)return items;const next=items.slice();[next[i],next[j]]=[next[j],next[i]];return next});
 }

 function addCalcItem(){
   const task=calcTasks[0];
   if(!task)return;
   const blank:CalcItem={id:crypto.randomUUID(),taskId:"",name:"",category:"",unit:"each",quantity:1,difficulty:"standard",laborRate:0,materialRate:0,suppliesPct:0,suppliesFixed:0,minPrice:0,difficultyMultipliers:{basic:1,standard:1,difficult:1},lowMult:0.85,highMult:1.25,notes:""};
   setCalcItems(items=>[...items,applyCalcTask(blank,task)]);
 }

 /** Empties the calculator without asking — for callers that have already asked or have nothing to lose. */
 function resetCalc(){setCalcItems([]);clearCalcFields()}
 async function clearCalc(){
   if(calcItems.length&&!calcSavedId&&!await qmConfirm("Почати новий розрахунок? Поточний буде очищено."))return;
   resetCalc();
 }
 function clearCalcFields(){
   setCalcClient("");setCalcClientId("");setCalcProject("");setCalcLocationMultiplier(1);setCalcNotes(DEFAULT_CALC_NOTES);setCalcPrompt("");setCalcMessage("");setCalcShareToken("");setCalcQuote(null);setCalcSavedId("");setCalcSavedAt("");setCalcDepositPct(25);setCalcMatFeePct(MAT_FEE_DEFAULT);setCalcMeasurementNotes("");setCalcPhotos([]);setCalcDiscountValue(0);setCalcTiers(undefined);setCalcHoursPlan(undefined);
 }

 function needsCalcRecorderFallback(){
  if(typeof window==="undefined")return false;
  const ua=navigator.userAgent||"";
  const isIOS=/iPad|iPhone|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
  const w=window as typeof window&{SpeechRecognition?:unknown;webkitSpeechRecognition?:unknown};
  const hasLiveApi=Boolean(w.SpeechRecognition||w.webkitSpeechRecognition);
  return isIOS||!hasLiveApi;
 }

 function startCalcVoice(){
  if(needsCalcRecorderFallback())startCalcVoiceRecording();
  else startCalcVoiceLive();
 }

 function stopCalcVoice(){
  if(calcMediaRecorderRef.current)stopCalcVoiceRecording();
  else stopCalcVoiceLive();
 }

 function startCalcVoiceLive(){
  setCalcMessage("");
  const w=window as typeof window&{SpeechRecognition?:new()=>any;webkitSpeechRecognition?:new()=>any};
  const Ctor=w.SpeechRecognition||w.webkitSpeechRecognition;
  if(!Ctor){setCalcMessage("Цей браузер не підтримує Voice. На Mac відкрий сайт у Chrome.");return}

  const recognition=new Ctor();
  calcRecognitionRef.current=recognition;
  calcBaseRef.current=calcPrompt.trim();
  calcFinalRef.current="";
  recognition.lang="uk-UA";
  recognition.continuous=true;
  recognition.interimResults=true;

  recognition.onstart=()=>setCalcListening(true);
  recognition.onresult=(event:any)=>{
    let interim="";
    for(let i=event.resultIndex;i<event.results.length;i++){
      const part=String(event.results[i][0].transcript||"").trim();
      if(event.results[i].isFinal)calcFinalRef.current=(calcFinalRef.current+" "+part).trim();
      else interim=(interim+" "+part).trim();
    }
    const spoken=[calcFinalRef.current,interim].filter(Boolean).join(" ");
    setCalcPrompt([calcBaseRef.current,spoken].filter(Boolean).join(" ").trim());
  };
  recognition.onerror=(e:any)=>{
    setCalcListening(false);
    if(e?.error!=="aborted")setCalcMessage("Microphone error: "+String(e?.error||"unknown"));
  };
  recognition.onend=()=>{setCalcListening(false);calcRecognitionRef.current=null};
  recognition.start();
 }

 function stopCalcVoiceLive(){calcRecognitionRef.current?.stop?.();setCalcListening(false)}

 async function startCalcVoiceRecording(){
  setCalcMessage("");
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    const candidates=["audio/mp4","audio/webm;codecs=opus","audio/webm","audio/aac"];
    const mimeType=candidates.find(t=>typeof MediaRecorder!=="undefined"&&MediaRecorder.isTypeSupported?.(t))||"";
    const recorder=mimeType?new MediaRecorder(stream,{mimeType}):new MediaRecorder(stream);
    calcMediaRecorderRef.current=recorder;
    calcAudioChunksRef.current=[];

    recorder.ondataavailable=e=>{if(e.data&&e.data.size>0)calcAudioChunksRef.current.push(e.data)};
    recorder.onstop=async()=>{
      stream.getTracks().forEach(t=>t.stop());
      calcMediaRecorderRef.current=null;
      setCalcListening(false);

      const blob=new Blob(calcAudioChunksRef.current,{type:recorder.mimeType||"audio/mp4"});
      calcAudioChunksRef.current=[];

      if(blob.size<800){setCalcMessage("Запис надто короткий. Спробуй ще раз.");return}

      setCalcTranscribing(true);
      try{
        const ext=(recorder.mimeType||"").includes("webm")?"webm":(recorder.mimeType||"").includes("aac")?"aac":"mp4";
        const form=new FormData();
        form.append("audio",blob,`voice.${ext}`);

        const response=await fetch("/api/transcribe",{method:"POST",body:form});
        const data=await response.json();
        if(!response.ok)throw new Error(data?.error||"Не вдалося розпізнати мову.");

        const text=String(data.text||"").trim();
        if(text)setCalcPrompt(p=>[p.trim(),text].filter(Boolean).join(" ").trim());
        else setCalcMessage("Не вдалося розпізнати мову. Спробуй ще раз, говорячи чіткіше.");
      }catch(err){
        setCalcMessage(err instanceof Error?err.message:"Помилка транскрибування.");
      }finally{
        setCalcTranscribing(false);
      }
    };

    recorder.start(1000);
    setCalcListening(true);
  }catch{
    setCalcListening(false);
    setCalcMessage("Не вдалося отримати доступ до мікрофона. Дозволь доступ у Налаштування → Safari → Мікрофон.");
  }
 }

 function saveNoteTemplates(next:NoteTemplate[]){
   setNoteTemplates(next);
   try{localStorage.setItem(NTK,JSON.stringify(next))}catch{}
   if(user&&notesCloudOk.current){
     supabase.from("user_note_templates").upsert({user_id:user.id,templates:next,updated_at:new Date().toISOString()},{onConflict:"user_id"})
       .then(({error})=>{if(error&&!missingNotesTable(error))setCalcMessage("Не вдалося зберегти шаблони: "+error.message)});
   }
 }
 function insertNoteTemplate(t:NoteTemplate){
   setCalcNotes(n=>{const cur=n.trim();return cur?`${cur}\n\n${t.text}`:t.text});
 }
 function addNoteTemplate(){
   const el=notesRef.current;
   const sel=el&&el.selectionEnd>el.selectionStart?calcNotes.slice(el.selectionStart,el.selectionEnd).trim():"";
   const text=sel||calcNotes.trim();
   if(!text){setCalcMessage("Спочатку напиши або виділи текст у нотатках.");return}
   const name=noteTplName.trim()||text.slice(0,40);
   saveNoteTemplates([...noteTemplates,{id:crypto.randomUUID(),name,text}]);
   setNoteTplName("");
   setCalcMessage(sel?"Виділений текст збережено як шаблон.":"Весь текст нотаток збережено як шаблон.");
 }
 function removeNoteTemplate(id:string){
   saveNoteTemplates(noteTemplates.filter(t=>t.id!==id));
 }

 function stopCalcVoiceRecording(){calcMediaRecorderRef.current?.stop?.()}

 async function generateCalc(measurementNotes?:string,promptOverride?:string){
  const base=(promptOverride??calcPrompt);
  if(!base.trim()){setCalcMessage("Спочатку опиши роботу.");return}
  const text=measurementNotes?`${base}\n\nApproved approximate dimensions from photos (use these for quantities):\n${measurementNotes}`:base;
  setCalcThinking(true);setCalcMessage("");
  try{
    const response=await fetch("/api/parse-calculator-estimate",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({text,tasks:calcTasks})
    });
    const data=await response.json();
    if(!response.ok)throw new Error(data?.error||"AI request failed.");

    const aiItems=(data.items||[]) as CalcAIItem[];
    const items:CalcItem[]=aiItems.map(ai=>{
      const aiId=legacyIdMap[ai.taskId]||ai.taskId; // AI може повернути старий id
      const task=calcTasks.find(t=>t.id===aiId);
      const blank:CalcItem={id:crypto.randomUUID(),taskId:"",name:ai.description,category:"Custom",unit:ai.unit,quantity:Number(ai.quantity)||1,difficulty:ai.difficulty||"standard",laborRate:0,materialRate:0,suppliesPct:0,suppliesFixed:0,minPrice:0,difficultyMultipliers:{basic:1,standard:1,difficult:1},lowMult:0.85,highMult:1.25,notes:"",note:ai.note||undefined,confidence:ai.confidence,...(ai.optional?{optional:true}:{})};
      if(!task){const sp=Number(ai.statedPrice);return sp>0?{...blank,laborRate:Math.round((ai.statedPriceType==="total"?sp/(blank.quantity||1):sp)*10000)/10000,laborOwn:true}:blank}
      // пакетні ставки — вже пакетні: «basic» на них не застосовуємо (підстраховка до серверної перевірки)
      const difficulty=/^(br|kp)_/.test(task.id)&&ai.difficulty==="basic"?"standard":(ai.difficulty||"standard");
      const supplied=(ai as any).customerSupplied===true;
      const item:CalcItem={...applyCalcTask(blank,task),quantity:Number(ai.quantity)||1,difficulty,note:ai.note||undefined,confidence:ai.confidence,...(supplied?{finishRate:0,finishOwn:true}:{}),...(ai.optional?{optional:true}:{})};
      // ціна, яку власник сам назвав у тексті, — своя ставка цього рядка
      const sp=Number(ai.statedPrice);
      if(ai.includedInStated)return{...item,laborRate:0,laborOwn:true,difficulty:"standard",minPrice:0};
      if(sp>0){
        // 4 знаки, щоб $120 на 34 lin ft дало рівно $120.00, а не $120.02
        const rate=ai.statedPriceType==="total"?sp/(item.quantity||1):sp;
        return{...item,laborRate:Math.round(rate*10000)/10000,laborOwn:true,difficulty:"standard",minPrice:0};
      }
      return item;
    });

    setCalcItems(dedupeCategoryMinimums(items));
    setCalcMeasurementNotes(measurementNotes||"");
    const custom=items.filter(i=>!i.taskId).length;
    setCalcMessage(custom?`${custom} робіт не знайдено в бібліотеці цін — оберіть завдання вручну.`:"AI розібрав опис. Перевір позиції, кількість і складність."+(Number(data?.lessonsUsed)>0?` 🧠 Враховано твої правила (${data.lessonsUsed}).`:""));
  }catch(error){
    setCalcMessage(error instanceof Error?error.message:"AI error.");
  }finally{
    setCalcThinking(false);
  }
 }

 async function addCalcPhotos(files:File[]){
  setCalcPhotoBusy(true);setCalcMessage("");
  try{
    if(calcPhotos.length+files.length>4)throw new Error("Можна додати до 4 фото.");
    const prepared=await Promise.all(files.map(prepareJobPhoto));
    setCalcPhotos(p=>[...p,...prepared]);
  }catch(error){setCalcMessage(error instanceof Error?error.message:"Не вдалося додати фото.")}
  finally{setCalcPhotoBusy(false)}
 }
 function calcEstimateAsText(){
   const lines:string[]=[];
   lines.push("CONSTRUCTION ESTIMATE");
   lines.push("======================");
   lines.push("Client: "+(calcClient||"—"));
   lines.push("Project: "+(calcProject||"—"));
   lines.push("Location multiplier: "+calcLocationMultiplier);
   lines.push("");
   lines.push("LINE ITEMS");
   lines.push("----------");
   calcItems.forEach(li=>{
     const c=computeCalcLine(li,calcLocationMultiplier,calcIncludeFinish);
     lines.push(`${li.optional?"[OPTIONAL, not in total] ":""}${li.name} — ${li.quantity} ${unitLabel(li.unit)} (${li.difficulty})  →  ${money(c.lineTotal)}  [range ${money(c.low)}–${money(c.high)}]`);
     if(li.note)lines.push("   note: "+li.note);
   });
   lines.push("");
   lines.push("TOTALS");
   lines.push("------");
   lines.push("Labor: "+money(calcTotalsValue.labor));
   lines.push("Materials: "+money(calcTotalsValue.materials));
   if(calcTotalsValue.finish>0)lines.push("Finish allowance (basic grade): "+money(calcTotalsValue.finish));
   if(calcTotalsValue.supplies>0)lines.push("Supplies/equipment: "+money(calcTotalsValue.supplies));
   lines.push("Subtotal: "+money(calcTotalsValue.lineTotal));
   if(calcDiscount>0){lines.push(calcDiscountLabel+": -"+money(calcDiscount));lines.push("Total: "+money(calcGrandTotal));}
   if(calcDeposit>0)lines.push(`Required deposit (${calcDepositPct}%): `+money(calcDeposit));
   lines.push("Estimated range: "+money(Math.max(0,calcTotalsValue.low-calcDiscount))+" – "+money(Math.max(0,calcTotalsValue.high-calcDiscount)));
   lines.push("");
   lines.push("NOTES / EXCLUSIONS");
   lines.push("-------------------");
   lines.push(calcNotes||"");
   return lines.join("\n");
 }

 function copyCalcAsText(){
   const text=calcEstimateAsText();
   if(navigator.clipboard&&navigator.clipboard.writeText){
     navigator.clipboard.writeText(text).then(
       ()=>setCalcMessage("Кошторис скопійовано як текст."),
       ()=>setCalcMessage(text)
     );
   }else{
     setCalcMessage(text);
   }
 }

 const [calcPdfBusy,setCalcPdfBusy]=useState(false);
 async function makeCalcPdf(){
   return buildCalcPdf({client:calcClient,project:calcProject,locationMultiplier:calcLocationMultiplier,items:calcItems,totals:calcTotalsValue,discount:calcDiscount,discountLabel:calcDiscountLabel,grandTotal:calcGrandTotal,includeFinish:calcIncludeFinish,notes:calcNotes,depositPct:calcDepositPct,measurementNotes:calcMeasurementNotes||undefined});
 }
 // Список закупівлі для власника: усі роботи, округлено до цілих упаковок
 async function downloadShoppingPdf(){
   if(!calcItems.length){setCalcMessage("Спочатку додай позиції.");return}
   setCalcPdfBusy(true);
   try{
     const list=buildShoppingList(calcItems.map(i=>({taskId:i.taskId,name:i.name,quantity:i.quantity,finishRate:i.finishRate})),calcIncludeFinish);
     if(!list.stores.length){setCalcMessage("Для цих позицій немає переліку товарів.");return}
     const blob=await buildShoppingPdf({project:calcProject,client:calcClient,list});
     const url=URL.createObjectURL(blob);
     const a=document.createElement("a");a.href=url;a.download=pdfFileName("Shopping list "+(calcProject||""),calcClient);document.body.appendChild(a);a.click();a.remove();
     setTimeout(()=>URL.revokeObjectURL(url),10000);
   }catch(e){setCalcMessage("Не вдалося зробити список: "+(e instanceof Error?e.message:String(e)))}
   finally{setCalcPdfBusy(false)}
 }
 // Завантажити PDF — на комп'ютері; Надіслати — на телефоні відкриває меню
 // «Поділитись» (Messages, WhatsApp, Mail), де ця кнопка є, інакше просто зберігає.
 async function downloadCalcPdf(){
   if(!calcItems.length){setCalcMessage("Спочатку додай позиції.");return}
   setCalcPdfBusy(true);
   try{
     const blob=await makeCalcPdf();
     const url=URL.createObjectURL(blob);
     const a=document.createElement("a");a.href=url;a.download=pdfFileName(calcProject,calcClient);document.body.appendChild(a);a.click();a.remove();
     setTimeout(()=>URL.revokeObjectURL(url),10000);
   }catch(e){setCalcMessage("Не вдалося зробити PDF: "+(e instanceof Error?e.message:String(e)))}
   finally{setCalcPdfBusy(false)}
 }
 // ---- збережені естімейти калькулятора (таблиця user_calc_estimates, по рядку на естімейт) ----
 useEffect(()=>{
   if(!user)return;
   let on=true;
   supabase.from("user_calc_estimates").select("id,data,updated_at").eq("user_id",user.id).then(({data,error}:{data:any[]|null;error:any})=>{
     if(!on||error||!data)return;
     const cloud:SavedCalc[]=data.map(r=>({...(r.data as SavedCalc),id:r.id,updatedAt:r.updated_at}));
     for(const r of data)calcBase.current.set(r.id,r.data as SavedCalc);
     setCalcSaved(local=>{
       // об'єднуємо: новіша версія перемагає; локальні, яких нема в акаунті, — дозаливаємо
       const map=new Map<string,SavedCalc>();
       for(const c of cloud)map.set(c.id,c);
       for(const l of local){const c=map.get(l.id);if(!c||new Date(l.updatedAt)>new Date(c.updatedAt)){map.set(l.id,l);pushCalc(l)}}
       const next=[...map.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
       try{localStorage.setItem(CSK,JSON.stringify(next))}catch{}
       return next;
     });
   });
   return()=>{on=false};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[user,syncTick]);
 function pushCalc(s:SavedCalc){
   if(!user)return;
   upsertMerged("user_calc_estimates",user.id,s,calcBase.current.get(s.id))
     .then(({data:m,error}:{data:SavedCalc;error:any})=>{
       if(!error){calcBase.current.set(m.id,m);if(m!==s)setCalcSaved(prev=>{const next=prev.map(x=>x.id===m.id?m:x);try{localStorage.setItem(CSK,JSON.stringify(next))}catch{}return next})}if(error)setCalcMessage(/user_calc_estimates/.test(error.message)?"Збережено на цьому пристрої. Щоб бачити й на телефоні — створи таблицю user_calc_estimates (SQL від Claude).":"Не вдалося зберегти в акаунт: "+error.message)});
 }
 function storeCalcList(next:SavedCalc[]){setCalcSaved(next);try{localStorage.setItem(CSK,JSON.stringify(next))}catch{}}
 function currentCalc(id:string):SavedCalc{
   // copy provenance is a fact about the saved estimate, not an editable field: it survives every later save
   return {...copyProvenance(calcSaved.find(x=>x.id===id)),id,updatedAt:new Date().toISOString(),total:Math.round(calcGrandTotal*100)/100,items:calcItems,client:calcClient,clientId:calcClientId||undefined,project:calcProject,locationMultiplier:calcLocationMultiplier,notes:calcNotes,discountType:calcDiscountType,discountValue:calcDiscountValue,includeFinish:calcIncludeFinish,shareToken:calcShareToken||undefined,depositPct:calcDepositPct,matFeePct:calcMatFeePct,measurementNotes:calcMeasurementNotes||undefined,tiers:calcTiers,...(validPlan(calcHoursPlan)?{hoursPlan:calcHoursPlan}:{})};
 }
 function saveCalc(silent=false):string|undefined{
   if(!calcItems.length){if(!silent)setCalcMessage("Спочатку додай позиції.");return}
   const id=calcSavedId||crypto.randomUUID();
   if(!calcSavedId)ecCarryTo.current=id; // this draft's checks memory goes with it to its new id
   const s=currentCalc(id);
   storeCalcList([s,...calcSaved.filter(x=>x.id!==id)]);
   pushCalc(s);
   setCalcSavedId(id);setCalcSavedAt(s.updatedAt);
   if(!silent)setCalcMessage("Збережено. Знайдеш у вкладці Estimates → «З калькулятора».");
   return id;
 }
 // автозбереження збереженого естімейту після змін (через 1.5 с)
 const calcAutoRef=useRef(false);
 useEffect(()=>{
   if(!calcSavedId){calcAutoRef.current=false;return}
   if(!calcAutoRef.current){calcAutoRef.current=true;return} // перший раз — щойно відкрили
   const t=setTimeout(()=>saveCalc(true),1500);
   return()=>clearTimeout(t);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[calcItems,calcClient,calcProject,calcLocationMultiplier,calcNotes,calcDiscountType,calcDiscountValue,calcIncludeFinish,calcShareToken,calcDepositPct,calcMatFeePct,calcMeasurementNotes,calcTiers,calcHoursPlan]);
 async function openCalc(s:SavedCalc){
   if(calcItems.length&&!calcSavedId&&!await qmConfirm("Поточний розрахунок у калькуляторі не збережений. Відкрити інший замість нього?"))return;
   calcAutoRef.current=false;
   setCalcItems(s.items||[]);setCalcClient(s.client||"");setCalcClientId(s.clientId||"");setCalcProject(s.project||"");setCalcLocationMultiplier(s.locationMultiplier??1);
   setCalcNotes(s.notes??DEFAULT_CALC_NOTES);setCalcDiscountType(s.discountType??"percent");setCalcDiscountValue(Number(s.discountValue)||0);
   setCalcIncludeFinish(s.includeFinish!==false);setCalcShareToken(s.shareToken||"");setCalcQuote(null);
   setCalcDepositPct(s.depositPct??25);setCalcMatFeePct(s.matFeePct??0);setCalcMeasurementNotes(s.measurementNotes||"");setCalcPhotos([]);setCalcTiers(s.tiers);setCalcHoursPlan(validPlan(s.hoursPlan)?normPlan(s.hoursPlan):undefined);
   setCalcSavedId(s.id);setCalcSavedAt(s.updatedAt);setCalcPrompt("");setCalcMessage("");
   setScreen("calc");
 }
 function duplicateCalc(s:SavedCalc){
   const copy:SavedCalc={...s,id:crypto.randomUUID(),updatedAt:new Date().toISOString(),shareToken:undefined,project:(s.project||"Estimate")+" (copy)",copyOf:s.copyOf||s.id};
   storeCalcList([copy,...calcSaved]);pushCalc(copy);
 }
 async function deleteCalc(id:string){
   const s=calcSaved.find(x=>x.id===id);
   if(!await qmConfirm(`Видалити естімейт «${s?.client||s?.project||"без імені"}»?`))return;
   storeCalcList(calcSavedNow.current.filter(x=>x.id!==id)); // the list may have synced while the question was open
   if(user)supabase.from("user_calc_estimates").delete().eq("id",id).then(()=>{});
   if(id===calcSavedId){setCalcSavedId("");setCalcSavedAt("")}
 }
 // ---- посилання клієнту (/q/<token>) ----
 useEffect(()=>{
   if(screen!=="calc"||!calcShareToken||!user){if(!calcShareToken)setCalcQuote(null);return}
   supabase.from("shared_quotes").select("status,viewed_at,accepted_at,accepted_name,data").eq("token",calcShareToken).maybeSingle()
     .then(({data}:{data:any})=>{
       if(!data){setCalcQuote(null);return}
       const chosenTier=typeof data.data?.chosenTier==="number"?data.data.chosenTier:undefined;
       setCalcQuote({status:data.status,viewed_at:data.viewed_at,accepted_at:data.accepted_at,accepted_name:data.accepted_name,chosenTier,chosenOptions:Array.isArray(data.data?.chosenOptions)?data.data.chosenOptions:undefined});
       if(chosenTier!==undefined)setCalcTiers(t=>t&&t.chosen!==chosenTier?{...t,chosen:chosenTier}:t);
     });
 },[screen,calcShareToken,user]);
 async function shareCalcLink(){
   if(!user){setCalcMessage("Увійди в акаунт, щоб надіслати посилання клієнту.");return}
   if(!calcItems.length){setCalcMessage("Спочатку додай позиції.");return}
   if(!await ecBeforeSend())return;
   if(calcQuote?.status==="accepted"&&!await qmConfirm("Клієнт уже прийняв цей естімейт. Оновити сторінку за тим самим посиланням новими цифрами?"))return;
   setCalcPdfBusy(true);setCalcMessage("");
   try{
     const data=buildQuoteSnapshot({client:calcClient,project:calcProject,items:calcItems,locationMultiplier:calcLocationMultiplier,includeFinish:calcIncludeFinish,totals:calcTotalsValue,discount:calcDiscount,discountLabel:calcDiscountLabel,grandTotal:calcGrandTotal,notes:calcNotes,depositPct:calcDepositPct,measurementNotes:calcMeasurementNotes,tiers:calcTiers,discountType:calcDiscountType,discountValue:calcDiscountValue});
     if(calcClientId)(data as any).clientId=calcClientId; // незмінний id явно вибраного клієнта (ім'я може змінитися)
     if(calcQuote?.status==="accepted"&&typeof calcTiers?.chosen==="number")data.chosenTier=calcTiers.chosen; // не губимо вибір клієнта
     if(calcQuote?.status==="accepted"){if(calcQuote.chosenOptions)data.chosenOptions=calcQuote.chosenOptions}
     let token=calcShareToken;
     if(token){
       const {data:row,error}=await supabase.from("shared_quotes").update({data,updated_at:new Date().toISOString()}).eq("token",token).select("token").maybeSingle();
       if(error)throw error;
       if(!row)token="";
     }
     if(!token){
       token=crypto.randomUUID();
       const {error}=await supabase.from("shared_quotes").insert({token,user_id:user.id,data,status:"sent"});
       if(error)throw error;
       setCalcQuote({status:"sent",viewed_at:null,accepted_at:null,accepted_name:null});
     }
     setCalcShareToken(token);
     const link=`${window.location.origin}/q/${token}`;
     // 💬 готуємо супровідне повідомлення; надсилання — окремим натисканням (iPhone дозволяє «Поділитися» лише одразу після тапу)
     const updated=!!calcShareToken&&token===calcShareToken&&!!calcQuote;
     setShareMsg({link,text:"",busy:true});setCalcMessage("");
     try{
       const act=calcItems.filter(i=>!i.optional);
       const r=await fetch("/api/client-message",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({client:calcClient,project:calcProject,
         scope:act.map(i=>i.name),optional:calcItems.filter(i=>i.optional).map(i=>i.name),total:Math.round(calcGrandTotal),deposit:Math.round(calcDeposit),
         tiers:data.tiers?.map(t=>({name:t.name,total:Math.round(t.totals.total)}))||[],owner:ownerFirst(),company:companyName(),updated,link})});
       const j=await r.json();setShareMsg({link,text:String(j.text||link),busy:false});
     }catch{setShareMsg({link,text:link,busy:false})}
   }catch(e){
     const m=e instanceof Error?e.message:String((e as any)?.message||e);
     setCalcMessage(/shared_quotes/.test(m)?"Спершу створи таблицю shared_quotes у Supabase (SQL від Claude).":"Не вдалося зробити посилання: "+m);
   }finally{setCalcPdfBusy(false)}
 }
 // ---- одне посилання на всі естімейти клієнта ----
 function snapshotFromSaved(s:SavedCalc){
   const items=s.items||[];const loc=s.locationMultiplier??1;const inc=s.includeFinish!==false;
   const totals=computeCalcTotals(items,loc,inc);
   const v=Math.max(0,Number(s.discountValue)||0);const dt=s.discountType??"percent";
   const disc=Math.min(Math.round((dt==="percent"?totals.labor*v/100:v)*100)/100,totals.labor);
   return buildQuoteSnapshot({client:s.client||"",project:s.project||"",items,locationMultiplier:loc,includeFinish:inc,totals,discount:disc,
     discountLabel:dt==="percent"?`Package discount (${v}% of labor)`:"Package discount",grandTotal:Math.max(0,totals.lineTotal-disc),
     notes:s.notes??"",depositPct:s.depositPct??25,measurementNotes:s.measurementNotes,tiers:s.tiers,discountType:dt,discountValue:v});
 }
 async function shareClientBundle(c:Client,ests:SavedCalc[]):Promise<string>{
   if(!user)throw new Error("Увійди в акаунт.");
   const list=ests.filter(e=>(e.items||[]).length);
   if(!list.length)throw new Error("У клієнта ще немає естімейтів.");
   const tokens:string[]=[];let next=[...calcSaved];
   for(const e of list){
     const data=snapshotFromSaved(e);
     let token=e.shareToken||"";
     if(token){
       const {data:row}=await supabase.from("shared_quotes").select("status,data").eq("token",token).maybeSingle();
       if(!row)token="";
       else if(row.status!=="accepted"){const {error}=await supabase.from("shared_quotes").update({data,updated_at:new Date().toISOString()}).eq("token",token);if(error)throw error}
     }
     if(!token){
       token=crypto.randomUUID();
       const {error}=await supabase.from("shared_quotes").insert({token,user_id:user.id,data,status:"sent"});
       if(error)throw error;
       const upd={...e,shareToken:token,updatedAt:new Date().toISOString()};
       next=next.map(x=>x.id===e.id?upd:x);pushCalc(upd);
       if(e.id===calcSavedId)setCalcShareToken(token);
     }
     tokens.push(token);
   }
   storeCalcList(next);
   const bdata={v:1,kind:"bundle",company:companyName(),contact:companyContact(),client:c.name,clientId:c.id,tokens};
   let bt=c.bundleToken||"";
   if(bt){const {data:row}=await supabase.from("shared_quotes").update({data:bdata,updated_at:new Date().toISOString()}).eq("token",bt).select("token").maybeSingle();if(!row)bt=""}
   if(!bt){
     bt=crypto.randomUUID();
     const {error}=await supabase.from("shared_quotes").insert({token:bt,user_id:user.id,data:bdata,status:"sent"});
     if(error)throw error;
     saveClient({...c,bundleToken:bt,updatedAt:new Date().toISOString()});
   }
   const link=`${window.location.origin}/q/${bt}`;
   const nav=navigator as Navigator&{share?:(d:ShareData)=>Promise<void>};
   if(nav.share&&/iPhone|iPad|Android/i.test(navigator.userAgent)){try{await nav.share({text:link});return "Посилання готове — вибери, куди надіслати: "+link}catch{}}
   try{await navigator.clipboard.writeText(link);return "Посилання скопійовано: "+link}catch{return "Посилання: "+link}
 }
 // ---- естімейт → Оплати ----
 async function sendCalcToPayments(){
   if(!calcItems.length){setCalcMessage("Спочатку додай позиції.");return}
   const r2=(n:number)=>Math.round(n*100)/100;
   // три варіанти: беремо той, який обрав клієнт (або питаємо)
   let items=calcItems,totalsV=calcTotalsValue,disc=calcDiscount;
   if(calcTiers?.enabled){
     let ti=calcTiers.chosen;
     if(typeof ti!=="number"){
       const n=await qmChoose("Який варіант погодив клієнт?",[calcTiers.names[0],calcTiers.names[1],calcTiers.names[2]]);
       if(n===null)return;
       ti=n;setCalcTiers({...calcTiers,chosen:ti});
     }
     const x=tierSummary(calcItems,calcTiers,ti,{loc:calcLocationMultiplier,includeFinish:calcIncludeFinish,discountType:calcDiscountType,discountValue:calcDiscountValue});
     items=x.items;totalsV=x.totals;disc=x.discount;
   }
   const s=newStatement();
   const cid=calcSavedId||saveCalc(true); // план/факт бере цифри зі збереженого естімейту
   s.client=calcClient;s.clientId=calcClientId||undefined;s.project=calcProject;s.quoteToken=calcShareToken||undefined;s.calcId=cid||undefined;
   // рядок плати за закупівлю матеріалів: якщо матеріали йдуть за чеками — у розрахунку це відсоток від чеків (а не фіксована сума з естімейту)
   const feeItem=items.find(li=>!li.optional&&isMatFeeItem(li));
   s.labor=items.filter(li=>!li.optional&&!isMatFeeItem(li)).map(li=>({id:crypto.randomUUID(),description:li.name,amount:r2(computeCalcLine(li,calcLocationMultiplier,calcIncludeFinish).labor)})).filter(l=>l.amount>0);
   if(disc>0)s.labor.push({id:crypto.randomUUID(),description:calcDiscountLabel,amount:-r2(disc)});
   const mat=r2(totalsV.materials+totalsV.supplies+totalsV.finish);
   if(mat>0&&!await qmConfirm(`Робота ${money(r2(totalsV.labor-disc))} переноситься в Оплати.\n\nМатеріали в естімейті: ${money(mat)}.\nOK — матеріали клієнт платить за чеками (додаватимеш чеки).\nСкасувати — додати матеріали з естімейту однією сумою.`)){
     s.labor.push({id:crypto.randomUUID(),description:"Materials (per estimate)",amount:mat});
     if(feeItem)s.labor.push({id:crypto.randomUUID(),description:feeItem.name,amount:r2(computeCalcLine(feeItem,calcLocationMultiplier,calcIncludeFinish).labor)});
   }else if(feeItem)s.matFee=matFeePctOfLine(feeItem.name)||calcMatFeePct||undefined;
   setPayIncoming(s);setScreen("pay");
 }
 async function shareCalcPdf(){
   if(!calcItems.length){setCalcMessage("Спочатку додай позиції.");return}
   if(!await ecBeforeSend())return;
   setCalcPdfBusy(true);
   try{
     const blob=await makeCalcPdf();
     const file=new File([blob],pdfFileName(calcProject,calcClient),{type:"application/pdf"});
     const nav=navigator as Navigator&{canShare?:(d:ShareData)=>boolean};
     if(nav.share&&nav.canShare&&nav.canShare({files:[file]})){
       await nav.share({files:[file],title:calcProject||"Estimate"});
     }else{
       const url=URL.createObjectURL(blob);
       const a=document.createElement("a");a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();
       setTimeout(()=>URL.revokeObjectURL(url),10000);
       setCalcMessage("Цей браузер не вміє ділитися файлами — PDF збережено в Завантаження.");
     }
   }catch(e){
     const msg=e instanceof Error?e.message:String(e);
     if(!/abort/i.test(msg))setCalcMessage("Не вдалося надіслати PDF: "+msg);
   }finally{setCalcPdfBusy(false)}
 }

 function printCalcEstimate(){
   const printWindow=window.open("","_blank");
   if(!printWindow){
     void qmAlert("Safari заблокував нове вікно. Дозвольте pop-ups і спробуйте ще раз.");
     return;
   }

   const esc=(value:unknown)=>String(value??"")
     .replace(/&/g,"&amp;")
     .replace(/</g,"&lt;")
     .replace(/>/g,"&gt;")
     .replace(/"/g,"&quot;")
     .replace(/'/g,"&#039;");

   const rows=calcItems.map(li=>{
     const c=computeCalcLine(li,calcLocationMultiplier,calcIncludeFinish);
     return`
     <tr>
       <td><strong>${esc(li.name)}</strong>${li.optional?` <em>(optional, not in total)</em>`:""}${li.note?`<div class="note">${esc(li.note)}</div>`:""}</td>
       <td>${esc(li.quantity)} ${esc(unitLabel(li.unit))}</td>
       <td>${esc(li.difficulty)}</td>
       <td>${esc(money(c.lineTotal))}</td>
     </tr>`;
   }).join("");

   const html=`
   <!doctype html>
   <html>
   <head>
     <meta charset="utf-8">
     <meta name="viewport" content="width=device-width,initial-scale=1">
     <title>${esc(calcProject||"Estimate")}</title>
     <style>
       body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#101828;margin:0;padding:24px}
       h1{margin:0 0 8px}
       .meta{line-height:1.6;margin-bottom:22px}
       table{width:100%;border-collapse:collapse}
       th,td{border-bottom:1px solid #d0d5dd;padding:10px 5px;text-align:left;vertical-align:top}
       th{font-size:12px;color:#475467}
       .note{font-size:11px;color:#667085;margin-top:4px}
       .totals{width:290px;margin:24px 0 0 auto}
       .totals div{display:flex;justify-content:space-between;padding:6px 0}
       .grand{border-top:2px solid #101828;margin-top:6px;padding-top:12px!important;font-size:20px;font-weight:800}
       @media print{body{padding:0}}
     </style>
   </head>
   <body>
     <h1>${esc(calcProject||"Estimate")}</h1>
     <div class="meta">${calcClient?`<div><strong>Client:</strong> ${esc(calcClient)}</div>`:""}</div>
     ${calcMeasurementNotes?`<p><strong>${esc(PRELIMINARY_NOTE)}</strong></p><p style="white-space:pre-wrap">${esc(calcMeasurementNotes)}</p>`:""}
     <table>
       <thead><tr><th>Description</th><th>Quantity</th><th>Difficulty</th><th>Total</th></tr></thead>
       <tbody>${rows}</tbody>
     </table>
     <div class="totals">
       <div><span>Labor</span><span>${esc(money(calcTotalsValue.labor))}</span></div>
       <div><span>Materials</span><span>${esc(money(calcTotalsValue.materials))}</span></div>
       ${calcTotalsValue.finish>0?`<div><span>Finish allowance (basic grade)</span><span>${esc(money(calcTotalsValue.finish))}</span></div>`:""}
       ${calcTotalsValue.supplies>0?`<div><span>Supplies</span><span>${esc(money(calcTotalsValue.supplies))}</span></div>`:""}
       <div${calcDiscount>0?"":' class="grand"'}><span>Subtotal</span><span>${esc(money(calcTotalsValue.lineTotal))}</span></div>
       ${calcDiscount>0?`<div><span>${esc(calcDiscountLabel)}</span><span>−${esc(money(calcDiscount))}</span></div><div class="grand"><span>Total</span><span>${esc(money(calcGrandTotal))}</span></div>`:""}
       ${calcDeposit>0?`<div><span>Required deposit (${calcDepositPct}%)</span><span>${esc(money(calcDeposit))}</span></div>`:""}
       <div><strong>Estimated range</strong><strong>${esc(money(Math.max(0,calcTotalsValue.low-calcDiscount)))} – ${esc(money(Math.max(0,calcTotalsValue.high-calcDiscount)))}</strong></div>
     </div>
     ${calcNotes.trim()?`<div class="notes" style="margin-top:24px;font-size:12px;line-height:1.5;color:#333;white-space:pre-wrap;border-top:1px solid #ddd;padding-top:12px"><strong>Notes &amp; exclusions</strong><br/>${esc(calcNotes.trim())}</div>`:""}
     <script>window.addEventListener("load",function(){setTimeout(function(){window.print();},500);});</script>
   </body>
   </html>`;

   printWindow.document.open();
   printWindow.document.write(html);
   printWindow.document.close();
 }

 useEffect(()=>{
   let active=true;

   // Інший акаунт на цьому ж пристрої: локальну копію попереднього акаунта прибираємо (lib/cacheOwner.ts) і перезавантажуємо
   // сторінку ще ДО setUser — щоб чужі дані не показались і не пішли в синхронізацію під новим акаунтом.
   const adopt=(u:{id:string}|null|undefined)=>{
     if(!u)return true;
     const r=switchCacheOwner(window.localStorage,u.id);
     if(r==="switched"){window.location.reload();return false}
     if(r==="partial"){void supabase.auth.signOut({scope:"local"});setMessage("Не вдалося перемкнути акаунт на цьому пристрої — пам'ять браузера заповнена.");return false}
     return true;
   };

   supabase.auth.getSession().then(({data})=>{
     if(!active)return;
     if(!adopt(data.session?.user))return;
     setUser(data.session?.user??null);
     setAuthLoading(false);
   });

   const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
     if(!adopt(session?.user))return;
     setUser(session?.user??null);

     if(event==="PASSWORD_RECOVERY"){
       setRecoveryMode(true);
       setMessage("Введи новий пароль.");
     }

     setAuthLoading(false);
   });

   return()=>{
     active=false;
     subscription.unsubscribe();
   };
 },[]);


 useEffect(()=>{
   if(!user)return;

   const channel=supabase
     .channel(`user-prices-${user.id}`)
     .on(
       "postgres_changes",
       {
         event:"*",
         schema:"public",
         table:"user_prices",
         filter:`user_id=eq.${user.id}`
       },
       payload=>{
         const row=payload.new as {prices_data?:PriceRule[]};

         if(row?.prices_data){
           const merged=mergeSavedPrices(row.prices_data);
           setPrices(merged);
           localStorage.setItem(PK,JSON.stringify(merged));
         }
       }
     )
     .subscribe();

   return()=>{
     supabase.removeChannel(channel);
   };
 },[user]);

 // Шаблони нотаток з акаунта (таблиця user_note_templates). Нема таблиці — працюємо локально.
 useEffect(()=>{
   if(!user)return;
   let active=true;
   supabase.from("user_note_templates").select("templates").eq("user_id",user.id).maybeSingle()
     .then(({data,error})=>{
       if(!active)return;
       if(error){notesCloudOk.current=false;return}
       notesCloudOk.current=true;
       const cloud=data?.templates as NoteTemplate[]|undefined;
       if(Array.isArray(cloud)&&cloud.length){
         setNoteTemplates(cloud);
         try{localStorage.setItem(NTK,JSON.stringify(cloud))}catch{}
       }else{
         const local=load<NoteTemplate[]>(NTK,DEFAULT_NOTE_TEMPLATES);
         supabase.from("user_note_templates").upsert({user_id:user.id,templates:local,updated_at:new Date().toISOString()},{onConflict:"user_id"}).then(()=>{});
       }
     });
   return()=>{active=false};
 },[user]);

 useEffect(()=>{
   if(!user)return;

   const loadLatestPrices=async()=>{
     const {data,error}=await supabase
       .from("user_prices")
       .select("prices_data")
       .eq("user_id",user.id)
       .maybeSingle();

     if(error){
       setMessage("Не вдалося оновити ціни: "+error.message);
       return;
     }

     if(data?.prices_data){
       const latest=mergeSavedPrices(data.prices_data as PriceRule[]);
       setPrices(latest);
       localStorage.setItem(PK,JSON.stringify(latest));
     }
   };

   loadLatestPrices();

   const refresh=()=>{
     if(document.visibilityState==="visible"){
       loadLatestPrices();
     }
   };

   window.addEventListener("focus",loadLatestPrices);
   document.addEventListener("visibilitychange",refresh);

   return()=>{
     window.removeEventListener("focus",loadLatestPrices);
     document.removeEventListener("visibilitychange",refresh);
   };
 },[user,screen]);

 useEffect(()=>{
   if(!user)return;

   let active=true;

   const loadCloudEstimates=async()=>{
     setAuthLoading(true);

     const {data,error}=await supabase
       .from("estimates")
       .select("estimate_data")
       .eq("user_id",user.id)
       .order("updated_at",{ascending:false});

     if(!active)return;

     if(error){
       setMessage("Не вдалося завантажити estimates: "+error.message);
       setAuthLoading(false);
       return;
     }

     let cloudEstimates=(data??[]).map(
       row=>row.estimate_data as Estimate
     );

     const localEstimates=load<Estimate[]>(EK,[]);

     if(cloudEstimates.length===0&&localEstimates.length>0){
       const rows=localEstimates.map(estimate=>({
         id:estimate.id,
         user_id:user.id,
         estimate_data:estimate,
         share_token:estimate.shareToken??null,
         status:estimate.status??"draft",
         updated_at:new Date().toISOString()
       }));

       const {error:uploadError}=await supabase
         .from("estimates")
         .upsert(rows,{onConflict:"id"});

       if(uploadError){
         setMessage("Не вдалося перенести старі estimates: "+uploadError.message);
       }else{
         cloudEstimates=localEstimates;
         setMessage("Старі estimates перенесено у хмару.");
       }
     }

     setAll(cloudEstimates);
     localStorage.setItem(EK,JSON.stringify(cloudEstimates));

     const {data:priceRow,error:priceError}=await supabase
       .from("user_prices")
       .select("prices_data")
       .eq("user_id",user.id)
       .maybeSingle();

     if(priceError){
       setMessage("Не вдалося завантажити ціни: "+priceError.message);
     }else if(priceRow?.prices_data){
       const cloudPrices=mergeSavedPrices(priceRow.prices_data as PriceRule[]);
       setPrices(cloudPrices);
       localStorage.setItem(PK,JSON.stringify(cloudPrices));
     }else{
       const localPrices=load<PriceRule[]>(PK,defaults);

       const {error:uploadPriceError}=await supabase
         .from("user_prices")
         .upsert({
           user_id:user.id,
           prices_data:localPrices,
           updated_at:new Date().toISOString()
         },{onConflict:"user_id"});

       if(uploadPriceError){
         setMessage("Не вдалося перенести ціни у хмару: "+uploadPriceError.message);
       }
     }

     // Старі ціни калькулятора в акаунті (user_calc_prices) переносимо у Prices один раз і обнуляємо.
     const {data:calcRow,error:calcError}=await supabase
       .from("user_calc_prices")
       .select("calc_overrides")
       .eq("user_id",user.id)
       .maybeSingle();
     if(!calcError&&calcRow?.calc_overrides&&Object.keys(calcRow.calc_overrides as object).length){
       setPrices(prev=>{
         const migrated=applyLegacyCalcOverrides(prev,calcRow.calc_overrides as CalcOverrides);
         supabase.from("user_prices").upsert({user_id:user.id,prices_data:migrated,updated_at:new Date().toISOString()},{onConflict:"user_id"})
           .then(({error})=>{if(!error)supabase.from("user_calc_prices").update({calc_overrides:{},updated_at:new Date().toISOString()}).eq("user_id",user.id).then(()=>{});});
         try{localStorage.setItem(PK,JSON.stringify(migrated))}catch{}
         return migrated;
       });
     }else if(calcError&&!missingCalcTable(calcError)){
       setMessage("Не вдалося перевірити старі ціни калькулятора: "+calcError.message);
     }

     setAuthLoading(false);
   };

   loadCloudEstimates();

   return()=>{
     active=false;
   };
 },[user]);

 const estIncludeFinish=cur.includeFinish!==false;
 const estTotals=useMemo(()=>estimateTotals(cur.items,estIncludeFinish),[cur.items,estIncludeFinish]);
 const subtotal=estTotals.subtotal;
 const discount=Math.min(subtotal,cur.discount||0);
 const tax=(subtotal-discount)*(cur.tax||0)/100;
 const total=subtotal-discount+tax;
 const deposit=total*(cur.deposit||0)/100;
 const saveAll=async(x:Estimate[])=>{
   setAll(x);
   localStorage.setItem(EK,JSON.stringify(x));

   if(!user)return;

   const rows=x.map(estimate=>({
     id:estimate.id,
     user_id:user.id,
     estimate_data:estimate,
     share_token:estimate.shareToken??null,
     status:estimate.status??"draft",
     updated_at:new Date().toISOString()
   }));

   const {error}=await supabase
     .from("estimates")
     .upsert(rows,{onConflict:"id"});

   if(error){
     setMessage("Кошторис збережено на пристрої, але не в хмарі: "+error.message);
   }
 };
 const deleteEstimate=async(id:string)=>{
   const next=all.filter(x=>x.id!==id);

   setAll(next);
   localStorage.setItem(EK,JSON.stringify(next));

   if(!user)return;

   const {error}=await supabase
     .from("estimates")
     .delete()
     .eq("id",id)
     .eq("user_id",user.id);

   if(error){
     setMessage("Не вдалося видалити estimate з хмари: "+error.message);
     return;
   }

   setMessage("Estimate видалено.");
 };

 const savePrices=async(x:PriceRule[]):Promise<string>=>{
   if(x.some(p=>!validPrice(p)))throw new Error("Ціна має бути числом від 0 і вище.");
   if(!user)throw new Error("Увійди в акаунт для збереження цін.");
   const {error}=await supabase.from("user_prices").upsert({
     user_id:user.id,prices_data:x,updated_at:new Date().toISOString()
   },{onConflict:"user_id"}).abortSignal(AbortSignal.timeout(15000));
   if(error)throw new Error("Не вдалося зберегти ціни в акаунті. Зміни залишилися у формі; спробуй ще раз. "+error.message);
   setPrices(x);
   try{localStorage.setItem(PK,JSON.stringify(x))}
   catch{return "Ціни збережено в акаунті. Локальна копія недоступна."}
   return "Ціни збережено в акаунті.";
 };
 // Price-list suggestion: only the owner's tap changes the list, and only that one labor rate. Saved estimates keep their own rates.
 const piReject=(x:RateProposal)=>{const d={...piDismissed,[x.sig]:new Date().toISOString()};setPiDismissed(d);saveDismissed(piUid,d)};
 const piAccept=async(x:RateProposal,rate:number)=>{
   if(piBusy)return;
   const en=ui.lang==="en";
   // only the signed-in owner of this price list (the database enforces the same: RLS auth.uid() = user_id)
   if(!user||user.id!==piUid){setCalcMessage(en?"Sign in to update the price list.":"Увійди в акаунт, щоб оновити прайс.");return}
   const uid=user.id;
   // The latest list is read from the server and written back only if nobody saved in between (compare-and-swap on
   // updated_at), so a price changed on another device meanwhile is never overwritten by this one-rate update.
   const port:PricePort={
     read:async()=>{
       const {data,error}=await supabase.from("user_prices").select("prices_data,updated_at").eq("user_id",uid).abortSignal(AbortSignal.timeout(15000)).maybeSingle();
       if(error)throw new Error(error.message);
       // the rows exactly as stored: the write changes one rate in THEM, so nothing another device saved is normalised away
       return {list:Array.isArray(data?.prices_data)?(data!.prices_data as PriceRule[]):[],version:data?(data.updated_at as string):null};
     },
     write:async(next,version)=>{
       const row={prices_data:next,updated_at:new Date().toISOString()};
       const q=version===null?supabase.from("user_prices").insert({user_id:uid,...row}).select("user_id")
         :supabase.from("user_prices").update(row).eq("user_id",uid).eq("updated_at",version).select("user_id");
       const {data,error}=await q.abortSignal(AbortSignal.timeout(15000));
       if(error)throw new Error(error.message);
       return Array.isArray(data)&&data.length===1;
     }
   };
   setPiBusy(true);
   try{
     const r=await saveRate(port,{taskId:x.taskId,unit:x.unit,expected:x.current,rate},mergeSavedPrices);
     if(r.ok){
       setPrices(r.list);try{localStorage.setItem(PK,JSON.stringify(r.list))}catch{}
       piReject(x);
       setCalcMessage(en?`Price list updated: "${x.name}" — ${money(Math.round(rate*100)/100)} per unit. Saved estimates were not changed.`:`Прайс оновлено: «${x.name}» — ${money(Math.round(rate*100)/100)} за одиницю. Збережені естімейти не змінено.`);
     }else{
       if(r.list&&(r.reason==="stale"||r.reason==="missing"||r.reason==="unit")){setPrices(r.list);try{localStorage.setItem(PK,JSON.stringify(r.list))}catch{}}
       const m:Record<string,[string,string]>={
         bad:["Ставку не змінено: введи число більше нуля.","Rate not changed: enter a number above zero."],
         missing:["Прайс не змінено: цієї роботи вже немає в прайсі.","Price list not changed: this job is no longer in the price list."],
         unit:["Прайс не змінено: у прайсі в цієї роботи тепер інша одиниця виміру.","Price list not changed: this job now has another unit in the price list."],
         stale:["Прайс не змінено: ставка в прайсі вже інша, ніж була в пропозиції. Перевір ще раз.","Price list not changed: the rate in the price list is no longer the one in the suggestion. Check again."],
         conflict:["Прайс не змінено: його щойно зберегли з іншого пристрою. Спробуй ще раз.","Price list not changed: it was just saved from another device. Try again."],
         error:["Не вдалося оновити прайс — сервер не підтвердив збереження. Прайс не змінено.","Could not update the price list — the server did not confirm the save. Nothing was changed."]};
       setCalcMessage(m[r.reason][en?1:0]+(r.reason==="error"&&r.detail?" "+r.detail:""));
     }
   }finally{setPiBusy(false)}
 };
 const value=(e:Estimate)=>estimateTotals(e.items,e.includeFinish!==false).subtotal;


 const signUp=async()=>{
   if(!email.trim()||!password){
     setMessage("Введи email і пароль.");
     return;
   }

   setAuthLoading(true);

   const {data:su,error}=await supabase.auth.signUp({
     email:email.trim(),
     password
   });

   setAuthLoading(false);

   if(error){
     setMessage(error.message);
     return;
   }

   if(su?.session){
     fetch("/api/welcome",{method:"POST",headers:{Authorization:"Bearer "+su.session.access_token}}).catch(()=>{});
     setMessage("Акаунт створено ✓");
   }else setMessage("Акаунт створено. Перевір email для підтвердження.");
 };

 const signIn=async()=>{
   if(!email.trim()||!password){
     setMessage("Введи email і пароль.");
     return;
   }

   setAuthLoading(true);

   const {error}=await supabase.auth.signInWithPassword({
     email:email.trim(),
     password
   });

   setAuthLoading(false);

   if(error){
     setMessage(/banned/i.test(error.message)?"Доступ до програми закрито. Зверніться до адміністратора.":error.message);
     return;
   }

   setPassword("");
   setMessage("Вхід виконано.");
 };


 // Вхід без пароля: лист з посиланням на пошту, натиснув — і ти всередині
 const magicLink=async()=>{
   if(!email.trim()){
     setMessage("Введи email — на нього прийде посилання для входу.");
     return;
   }
   setAuthLoading(true);
   const {error}=await supabase.auth.signInWithOtp({
     email:email.trim(),
     options:{emailRedirectTo:window.location.origin,shouldCreateUser:false}
   });
   setAuthLoading(false);
   if(error){
     setMessage(/rate|seconds/i.test(error.message)?"Лист уже надіслано — зачекай хвилину і перевір пошту (і Спам).":error.message);
     return;
   }
   setMessage("Готово! Відкрий пошту і натисни посилання в листі від QuoteMaister (перевір і Спам) — увійдеш без пароля.");
 };

 // Вхід через Apple / Google (Supabase OAuth). У застосунку iPhone (WebView) Google блокує вбудований вхід — там кнопку не показуємо, поки не буде входу через Safari.
 // У застосунку iPhone вхід відкривається в системному вікні (Safari). Збірка з PKCE-мостом ставить __QC_NATIVE_OAUTH=2; старіші (true) кнопок не показують.
 type NativeOAuthWin={ReactNativeWebView?:{postMessage(m:string):void};__QC_NATIVE_OAUTH?:boolean|number};
 const nativeWin=typeof window!=="undefined"?(window as unknown as NativeOAuthWin):undefined;
 const inNativeApp=!!nativeWin?.ReactNativeWebView;
 const oauthAvailable=!inNativeApp||nativeWin?.__QC_NATIVE_OAUTH===2;
 // Застосунок: Authorization Code + PKCE (S256). Системне вікно повертає лише одноразовий code; токени не йдуть через адресу чи міст.
 // Уся логіка спроби — у NativeOAuthController (lib/nativeOAuth.ts): одна спроба, nonce, таймаут, скасування.
 const oauthCtl=useRef<NativeOAuthController|null>(null);
 if(inNativeApp&&!oauthCtl.current){
   oauthCtl.current=new NativeOAuthController({
     makeClient:nonce=>createPkceOAuthClient(nonce) as unknown as import("@/lib/nativeOAuth").PkceClient,
     post:m=>nativeWin?.ReactNativeWebView?.postMessage(m),
     setSession:s=>supabase.auth.setSession(s),
     currentSessionId:async()=>{const t=(await supabase.auth.getSession()).data.session?.access_token;return t?jwtSessionId(t):null},
     signOutMainLocal:()=>supabase.auth.signOut({scope:"local"}),
     revokeSession:t=>revokeSupabaseSession(t),
     now:()=>Date.now(),
     setTimer:(fn,ms)=>setTimeout(fn,ms),
     clearTimer:t=>clearTimeout(t as ReturnType<typeof setTimeout>),
   },st=>{setAuthLoading(st.loading);if(st.message)setMessage(st.message)});
 }
 const oauthSignIn=async(provider:"google"|"apple")=>{
   if(inNativeApp){void oauthCtl.current?.start(provider);return}
   setAuthLoading(true);
   try{
     const {error}=await supabase.auth.signInWithOAuth({provider,options:{redirectTo:window.location.origin}});
     if(error){setAuthLoading(false);setMessage(error.message)}
   }catch{setAuthLoading(false);setMessage("Не вдалося почати вхід.")}
 };
 // результат входу з системного вікна; вихід, перехід зі сторінки і unmount скасовують спробу
 useEffect(()=>{
   const ctl=oauthCtl.current;
   if(!inNativeApp||!ctl)return;
   const on=(ev:Event)=>{void ctl.onCallback((ev as CustomEvent<{nonce?:string;url?:string;type?:string}>).detail)};
   const leave=()=>ctl.cancel();
   const {data:sub}=supabase.auth.onAuthStateChange(e=>{if(e==="SIGNED_OUT")ctl.cancel()});
   window.addEventListener("qc-oauth",on);
   window.addEventListener("pagehide",leave);
   return()=>{window.removeEventListener("qc-oauth",on);window.removeEventListener("pagehide",leave);sub.subscription.unsubscribe();ctl.cancel()};
 },[inNativeApp]);

 const resetPassword=async()=>{
   if(!email.trim()){
     setMessage("Введи email.");
     return;
   }

   setAuthLoading(true);

   const {error}=await supabase.auth.resetPasswordForEmail(
     email.trim(),
     {
       redirectTo:window.location.origin
     }
   );

   setAuthLoading(false);

   if(error){
     setMessage(error.message);
     return;
   }

   setMessage("Лист для скидання пароля надіслано. Перевір email.");
 };


 const updatePassword=async()=>{
   if(newPassword.length<6){
     setMessage("Новий пароль має містити щонайменше 6 символів.");
     return;
   }

   setAuthLoading(true);

   const {error}=await supabase.auth.updateUser({
     password:newPassword
   });

   setAuthLoading(false);

   if(error){
     setMessage(error.message);
     return;
   }

   setNewPassword("");
   setRecoveryMode(false);
   setMessage("Пароль успішно змінено.");
 };

 const signOut=async()=>{
   await supabase.auth.signOut();
   setUser(null);
   setMessage("Ти вийшов з акаунта.");
 };

 function start(){
  jobRevision.current++;
  recognitionRef.current?.abort?.();
  mediaRecorderRef.current?.stop?.();
  setCur(fresh());setPrompt("");setMessage("");setListening(false);setTranscribing(false);setScreen("new");
 }

 function needsRecorderFallback(){
  if(typeof window==="undefined")return false;
  const ua=navigator.userAgent||"";
  const isIOS=/iPad|iPhone|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
  const w=window as typeof window&{SpeechRecognition?:unknown;webkitSpeechRecognition?:unknown};
  const hasLiveApi=Boolean(w.SpeechRecognition||w.webkitSpeechRecognition);
  return isIOS||!hasLiveApi;
 }

 function startVoice(){
  // The same transcription path on iPhone and desktop understands mixed vocabulary.
  startVoiceRecording();
 }

 function stopVoice(){
  if(mediaRecorderRef.current)stopVoiceRecording();
  else stopVoiceLive();
 }

 function startVoiceLive(){
  setMessage("");
  const w=window as typeof window&{SpeechRecognition?:new()=>any;webkitSpeechRecognition?:new()=>any};
  const Ctor=w.SpeechRecognition||w.webkitSpeechRecognition;
  if(!Ctor){setMessage("Цей браузер не підтримує Voice. На Mac відкрий сайт у Chrome.");return}

  const recognition=new Ctor();
  recognitionRef.current=recognition;
  baseRef.current=prompt.trim();
  finalRef.current="";
  recognition.lang="uk-UA";
  recognition.continuous=true;
  recognition.interimResults=true;

  recognition.onstart=()=>setListening(true);
  recognition.onresult=(event:any)=>{
    let interim="";
    for(let i=event.resultIndex;i<event.results.length;i++){
      const part=String(event.results[i][0].transcript||"").trim();
      if(event.results[i].isFinal)finalRef.current=(finalRef.current+" "+part).trim();
      else interim=(interim+" "+part).trim();
    }
    const spoken=[finalRef.current,interim].filter(Boolean).join(" ");
    setPrompt([baseRef.current,spoken].filter(Boolean).join(" ").trim());
  };
  recognition.onerror=(e:any)=>{
    setListening(false);
    if(e?.error!=="aborted")setMessage("Microphone error: "+String(e?.error||"unknown"));
  };
  recognition.onend=()=>{setListening(false);recognitionRef.current=null};
  recognition.start();
 }

 function stopVoiceLive(){recognitionRef.current?.stop?.();setListening(false)}

 async function startVoiceRecording(){
  const revision=jobRevision.current;
  setMessage("");
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:true});
    const candidates=["audio/mp4","audio/webm;codecs=opus","audio/webm","audio/aac"];
    const mimeType=candidates.find(t=>typeof MediaRecorder!=="undefined"&&MediaRecorder.isTypeSupported?.(t))||"";
    const recorder=mimeType?new MediaRecorder(stream,{mimeType}):new MediaRecorder(stream);
    if(revision!==jobRevision.current){stream.getTracks().forEach(t=>t.stop());return}
    mediaRecorderRef.current=recorder;
    audioChunksRef.current=[];
    let recordingBytes=0;
    const limitTimer=window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop()},90000);

    recorder.ondataavailable=e=>{if(e.data&&e.data.size>0){
      audioChunksRef.current.push(e.data);recordingBytes+=e.data.size;
      if(recordingBytes>2800000&&recorder.state==="recording")recorder.stop();
    }};
    recorder.onstop=async()=>{
      stream.getTracks().forEach(t=>t.stop());
      window.clearTimeout(limitTimer);
      mediaRecorderRef.current=null;
      setListening(false);
      if(revision!==jobRevision.current)return;

      const blob=new Blob(audioChunksRef.current,{type:recorder.mimeType||"audio/mp4"});
      audioChunksRef.current=[];

      if(blob.size<800){setMessage("Запис надто короткий. Спробуй ще раз.");return}

      setTranscribing(true);
      try{
        const ext=(recorder.mimeType||"").includes("webm")?"webm":(recorder.mimeType||"").includes("aac")?"aac":"mp4";
        const form=new FormData();
        form.append("audio",blob,`voice.${ext}`);

        const response=await fetch("/api/transcribe",{method:"POST",body:form});
        const data=await response.json();
        if(!response.ok)throw new Error(data?.error||"Не вдалося розпізнати мову.");

        const text=String(data.text||"").trim();
        if(revision!==jobRevision.current)return;
        if(text)setPrompt(p=>[p.trim(),text].filter(Boolean).join(" ").trim());
        else setMessage("Не вдалося розпізнати мову. Спробуй ще раз, говорячи чіткіше.");
      }catch(err){
        setMessage(err instanceof Error?err.message:"Помилка транскрибування.");
      }finally{
        setTranscribing(false);
      }
    };

    recorder.start(1000);
    setListening(true);
  }catch{
    setListening(false);
    setMessage("Не вдалося отримати доступ до мікрофона. Дозволь доступ у Налаштування → Safari → Мікрофон.");
  }
 }

 function stopVoiceRecording(){mediaRecorderRef.current?.stop?.()}

 async function addPhotos(files:File[]){
  const revision=jobRevision.current;
  setPhotoBusy(true);setMessage("");
  try{
    if(photos.length+files.length>4)throw new Error("Можна додати до 4 фото.");
    const prepared=await Promise.all(files.map(prepareJobPhoto));
    if(revision===jobRevision.current)setPhotos(p=>[...p,...prepared]);
  }catch(error){setMessage(error instanceof Error?error.message:"Не вдалося додати фото.")}
  finally{setPhotoBusy(false)}
 }

 async function generate(measurementNotes?:string){
  const revision=jobRevision.current;
  if(!prompt.trim()&&!photos.length){setMessage("Спочатку опиши роботу.");return}
  setThinking(true);setMessage("");
  try{
    const response=await fetch("/api/parse-estimate",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({text:prompt,prices,photos:photos.map(p=>p.dataUrl),measurementNotes:measurementNotes||""})
    });
    const data=await response.json();
    if(!response.ok)throw new Error(data?.error||"AI request failed.");

    if(revision!==jobRevision.current)return;
    const pending=Array.isArray(data.questions)?data.questions:[];
    setQuestions(pending);
    if(pending.length){setMessage("Додай відповіді до опису голосом або текстом і натисни ще раз. Попередній кошторис поки не змінено.");return}
    const aiItems=(data.items||[]) as AIItem[];
    const items:Item[]=aiItems.map(ai=>{
      const service=prices.find(p=>p.id===ai.serviceId);
      return{
        id:crypto.randomUUID(),
        serviceId:ai.serviceId,
        description:ai.description,
        quantity:Number(ai.quantity)||1,
        unit:ai.unit,
        unitPrice:typeof ai.explicitRate==="number"&&Number.isFinite(ai.explicitRate)&&ai.explicitRate>=0?ai.explicitRate:service?.rate||0,
        materialRate:service?.materialRate||0,
        finishRate:(ai as any).customerSupplied===true?0:(service?.finishRate||0),
        note:ai.note||undefined,
        confidence:ai.confidence
      };
    });

    setCur(c=>({...c,items,preliminary:Boolean(measurementNotes),measurementNotes:measurementNotes||undefined}));
    const custom=items.filter(i=>i.unitPrice===0).length;
    setMessage(custom?`${custom} робіт не знайдено в бібліотеці цін — перевір їх вручну.`:"AI розібрав опис. Перевір позиції та ціни.");
  }catch(error){
    setMessage(error instanceof Error?error.message:"AI error.");
  }finally{
    setThinking(false);
  }
 }

 const update=(id:string,p:Partial<Item>)=>setCur(c=>({...c,items:c.items.map(i=>i.id===id?{...i,...p}:i)}));
 const remove=(id:string)=>setCur(c=>({...c,items:c.items.filter(i=>i.id!==id)}));
 const add=()=>setCur(c=>({...c,items:[...c.items,{id:crypto.randomUUID(),serviceId:"CUSTOM",description:"",quantity:1,unit:"each",unitPrice:0}]}));
 const save=()=>{
   if(!cur.items.length){setMessage("Немає позицій для збереження.");return}
   if(cur.items.some(i=>!i.description.trim()||i.quantity<=0||i.unitPrice<0)){setMessage("Перевір назву, кількість і ціну кожної позиції.");return}
   const next=[cur,...all.filter(e=>e.id!==cur.id)];saveAll(next);setScreen("saved");
 };

 const statusLabel=(s?:EstimateStatus)=>({draft:"Чернетка",sent:"Надіслано",viewed:"Переглянуто",accepted:"Прийнято"}[s||"draft"]);

 const shareEstimate=async()=>{
   if(!user){setMessage("Увійди в акаунт, щоб надіслати посилання клієнту.");return}
   if(!cur.items.length){setMessage("Немає позицій для збереження.");return}
   if(cur.items.some(i=>!i.description.trim()||i.quantity<=0||i.unitPrice<0)){setMessage("Перевір назву, кількість і ціну кожної позиції.");return}

   const token=cur.shareToken||crypto.randomUUID();
   const updated:Estimate={...cur,shareToken:token,status:cur.status==="accepted"?cur.status:"sent"};
   setCur(updated);
   const next=[updated,...all.filter(e=>e.id!==updated.id)];
   await saveAll(next);

   const link=`${window.location.origin}/e/${token}`;
   let copied=false;
   try{
     await navigator.clipboard.writeText(link);
     copied=true;
   }catch{}

   setMessage(copied?`Посилання для клієнта скопійовано: ${link}`:`Посилання для клієнта: ${link}`);

   const nav=navigator as Navigator&{share?:(data:{title?:string;text?:string;url?:string})=>Promise<void>};
   if(nav.share){
     try{
       await nav.share({text:link});
     }catch{}
   }
 };

 const duplicate=(estimate:Estimate)=>{
   const copy:Estimate={
     ...estimate,
     id:crypto.randomUUID(),
     createdAt:new Date().toISOString(),
     shareToken:undefined,
     status:"draft"
   };
   setCur(copy);
   setScreen("new");
 };


 const printEstimate=()=>{
   const printWindow=window.open("","_blank");

   if(!printWindow){
     void qmAlert("Safari заблокував нове вікно. Дозвольте pop-ups і спробуйте ще раз.");
     return;
   }

   const esc=(value:unknown)=>String(value??"")
     .replace(/&/g,"&amp;")
     .replace(/</g,"&lt;")
     .replace(/>/g,"&gt;")
     .replace(/"/g,"&quot;")
     .replace(/'/g,"&#039;");

   const rows=cur.items.map(item=>`
     <tr>
       <td>
         <strong>${esc(item.description)}</strong>
         ${item.note?`<div class="note">${esc(item.note)}</div>`:""}
       </td>
       <td>${esc(item.quantity)} ${esc(unitLabel(item.unit))}</td>
       <td>${esc(money(item.unitPrice))}${itemMaterialRate(item)>0?` + ${esc(money(itemMaterialRate(item)))} mat.`:""}${estIncludeFinish&&itemFinishRate(item)>0?` + ${esc(money(itemFinishRate(item)))} finish`:""}</td>
       <td>${esc(money(itemTotal(item,estIncludeFinish)))}</td>
     </tr>
   `).join("");

   const html=`
   <!doctype html>
   <html>
   <head>
     <meta charset="utf-8">
     <meta name="viewport" content="width=device-width,initial-scale=1">
     <title>${esc(cur.project||"Estimate")}</title>
     <style>
       body{
         font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
         color:#101828;
         margin:0;
         padding:24px;
       }
       h1{margin:0 0 8px}
       .meta{line-height:1.6;margin-bottom:22px}
       table{width:100%;border-collapse:collapse}
       th,td{
         border-bottom:1px solid #d0d5dd;
         padding:10px 5px;
         text-align:left;
         vertical-align:top;
       }
       th{font-size:12px;color:#475467}
       td:nth-child(2),td:nth-child(3),td:nth-child(4){white-space:nowrap}
       .note{font-size:11px;color:#667085;margin-top:4px}
       .totals{width:290px;margin:24px 0 0 auto}
       .totals div{display:flex;justify-content:space-between;padding:6px 0}
       .grand{
         border-top:2px solid #101828;
         margin-top:6px;
         padding-top:12px!important;
         font-size:20px;
         font-weight:800;
       }
       @media(max-width:600px){
         body{padding:14px}
         table{font-size:11px}
         th,td{padding:8px 3px}
         .totals{width:100%}
       }
       @media print{body{padding:0}}
     </style>
   </head>
   <body>
     <h1>${esc(cur.project||"Estimate")}</h1>
     ${cur.preliminary?`<p><strong>${esc(PRELIMINARY_NOTE)}</strong></p><p style="white-space:pre-wrap">${esc(cur.measurementNotes)}</p>`:""}

     <div class="meta">
       ${cur.client?`<div><strong>Client:</strong> ${esc(cur.client)}</div>`:""}
       ${cur.address?`<div><strong>Address:</strong> ${esc(cur.address)}</div>`:""}
     </div>

     <table>
       <thead>
         <tr>
           <th>Description</th>
           <th>Quantity</th>
           <th>Rate</th>
           <th>Total</th>
         </tr>
       </thead>
       <tbody>${rows}</tbody>
     </table>

     <div class="totals">
       ${estTotals.materials>0||estTotals.finish>0?`<div><span>Labor</span><span>${esc(money(estTotals.labor))}</span></div><div><span>Materials</span><span>${esc(money(estTotals.materials))}</span></div>${estTotals.finish>0?`<div><span>Finish allowance (basic grade)</span><span>${esc(money(estTotals.finish))}</span></div>`:""}`:""}
       <div><span>Subtotal</span><span>${esc(money(subtotal))}</span></div>
       <div><span>Discount</span><span>−${esc(money(discount))}</span></div>
       <div><span>Tax</span><span>${esc(money(tax))}</span></div>
       <div class="grand"><span>Total</span><span>${esc(money(total))}</span></div>
       <div><strong>Required deposit</strong><strong>${esc(money(deposit))}</strong></div>
     </div>

     <script>
       window.addEventListener("load",function(){
         setTimeout(function(){window.print();},500);
       });
     </script>
   </body>
   </html>`;

   printWindow.document.open();
   printWindow.document.write(html);
   printWindow.document.close();
 };


 if(recoveryMode){
   return <div className="shell">
     <header>
       <div>
         <strong>QuoteMaister</strong>
         <small>Password recovery</small>
       </div>
       <span className="mark">Q⚡</span>
     </header>

     <main>
       <section className="panel">
         <span className="eyebrow">NEW PASSWORD</span>
         <h1>Створи новий пароль</h1>

         <label>
           New password
           <input
             type="password"
             autoComplete="new-password"
             value={newPassword}
             onChange={e=>setNewPassword(e.target.value)}
             placeholder="Minimum 6 characters"
           />
         </label>

         {message&&<div className="statusMessage">{message}</div>}

         <button
           className="primary full"
           onClick={updatePassword}
           disabled={authLoading}
         >
           {authLoading?"Please wait…":"Save new password"}
         </button>
       </section>
     </main>
   </div>;
 }

 if(authLoading&&!user){
 return <div className="shell">
     <main>
       <section className="panel">
         <h1>QuoteMaister</h1>
         <p className="muted">Завантаження акаунта…</p>
       </section>
     </main>
   </div>;
 }

 if(!user){
   return <div className="shell"><AutoTranslate on={ui.lang==="en"}/>
     <header>
       <div>
         <strong>QuoteMaister</strong>
         <small>Cloud estimates</small>
       </div>
       <span className="mark">Q⚡</span>
     </header>

     <main>
       <section className="panel">
         <div data-notr style={{display:"flex",gap:6,justifyContent:"flex-end",marginBottom:6}}><button className={ui.lang==="en"?"primary":"secondary"} style={{padding:"6px 10px"}} onClick={()=>saveUi({...ui,lang:"en"})}>🇺🇸 EN</button><button className={ui.lang==="uk"?"primary":"secondary"} style={{padding:"6px 10px"}} onClick={()=>{if(ui.lang!=="uk"){saveUi({...ui,lang:"uk"});setTimeout(()=>location.reload(),300)}}}>🇺🇦 UA</button></div>
         <span className="eyebrow">ACCOUNT</span>
         <h1>Увійди у свій естіматор</h1>
         <p className="muted">
           Використовуй однаковий email і пароль на Mac та iPhone,
           щоб бачити ті самі estimates.
         </p>

         <form className="grid" onSubmit={e=>{e.preventDefault();signIn()}}>
           <label className="wide">
             Email
             <input
               type="email"
               name="username"
               autoComplete="username"
               value={email}
               onChange={e=>setEmail(e.target.value)}
               placeholder="your@email.com"
             />
           </label>

           <label className="wide">
             Password
             <input
               type="password"
               name="password"
               autoComplete="current-password"
               value={password}
               onChange={e=>setPassword(e.target.value)}
               placeholder="Face ID підставить сам"
             />
           </label>
           <button type="submit" hidden aria-hidden="true"/>
         </form>

         {message&&<div className="statusMessage">{message}</div>}

         <button
           className="primary full"
           onClick={magicLink}
           disabled={authLoading}
           style={{marginBottom:10}}
         >
           ✉️ Увійти без пароля — посилання на пошту
         </button>
         {oauthAvailable&&<button
           className="secondary full"
           onClick={()=>oauthSignIn("apple")}
           disabled={authLoading}
           style={{marginBottom:10}}
         >
            Увійти через Apple
         </button>}
         {oauthAvailable&&<button
           className="secondary full"
           onClick={()=>oauthSignIn("google")}
           disabled={authLoading}
           style={{marginBottom:10}}
         >
           <span style={{fontWeight:700,color:"#4285F4"}}>G</span> Увійти через Google
         </button>}

         <div className="actions">
           <button
             className="secondary"
             onClick={signUp}
             disabled={authLoading}
           >
             Create account
           </button>

           <button
             className="primary"
             onClick={signIn}
             disabled={authLoading}
           >
             {authLoading?"Please wait…":"Sign in"}
           </button>
         </div>

         <button
           className="secondary full"
           onClick={resetPassword}
           disabled={authLoading}
         >
           Forgot password
         </button>
       </section>
     </main>
   </div>;
 }

 const biz=ui.theme==="business";const apple=ui.theme==="apple";
 const ms=(k:string)=>!apple||moreSec===k;
 const APPLE_TABS:{k:string;label:string;to:typeof screen}[]=[{k:"home",label:"Головна",to:"home"},{k:"pay",label:"Проєкти",to:"pay"},{k:"saved",label:"Естімейти",to:"saved"},{k:"clients",label:"Клієнти",to:"clients"},{k:"more",label:"Ще",to:"prices"}];
 // «?» help and the new-version button inside the new screens' own top bar (the old header is hidden there)
 // long grey hints are shown as two lines in the Apple theme; a tap opens the full text (qm2-theme.css)
 const openHint=(e:React.MouseEvent)=>{const t=(e.target as HTMLElement).closest?.("p.muted, small.muted") as HTMLElement|null;if(t&&!t.closest("button, a, label")){if(t.hasAttribute("data-open"))t.removeAttribute("data-open");else t.setAttribute("data-open","")}};
 const openMore=(k:string)=>{setMoreSec(k);try{document.querySelector(".shell.app>main")?.scrollTo(0,0)}catch{}};
 const topExtra=<span className="qmh-legacy" style={{display:"inline-flex",gap:6,alignItems:"center"}}><HelpPanel screen={screen}/><UpdateButton onlyFresh/></span>;
 const onSiteEl=user?<OnSiteCard names={sid=>{const s=payStatements.find(x=>x.id===sid);return s?`${s.client||""}${s.project?` — ${s.project}`:""}`:""}}
     onLog={p=>{(window as unknown as {__qcPendingHours?:unknown}).__qcPendingHours=p;setPayOpenTab("crew");setPayOpenFlash(null);setPayOpenId(p.sid);setScreen("pay");setTimeout(()=>window.dispatchEvent(new Event("qc-log-hours")),300)}}/>:null;
 // one CalcEditBox instance: in the page for the classic layouts, inside the AI window for the Apple layout
 const calcEditEl=<CalcEditBox client={calcClient} checked={reviewChecked} checkTick={reviewTick} items={calcItems} tasks={calcTasks} loc={calcLocationMultiplier} includeFinish={calcIncludeFinish} project={calcProject} discountType={calcDiscountType} discountValue={calcDiscountValue} depositPct={calcDepositPct} notes={calcNotes} measurements={calcMeasurementNotes} applyTask={applyCalcTask}
      onChange={x=>{setCalcItems(x.items);setCalcDiscountType(x.discountType);setCalcDiscountValue(x.discountValue);setCalcDepositPct(x.depositPct);setCalcNotes(x.notes)}}/>;
 const calcHints=(calcMeasurementNotes?1:0)+(calcMinShort>0?1:0)+(calcTime&&calcItems.length>0?1:0)+ecSplit.shown.filter(f=>f.kind!=="no-data").length+piHere.length;
 const calcRow=(k:string,order:number,icon:React.ReactNode,bg:string,title:string,sub?:string)=><div className={"qmh noPrint qmSecRow qmO"+order} data-open={calcSec===k||undefined}><div className="qm2-list"><Row icon={icon} iconBg={bg} title={title} sub={sub} onClick={()=>setCalcSec(calcSec===k?null:k)}/></div></div>;
 return <div className={`shell app${ui.text==="large"?" large":""}${biz?" biz":""}${apple?" apple":""}`}><AutoTranslate on={ui.lang==="en"} strip={biz||apple}/>{needSetup&&!ui.onboarded&&user&&<Onboarding user={user} ui={ui} saveUi={saveUi} onDone={()=>{setNeedSetup(false);setCompanyTick(t=>t+1)}} onTry={p=>{clearCalcFields();setCalcItems([]);setCalcPrompt(p);setScreen("calc");void generateCalc(undefined,p)}}/>}
  {!apple&&<header><div><strong>{(biz||apple)&&companyName()!=="Your Company"?companyName():"QuoteMaister"}</strong><small>{biz?"Estimates · Jobs · Payments":"Real AI estimate parsing"}</small></div><div style={{display:"flex",gap:8,alignItems:"center"}}><HelpPanel screen={screen}/><UpdateButton/></div></header>}
  {piOpen&&screen==="calc"&&<RateHistorySheet en={ui.lang==="en"} name={piOpen.name} unit={piOpen.unit} intel={piIntel.get(piOpen.key)} proposal={piAll.find(x=>x.key===piOpen.key)} busy={piBusy} onClose={()=>setPiOpen(null)} onAccept={(x,r)=>void piAccept(x,r)} onReject={piReject}/>}
  <main onClick={apple?openHint:undefined}>
   {(screen==="pay"||(screen==="home"&&!apple))&&onSiteEl}
   {screen==="home"&&apple&&<AppleHome user={user} statements={payStatements} inbox={inbox} clients={clients} onStatements={setPayStatements} awaitingSlot={<AwaitingReplies user={user} clients={clients} calcs={calcSaved} onOpenCalc={openCalc}/>}
      dueSlot={<PaymentsDue embed user={user} statements={payStatements} clients={clients} zelle={ownerPrefs.zelle} onOpen={id=>{setPayOpenId(id);setScreen("pay")}}/>}
      draftLabel={calcItems.length>0&&!calcSavedId?(calcClient||calcProject||"поточний розрахунок"):""}
      onNew={async ()=>{if(!calcItems.length||calcSavedId){resetCalc()}else if(!await qmConfirm("У калькуляторі є незбережений розрахунок. Почати новий? (Скасувати — відкрити поточний)")){setScreen("calc");return}else{resetCalc()}setScreen("calc")}}
      onContinue={()=>setScreen("calc")} onOpenProject={(id,tab,flash)=>{setPayOpenTab(tab||null);setPayOpenFlash(flash||null);setPayOpenId(id);setScreen("pay")}} onGo={s=>{if(s==="cal"){setPayOpenCal(true);setScreen("pay")}else setScreen(s)}} onMore={()=>{setMoreSec("");setScreen("prices")}} onSiteSlot={onSiteEl} topExtra={topExtra}/>}
   {screen==="home"&&apple&&<div className="apHomeExtra"><SiteLeads user={user}/></div>}
   {screen==="home"&&!apple&&<>
    {ui.home.hero&&<><section className="hero"><span>{companyName().toUpperCase()} · ESTIMATOR</span><h1>Скажи, що потрібно зробити.</h1><p>AI розділить роботи й порахує працю, матеріали та оздоблення за твоїми цінами. Можна голосом або з фото-замірами.</p><button className="primary huge" onClick={async ()=>{if(!calcItems.length||calcSavedId){resetCalc()}else if(!await qmConfirm("У калькуляторі є незбережений розрахунок. Почати новий? (Скасувати — відкрити поточний)")){setScreen("calc");return}else{resetCalc()}setScreen("calc")}}>＋ New estimate</button>{calcItems.length>0&&<div className="actions" style={{marginTop:10}}><button className="secondary" onClick={()=>setScreen("calc")}>↩ Продовжити: {calcClient||calcProject||"поточний розрахунок"}</button></div>}</section></>}
    {ui.home.inbox&&<><WorkerInboxBanner sum={inbox} onOpen={()=>setScreen("pay")}/><HelperFresh list={payStatements} onOpen={(id,tab,flash)=>{setPayOpenTab(tab);setPayOpenFlash(flash||null);setPayOpenId(id);setScreen("pay")}}/></>}
    {ui.home.push&&<><PushSetup user={user} compact/></>}
    {ui.home.leads&&<><SiteLeads user={user}/></>}
    {ui.home.awaiting&&<><AwaitingReplies user={user} clients={clients} calcs={calcSaved} onOpenCalc={openCalc}/></>}
    {ui.home.translator&&<><a href="/translate" className="estimate" style={{textDecoration:"none",background:"#0b1220",color:"#fff"}}><span><b>🎧 Перекладач UA ⇄ EN</b><small style={{color:"#cbd5e1"}}>Говори з клієнтом — переклад в AirPods за мить</small></span><span style={{alignSelf:"center"}}>›</span></a></>}
    {ui.home.due&&<><PaymentsDue user={user} statements={payStatements} clients={clients} zelle={ownerPrefs.zelle} onOpen={id=>{setPayOpenId(id);setScreen("pay")}}/></>}
    {ui.home.metrics&&<><section className="metrics"><article><span>Estimates</span><b>{calcSaved.length}</b></article><article><span>Quoted value</span><b>{money(calcSaved.reduce((a,c)=>a+(Number(c.total)||0),0))}</b></article></section></>}
    {ui.home.recent&&<><section className="panel"><div className="head"><h2>Recent estimates</h2><button onClick={()=>setScreen("saved")}>View all</button></div>{calcSaved.length===0?<p className="empty">Ще немає збережених естімейтів.</p>:calcSaved.slice(0,3).map(c=><button className="estimate" key={c.id} onClick={()=>openCalc(c)}><span><b>{c.client||"Unnamed client"}</b><small>{c.project||"Estimate"}</small></span><strong>{money(c.total)}</strong></button>)}</section></>}
   </>}

   {screen==="new"&&<>
    <div className="screenbar noPrint"><button onClick={()=>setScreen("home")}>← Back</button><b>New estimate{cur.status&&cur.status!=="draft"&&<span className={`badge badge-${cur.status}`}>{statusLabel(cur.status)}</span>}</b><button onClick={start}>Clear</button></div>
    <section className="assistant noPrint">
      <div className="assisttitle"><span>✨</span><div><b>Опиши роботу простою мовою</b><small>Українська, English або змішано</small></div></div>
      <textarea disabled={thinking} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Замінити кран на кухні, пофарбувати одну стіну, замінити вентилятор і покласти ламінат 35 square feet."/>
      <input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value="";void addPhotos(files)}}/>
      <div className="jobPhotos">{photos.map(p=><figure key={p.id}>
        <img src={p.dataUrl} alt={p.name}/><button type="button" disabled={thinking} aria-label={`Видалити ${p.name}`} onClick={()=>setPhotos(v=>v.filter(x=>x.id!==p.id))}>×</button>
      </figure>)}</div>
      {questions.length>0&&<div className="statusMessage" role="status"><b>Потрібно уточнити</b><ul>{questions.map((q,i)=><li key={i}>{q}</li>)}</ul></div>}
      {message&&<div className="statusMessage" role="status">{message}</div>}
      <div className="actions">
       <button className="secondary" disabled={photoBusy||thinking||photos.length>=4} onClick={()=>photoInput.current?.click()}>{photoBusy?"Готую фото…":"📷 Додати фото"}</button>
       {!listening?<button className="secondary" onClick={startVoice} disabled={transcribing||thinking}>{transcribing?"⏳ Розпізнаю…":"🎤 Voice"}</button>:<button className={mediaRecorderRef.current?"voice recording":"voice listening"} onClick={stopVoice}>{mediaRecorderRef.current?"⏹ Стоп і надіслати":"⏹ Stop"}</button>}
       <button className="primary" onClick={()=>generate()} disabled={listening||thinking||transcribing||photoBusy}>{thinking?"AI is analyzing…":"Generate estimate"}</button>
      </div>
      {photos.length>0&&<PhotoMeasurements key={cur.id+prompt+photos.map(p=>p.id).join("|")} text={prompt} photos={photos.map(p=>p.dataUrl)} disabled={thinking||listening||transcribing||photoBusy} onApprove={notes=>void generate(notes)}/>}
      <p className="recHint">До 4 фото. Фото надсилаються на аналіз разом з описом і не зберігаються в кошторисі. Запис — до 90 секунд; далі можна додиктувати.</p>
      {transcribing&&<div className="recHint">Розпізнаю голос… це займає кілька секунд.</div>}
    </section>

    <section className="panel grid noPrint"><label>Client<input value={cur.client} onChange={e=>setCur({...cur,client:e.target.value})}/></label><label>Project<input value={cur.project} onChange={e=>setCur({...cur,project:e.target.value})}/></label><label className="wide">Address<input value={cur.address} onChange={e=>setCur({...cur,address:e.target.value})}/></label></section>

    {cur.preliminary&&<section className="panel"><b>Попередній кошторис — потрібні заміри на обʼєкті</b><p>{PRELIMINARY_NOTE}</p><details><summary>Підтверджені приблизні розміри</summary><p style={{whiteSpace:"pre-wrap"}}>{cur.measurementNotes}</p></details></section>}
    <section className="panel"><div className="head"><h2>Scope & pricing</h2><button className="add noPrint" onClick={add}>＋ Add item</button></div>
      <ServicePicker prices={prices} onSelect={p=>setCur(c=>({...c,items:[...c.items,{id:crypto.randomUUID(),serviceId:p.id,description:p.name,quantity:1,unit:p.unit,unitPrice:p.rate,materialRate:p.materialRate||0,finishRate:p.finishRate||0}]}))}/>
      {cur.items.length===0?<p className="empty">AI-позиції з’являться тут.</p>:cur.items.map(i=><article className="item" key={i.id}>
       <div className="itemtop"><input value={i.description} onChange={e=>update(i.id,{description:e.target.value})}/><button className="remove noPrint" onClick={()=>remove(i.id)}>×</button></div>
       {prices.find(p=>p.id===i.serviceId)&&<p className="muted noPrint">Діапазон у Prices: ${bounds(prices.find(p=>p.id===i.serviceId)!).min}–${bounds(prices.find(p=>p.id===i.serviceId)!).max} / {unitLabel(i.unit)}. Нижче — вибрана ціна для цього кошторису.</p>}
       {i.note&&<div className="itemNote">ℹ {i.note}</div>}
       {typeof i.confidence==="number"&&i.confidence<.7&&<div className="itemWarning">⚠ Низька впевненість — перевір цю позицію.</div>}
       <div className="itemgrid">
        <label>Кількість<input type="number" inputMode="decimal" min="0" step="0.01" value={i.quantity} onChange={e=>update(i.id,{quantity:Number(e.target.value)})}/></label>
        <label>Unit<select value={i.unit} onChange={e=>update(i.id,{unit:e.target.value as Unit})}><option value="each">each</option><option value="sqft">sq ft</option><option value="hour">hour</option><option value="linear_ft">linear ft</option><option value="room">room</option></select></label>
        <label>Праця, $/од<input type="number" inputMode="decimal" min="0" step="0.01" value={i.unitPrice} onChange={e=>update(i.id,{unitPrice:Number(e.target.value)})}/></label>
        <label>Матеріали, $/од<input type="number" inputMode="decimal" min="0" step="0.01" value={itemMaterialRate(i)} onChange={e=>update(i.id,{materialRate:Math.max(0,Number(e.target.value)||0)})}/></label>
        <label>Оздоблення, $/од<input type="number" inputMode="decimal" min="0" step="0.01" value={itemFinishRate(i)} onChange={e=>update(i.id,{finishRate:Math.max(0,Number(e.target.value)||0)})}/></label>
        <div className="linetotal"><span>Total</span><b>{money(itemTotal(i,estIncludeFinish))}</b></div>
       </div><small>{i.quantity} {unitLabel(i.unit)} × ({money(i.unitPrice)} праця{itemMaterialRate(i)>0?` + ${money(itemMaterialRate(i))} матеріали`:""}{estIncludeFinish&&itemFinishRate(i)>0?` + ${money(itemFinishRate(i))} оздоблення`:""})</small>
      </article>)}
    </section>

    <section className="panel grid3 noPrint"><label>Discount, $<input type="number" inputMode="decimal" value={cur.discount} onChange={e=>setCur({...cur,discount:Number(e.target.value)})}/></label><label>Tax, %<input type="number" inputMode="decimal" value={cur.tax} onChange={e=>setCur({...cur,tax:Number(e.target.value)})}/></label><label>Deposit, %<input type="number" inputMode="decimal" value={cur.deposit} onChange={e=>setCur({...cur,deposit:Number(e.target.value)})}/></label></section>
    <label className="noPrint" style={{display:"flex",gap:8,alignItems:"center",margin:"8px 0"}}><input type="checkbox" checked={estIncludeFinish} onChange={e=>setCur({...cur,includeFinish:e.target.checked})}/>Включити базове оздоблення (плитка, прилади, світильники за цінами Home Depot / Floor &amp; Decor)</label>
    <section className="total">{(estTotals.materials>0||estTotals.finish>0)&&<><div><span>Праця</span><span>{money(estTotals.labor)}</span></div><div><span>Матеріали</span><span>{money(estTotals.materials)}</span></div>{estTotals.finish>0&&<div><span>Оздоблення (базове)</span><span>{money(estTotals.finish)}</span></div>}</>}<div><span>Subtotal</span><span>{money(subtotal)}</span></div><div><span>Discount</span><span>−{money(discount)}</span></div><div><span>Tax</span><span>{money(tax)}</span></div><div className="grand"><span>Total</span><b>{money(total)}</b></div><div><span>Required deposit</span><b>{money(deposit)}</b></div></section>
    {user&&<div className="shareRow noPrint"><button className="secondary" onClick={shareEstimate}>🔗 Copy client link</button></div>}
    <div className="actions noPrint"><button className="secondary" onClick={printEstimate}>PDF / Print</button><button className="primary" onClick={save}>Save estimate</button></div>
   </>}

   {screen==="calc"&&apple&&calcItems.length===0&&<div className="apCompose noPrint">
    <div className="screenbar"><button onClick={()=>setScreen("home")}>← Головна</button><b/><span className="qmh">{topExtra}</span></div>
    <h1>Новий естімейт</h1>
    <p className="apSub">Розкажи, що треба зробити. AI розкладе роботу на рядки з цінами з твого прайсу.</p>
    <div className="apCard apFields"><ClientPicker value={calcClient} valueId={calcClientId} onChange={pickCalcClient} clients={clients} onAdd={c=>{saveClient(c);if(c.name.trim().toLowerCase()===calcClient.trim().toLowerCase())setCalcClientId(c.id)}}/><label>Проєкт<input value={calcProject} placeholder="напр. Hall bathroom" onChange={e=>setCalcProject(e.target.value)}/></label></div>
    <div className="apMicWrap">
     {!calcListening?<button className="apMic" onClick={startCalcVoice} disabled={calcTranscribing||calcThinking} aria-label="Говорити">
       <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>
      :<button className="apMic rec" onClick={stopCalcVoice} aria-label="Стоп"><svg width="28" height="28" viewBox="0 0 24 24" aria-hidden><rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor"/></svg></button>}
     <small>{calcListening?"Говори… натисни, щоб закінчити":calcTranscribing?"Розпізнаю голос…":"Натисни й розкажи голосом"}</small>
    </div>
    <div className="apCard apText"><textarea value={calcPrompt} onChange={e=>setCalcPrompt(e.target.value)} rows={4} placeholder="Або напиши: ванна 5×8, демонтаж ванни, плитка на стіни душу до стелі, нова підлога 40 sq ft, тумба й унітаз клієнта…"/>
      <div className="apTextBar"><button onClick={()=>calcPhotoInput.current?.click()} disabled={calcPhotoBusy||calcThinking||calcPhotos.length>=4}>{calcPhotoBusy?"Готую фото…":"Додати фото"}</button><small>{calcPhotos.length?`${calcPhotos.length} фото`:"до 4 фото із замірами"}</small></div>
      <input ref={calcPhotoInput} type="file" accept="image/*" multiple hidden onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value="";void addCalcPhotos(files)}}/>
      {calcPhotos.length>0&&<div className="jobPhotos" style={{padding:"0 12px 12px"}}>{calcPhotos.map(p=><figure key={p.id}><img src={p.dataUrl} alt={p.name}/><button type="button" disabled={calcThinking} aria-label={`Видалити ${p.name}`} onClick={()=>setCalcPhotos(v=>v.filter(x=>x.id!==p.id))}>×</button></figure>)}</div>}
    </div>
    {calcMessage&&<div className="statusMessage" style={{marginTop:10}}>{calcMessage}</div>}
    {calcPhotos.length>0&&<PhotoMeasurements key={calcPrompt+calcPhotos.map(p=>p.id).join("|")} text={calcPrompt} photos={calcPhotos.map(p=>p.dataUrl)} disabled={calcThinking||calcListening||calcTranscribing||calcPhotoBusy} onApprove={notes=>void generateCalc(notes)}/>}
    <button className="primary apGo" onClick={()=>generateCalc()} disabled={calcListening||calcThinking||calcTranscribing||!calcPrompt.trim()}>{calcThinking?"AI рахує…":"Створити естімейт"}</button>
    <button className="apLink" onClick={addCalcItem}>Скласти вручну, без AI</button>
   </div>}
   {screen==="calc"&&!apple&&calcItems.length>0&&!calcSavedId&&!calcThinking&&<div className="noPrint" style={{position:"fixed",left:12,right:12,bottom:"calc(env(safe-area-inset-bottom) + 88px)",zIndex:60,maxWidth:560,margin:"0 auto",display:"flex",gap:10,alignItems:"center",padding:"10px 12px",borderRadius:apple?999:16,background:apple?"rgba(28,28,30,0.92)":"#101828",color:"#fff",boxShadow:"0 8px 24px rgba(16,24,40,.25)"}}>
     <span style={{flex:1,fontSize:apple?15:14,lineHeight:1.3,paddingLeft:apple?8:0}}>Естімейт ще не збережено</span>
     <button onClick={()=>saveCalc()} style={apple?{background:"#0071E3",color:"#fff",fontWeight:600,borderRadius:999,padding:"0 16px",minHeight:36,fontSize:15}:{background:"#12b76a",color:"#fff",fontWeight:800,borderRadius:12,padding:"10px 14px"}}>💾 Зберегти</button>
   </div>}
   {screen==="calc"&&!(apple&&calcItems.length===0)&&<div className={apple?"qmCalc":undefined} style={apple?undefined:{display:"contents"}}>
    {apple&&<div className="qmh noPrint qmO0" style={{display:"flex",justifyContent:"flex-end",marginBottom:-8}}>{topExtra}</div>}
    <div className="screenbar noPrint qmO1"><button onClick={()=>setScreen("home")}>← Назад</button><b>Естімейт{calcSavedId&&<small className="muted" style={{fontWeight:400,marginLeft:6}}>✓ збережено</small>}</b>{apple?<button className="qmCalcSave" onClick={()=>saveCalc()}>Зберегти</button>:<button onClick={clearCalc}>{calcSavedId?"Новий":"Очистити"}</button>}</div>
    {apple&&<div className="qmh noPrint qmO10">
      <div className="qm2-fin">
        <div className="qm2-fin-label" style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} data-notr>{calcClient.trim()||"Клієнт не вказаний"}{calcProject.trim()?` · ${calcProject.trim()}`:""}</div>
        <div className="qm2-fin-big">{money(calcGrandTotal)}</div>
        <div className="qm2-fin-grid" style={calcDiscount>0?{gridTemplateColumns:"1fr 1fr 1fr"}:undefined}>
          <div><span className="qm2-fin-label">Робота</span><b>{money(calcTotalsValue.labor)}</b></div>
          <div><span className="qm2-fin-label">Матеріали</span><b>{money(calcTotalsValue.lineTotal-calcTotalsValue.labor)}</b></div>
          {calcDiscount>0&&<div><span className="qm2-fin-label">Знижка</span><b>−{money(calcDiscount)}</b></div>}
        </div>
        <button className="qm2-fin-link" aria-expanded={calcSum} onClick={()=>setCalcSum(v=>!v)}>Деталі суми<ChevronRight size={18} style={{transform:calcSum?"rotate(90deg)":undefined}}/></button>
      </div>
      <div className="qm2-actions4" style={{gridTemplateColumns:"repeat(3,1fr)",marginBottom:0}}>
        <button onClick={()=>setCalcAi(true)}><Sparkles size={22}/>AI-зміни</button>
        <button onClick={()=>{setCalcAi(true);setReviewTick(t=>t+1)}}><SearchCheck size={22}/>Перевірка</button>
        <button disabled={calcPdfBusy} onClick={shareCalcLink}><Send size={22}/>Надіслати</button>
      </div>
      {calcMessage&&!calcAi&&<p className="qm2-sub" style={{margin:"10px 2px 0",fontSize:14}}>{calcMessage}</p>}
    </div>}
    <div className={apple?"qmAiSheet noPrint":undefined} data-open={(apple&&calcAi)||undefined} style={apple?undefined:{display:"contents"}}>
    {apple&&<div className="qmAiBar"><b>AI-помічник</b><button onClick={()=>setCalcAi(false)}>Готово</button></div>}
    {apple&&calcEditEl}
    <section className="assistant noPrint">
      <div className="assisttitle"><span>🧮</span><div><b>Опиши роботу простою мовою</b><small>Українська, English або змішано — порахує роботу, матеріали й витратні</small></div></div>
      <textarea value={calcPrompt} onChange={e=>setCalcPrompt(e.target.value)} placeholder="Покласти ламінат 1350 sqft, встановити плінтус і shoe molding 310 linear ft, пофарбувати кімнату 25 на 18 висота 8 футів."/>
      <input ref={calcPhotoInput} type="file" accept="image/*" multiple hidden onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value="";void addCalcPhotos(files)}}/>
      {calcPhotos.length>0&&<div className="jobPhotos">{calcPhotos.map(p=><figure key={p.id}>
        <img src={p.dataUrl} alt={p.name}/><button type="button" disabled={calcThinking} aria-label={`Видалити ${p.name}`} onClick={()=>setCalcPhotos(v=>v.filter(x=>x.id!==p.id))}>×</button>
      </figure>)}</div>}
      {calcMessage&&<div className="statusMessage">{calcMessage}</div>}
      <div className="actions">
       <button className="secondary" disabled={calcPhotoBusy||calcThinking||calcPhotos.length>=4} onClick={()=>calcPhotoInput.current?.click()}>{calcPhotoBusy?"Готую фото…":"📷 Фото-заміри"}</button>
       {!calcListening?<button className="secondary" onClick={startCalcVoice} disabled={calcTranscribing}>{calcTranscribing?"⏳ Розпізнаю…":"🎤 Голосом"}</button>:<button className={calcMediaRecorderRef.current?"voice recording":"voice listening"} onClick={stopCalcVoice}>{calcMediaRecorderRef.current?"⏹ Стоп і надіслати":"⏹ Stop"}</button>}
       <button className="primary" onClick={()=>generateCalc()} disabled={calcListening||calcThinking||calcTranscribing}>{calcThinking?"AI рахує…":"Розрахувати"}</button>
      </div>
      {calcPhotos.length>0&&<PhotoMeasurements key={calcPrompt+calcPhotos.map(p=>p.id).join("|")} text={calcPrompt} photos={calcPhotos.map(p=>p.dataUrl)} disabled={calcThinking||calcListening||calcTranscribing||calcPhotoBusy} onApprove={notes=>void generateCalc(notes)}/>}
      {calcTranscribing&&<div className="recHint">Розпізнаю голос… це займає кілька секунд.</div>}
    </section>
    </div>

    <section className={"panel grid noPrint"+(apple?calcSec==="opts"?" qmO51":" qmO41":"")} data-part={apple?calcSec||undefined:undefined} data-shut={(apple&&calcSec!=="client"&&calcSec!=="opts")||undefined}><ClientPicker value={calcClient} valueId={calcClientId} onChange={pickCalcClient} clients={clients} onAdd={c=>{saveClient(c);if(c.name.trim().toLowerCase()===calcClient.trim().toLowerCase())setCalcClientId(c.id)}}/><label>Назва проєкту<input value={calcProject} onChange={e=>setCalcProject(e.target.value)}/></label><div className="qmCalcOpts"><label>Множник регіону<input type="number" inputMode="decimal" min="0.5" max="3" step="0.01" value={calcLocationMultiplier} onChange={e=>setCalcLocationMultiplier(Number(e.target.value)||1)}/></label><label>Знижка на роботу<select value={calcDiscountType} onChange={e=>setCalcDiscountType(e.target.value as "percent"|"amount")}><option value="percent">відсоток, %</option><option value="amount">сума, $</option></select></label><label>{calcDiscountType==="percent"?"Знижка, %":"Знижка, $"}<input type="number" inputMode="decimal" min="0" step={calcDiscountType==="percent"?"1":"10"} value={calcDiscountValue} onChange={e=>setCalcDiscountValue(Math.max(0,Number(e.target.value)||0))}/></label><label>Завдаток, %<input type="number" inputMode="decimal" min="0" max="100" step="5" value={calcDepositPct} onChange={e=>setCalcDepositPct(Math.min(100,Math.max(0,Number(e.target.value)||0)))}/></label><label>Закупівля матеріалів, %<input type="number" inputMode="decimal" min="0" max="50" step="5" value={calcMatFeePct} onChange={e=>setCalcMatFeePct(Math.min(50,Math.max(0,Number(e.target.value)||0)))}/><small className="muted">окремий рядок в естімейті; 0 — не брати</small></label></div></section>
    {calcMeasurementNotes&&<section className="panel noPrint qmO71" data-shut={(apple&&calcSec!=="ai")||undefined}><b>Попередній естімейт — потрібні заміри на обʼєкті</b><p>{PRELIMINARY_NOTE}</p><details><summary>Підтверджені приблизні розміри</summary><p style={{whiteSpace:"pre-wrap"}}>{calcMeasurementNotes}</p></details><button className="secondary" onClick={async ()=>{if(await qmConfirm("Прибрати позначку «попередній»? (коли вже зробив точні заміри)"))setCalcMeasurementNotes("")}}>Заміри зроблено — прибрати позначку</button></section>}

    <section className="panel qmO30"><div className="head"><h2>Роботи</h2><button className="add noPrint" onClick={addCalcItem}>＋ Додати</button></div>
      {calcItems.length===0?<p className="empty">AI-позиції з'являться тут.</p>:calcItems.map(li=>{
        const c=computeCalcLine(li,calcLocationMultiplier,calcIncludeFinish);
        const shut=apple&&openItem!==li.id;
        // hint: this line's labor per unit against your own usual price for the same job
        // "below my usual": base rate against the median base rate of 3+ other estimates (lib/priceIntel.ts) — difficulty, region and minimum price cannot trigger it
        const usual=li.taskId?piIntel.get(rateKey(li.taskId,li.unit)):undefined;const perUnit=Number(li.quantity)>0?c.labor/Number(li.quantity):0;const baseRate=Number(li.laborRate)||0;
        const below=belowUsual(usual,baseRate);const en=ui.lang==="en";
        return <article className="item" id={"qcli-"+li.id} key={li.id} data-collapsed={shut||undefined}>
         {/* Apple theme: a compact row (name, quantity, total); a tap opens the full editor below. Print always shows the full item. */}
         {apple&&<button type="button" className="qmItemHead noPrint" aria-expanded={!shut} onClick={()=>setOpenItem(shut?li.id:null)}>
          <span className="qmItemMain"><b>{li.name||calcTasks.find(t=>t.id===li.taskId)?.name||"Нова позиція"}</b>
           <small>{li.quantity} {unitLabel(li.unit)}{li.optional?" · опційно, не в сумі":""}{li.laborOwn?" · своя ставка":""}{typeof li.confidence==="number"&&li.confidence<.7?<span style={{color:"#C93400"}}> · перевір позицію</span>:null}{below>0?<span style={{color:"#C93400"}}>{en?" · below your usual":" · нижче за твою звичайну"}</span>:null}</small></span>
          <span className="qmItemSum">{money(c.lineTotal)}</span><span className="qmItemChev">›</span>
         </button>}
         <div className="itemtop">
          <select value={li.taskId} onChange={e=>updateCalcItem(li.id,{taskId:e.target.value})}>
           {!li.taskId&&<option value="">— Вибери роботу —</option>}
           {calcCategories.map(cat=><optgroup label={cat} key={cat}>{calcTasks.filter(t=>t.category===cat).map(t=><option value={t.id} key={t.id}>{t.name}</option>)}</optgroup>)}
          </select>
          <button className="remove noPrint" title="Вище" aria-label="Вище" onClick={()=>moveCalcItem(li.id,-1)} style={{background:"#eef2f7",color:"#344054"}}>▲</button>
          <button className="remove noPrint" title="Нижче" aria-label="Нижче" onClick={()=>moveCalcItem(li.id,1)} style={{background:"#eef2f7",color:"#344054"}}>▼</button>
          <button className="remove noPrint" onClick={()=>removeCalcItem(li.id)}>×</button>
         </div>
         {/* назва й примітка так, як їх побачить клієнт у PDF і на сторінці за посиланням */}
         <div className="itemgrid">
          <label style={{gridColumn:"1/-1"}}>Назва для клієнта<input value={li.name} placeholder="Назва роботи" onChange={e=>updateCalcItem(li.id,{name:e.target.value})}/></label>
          <label style={{gridColumn:"1/-1"}}>Примітка (під назвою)<input value={li.note||""} placeholder="Необов'язково" onChange={e=>updateCalcItem(li.id,{note:e.target.value||undefined})}/></label>
         </div>
         {typeof li.confidence==="number"&&li.confidence<.7&&<div className="itemWarning">⚠ Низька впевненість — перевір цю позицію.</div>}
         <div className="itemgrid">
          <label>Кількість<input type="number" inputMode="decimal" min="0" step="0.01" value={li.quantity} onChange={e=>updateCalcItem(li.id,{quantity:Number(e.target.value)})}/></label>
          <label>Одиниця<input value={unitLabel(li.unit)} disabled/></label>
          <label>Складність<select value={li.difficulty} onChange={e=>updateCalcItem(li.id,{difficulty:e.target.value as CalcDifficulty})}><option value="basic">Проста</option><option value="standard">Стандартна</option><option value="difficult">Складна</option></select></label>
          {/* Власні ставки прямо в кошторисі — діють лише на цей рядок, прайс не змінюють.
              Ввів свою ціну праці → складність Standard і без мінімальної ціни: рахується рівно qty × ставка. */}
          <label>Праця, $/од<input type="number" inputMode="decimal" min="0" step="0.01" value={li.laborRate} onChange={e=>updateCalcItem(li.id,{laborRate:Math.max(0,Number(e.target.value)||0),difficulty:"standard",minPrice:0,laborOwn:true})}/></label>
          <label>Матеріали, $/од<input type="number" inputMode="decimal" min="0" step="0.01" value={li.materialRate} onChange={e=>updateCalcItem(li.id,{materialRate:Math.max(0,Number(e.target.value)||0),minPrice:0})}/></label>
          <label>Оздоблення, $/од<input type="number" inputMode="decimal" min="0" step="0.01" value={li.finishRate||0} onChange={e=>updateCalcItem(li.id,{finishRate:Math.max(0,Number(e.target.value)||0),finishOwn:true,minPrice:0})}/></label>
          <div className="linetotal"><span>{li.optional?"Опційно":"Разом"}</span><b>{money(c.lineTotal)}</b></div>
          {li.taskId&&li.taskId!=="CUSTOM"&&<button type="button" className="qmPI-open noPrint" data-flag={piHere.some(x=>x.key===rateKey(li.taskId,li.unit))||undefined} onClick={()=>setPiOpen({key:rateKey(li.taskId,li.unit),name:li.name||calcTasks.find(t=>t.id===li.taskId)?.name||"",unit:String(li.unit||"")})}><History size={15}/><span data-notr>{en?"Rate history":"Історія ставки"}{piHere.some(x=>x.key===rateKey(li.taskId,li.unit))?(en?" · suggestion":" · є пропозиція"):""}</span></button>}
          <label className="noPrint" style={{display:"flex",gap:6,alignItems:"center",gridColumn:"1/-1",fontWeight:600}}><input type="checkbox" style={{width:"auto"}} checked={!!li.optional} onChange={e=>updateCalcItem(li.id,{optional:e.target.checked})}/>Опційно — показати окремо, не додавати в суму</label>
          {calcTiers?.enabled&&<TierToggles li={li} onChange={tiers=>updateCalcItem(li.id,{tiers})}/>}
         </div>
         <small>{li.optional&&"◇ опційно, не в сумі · "}{li.laborOwn&&"✎ своя ставка · "}Праця {money(c.labor)} · Матеріали {money(c.materials)}{c.finish>0?<> · Оздоблення {money(c.finish)}</>:null}{c.supplies>0?<> · Витратні {money(c.supplies)}</>:null} · Діапазон {money(c.low)}–{money(c.high)}</small>
         {usual&&usual.enough&&usual.median!==null&&<small className="noPrint" data-notr style={{display:"block",marginTop:4,color:below>0?"#C93400":undefined}}>{en
           ?`Your usual labor rate: ${money(usual.median)}/${unitLabel(li.unit)} (${money(usual.min??0)}–${money(usual.max??0)}, ${usual.count} estimates). Rate in this line: ${money(baseRate)}${below>0?` — ${below}% lower`:""}.`
           :`Твоя звичайна ставка праці: ${money(usual.median)}/${unitLabel(li.unit)} (від ${money(usual.min??0)} до ${money(usual.max??0)}, естімейтів: ${usual.count}). Ставка в цьому рядку: ${money(baseRate)}${below>0?` — на ${below}% нижча`:""}.`}
           {Math.abs(perUnit-baseRate)>0.005?(en?` With difficulty, region and minimum price the line carries ${money(perUnit)}/${unitLabel(li.unit)} — that is not compared.`:` Зі складністю, регіоном і мінімальною ціною в рядку виходить ${money(perUnit)}/${unitLabel(li.unit)} — це не порівнюється.`):""}</small>}
        </article>;
      })}
    </section>

    <section className="panel qmO61" data-shut={(apple&&calcSec!=="notes")||undefined}><label>Нотатки й умови (бачить клієнт)<textarea ref={notesRef} rows={8} value={calcNotes} onChange={e=>setCalcNotes(e.target.value)}/></label>
     {apple&&<button type="button" className="qmFoldRow noPrint" aria-expanded={calcTpl} onClick={()=>setCalcTpl(v=>!v)}><span className="qmItemMain"><b>Шаблони нотаток</b><small>{noteTemplates.length?`збережено: ${noteTemplates.length}`:"ще немає"}</small></span><span className="qmItemChev">›</span></button>}
     <div className="noPrint" style={{marginTop:10,display:apple&&!calcTpl?"none":undefined}}>
      <small className="muted">Шаблони — натисни, щоб додати в кінець нотаток:</small>
      <div style={{display:"flex",flexWrap:"wrap",gap:6,marginTop:6}}>
       {noteTemplates.map(t=><span key={t.id} style={{display:"inline-flex",alignItems:"center",background:"#eef2f7",borderRadius:10}}>
        <button type="button" className="secondary" style={{padding:"7px 10px"}} onClick={()=>insertNoteTemplate(t)} title={t.text}>＋ {t.name}</button>
        <button type="button" aria-label="Видалити шаблон" style={{background:"transparent",color:"#b42318",padding:"0 8px"}} onClick={async ()=>{if(await qmConfirm(`Видалити шаблон «${t.name}»?`))removeNoteTemplate(t.id)}}>×</button>
       </span>)}
      </div>
      <div style={{display:"flex",gap:6,marginTop:8}}>
       <input placeholder="Назва нового шаблону" value={noteTplName} onChange={e=>setNoteTplName(e.target.value)}/>
       <button type="button" className="secondary" style={{whiteSpace:"nowrap"}} onClick={addNoteTemplate}>Зберегти як шаблон</button>
      </div>
      <small className="muted">Виділи абзац у нотатках — збережеться тільки він; без виділення — весь текст.</small>
     </div>{calcNotes!==DEFAULT_CALC_NOTES&&<button className="secondary full noPrint" onClick={()=>setCalcNotes(DEFAULT_CALC_NOTES)}>Повернути стандартний текст умов</button>}</section>

    <div className={apple?"qmO52":undefined} style={apple?undefined:{display:"contents"}} data-shut={(apple&&calcSec!=="opts")||undefined}>
    <label className="noPrint" style={{display:"flex",gap:8,alignItems:"center",margin:"8px 0"}}><input type="checkbox" checked={calcIncludeFinish} onChange={e=>setCalcIncludeFinish(e.target.checked)}/>Включити базове оздоблення (плитка, прилади, світильники за цінами Home Depot / Floor &amp; Decor)</label>
    <TiersPanel tiers={calcTiers} setTiers={setCalcTiers} items={calcItems} loc={calcLocationMultiplier} includeFinish={calcIncludeFinish} discountType={calcDiscountType} discountValue={calcDiscountValue} depositPct={calcDepositPct}/>
    {calcItems.length>0&&<LaborPlanBox key={calcSavedId||"new"} plan={calcHoursPlan} prefs={laborPrefs} labor={estimateLabor(ecDraft)} median={finished.median} en={ui.lang==="en"} onChange={setCalcHoursPlan} lastCrew={lastCrew}/>}
    </div>
    <section className="total qmO11" data-shut={(apple&&!calcSum)||undefined}>
     <div><span>Робота</span><span>{money(calcTotalsValue.labor)}</span></div>
     <div><span>Матеріали</span><span>{money(calcTotalsValue.materials)}</span></div>
     {calcTotalsValue.finish>0&&<div><span>Оздоблення (базовий рівень)</span><span>{money(calcTotalsValue.finish)}</span></div>}
     {calcTotalsValue.supplies>0&&<div><span>Витратні матеріали</span><span>{money(calcTotalsValue.supplies)}</span></div>}
     <div className={calcDiscount>0?undefined:"grand"}><span>Проміжний підсумок</span><b>{money(calcTotalsValue.lineTotal)}</b></div>
     {calcDiscount>0&&<><div><span>{calcDiscountLabel}</span><span>−{money(calcDiscount)}</span></div><div className="grand"><span>Разом</span><b>{money(calcGrandTotal)}</b></div></>}
     <div><span>Орієнтовний діапазон</span><b>{money(Math.max(0,calcTotalsValue.low-calcDiscount))} – {money(Math.max(0,calcTotalsValue.high-calcDiscount))}</b></div>
     {calcDeposit>0&&<div><span>Завдаток ({calcDepositPct}%)</span><b>{money(calcDeposit)}</b></div>}
     {calcOptionalTotal>0&&<div><span>Опційні позиції (не в сумі)</span><span>+{money(calcOptionalTotal)}</span></div>}
    </section>
    {!apple&&calcEditEl}

    <div className={apple?"qmO72":undefined} style={apple?undefined:{display:"contents"}} data-shut={(apple&&calcSec!=="ai")||undefined}>
    {apple&&calcHints===0&&<p className="muted noPrint" style={{margin:"0 4px 10px",fontSize:14}}>Зауважень немає. «Перевірка» вгорі — AI шукає, що забуто або занижено.</p>}
    {calcMinShort>0&&<div className="noPrint" style={{margin:"0 0 10px",padding:12,borderRadius:12,background:"#fffaeb",fontSize:14}}>📏 Сума {money(calcGrandTotal)} менша за твій мінімум {money(ownerPrefs.min_job_price)}. <button className="secondary" style={{marginTop:8}} onClick={addMinJobLine}>＋ Доплата за малу роботу {money(calcMinShort)}</button></div>}
    {calcTime&&calcItems.length>0&&<div className="noPrint" style={{margin:"0 0 10px",padding:12,borderRadius:12,background:calcTime.low?"#fff4ed":"#f0fdf4",fontSize:14}}>⏱ Робота {money(Math.max(0,calcTotalsValue.labor-calcDiscount))} — при твоїх середніх {money(calcTime.avg)}/год ({calcTime.count} завершених робіт) це ≈ <b>{calcTime.hours} год</b> (~{calcTime.days} дн. по 9 год). Якщо по факту піде більше — ціна замала.{calcTime.low&&<><br/>⚠️ Схожа робота «{calcTime.low.name}» вийшла лише <b>{money(calcTime.low.rate)}/год</b> ({calcTime.low.hours} год за {money(calcTime.low.labor)}). Якщо ця така ж — перевір, чи вистачає ціни.</>}</div>}
    {calcItems.length>0&&<EstimateChecksPanel findings={ecSplit.shown} dismissed={ecSplit.hidden} en={ui.lang==="en"} onAccept={ecAccept} onDismiss={ecDismiss} onRestore={ecRestore} onGoto={ecGoto} undo={ecUndo?.label??null} onUndo={ecUndoLast}/>}
    {piHere.map(x=><RateProposalCard key={x.sig} en={ui.lang==="en"} p={x} busy={piBusy} onAccept={r=>void piAccept(x,r)} onReject={()=>piReject(x)}/>)}
    </div>
    {apple?<>
      {calcRow("client",40,<UserIcon size={18}/>,"#8E8E93","Інформація клієнта",[calcClient.trim(),calcProject.trim()].filter(Boolean).join(" · ")||"не вказано")}
      {calcRow("opts",50,<SlidersHorizontal size={18}/>,"#5856D6","Параметри естімейту",`${calcDiscountValue>0?`знижка ${calcDiscountType==="percent"?calcDiscountValue+"%":money(calcDiscountValue)} · `:""}завдаток ${calcDepositPct}% · закупівля ${calcMatFeePct}%${calcTiers?.enabled?" · 3 варіанти":""}`)}
      {calcRow("notes",60,<StickyNote size={18}/>,"#FF9500","Нотатки, умови та шаблони",`шаблонів: ${noteTemplates.length}`)}
      {calcRow("ai",70,<Lightbulb size={18}/>,"#FFCC00","AI-аналіз та рекомендації",calcHints>0?`підказок: ${calcHints}`:"зауважень немає")}
      {calcRow("docs",80,<FileText size={18}/>,"#FF3B30","Документи","PDF, друк, список закупівлі")}
      <div className="qmh noPrint qmO81" data-shut={calcSec!=="docs"||undefined}><div className="qm2-list">
        <Row icon={<FileDown size={18}/>} iconBg="#FF3B30" title={calcPdfBusy?"Готую PDF…":"Завантажити PDF"} onClick={calcPdfBusy?undefined:downloadCalcPdf}/>
        <Row icon={<Send size={18}/>} iconBg="#34C759" title="Надіслати PDF" onClick={calcPdfBusy?undefined:shareCalcPdf}/>
        <Row icon={<ShoppingCart size={18}/>} iconBg="#FF9500" title="Список закупівлі" onClick={calcPdfBusy?undefined:downloadShoppingPdf}/>
        <Row icon={<Printer size={18}/>} iconBg="#8E8E93" title="Друк" onClick={printCalcEstimate}/>
        <Row icon={<Copy size={18}/>} iconBg="#8E8E93" title="Скопіювати як текст" onClick={copyCalcAsText}/>
      </div></div>
      <div className="qmh noPrint qmSecRow qmO90"><div className="qm2-list">
        <Row icon={<Wallet size={18}/>} iconBg="#34C759" title="Перенести в проєкти" sub="Створити проєкт з цього естімейту" onClick={sendCalcToPayments}/>
        <Row icon={<FilePlus2 size={18}/>} iconBg="#007AFF" title={calcSavedId?"Новий естімейт":"Очистити й почати заново"} onClick={clearCalc}/>
      </div></div>
    </>:<>
    <div className="actions noPrint" style={{marginBottom:8}}><button className="primary" onClick={()=>saveCalc()}>💾 {calcSavedId?"Зберегти зміни":"Зберегти естімейт"}</button></div>
    <div className="actions noPrint"><button onClick={downloadCalcPdf} disabled={calcPdfBusy}>{calcPdfBusy?"Готую PDF…":"Завантажити PDF"}</button><button className="secondary" onClick={shareCalcPdf} disabled={calcPdfBusy}>Надіслати PDF</button><button className="secondary" onClick={downloadShoppingPdf} disabled={calcPdfBusy}>Список закупівлі</button></div>
    <div className="actions noPrint" style={{marginTop:8}}><button className="secondary" onClick={printCalcEstimate}>Друк</button><button className="secondary" onClick={copyCalcAsText}>Скопіювати як текст</button></div>
    <div className="actions noPrint" style={{marginTop:8}}><button className="secondary" onClick={shareCalcLink} disabled={calcPdfBusy}>🔗 {calcShareToken?"Оновити посилання клієнту":"Посилання клієнту"}</button><button className="secondary" onClick={sendCalcToPayments}>💵 В Оплати</button></div>
    </>}
    {shareMsg&&<section className="panel noPrint qmO20" style={{borderColor:"#abefc6",background:"#f6fef9"}}>
      <b>💬 Повідомлення клієнту</b>
      <small className="muted" style={{display:"block",margin:"2px 0 8px"}}>Перевір і за потреби виправ текст. Посилання — в кінці.</small>
      {shareMsg.busy?<p className="muted">Пишу повідомлення…</p>:<textarea value={shareMsg.text} onChange={e=>setShareMsg({...shareMsg,text:e.target.value})} style={{minHeight:170,fontSize:15}}/>}
      <div className="actions" style={{marginTop:8,flexWrap:"wrap"}}>
        <button className="primary" disabled={shareMsg.busy} onClick={async()=>{const nav=navigator as Navigator&{share?:(d:ShareData)=>Promise<void>};
          if(nav.share&&/iPhone|iPad|Android/i.test(navigator.userAgent)){try{await nav.share({text:shareMsg.text});setShareMsg(null);setCalcMessage("Надіслано ✓");return}catch{return}}
          try{await navigator.clipboard.writeText(shareMsg.text);setCalcMessage("Повідомлення з посиланням скопійовано — встав у SMS.")}catch{setCalcMessage(shareMsg.text)}}}>📤 Надіслати з текстом</button>
        <button className="secondary" disabled={shareMsg.busy} onClick={async()=>{const nav=navigator as Navigator&{share?:(d:ShareData)=>Promise<void>};
          if(nav.share&&/iPhone|iPad|Android/i.test(navigator.userAgent)){try{await nav.share({text:shareMsg.link});setShareMsg(null);return}catch{return}}
          try{await navigator.clipboard.writeText(shareMsg.link);setCalcMessage("Посилання скопійовано: "+shareMsg.link)}catch{setCalcMessage(shareMsg.link)}}}>🔗 Тільки посилання</button>
        <button className="secondary" onClick={()=>setShareMsg(null)}>✕</button>
      </div>
    </section>}
    <div className={apple?"qmO82":undefined} style={apple?undefined:{display:"contents"}} data-shut={(apple&&calcSec!=="docs")||undefined}>
    {calcShareToken&&<QuoteVersions token={calcShareToken} tick={calcMessage}/>}
    {calcShareToken&&calcQuote&&<p className="muted noPrint" style={{marginTop:6}}>Посилання: {calcQuote.status==="accepted"?<b style={{color:"#067647"}}>✓ Прийнято{typeof calcQuote.chosenTier==="number"&&calcTiers?` варіант «${calcTiers.names[calcQuote.chosenTier]}»`:""}{calcQuote.accepted_name?` — ${calcQuote.accepted_name}`:""}{calcQuote.accepted_at?`, ${new Date(calcQuote.accepted_at).toLocaleDateString("uk-UA")}`:""}{calcQuote.chosenOptions?.length?` · додав опції: ${calcQuote.chosenOptions.map(i=>calcItems.filter(x=>x.optional)[i]?.name).filter(Boolean).join(", ")}`:""}</b>:calcQuote.status==="viewed"?<><b>👁 Клієнт переглянув{calcQuote.viewed_at?` ${new Date(calcQuote.viewed_at).toLocaleDateString("uk-UA")}`:""}</b> <button type="button" className="secondary" style={{padding:"2px 8px",fontSize:12}} onClick={async()=>{const {error}=await supabase.from("shared_quotes").update({status:"sent",viewed_at:null}).eq("token",calcShareToken);if(!error)setCalcQuote(q=>q?{...q,status:"sent",viewed_at:null}:q)}}>це був я</button></>:"надіслано, ще не відкривали"} · <a href={`/q/${calcShareToken}`} target="_blank" rel="noreferrer">відкрити</a></p>}
    </div>
    {!apple&&<p className="muted noPrint" style={{marginTop:8}}>Ставки праці й матеріалів — у вкладці <b>Prices</b>; калькулятор і кошториси рахують за однією таблицею.</p>}
   </div>}

   {screen==="pay"&&<PaymentsScreen apple={apple} en={ui.lang==="en"} laborPrefs={laborPrefs} topExtra={apple?topExtra:undefined} user={user} calcs={calcSaved} clients={clients} onAddClient={saveClient} incoming={payIncoming} onIncomingDone={()=>setPayIncoming(null)} openCal={payOpenCal} onCalOpened={()=>setPayOpenCal(false)} openTab={payOpenTab} openFlash={payOpenFlash} openId={payOpenId} onOpened={()=>setPayOpenId(null)}/>}
   {screen==="clients"&&<ClientsScreen apple={apple} topExtra={apple?topExtra:undefined} clients={clients} calcs={calcSaved} statements={payStatements} onSave={saveClient} onDelete={deleteClient} onOpenCalc={openCalc} onOpenStatement={id=>{setPayOpenId(id);setScreen("pay")}} onShareBundle={shareClientBundle} onNewEstimate={async c=>{if(calcItems.length&&!calcSavedId&&!await qmConfirm("Поточний розрахунок у калькуляторі не збережений. Почати новий?"))return;resetCalc();setCalcClient(c.name);setCalcClientId(c.id);setScreen("calc")}}
     user={user} tasks={calcTasks}
     onMeetingToEstimate={async(c,m)=>{
       if(calcItems.length&&!calcSavedId&&!await qmConfirm("Поточний розрахунок у калькуляторі не збережений. Почати новий з розмови?"))return;
       resetCalc();setCalcClient(c.name);setCalcClientId(c.id);setCalcProject(m.title||"");
       const text=m.estimatePrompt||m.scope.join("; ");setCalcPrompt(text);setScreen("calc");
       void generateCalc(undefined,text);
     }}
     onSurveyToEstimate={async(c:Client,s:Survey)=>{
       if(calcItems.length&&!calcSavedId&&!await qmConfirm("Поточний розрахунок у калькуляторі не збережений. Почати новий з огляду?"))return;
       resetCalc();setCalcClient(c.name);setCalcClientId(c.id);setCalcProject(s.title.replace(/^Огляд\s*/,"")||s.rooms.map(r=>r.name).filter(Boolean).join(", "));
       const text=surveyToPrompt(s);setCalcPrompt(text);setScreen("calc");
       void generateCalc(undefined,text);
     }}/>}
   {screen==="saved"&&apple&&(()=>{const qq=estQ.trim().toLowerCase();const hit=(x:{client?:string;project?:string})=>!qq||[x.client||"",x.project||""].some(v=>v.toLowerCase().includes(qq));
     const TONE:Record<string,"gray"|"blue"|"orange"|"green">={draft:"gray",sent:"blue",viewed:"orange",accepted:"green"};
     // Layout: approved demo Estimates screen (redesign-v2, app/v2/(owner)/estimates/page.tsx); data and actions are the app's own.
     return <div className="qmh"><div className="qmh-page">
       <div className="qm2-top"><span/><div className="qm2-top-actions">{topExtra}<button className="qm2-icon-btn" aria-label="Новий естімейт" onClick={()=>{void clearCalc();setScreen("calc")}}><Plus size={26}/></button></div></div>
       <h1 className="qm2-large">Естімейти</h1>
       <div className="qm2-toolbar"><label className="qm2-search"><Search size={18}/><input placeholder="Пошук естімейтів" value={estQ} onChange={e=>setEstQ(e.target.value)} aria-label="Пошук естімейтів"/></label></div>
       {calcSaved.length===0?<div className="qm2-empty">Ще немає. У калькуляторі натисни «Зберегти естімейт».</div>
       :<div className="qm2-list">{calcSaved.filter(hit).map(c=>{const addr=findClient(clients,c.client||"",c.clientId)?.address;
         return <div key={c.id} className="qm2-row" style={{paddingRight:8}}>
           <button onClick={()=>openCalc(c)} style={{display:"flex",flex:1,minWidth:0,alignItems:"center",gap:12,textAlign:"left"}}>
             <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{c.client||"Без імені"}{c.id===calcSavedId&&<> <Badge tone="blue">відкритий</Badge></>}</span>
               <span className="qm2-row-sub" style={{display:"block"}}>{c.project||"Естімейт"} · {new Date(c.updatedAt).toLocaleDateString("uk-UA")}{addr?` · ${addr}`:""}</span></span>
             <span className="qm2-num" style={{fontWeight:600,flex:"none"}}>{money(c.total)}</span>
           </button>
           <button className="qm2-icon-btn" aria-label="Дублювати" onClick={()=>duplicateCalc(c)}><Copy size={18}/></button>
           <button className="qm2-icon-btn" aria-label="Видалити" style={{color:"var(--red-text)"}} onClick={()=>deleteCalc(c.id)}><Trash2 size={18}/></button>
         </div>})}</div>}
       {all.length>0&&<><div className="qm2-space"/><div className="qm2-list">
         <Row onClick={()=>setEstArch(a=>!a)} icon={<Archive size={18}/>} iconBg="#8E8E93" title="Архів" sub="Старі AI-естімейти. Посилання клієнтам працюють." end={all.length} chevron={false}/>
         {estArch&&all.filter(hit).map(e=><div key={e.id} className="qm2-row" style={{paddingRight:8}}>
           <button onClick={()=>{setCur(e);setScreen("new")}} style={{display:"flex",flex:1,minWidth:0,alignItems:"center",gap:12,textAlign:"left"}}>
             <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{e.client||"Без імені"}</span><span className="qm2-row-sub" style={{display:"block"}}>{e.project||"Естімейт"}</span></span>
             <span style={{display:"flex",flexDirection:"column",alignItems:"flex-end",gap:4,flex:"none"}}><span className="qm2-num" style={{fontWeight:600}}>{money(value(e))}</span><Badge tone={TONE[e.status||"draft"]}>{statusLabel(e.status)}</Badge></span>
           </button>
           <button className="qm2-icon-btn" aria-label="Дублювати" onClick={()=>duplicate(e)}><Copy size={18}/></button>
           <button className="qm2-icon-btn" aria-label="Видалити" style={{color:"var(--red-text)"}} onClick={()=>deleteEstimate(e.id)}><Trash2 size={18}/></button>
         </div>)}
       </div></>}
     </div></div>})()}
   {screen==="saved"&&!apple&&<section className="panel"><div className="head"><h2>З калькулятора</h2><button className="add" onClick={()=>{void clearCalc();setScreen("calc")}}>＋ New</button></div>{calcSaved.length===0?<p className="empty">Ще немає. У калькуляторі натисни «💾 Зберегти естімейт».</p>:calcSaved.map(c=><article className="saved" key={c.id}><button onClick={()=>openCalc(c)}><b>{c.client||"Unnamed client"}{c.id===calcSavedId&&<span className="badge badge-draft">відкритий</span>}</b><small>{c.project||"Estimate"} · {new Date(c.updatedAt).toLocaleDateString("uk-UA")}</small>{findClient(clients,c.client||"",c.clientId)?.address&&<small>📍 {findClient(clients,c.client||"",c.clientId)!.address}</small>}</button><strong>{money(c.total)}</strong><button className="dup" onClick={()=>duplicateCalc(c)} title="Duplicate">⧉</button><button className="delete" onClick={()=>deleteCalc(c.id)}>Delete</button></article>)}</section>}
   {screen==="saved"&&!apple&&all.length>0&&(apple?<details className="panel"><summary style={{fontWeight:600,color:"#8e8e93"}}>Старі AI-естімейти (архів) · {all.length}</summary><section className="panel"><div className="head"><h2>Старі AI-естімейти (архів)</h2></div><p className="muted">Нові естімейти робляться в калькуляторі. Ці можна відкрити й переглянути; посилання клієнтам працюють.</p>{all.map(e=><article className="saved" key={e.id}><button onClick={()=>{setCur(e);setScreen("new")}}><b>{e.client||"Unnamed client"}<span className={`badge badge-${e.status||"draft"}`}>{statusLabel(e.status)}</span></b><small>{e.project||"Estimate"}</small></button><strong>{money(value(e))}</strong><button className="dup" onClick={()=>duplicate(e)} title="Duplicate">⧉</button><button className="delete" onClick={()=>deleteEstimate(e.id)}>Delete</button></article>)}</section></details>:<section className="panel"><div className="head"><h2>Старі AI-естімейти (архів)</h2></div><p className="muted">Нові естімейти робляться в калькуляторі. Ці можна відкрити й переглянути; посилання клієнтам працюють.</p>{all.map(e=><article className="saved" key={e.id}><button onClick={()=>{setCur(e);setScreen("new")}}><b>{e.client||"Unnamed client"}<span className={`badge badge-${e.status||"draft"}`}>{statusLabel(e.status)}</span></b><small>{e.project||"Estimate"}</small></button><strong>{money(value(e))}</strong><button className="dup" onClick={()=>duplicate(e)} title="Duplicate">⧉</button><button className="delete" onClick={()=>deleteEstimate(e.id)}>Delete</button></article>)}</section>)}

   {<section hidden={screen!=="prices"} className={apple&&moreSec!=="prices"?undefined:"panel"}>{apple&&(moreSec===""?<div className="qmh"><div className="qmh-page">
     {/* Layout: approved demo «More» screen (redesign-v2, app/v2/(owner)/more/page.tsx); sections open the app's existing screens. */}
     <div className="qm2-top"><span/><div className="qm2-top-actions">{topExtra}</div></div>
     <h1 className="qm2-large">Ще</h1>
     <div className="qm2-space"/>
     <div className="qm2-list">
       <Row onClick={()=>openMore("company")} icon={<span style={{fontWeight:700,fontSize:15}}>{(companyName()||"Q").trim().slice(0,1).toUpperCase()}</span>} iconBg="#111827" title={<b>{companyName()!=="Your Company"?companyName():"Моя компанія"}</b>} sub={user?.email||""}/>
     </div>
     <div className="qm2-caption">Робота</div>
     <div className="qm2-list">
       <Row onClick={()=>openMore("prices")} icon={<Calculator size={18}/>} iconBg="#34C759" title="Мої ціни" sub="Ставки, з яких рахується естімейт"/>
       <Row onClick={()=>openMore("mail")} icon={<Inbox size={18}/>} iconBg="#FF9500" title="Чеки з пошти" sub="Автоматично з Gmail"/>
       <Row onClick={()=>openMore("ba")} icon={<SplitSquareHorizontal size={18}/>} iconBg="#32ADE6" title="До і після" sub="Фото «після» точно в кадр фото «до»"/>
       <Row onClick={()=>openMore("lessons")} icon={<Brain size={18}/>} iconBg="#AF52DE" title="Чого навчилась програма" sub="Правки, які AI запам'ятав"/>
       <Row onClick={()=>{window.location.href="/translate"}} icon={<Languages size={18}/>} iconBg="#32ADE6" title="Перекладач UA ⇄ EN" sub="Розмова з клієнтом через AirPods"/>
     </div>
     <WorkerPreviewRows user={user}/>
     <div className="qm2-caption">Налаштування</div>
     <div className="qm2-list">
       <Row onClick={()=>openMore("company")} icon={<Building2 size={18}/>} iconBg="#8E8E93" title="Компанія і картки" sub="Назва, логотип, телефон, бізнес-картки"/>
       <Row onClick={()=>openMore("owner")} icon={<Wallet size={18}/>} iconBg="#34C759" title="Оплата й умови" sub="Zelle, завдаток, умови в естімейті"/>
       <Row onClick={()=>openMore("view")} icon={<SunMoon size={18}/>} iconBg="#5856D6" title="Вигляд і мова" sub="Стиль, розмір тексту, що показувати"/>
       <Row onClick={()=>openMore("push")} icon={<Bell size={18}/>} iconBg="#FF3B30" title="Сповіщення" sub="Push на цей телефон"/>
       <Row onClick={()=>openMore("sub")} icon={<CreditCard size={18}/>} iconBg="#34C759" title="Підписка" sub="Пробний період і оплата QuoteMaister"/>
       <Row onClick={()=>openMore("ai")} icon={<Sparkles size={18}/>} iconBg="#AF52DE" title="Використання AI" sub="Витрати, користувачі, відгуки"/>
       <Row onClick={()=>openMore("backup")} icon={<DatabaseBackup size={18}/>} iconBg="#8E8E93" title="Резервна копія" sub="Завантажити всі дані"/>
       <Row onClick={()=>openMore("account")} icon={<ShieldCheck size={18}/>} iconBg="#007AFF" title="Пароль і вихід"/>
     </div>
   </div></div>
     :<div className="qmh"><BackBar label="Ще" onBack={()=>setMoreSec("")} right={topExtra}/></div>)}{!apple&&<div className="noPrint" hidden={apple} style={{display:"flex",justifyContent:"flex-end",marginBottom:8}}><button className={prefsOpen?"primary":"secondary"} onClick={()=>{setPrefsOpen(v=>!v);document.querySelector("main")?.scrollTo({top:0})}} style={{padding:"10px 14px",fontWeight:800}}>{prefsOpen?"← До цін":"⚙ Налаштування"}</button></div>}{(apple?moreSec==="prices":!prefsOpen)&&<><span className="eyebrow">PRICE LIBRARY</span><h1>Твої ціни</h1><p className="muted">AI визначає роботу, але не вигадує ціну. Ставка береться звідси.</p><RegionPrices user={user} prices={prices} onSave={savePrices}/><PriceHistory saved={calcSaved} old={all} prices={prices}/><PriceEditor key={user?.id||"guest"} prices={prices} onSave={savePrices}/></>}

{apple&&moreSec==="ba"&&<BeforeAfterTool/>}
{(apple?(moreSec!==""&&moreSec!=="prices"&&moreSec!=="ba"):prefsOpen)&&<div className={apple?"panel qmMore":undefined}>
  {!apple&&<span className="eyebrow">ACCOUNT</span>}
  {ms("company")&&<CompanyProfile user={user} onChange={()=>setCompanyTick(t=>t+1)}/>}
  {ms("backup")&&<BackupPanel user={user}/>}
  <div hidden={!ms("owner")}><OwnerSettings user={user} onChange={setOwnerPrefs}/></div>
  <div hidden={!ms("owner")}><LaborPrefsEditor prefs={laborPrefs} en={ui.lang==="en"} onChange={p=>saveUi({...ui,labor:p})}/></div>
  {ms("view")&&<ViewSettings ui={ui} onSave={saveUi} isAdmin={user?.id==="239d3941-68b8-4f7d-b058-f1a87f861143"}/>}
  {ms("push")&&<div style={{marginTop:apple?0:20}}><PushSetup user={user}/></div>}
  {ms("mail")&&<MailReceiptsSetup user={user}/>}
  {ms("lessons")&&<LessonsPanel user={user}/>}
  {ms("sub")&&<Subscription user={user}/>}
  {ms("ai")&&<AiUsage user={user}/>}
  {ms("ai")&&user?.id==="239d3941-68b8-4f7d-b058-f1a87f861143"&&<FeedbackAdmin/>}
  <div hidden={!ms("account")}>
  <h2>Пароль для Face ID</h2>
  <p className="muted" style={{fontSize:14}}>Натисни в поле нижче — iPhone / Mac запропонує «Надійний пароль». Погодься і натисни «Зберегти». Пароль сам збережеться в iCloud, і далі при вході Face ID / Touch ID підставлятиме його сам.</p>
  <form onSubmit={e=>{e.preventDefault();updatePassword()}}>
    <input type="email" name="username" autoComplete="username" value={user?.email||""} readOnly hidden/>
    <label>
      Новий пароль
      <input
        type="password"
        name="new-password"
        autoComplete="new-password"
        value={newPassword}
        onChange={e=>setNewPassword(e.target.value)}
        placeholder="Торкнись — iPhone запропонує пароль"
      />
    </label>

    <button
      type="submit"
      className="primary full"
      disabled={authLoading}
    >
      {authLoading?"Please wait…":"Зберегти пароль в iCloud"}
    </button>
  </form>

  <button
    className="secondary full"
    onClick={signOut}
    style={{marginTop:10}}
  >
    Sign out
  </button>
  </div>
</div>}
</section>}
  </main>
  {apple?<nav className="noPrint" style={{gridTemplateColumns:"repeat(5,1fr)"}}>{APPLE_TABS.map(t=><button key={t.k} className={screen===t.to?"active":""} onClick={()=>{if(t.k==="more")setMoreSec("");setScreen(t.to)}} style={{position:"relative"}}><NavIcon k={t.k==="pay"?"folder":t.k}/>{t.k==="pay"&&inbox.total>0&&<i style={{position:"absolute",top:0,right:"calc(50% - 22px)",minWidth:18,height:18,padding:"0 5px",borderRadius:9,background:"#ff3b30",color:"#fff",fontSize:11,fontStyle:"normal",fontWeight:700,lineHeight:"18px"}}>{inbox.total}</i>}<span>{t.label}</span></button>)}</nav>:
  <nav className="noPrint" style={{gridTemplateColumns:`repeat(${ui.tabs.length},1fr)`}}>{ui.tabs.map(k=>{const t=TABS.find(x=>x.k===k)!;return <button key={k} className={screen===k?"active":""} onClick={()=>setScreen(k)} style={{position:"relative"}}>{biz?<NavIcon k={k}/>:t.icon}{k==="pay"&&inbox.total>0&&<i style={{position:"absolute",top:0,right:"calc(50% - 22px)",minWidth:18,height:18,padding:"0 5px",borderRadius:9,background:"#d92d20",color:"#fff",fontSize:11,fontStyle:"normal",fontWeight:800,lineHeight:"18px"}}>{inbox.total}</i>}<span>{t.label}</span></button>})}</nav>}
 </div>
}
