import type { GeoRecord } from "./geo/migrate/record";
import {parseLength} from "./geometry/units";
import {measureRoom} from "./geometry/measure";
// Огляд об'єкта: кімнати з розмірами в дюймах (з дробами), фото, нотатки, AI-план робіт.
export type Opening={id:string;name:string;w:string;h:string;count:number;/** стіна A/B/C/D на ескізі */wall?:string;/** двері: всередину/назовні */swing?:"in"|"out";/** петлі: ліворуч/праворуч (дивлячись з кімнати) */hinge?:"left"|"right";/** положення на стіні 0..1 */t?:number;/** вікно: низ над підлогою, дюйми (зі скану) */sill?:number;/** геометричне ядро: стіна за її сталим ID і точне місце від початку стіни, дюйми (нова модель прорізів) */wallId?:string;at?:number;/** геометричне ядро: старий проріз, який треба перевірити власнику (причина) */review?:string};
/** сантехніка й обладнання на плані */
export type Fixture={id:string;type:string;wall:string;/** душ без власного скла (скло/двері намальовані окремо стінами) */noGlass?:boolean;/** 0..1 вздовж стіни */t:number;w:number;d:number;label?:string;fromPhoto?:boolean;/** зі LiDAR-скану (точне положення) */fromScan?:boolean;/** варіант 3D-моделі (див. FIXTURE_MODELS) */model?:string;/** висота предмета, дюйми (зі скану) */h?:number;/** низ над підлогою, дюйми (навісні: ТВ, шафки) */y?:number;/** відступ від стіни в кімнату, дюйми (окремостоячі: диван посеред кімнати, килим) */off?:number};
export const FIXTURES:Record<string,{name:string;w:number;d:number}>={
  toilet:{name:"Унітаз",w:20,d:28},vanity:{name:"Умивальник / тумба",w:30,d:21},sink:{name:"Раковина",w:20,d:18},tub:{name:"Ванна",w:60,d:30},shower:{name:"Душ",w:36,d:36},
  washer:{name:"Пральна",w:27,d:30},dryer:{name:"Сушка",w:27,d:30},fan:{name:"Вентилятор",w:12,d:12},light:{name:"Світильник",w:10,d:10},heater:{name:"Радіатор",w:24,d:6},cabinet:{name:"Шафа",w:36,d:24},mirror:{name:"Дзеркало",w:24,d:2},vanityLight:{name:"Світло над дзеркалом",w:30,d:5},towelBar:{name:"Тримач рушників",w:24,d:3},washerPan:{name:"Піддон під пральку",w:32,d:30},steamGen:{name:"Парогенератор",w:16,d:9},linen:{name:"Шафа для білизни",w:18,d:16},other:{name:"Інше",w:24,d:24},
};
export type SurveyPhoto={id:string;path?:string;dataUrl?:string;/** кадр зі сканера: на яку стіну дивився телефон (точно, з LiDAR) і звідки */view?:{facing:string;x:number;y:number;ang:number}};
export type PlanTask={name:string;qty:number;unit:string;basis:string;note?:string};
export type RoomPlan={summary:string;condition:string;tasks:PlanTask[];questions:string[];en?:{summary:string;tasks:PlanTask[]};createdAt:string;seen?:{type:string;wall:string;t:number;style?:string;note:string}[];floorTile?:{w:number;h:number}|null};
/** додаткова ділянка нестандартної кімнати: ніша/виступ (додати) або вирізаний кут (відняти). depth — глибина від стіни */
export type Part={id:string;name:string;kind:"add"|"cut";length:string;depth:string;/** ніша: стіна A–D; виріз: кут AB/BC/CD/DA */wall?:string;/** ніша: start|middle|end */pos?:string};
/** внутрішня стіна / перестінок: відрізок у дюймах у координатах плану (0,0 — кут A/D), th — товщина */
export type InnerWall={id:string;x1:number;y1:number;x2:number;y2:number;th?:number;/** висота стінки (низька/половинна), якщо не до стелі */h?:number;/** над стінкою скло до стелі */glassTop?:boolean;/** уся «стіна» — скло: глуха панель або скляні двері */glass?:"panel"|"door";/** підпис (видно клієнту в 3D) */label?:string;/** дверцята/люк обслуговування на одній зі сторін (1/-1) */access?:1|-1;/** плаваюча лавка/полиця: товщина плити (дюйми), під нею порожньо; h — висота верху */float?:number;/** ніша в стіні: at — від початку стіни (x1,y1) до лівого краю, y — від підлоги до низу, side — з якого боку стіни (1/-1), shelves — к-сть полиць */niche?:{at:number;w:number;h:number;y:number;side:1|-1;shelves?:number};/** 🚪 двері в стіні: at — від початку стіни (x1,y1) до краю прорізу, w×h — проріз */door?:{at:number;w:number;h:number}};
/** багаторівнева стеля (tray): восьмигранники від центру (cx,cy); w — уздовж x, h — уздовж y, up — на скільки вище основної стелі */
export type TrayCeiling={cx:number;cy:number;tiers:{w:number;h:number;up:number}[];label?:string};
/** восьмигранник: зрізи кутів як у правильного восьмигранника ширини min(w,h) */
export function octagonPts(cx:number,cy:number,w:number,h:number):[number,number][]{const c=Math.min(w,h)/(2+Math.SQRT2);const x0=cx-w/2,x1=cx+w/2,y0=cy-h/2,y1=cy+h/2;return [[x0+c,y0],[x1-c,y0],[x1,y0+c],[x1,y1-c],[x1-c,y1],[x0+c,y1],[x0,y1-c],[x0,y0+c]]}
export type Room={id:string;walls?:InnerWall[];ceiling?:TrayCeiling;name:string;length:string;width:string;height:string;/** ✏️ контур, намальований пальцем: вершини в дюймах (0,0 — верхній лівий кут), за годинниковою. Діє, поки довжина й ширина не змінені вручну. */outline?:{pts:[number,number][];/** стабільні ID стін контуру (геометричне ядро), по одному на стіну */ids?:string[]};/** 📐 креслення: місце кімнати на спільному полотні поверху (дюйми) */floorPos?:{x:number;y:number};/** 📐 замки стін контуру: H — горизонтальна, V — вертикальна, "" — вільна */locks?:(""|"H"|"V")[];openings:Opening[];photos:SurveyPhoto[];notes:string;plan?:RoomPlan;parts?:Part[];fixtures?:Fixture[];/** плитка на підлозі з фото, дюйми */floorTile?:{w:number;h:number}|null;/** фотореалістичні рендери (AI) */renders?:SurveyPhoto[];/** побажання до рендеру: плитка, кольори, стиль */renderWish?:string;/** 🧱 плитка для 3D (фото + розмір): підлога, душ/ванна */tiles?:import("./tiles").RoomTiles;/** кольори з фото (hex): стіни, підлога, тумба */look?:{wall?:string;floor?:string;vanity?:string};/** 3D-скан (хмара точок LiDAR, файл .qcpc у сховищі) + перетворення ARKit → кімната */scanCloud?:{path:string;n:number;th:number;minX:number;minZ:number;floorY:number};/** 3D-фото: сітка LiDAR (.qcms) + ключові кадри з позою камери (ARKit) — текстурована кімната */scanMesh?:{path:string;frames:ScanFrame[];th:number;minX:number;minZ:number;floorY:number};/** геометричне ядро, етап B: канонічна геометрія поруч зі старими полями; оригінал не змінюється, без цього поля кімната — точно така, як була */geo?:GeoRecord};
export type ScanFrame={path:string;T:number[];fx:number;fy:number;cx:number;cy:number;w:number;h:number};
export type Survey={id:string;date:string;title:string;address?:string;rooms:Room[];notes:string;createdAt:string;updatedAt:string;estimateId?:string};

