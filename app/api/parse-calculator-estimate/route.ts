import OpenAI from "openai";
import {redact} from "@/lib/redact";
import {aiGuard,isAdmin} from "@/lib/aiGuard";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {calcDefaults} from "@/lib/calcPricing";
import {getLessons,lessonsPrompt} from "@/lib/lessons";
import {NextRequest,NextResponse} from "next/server";
import {applyBathroomMeasurements,calculateBathroomAreas} from "@/lib/bathroomGeometry";
import {applyCustomerSupplied} from "@/lib/customerSupplied";

type CalcTaskLite={
  id:string;
  name:string;
  category:string;
  unit:"each"|"sqft"|"hour"|"linear_ft"|"room";
  notes?:string;
};

export const runtime="nodejs";

// Reused, unchanged from /api/parse-estimate: guards that keep the
// deterministic room-paint math from misfiring on inches or on
// furniture-scale jobs (closets, cabinets, shelving, vanities).
const INCH_UNIT_RE = /\binch\w*|дюйм\w*|інч\w*|"/i;
const FOOT_UNIT_RE = /\bft\b|\bfoot\b|\bfeet\b|фут\w*/i;
const FURNITURE_SCALE_RE =
  /шаф\w*|клозет\w*|closet\w*|тумбоч\w*|cabinet\w*|полиц\w*|shelf\w*|shelves|wardrobe\w*|гардероб\w*|vanity/i;
const EXCLUDES_CEILING_RE =
  /without\s+(?:the\s+)?ceiling|no\s+ceiling|без\s+стел\w*|стел\w*\s+не\s+(?:фарбувати|потрібно|треба)/i;

function isInchesContext(normalized: string): boolean {
  return INCH_UNIT_RE.test(normalized) && !FOOT_UNIT_RE.test(normalized);
}

// AI інколи ставить CUSTOM, хоча опис — це точна назва роботи з прайсу; повертаємо id,
// інакше рядок втрачає матеріали й оздоблення.
function remapCustomByName(result:any,tasks:{id:string;name:string}[]){
  const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9а-яіїєґ]+/g," ").trim();
  const byName=new Map(tasks.map(t=>[norm(t.name),t.id]));
  for(const it of result?.items||[]){
    if(it.taskId!=="CUSTOM")continue;
    const id=byName.get(norm(String(it.description||"")));
    if(id)it.taskId=id;
  }
}

// AI інколи повторює ту саму площу двічі («Remove Wallpaper 258» ×2). Для sq ft / lin ft
// однаковий рядок — це дубль; штучні позиції (дві ніші по 1 each) не чіпаємо.
function dropDuplicateAreas(result:any){
  const seen=new Set<string>();
  result.items=(result?.items||[]).filter((it:any)=>{
    if(!/^(sqft|linear_ft)$/.test(String(it.unit))||/^(br|kp)_/.test(String(it.taskId)))return true;
    const k=`${it.taskId}|${Number(it.quantity)}`;
    if(seen.has(k))return false;
    seen.add(k);return true;
  });
}

// Ціну власника беремо лише якщо це число справді є в тексті — AI не може її вигадати.
function keepOnlyStatedPrices(result:any,text:string){
  // скільки разів кожне число є в тексті: «$14» двічі — дві позиції по $14; «$120» один раз — одна позиція
  const left=new Map<number,number>();
  for(const n of text.replace(/(\d),(\d{3})/g,"$1$2").match(/\d+(?:[.,]\d+)?/g)||[]){const v=Number(n.replace(",","."));left.set(v,(left.get(v)||0)+1)}
  for(const it of result?.items||[]){
    const p=Number(it.statedPrice);
    if(!(p>0)||(it.statedPriceType!=="per_unit"&&it.statedPriceType!=="total")){it.statedPrice=null;it.statedPriceType=null}
    else if(!left.has(p)){it.statedPrice=null;it.statedPriceType=null}
    else if((left.get(p)||0)>0)left.set(p,(left.get(p)||0)-1);
    // одну суму AI розбив на кілька рядків (двері + наличник за $120) — праця вже в першому рядку
    else if(it.statedPriceType==="total"){it.statedPrice=0;it.includedInStated=true}
    else{it.statedPrice=null;it.statedPriceType=null}
    if(typeof it.note==="string")it.note=it.note.replace(/\s*\(?(price|quoted|agreed)[^.;)]*\$\s?\d[\d,.]*[^.;)]*\)?[.;]?/gi,"").trim().replace(/^./,(c:string)=>c.toUpperCase())||null;
    if(typeof it.note==="string")it.note=it.note.replace(/[;,]?\s*\b(?:(?:owner|customer|client)[- ])?stated(?: price| total)?(?: by (?:the )?(?:owner|customer|client))?\b\.?/gi,"").replace(/[;,]\s*(?:customer|client|owner)\s*$/i,"").trim().replace(/[;,]$/,"")||null;
    if(typeof it.note==="string"&&/^(?:labor|labour)(?:\s+only)?\.?$/i.test(it.note.trim()))it.note=null;
  }
}

function isFurnitureScale(normalized: string): boolean {
  return FURNITURE_SCALE_RE.test(normalized);
}

type RoomCalculation = {
  wallNet: number;
  ceiling: number;
  excludesCeiling: boolean;
  note: string;
};

function calculateRoomAreas(text: string): RoomCalculation | null {
  const normalized = text
    .toLowerCase()
    .replace(/,/g, ".")
    .replace(/[×х]/g, "x");

  if (isFurnitureScale(normalized)) return null;

  const roomMatch =
    normalized.match(/(\d+(?:\.\d+)?)\s*(?:x|на|by)\s*(\d+(?:\.\d+)?)/i);

  const heightMatch =
    normalized.match(/(?:height|ceiling\w*|висот\w*|стел\w*)\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)/i) ||
    normalized.match(/(\d+(?:\.\d+)?)\s*(?:ft|feet|фут\w*|in|inch\w*|дюйм\w*)?\s*(?:height|ceiling\w*|висот\w*|стел\w*)/i) ||
    normalized.match(/(?:height|ceiling\w*|висот\w*|стел\w*)[^0-9]{0,15}(\d+(?:\.\d+)?)(?!\s*(?:x|на|by|\.?\d))/i);

  if (!roomMatch || !heightMatch) return null;

  const unitDivisor = isInchesContext(normalized) ? 12 : 1;
  const length = Number(roomMatch[1]) / unitDivisor;
  const width = Number(roomMatch[2]) / unitDivisor;
  const height = Number(heightMatch[1]) / unitDivisor;

  if (![length, width, height].every(Number.isFinite)) return null;

  const wallGross = 2 * (length + width) * height;
  const ceiling = length * width;

  let openings = 0;
  const openingDetails: string[] = [];

  const doorMatch = normalized.match(
    /(\d+)\s*(?:door\w*|двер\w*)[^0-9]{0,20}(\d+(?:\.\d+)?)\s*(?:x|на|by)\s*(\d+(?:\.\d+)?)/i
  );
  if (doorMatch) {
    const count = Number(doorMatch[1]);
    const area = count * (Number(doorMatch[2]) / unitDivisor) * (Number(doorMatch[3]) / unitDivisor);
    openings += area;
    openingDetails.push(`doors: ${area} sq ft`);
  }

  const windowMatch = normalized.match(
    /(\d+)\s*(?:window\w*|вік\w*)[^0-9]{0,20}(\d+(?:\.\d+)?)\s*(?:x|на|by)\s*(\d+(?:\.\d+)?)/i
  );
  if (windowMatch) {
    const count = Number(windowMatch[1]);
    const area = count * (Number(windowMatch[2]) / unitDivisor) * (Number(windowMatch[3]) / unitDivisor);
    openings += area;
    openingDetails.push(`windows: ${area} sq ft`);
  }

  const wallNet = Math.max(0, wallGross - openings);

  return {
    wallNet,
    ceiling,
    excludesCeiling: EXCLUDES_CEILING_RE.test(normalized),
    note:
      `Verified calculation: gross walls ${wallGross} sq ft` +
      (openingDetails.length ? `; ${openingDetails.join("; ")}` : "") +
      `; net walls ${wallNet} sq ft; ceiling ${ceiling} sq ft.`,
  };
}