// "70", "7 3/4", "7-3/4", "7 15/16", "70.5", "5' 3 1/2\"" → дюйми. The grammar lives in the geometry engine
// (lib/geometry/units.ts, exact); this is that value rounded to 1/10 000", exactly as before.
export function parseInches(s:string):number|null{
  const v=parseLength(s);
  return v===null?null:Math.round(v*10000)/10000;
}
export const inchesToFt=(i:number)=>Math.round(i/12*100)/100;
export function fmtInches(i:number|null):string{
  if(i===null)return "";
  i=Math.round(i*16)/16;const ft=Math.floor(i/12),rest=i-ft*12;
  const whole=Math.floor(rest),fr=rest-whole;
  const frs=fr?` ${Math.round(fr*16)}/16`.replace(/ (\d+)\/16/,(_,n)=>{let a=Number(n),b=16;while(a%2===0&&b>1){a/=2;b/=2}return ` ${a}/${b}`}):"";
  return ft?`${ft}' ${whole}${frs}"`:`${whole}${frs}"`;
}

const r1=(n:number)=>Math.round(n*10)/10;
// Площі кімнати для екранів і AI: формули — у геометричному ядрі (lib/geometry/measure.ts, точно, без округлення);
// тут — той самий результат, округлений до 0.1 sq ft, як було завжди (parseInches — та сама точність, що й раніше).
export function roomAreas(r:Room){
  const m=measureRoom(r,parseInches);
  const wallsByWall:Record<string,{lengthIn:number;grossSqft:number;openingsSqft:number;netSqft:number;openings:string[];fixtures:string[]}>={};
  for(const [k,w] of Object.entries(m.wallsByWall))wallsByWall[k]={lengthIn:w.lengthIn,grossSqft:r1(w.grossSqft),openingsSqft:r1(w.openingsSqft),netSqft:r1(w.netSqft),openings:w.openings,fixtures:w.fixtures};
  const floor=m.floorSqft,walls=m.wallsNetSqft,wallsGross=m.wallsGrossSqft,perimIn=m.perimeterIn;
  const perimeter=perimIn!==null?perimIn/12:null;
  return {
    wallsByWall,
    floorSqft:floor!==null?r1(floor):null,ceilingSqft:floor!==null?r1(floor):null,
    wallsSqft:walls!==null?r1(walls):null,wallsGrossSqft:wallsGross!==null?r1(wallsGross):null,
    openingsSqft:r1(m.openingsSqft),innerWallsSqft:r1(m.innerWallsSqft),perimeterFt:perimeter!==null?r1(perimeter):null,
    lengthFt:m.lengthIn!==null?inchesToFt(m.lengthIn):null,widthFt:m.widthIn!==null?inchesToFt(m.widthIn):null,heightFt:m.heightIn!==null?inchesToFt(m.heightIn):null,
  };
}
export const newRoom=(name=""):Room=>({id:crypto.randomUUID(),name,length:"",width:"",height:"96",openings:[],photos:[],notes:""});
export const newSurvey=(address?:string):Survey=>({id:crypto.randomUUID(),date:new Date().toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"}),title:"Огляд "+new Date().toLocaleDateString("uk-UA"),address,rooms:[newRoom("Кімната 1")],notes:"",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
export const DOOR={name:"Двері",w:"32",h:"80"},WINDOW={name:"Вікно",w:"36",h:"48"};

// текст для калькулятора: кімнати з площами й планом робіт
export function surveyToPrompt(s:Survey):string{
  const lines:string[]=[];
  for(const r of s.rooms){
    const a=roomAreas(r);
    const dims=[a.lengthFt!==null?`${a.lengthFt} ft`:null,a.widthFt!==null?`${a.widthFt} ft`:null,a.heightFt!==null?`висота ${a.heightFt} ft`:null].filter(Boolean).join(" × ");
    const areas=[a.floorSqft!==null?`підлога ${a.floorSqft} sq ft`:null,a.wallsSqft!==null?`стіни ${a.wallsSqft} sq ft (без прорізів)`:null,a.ceilingSqft!==null?`стеля ${a.ceilingSqft} sq ft`:null,a.perimeterFt!==null?`периметр ${a.perimeterFt} lin ft`:null].filter(Boolean).join(", ");
    lines.push(`${r.name||"Кімната"}${dims?` (${dims})`:""}${areas?`: ${areas}`:""}.`);
    if(r.plan?.tasks?.length)lines.push("Роботи: "+r.plan.tasks.map(t=>`${t.name} — ${t.qty} ${t.unit}${t.note?` (${t.note})`:""}`).join("; ")+".");
    else if(r.notes.trim())lines.push("Треба: "+r.notes.trim());
  }
  if(s.notes.trim())lines.push("Загалом: "+s.notes.trim());
  return lines.join("\n");
}

/** Варіанти 3D-моделей (Kenney Furniture Kit, /public/models). Перший — за замовчуванням. h — висота, дюйми; y — низ над підлогою (для навісних); ceiling — під стелю. */
// перші варіанти (id "m-…", file:"") — сучасні моделі з коду (components/Modern3D); далі — класичні Kenney GLB
export const FIXTURE_MODELS:Record<string,{id:string;name:string;file:string;h:number;y?:number;ceiling?:boolean}[]>={
  toilet:[{id:"m-one",name:"Моноблок (сучасний)",file:"",h:28},{id:"m-hung",name:"Підвісний з інсталяцією",file:"",h:17},{id:"toilet",name:"Класичний",file:"toilet.glb",h:30}],
  vanity:[{id:"m-float",name:"Підвісна тумба",file:"",h:34},{id:"m-vessel",name:"Підвісна + накладна раковина",file:"",h:39},{id:"m-floor",name:"Тумба на ніжках",file:"",h:34},{id:"vanityDrawer",name:"Класична тумба",file:"bathroomCabinetDrawer.glb",h:34},{id:"sinkSquare",name:"Класичний підвісний",file:"bathroomSinkSquare.glb",h:34},{id:"pedestal",name:"На п'єдесталі",file:"bathroomSink.glb",h:34}],
  sink:[{id:"m-wallsink",name:"Підвісна раковина (сучасна)",file:"",h:34},{id:"pedestal",name:"На п'єдесталі",file:"bathroomSink.glb",h:34},{id:"sinkSquare",name:"Класичний підвісний",file:"bathroomSinkSquare.glb",h:34},{id:"vanityDrawer",name:"Класична тумба",file:"bathroomCabinetDrawer.glb",h:34}],
  tub:[{id:"m-alcove",name:"Вбудована (сучасна)",file:"",h:20},{id:"m-free",name:"Окремостояча",file:"",h:22},{id:"tub",name:"Класична",file:"bathtub.glb",h:20}],
  shower:[{id:"m-walk",name:"Walk-in, скло",file:"",h:80},{id:"m-door",name:"Скляні двері",file:"",h:80},{id:"showerSquare",name:"Класичний квадратний",file:"shower.glb",h:80},{id:"showerRound",name:"Кутовий заокруглений",file:"showerRound.glb",h:80}],
  washer:[{id:"m-washer",name:"Пральна (сучасна)",file:"",h:36},{id:"m-stack",name:"Пральна + сушка (стовпчик)",file:"",h:73},{id:"washer",name:"Класична",file:"washer.glb",h:36},{id:"stacked",name:"Класичний стовпчик",file:"washerDryerStacked.glb",h:72}],
  dryer:[{id:"m-dryer",name:"Сушка (сучасна)",file:"",h:36},{id:"dryer",name:"Класична",file:"dryer.glb",h:36}],
  cabinet:[{id:"m-base",name:"Нижня шафа",file:"",h:36},{id:"m-upper",name:"Навісна шафа",file:"",h:30,y:54},{id:"m-tall",name:"Пенал",file:"",h:84},{id:"base",name:"Класична нижня",file:"kitchenCabinet.glb",h:36},{id:"upper",name:"Класична навісна",file:"kitchenCabinetUpper.glb",h:30,y:54},{id:"tall",name:"Пенал з дзеркалом",file:"bathroomCabinet.glb",h:72},{id:"mirror",name:"Дзеркальна шафка",file:"bathroomMirror.glb",h:30,y:42}],
  light:[{id:"m-disk",name:"LED-панель",file:"",h:2,ceiling:true},{id:"m-pendant",name:"Підвісний",file:"",h:25,ceiling:true},{id:"light",name:"Класичний",file:"lampSquareCeiling.glb",h:10,ceiling:true}],
  // file:"" — малюється кодом (Room3D / Modern3D), не GLB
  mirror:[{id:"m-roundled",name:"Кругле з LED",file:"",h:28,y:40},{id:"m-rectled",name:"Прямокутне з LED",file:"",h:32,y:38},{id:"m-roundblack",name:"Кругле, чорна рамка",file:"",h:26,y:42},{id:"round",name:"Кругле просте",file:"",h:24,y:42},{id:"rect",name:"Прямокутне просте",file:"",h:30,y:40},{id:"framed",name:"В рамі (шафка)",file:"bathroomMirror.glb",h:30,y:40}],
  vanityLight:[{id:"m-linear",name:"LED-лінія",file:"",h:3,y:76},{id:"m-globes",name:"Бра-кулі (латунь)",file:"",h:8,y:72},{id:"bar4",name:"4 плафони",file:"",h:8,y:72},{id:"bar3",name:"3 плафони",file:"",h:8,y:72},{id:"bar2",name:"2 плафони",file:"",h:8,y:72}],
  towelBar:[{id:"m-bar",name:"Планка, чорна",file:"",h:2,y:48},{id:"m-ring",name:"Кільце, чорне",file:"",h:8,y:48},{id:"bar",name:"Планка, хром",file:"",h:2,y:48},{id:"ring",name:"Кільце, хром",file:"",h:8,y:48}],
  fan:[{id:"m-fan",name:"Вентилятор з LED",file:"",h:10,ceiling:true},{id:"fan",name:"Класичний",file:"ceilingFan.glb",h:10,ceiling:true}],
  heater:[{id:"m-panel",name:"Панельний радіатор",file:"",h:24}],
};
export function fixtureModel(type:string,model?:string){const v=FIXTURE_MODELS[type];if(!v)return null;return v.find(x=>x.id===model)||v[0]}