// Maps the geometry above onto the calculator's own catalog IDs
// (paint_walls_sqft is priced per actual wall sq ft, unlike the flat-rate
// QuoteCraftAI catalog which only has a per-floor-area room rate).
function applyCalcMeasurements(result: any, text: string) {
  const room = calculateRoomAreas(text);
  if (!room || !Array.isArray(result?.items)) return result;

  const normalized = text.toLowerCase();
  const wantsCeiling = /ceiling|стел/.test(normalized) && !room.excludesCeiling;
  const wantsWalls = /wall|стін|кімнат|room|paint|фарб/.test(normalized);

  if (wantsWalls) {
    result.items = result.items.filter((item: any) => {
      const value = `${item?.taskId ?? ""} ${item?.description ?? ""} ${item?.note ?? ""}`.toLowerCase();
      const isCeiling = /ceiling|стел/.test(value);
      const isPainting = /paint|painting|фарб|interior.*wall|wall.*interior/.test(value);
      return isCeiling || !isPainting;
    });

    result.items.unshift({
      taskId: "paint_walls_sqft",
      description: "Paint walls",
      quantity: room.wallNet,
      unit: "sqft",
      difficulty: "standard",
      note: room.note,
      confidence: 1
    });
  }

  if (wantsCeiling) {
    result.items = result.items.filter((item: any) => {
      const value = `${item?.taskId ?? ""} ${item?.description ?? ""}`.toLowerCase();
      return !/paint_ceiling|paint.*ceiling|ceiling.*paint|фарб.*стел|стел.*фарб/.test(value);
    });

    result.items.push({
      taskId: "paint_ceiling_sqft",
      description: "Paint ceiling",
      quantity: room.ceiling,
      unit: "sqft",
      difficulty: "standard",
      note: `Verified ceiling area: ${room.ceiling} sq ft.`,
      confidence: 1
    });
  }

  return result;
}

// AI інколи бере ванні пакети (br_) для кухні чи кімнати. Якщо в тексті немає нічого про ванну —
// переносимо такі рядки на кухонні/звичайні і прибираємо ванні «додатки».
const BR_TO_PLAIN:Record<string,string>={br_floor_tile_sqft:"kp_floor_tile_sqft",br_cement_board_floor_sqft:"cement_board_install_sqft",br_floor_prep:"wood_subfloor_prep_sqft",br_floor_leveling_sqft:"floor_leveling_sqft",br_paint_sqft:"paint_walls_sqft",br_trim:"baseboard_install"};
// «поріг до ванної», «двері ванної» на кухні — це не ремонт ванної
const BATH_MENTION_RE=/\b(?:to|into|at|near|by|from|toward)\s+(?:the\s+)?(?:bath\w*|powder room)|\bbath\w*\s+(?:door\w*|threshold|entry|entrance|transition)|(?:до|біля|від|у|в)\s+ванн\w*|двер\w*\s+(?:у\s+|в\s+|до\s+)?ванн\w*/gi;
// ванна = є сантехніка ванної, або слово «ванна» без кухні (а не просто «поріг до ванної»)
const BATH_FIXTURE_RE=/shower|\btub\b|bathtub|toilet|vanity|powder room|душ|унітаз|туалет|санвуз/i;
function isBathroomJob(text:string){
  if(BATH_FIXTURE_RE.test(text))return true;
  return /\bbath|ванн/i.test(text.replace(BATH_MENTION_RE," "))&&!/kitchen|кухн/i.test(text);
}
function notBathroomGuard(result:any,text:string){
  if(!Array.isArray(result?.items)||isBathroomJob(text))return;
  const ids=()=>result.items.map((i:any)=>String(i?.taskId||""));
  // площа підлоги цієї роботи — для пакетних «за кімнату» позицій, що стають «за sq ft»
  const floorArea=Math.max(0,...result.items.filter((i:any)=>/floor_tile_sqft|uncoupling_membrane_sqft|floor_demo/.test(String(i?.taskId||""))).map((i:any)=>Number(i.quantity)||0));
  result.items.forEach((i:any)=>{
    const from=String(i?.taskId||""),t=BR_TO_PLAIN[from];if(!t)return;
    i.taskId=t;
    if(/_sqft$/.test(t)&&!/_sqft$/.test(from)&&Number(i.quantity)<=1&&floorArea>1){i.quantity=floorArea;i.unit="sqft";}
  });
  // плінтус «зняти і поставити назад» уже є — ванний «встановити і пофарбувати» зайвий
  if(ids().includes("baseboard_reinstall_linear_ft"))result.items=result.items.filter((i:any)=>!/^(br_baseboard_install_paint|baseboard_install)$/.test(String(i?.taskId||"")));
}

export async function POST(request:NextRequest){
  const _ai=await aiGuard(request,"parse-calculator-estimate",0.01);if(!_ai.ok)return _ai.res;
  try{
    if(!process.env.OPENAI_API_KEY){
      return NextResponse.json(
        {error:"OPENAI_API_KEY is not configured in Vercel."},
        {status:503}
      );
    }

    const body=await request.json();
    const text=String(body?.text||"").trim();
    let tasks=(Array.isArray(body?.tasks)?body.tasks:[]) as CalcTaskLite[];
    // 🧪 Перевірка точності (лише власник програми): каталог будується на сервері, модель можна вибрати
    const admin=isAdmin(_ai.userId);
    const benchModel=admin&&typeof body?.model==="string"&&/^(gpt-[\w.-]+|o\d[\w-]*|claude-[\w.-]+)$/.test(body.model)?body.model:"";
    if(admin&&body?.bench&&!tasks.length){
      const {data:pr}=await supabaseAdmin.from("user_prices").select("prices_data").eq("user_id",_ai.userId).maybeSingle();
      const own=(((pr as any)?.prices_data)||[]) as any[];
      const ids=new Set(calcDefaults.map(t=>t.id));
      tasks=[...calcDefaults.map(t=>({id:t.id,name:t.name,category:t.category,unit:t.unit as CalcTaskLite["unit"],notes:t.notes||""})),
        ...own.filter(p=>p?.id&&!ids.has(p.id)).map(p=>({id:String(p.id),name:String(p.name||p.id),category:String(p.category||"Custom"),unit:(["each","sqft","hour","linear_ft","room"].includes(p.unit)?p.unit:"each") as CalcTaskLite["unit"],notes:""}))];
    }

    if(!text){
      return NextResponse.json({error:"Job description is empty."},{status:400});
    }
    if(!tasks.length){
      return NextResponse.json({error:"Pricing catalog is empty."},{status:400});
    }

    const taskIds=tasks.map(t=>t.id);
    const catalog=tasks.map(t=>({
      taskId:t.id,
      name:t.name,
      category:t.category,
      defaultUnit:t.unit,
      notes:t.notes||""
    }));

    const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY});
    const model=benchModel||process.env.OPENAI_MODEL||"gpt-4.1-mini";
    const rules=await getLessons(_ai.userId,30);const rulesText=lessonsPrompt(rules,"generate");

    const req:any={
      model,
      temperature:0,
      messages:[
        {
          role:"system",
          content:[
            "You convert informal contractor job descriptions into structured labor/material estimate line items.",
            "The user may speak Ukrainian, English, Russian, mixed language, use slang, omit punctuation, or dictate several jobs in one sentence.",
            "Separate every distinct action into its own item.",
            "Attach every number only to the job it describes.",
            "Square footage must never become the count of a faucet, fan, toilet, vanity, door, or fixture.",
            "For fixtures with no explicit count, quantity is 1.",
            "Never invent a price. Select a taskId from the supplied catalog or use CUSTOM.",
            "Return concise professional English descriptions.",
            "Preserve uncertain details in note and lower confidence.",
            "Do not combine separate areas unless the speaker clearly describes one continuous job.",
            "DIFFICULTY: every item needs a difficulty of basic, standard, or difficult. Default to standard unless the speaker's own words justify otherwise — cramped, tight, awkward access, custom/built-in work, or an unusually complicated layout is difficult; a plain, quick, straightforward swap or install is basic.",
            "OWNER'S STATED PRICES: when the speaker states his own labor price for a job (\"walls at $14\", \"по 14 доларів\", \"door for $120\", \"за 680\"), put that number in statedPrice and set statedPriceType to per_unit (price per sq ft / lin ft / each / hour) or total (lump sum for the whole line). Otherwise statedPrice and statedPriceType are null. Never invent a price and never copy a price into description or note. When one stated price covers several jobs (\"skim coat and paint the ceiling at $8\"), return ONE item for it with that price and do not add separate items for the other jobs it covers. A stated price is labor only; materials and finish are still priced from the list. A stated price never makes an item CUSTOM: always use the matching taskId from the list. Do not write \"Labor\" or the price in note.",
            "OPTIONAL ITEMS: set optional=true only when the speaker says the job is optional, only if needed, if the customer decides/wants, maybe, possibly, or as an option (\"optional: skim coat if walls are damaged\", \"if she wants, add a pendant light\"). Everything else is optional=false.",
            "FLOORS: removing hardwood / wood flooring is kp_floor_demo_wood_sqft (not general demolition). Preparing or leveling a WOOD subfloor after flooring removal is wood_subfloor_prep_sqft — use floor_leveling_sqft (self-leveling compound) only when the speaker explicitly says self-leveling / leveling compound / pour. A Ditra / uncoupling membrane is uncoupling_membrane_sqft. Moving the range, refrigerator and dishwasher out and back for flooring is appliances_move_reinstall_each (quantity 1 for the whole set), not move furniture. Removing and reinstalling the existing baseboard is baseboard_reinstall_linear_ft (one line, not remove + new install). Cutting a door bottom for a new floor height is door_bottom_trim_each, not door removal. Doorway thresholds are floor_transition_each. Floor tile in a kitchen, dining room, hallway, closet or any room that is not a bathroom is kp_floor_tile_sqft (kitchen / kitchen + adjoining rooms) or floor_tile_sqft — never a br_ (bathroom) item. Never use br_ items unless the job is in a bathroom. Add only the lines the speaker listed: when baseboard is removed and reinstalled, do not also add a baseboard install or paint item.",
            "WALLS AND NICHES: hanging new wallpaper is wallpaper_install_sqft (never wallpaper_remove_sqft); priming walls before wallpaper is wall_prime_sqft (not painting); a recessed niche in a regular wall (above a toilet or vanity, for art or decor) is wall_niche_drywall_each — shower niches are only for showers; a single wall shelf is shelf_install_each, not an accessories set.",
            "CUSTOMER-SUPPLIED ITEMS: never write supplied, customer-supplied or provided by customer in a description or note unless the speaker explicitly said the customer buys or supplies that item. The estimate prices basic finish materials separately.",
            "PACKAGE RATES: items whose id starts with br_ (category \"Ванна: повний ремонт\") or kp_ (category \"Кухня: повний ремонт\") are the owner's package rates for a full or major bathroom or kitchen remodel (tile demo, shower rebuild, tub or shower replacement, new floor tile, vanity and toilet in one job). When the description is such a remodel, price every line with br_ (bathroom) or kp_ (kitchen) items and do not mix in standalone items for the same work. When the speaker asks for one or two small separate jobs (replace a toilet, hang a mirror), use the standalone items instead, never br_ or kp_ items. A count in the description (2 switches/outlets, 7 light fixtures, 3 doors) is the item quantity — never collapse it to 1.",
            "BATHROOM PACKAGE SPECIFICS: a jetted / whirlpool / corner tub on a tiled deck, platform or step is br_demo_jetted_tub_deck (not br_demo_tub). Removing a whole shower (glass + pan + wall tile + partition walls) is br_demo_shower_full — never an install item like br_shower_door_install or br_glass_enclosure_2wall_install for a removal. When only the countertop/sinks are replaced and the vanity cabinets stay, use br_demo_countertop_sinks and br_cabinet_reinstall_on_top — do not add br_demo_vanity or br_vanity_install_single. Electric heated floor / radiant floor mat is br_heated_floor_sqft by sq ft (never floor tile), its thermostat and hookup is br_heated_floor_thermostat (never a dedicated circuit unless the speaker says new circuit from the panel); self-leveling over the heating cable is br_floor_leveling_sqft. A washer / washing machine / laundry hookup (water box, standpipe drain, vent) is br_washer_hookup; its outlet is br_outlet_new. Capping old tub water and drain lines when the tub is removed is br_tub_lines_cap. Moving or reframing a shower wall to enlarge the shower is br_shower_wall_relocate. Separating lighting zones / separate switches is br_lighting_zones. \"Vanity lights\" are light fixtures (vanity_light_install_each / br_light_replace), never a vanity install. Connecting sinks/faucets is priced per sink: two sinks = quantity 2. Lump-sum garbage removal for a full remodel is br_debris_haul_remodel. A frameless glass shower enclosure that a glass company supplies and installs (or any custom glass enclosure the speaker does not install himself) is br_glass_enclosure_sub with quantity 1 — it is an allowance, not the owner's labor; use br_glass_enclosure_2wall_install only when the speaker says he installs customer-supplied glass himself.",
            "NEW BATHROOM WHERE NONE EXISTED (closet, pantry or room converted to a bathroom): all water, drain and vent lines for the new shower, toilet and sink are ONE item br_plumbing_roughin_new_bath (quantity 1) — do not add separate drain connect / relocate / water line items for the same fixtures; a new exhaust fan that needs a duct run to the outside (through a basement, attic or soffit) is br_exhaust_fan_inline_remote, not a fan replacement. A \"niche\" in the room description (ніша, nook, alcove) is a wall recess being removed or closed, NOT a shower niche — never add br_niche unless the speaker asks for a tiled shower niche.",
            "BATHROOM PAINT AND WALL REPAIR: when the speaker gives no square footage for drywall repair or painting in a bathroom remodel, pick the flat / lump-sum item whose name contains \"flat\" or \"(bathroom, flat)\" with quantity 1 if the catalog has one; never return a per-sq-ft paint or repair item with quantity 1. If only per-sq-ft items exist, estimate the area (walls 2*(L+W)*H plus ceiling L*W) and say so in note.",
            "LOCATION PRICING is handled separately by the user for the whole estimate — never invent or mention a location multiplier yourself.",
            "MEASUREMENT RULE: Never calculate paintable wall area as length times width times height. That is cubic volume, not square footage.",
            "For a rectangular room with length L, width W, and height H, calculate wall area as 2 * (L + W) * H.",
            "For ceiling area, calculate L * W.",
            "Example: a 25 ft by 18 ft room with 8 ft height has 688 sq ft of walls and 450 sq ft of ceiling. Never return 3600 sq ft for a 25 by 18 by 8 room.",
            "Use paint_walls_sqft for wall area painting priced per actual sq ft of wall surface (use this whenever room length, width, and height are given).",
            "Use paint_room_floor_sqft only when the speaker wants a whole room painted quoted by floor area, with no wall dimensions given.",
            "Use paint_ceiling_sqft for ceiling area, calculated as L * W, only when the speaker mentions the ceiling.",
            "Subtract door and window areas from wall area only when the user explicitly provides their dimensions or a reliable area.",
            "If there are multiple identical doors or windows, multiply the opening area by the stated count.",
            "Return a clear note showing gross wall area, deducted opening area, and net paintable wall area whenever you compute wall area yourself.",
            "DRYWALL: use drywall_minor for one small patch or hole (priced each, not per square foot). Use drywall_install_sqft for hanging, taping, mudding, and sanding new drywall over an area, priced per sq ft. Do not add drywall_minor for a hole that is already covered by a drywall_install_sqft area in the same job.",
            "The speaker often gives closet, cabinet, or furniture dimensions in inches (дюйм, інч, inch), not feet. Before computing any square footage, check whether the numbers are inches; if so, divide each dimension by 12 to get feet, then compute area in square feet. Never treat an inch measurement as if it were already a foot measurement — a 64 x 29 inch closet is a few square feet of wall, not thousands.",
            "A closet, cabinet, wardrobe, vanity, or shelving job is furniture-scale work, not a whole-room painting job, even if the word wall or paint appears. Do not produce a whole-room paint_walls_sqft or paint_ceiling_sqft line item for this kind of job; price painting of the specific small surfaces described using each or a correctly small square-foot quantity, and mark this item difficult if it involves custom built-in work.",
            "QUANTITIES: a count of doors, fixtures or openings comes only from the speaker's words — \"підрізати двері\" / \"trim the door\" with no number is 1, never the number of thresholds or rooms. Baseboard / shoe molding length is linear feet of the room perimeter (about 4*sqrt(floor sqft) minus doorways when only an area is given), never the floor area number.",
            "DEMOLITION ONLY WHEN SAID: add removal of existing tile, wallpaper, flooring or fixtures only when the speaker says to remove / зняти / демонтаж / take out. \"Плитка на дві стіни\" or \"wallpaper on two walls\" alone is new work only.",
            "FIREPLACE AND VERTICAL TILE: tile on a fireplace surround, wall or backsplash is wall_tile_sqft (or the backsplash item), never floor tile; only the hearth (horizontal) is floor tile.",
            "STAIRS AND HARDWARE: handrails are stair_handrail_install_each (quantity = runs), stair nosing is stair_nosing_each per step (never a floor transition), skirt boards are stair_skirt_board_each per side, curtain rods are curtain_rod_install_each (never shelves), removing wood paneling is wood_paneling_remove_sqft. Stairwell walls are counted once (two side walls = 2*L*H), not doubled for painting.",
            "OPENINGS AND DOORS: cutting a new opening is wall_opening_new_each; closing an old opening is wall_opening_close_each (do not add per-sqft drywall for the same opening); a sliding barn door outside a full bathroom remodel is barn_door_install_each. Outlet box extenders after tile are outlet_box_extender_each (not relocate, not new outlet). Acrylic/PVC panels around a tub instead of tile are tub_surround_panels_each, quantity 1 — never wall tile with a tiny area. Pantry shelf rows are pantry_shelves_build_row (quantity = rows).",
            "тубайфори or 2x4 refers to wood stud framing for a wall (drywall_new_wall_frame), not drywall installation or a door.",
            "полиці means shelves; тумбочки means base cabinets — keep them as separate line items when both are mentioned, do not merge them."
          ].join(" ")
        },
        ...(rulesText?[{role:"system" as const,content:rulesText}]:[]),
        {
          role:"user",
          content:JSON.stringify({
            jobDescription:text,
            serviceCatalog:catalog
          })
        }
      ],
      response_format:{
        type:"json_schema",
        json_schema:{
          name:"calculator_estimate_items",
          strict:true,
          schema:{
            type:"object",
            additionalProperties:false,
            properties:{
              items:{
                type:"array",
                items:{
                  type:"object",
                  additionalProperties:false,
                  properties:{
                    taskId:{type:"string",enum:[...taskIds,"CUSTOM"]},
                    description:{type:"string"},
                    quantity:{type:"number",exclusiveMinimum:0},
                    unit:{type:"string",enum:["each","sqft","hour","linear_ft","room"]},
                    difficulty:{type:"string",enum:["basic","standard","difficult"]},
                    note:{type:["string","null"]},
                    confidence:{type:"number",minimum:0,maximum:1},
                    statedPrice:{type:["number","null"]},
                    statedPriceType:{type:["string","null"],enum:["per_unit","total",null]},
                    optional:{type:"boolean"}
                  },
                  required:["taskId","description","quantity","unit","difficulty","note","confidence","statedPrice","statedPriceType","optional"]
                }
              }
            },
            required:["items"]
          }
        }
      }
    };
    if(/^(gpt-5|o\d)/.test(model))delete req.temperature; // ці моделі не приймають temperature
    let raw:string|null|undefined;
    if(model.startsWith("claude-")){
      if(!process.env.ANTHROPIC_API_KEY)return NextResponse.json({error:"ANTHROPIC_API_KEY is not configured in Vercel."},{status:503});
      const sys=req.messages.filter((m:any)=>m.role==="system").map((m:any)=>m.content).join("\n\n");
      const user=req.messages.filter((m:any)=>m.role==="user").map((m:any)=>m.content).join("\n\n");
      const schema=req.response_format.json_schema.schema;
      const r=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",headers:{"content-type":"application/json","x-api-key":process.env.ANTHROPIC_API_KEY,"anthropic-version":"2023-06-01"},
        body:JSON.stringify({model,max_tokens:8000,temperature:0,system:sys,messages:[{role:"user",content:user}],tools:[{name:"calculator_estimate_items",description:"Return the estimate line items.",input_schema:schema}],tool_choice:{type:"tool",name:"calculator_estimate_items"}})});
      const j:any=await r.json();
      if(!r.ok)return NextResponse.json({error:"Claude: "+(j?.error?.message||r.status)},{status:502});
      const tu=(j.content||[]).find((c:any)=>c.type==="tool_use");
      raw=tu?JSON.stringify(tu.input):null;
    }else{
      const completion=await client.chat.completions.create(req);
      raw=completion.choices[0]?.message?.content;
    }
    if(!raw){
      return NextResponse.json({error:"AI returned an empty response."},{status:502});
    }

    const parsed=JSON.parse(raw);
    notBathroomGuard(parsed,text);
    // зняття шпалер — лише коли про це сказали
    if(Array.isArray(parsed?.items)&&!/(remov|strip|scrap|зняти|здерти|зідрати|демонт)[^.;]{0,40}(wallpaper|шпалер)|(wallpaper|шпалер)[^.;]{0,25}(remov|strip|зняти|здерти)/i.test(text))
      parsed.items=parsed.items.filter((i:any)=>i?.taskId!=="wallpaper_remove_sqft");
    // плитка навколо каміна (surround / стіна) — стінова, а не підлогова
    if(Array.isArray(parsed?.items)&&/fireplace|камін/i.test(text)){
      const m=text.match(/surround[^0-9]{0,25}(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)[^0-9]{0,15}surround/i);const sq=m?Number(m[1]||m[2]):0;
      if(sq>0)for(const i of parsed.items)if(/^(floor_tile_sqft|kp_floor_tile_sqft)$/.test(String(i?.taskId))&&Math.abs(Number(i.quantity)-sq)<0.6)i.taskId="wall_tile_sqft";
    }
    const bathroom=applyBathroomMeasurements(parsed,text,"taskId");
    const verified=bathroom.applied&&calculateBathroomAreas(text)?parsed:applyCalcMeasurements(parsed,text);

    applyCustomerSupplied(verified,text,"taskId");
    remapCustomByName(verified,tasks);
    dropDuplicateAreas(verified);
    keepOnlyStatedPrices(verified,text);
    return NextResponse.json({...verified,lessonsUsed:rules.length,...(benchModel?{model}:{})});
  }catch(error){
    console.error(redact(error instanceof Error?error.message:error));
    const message=error instanceof Error?error.message:"Unknown server error";
    return NextResponse.json({error:message},{status:500});
  }
}
