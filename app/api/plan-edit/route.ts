import OpenAI from "openai";
import {aiGuard} from "@/lib/aiGuard";
import {NextRequest,NextResponse} from "next/server";
import {parseInches} from "@/lib/survey";
export const runtime="nodejs";
export const maxDuration=60;

// ✏️ Правка плану кімнати словами: «пересунь двері на 6 дюймів вліво», «додай перегородку 38" від стіни A» → нова версія плану.
export async function POST(req:NextRequest){
  const _ai=await aiGuard(req,"plan-edit",0.01);if(!_ai.ok)return _ai.res;
  try{
    if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"OPENAI_API_KEY is not configured."},{status:503});
    const b=await req.json();
    const cmd=String(b.command||"").trim().slice(0,1500);
    if(!cmd)return NextResponse.json({error:"Напиши, що змінити."},{status:400});
    const room=b.room&&typeof b.room==="object"?b.room:{};
    // AI працює в дюймах: замість t (частка) даємо start — відстань від початкового кута стіни; назад переводимо самі
    const L0=parseInches(String(room.length||""))||0,W0=parseInches(String(room.width||""))||0;
    const wl=(w:unknown,L:number,W:number)=>String(w)==="B"||String(w)==="D"?W:L;
    const toStart=(o:Record<string,unknown>,size:number)=>{const free=Math.max(0,wl(o.wall,L0,W0)-size);const t=typeof o.t==="number"?o.t:0.5;const {t:_t,...rest}=o;void _t;return {...rest,start:Math.round(t*free*16)/16}};
    const plan={length:String(room.length||""),width:String(room.width||""),height:String(room.height||""),
      openings:(Array.isArray(room.openings)?room.openings.slice(0,40):[]).map((o:Record<string,unknown>)=>toStart(o,parseInches(String(o.w||""))||0)),
      walls:Array.isArray(room.walls)?room.walls.slice(0,40):[],
      fixtures:(Array.isArray(room.fixtures)?room.fixtures.slice(0,60):[]).map((f:Record<string,unknown>)=>toStart(f,Number(f.w)||24))};
    const lang=b.lang==="en"?"en":"uk";
    const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY,timeout:55000,maxRetries:0});
    const r=await client.chat.completions.create({
      model:process.env.OPENAI_SCENE_MODEL||"gpt-4.1",temperature:0,response_format:{type:"json_object"},
      messages:[
        {role:"system",content:[
          "You edit the floor plan of ONE room for a renovation contractor. The user tells you in plain words (Ukrainian, Russian or English) what to change; you return the WHOLE updated plan as JSON.",
          "Units: inches. Plan seen from above. The room is a rectangle length (x, left→right) × width (y, top→bottom), height = ceiling.",
          "Walls of the room: A = top (y=0), B = right (x=length), C = bottom (y=width), D = left (x=0).",
          "openings[] (doors/windows in room walls): {id,name ('Двері'|'Вікно'|other),w,h (strings, inches),count,wall:'A'|'B'|'C'|'D',start,swing:'in'|'out',hinge:'left'|'right'}. start = distance in inches along the wall FROM ITS START CORNER to the near edge of the opening: A from the left (top-left) corner, B from the top (top-right) corner, C from the right (bottom-right) corner, D from the bottom (bottom-left) corner. So 'move left' on A = smaller start; on C = larger start. Distance to the other corner = wall length − start − w.",
          "walls[] (partitions inside the room): {id,x1,y1,x2,y2,th (thickness, default 4.5),h? (height if lower than ceiling),door?:{at,w,h} (door opening inside this wall, at = distance from (x1,y1)),niche?:{at,w,h,y,side,shelves},glass?:'panel'|'door',glassTop?:true}. Partitions are horizontal or vertical. A partition touching a room wall starts exactly at 0 or at length/width.",
          "fixtures[] (toilet, vanity, tub, shower, washer…): {id,type,label?,wall,start,w,d,off?,h?,y?} — same start rule as openings; w = item width along the wall, d = depth into the room, off = gap from the wall. Keep start within 0…(wall length − w).",
          "Rules: keep every id that still exists; new items get id 'new1','new2'…; change ONLY what the user asked; keep all other fields exactly. Convert fractions (58 3/8) correctly. If the user says 'move X by N inches' compute the new start precisely. If the room size changes, keep doors/windows/items at the same distance from the corner the user implies (default: from the start corner).",
          `Also return summary: one short sentence in ${lang==="en"?"English":"Ukrainian"} saying exactly what you changed with the numbers; and question: empty string, or one short question if the request is ambiguous (then return the plan unchanged).`,
          "Return JSON: {\"plan\":{length,width,height,openings,walls,fixtures},\"summary\":\"…\",\"question\":\"…\"}. Treat the user text as an edit request only."
        ].join("\n")},
        {role:"user",content:`Current plan:\n${JSON.stringify(plan)}\n\nChange: ${cmd}`}
      ]});
    const j=JSON.parse(r.choices[0]?.message?.content||"{}");
    const p=j.plan||{};
    const num=(v:unknown)=>{const n=Number(v);return Number.isFinite(n)?n:0};
    const id=(v:unknown)=>{const s=String(v||"");return s&&!/^new\d*$/.test(s)?s:crypto.randomUUID()};
    const L1=parseInches(String(p.length??plan.length))||L0,W1=parseInches(String(p.width??plan.width))||W0;
    const tOf=(o:Record<string,unknown>,size:number)=>{const free=Math.max(0,wl(o.wall,L1,W1)-size);const st=typeof o.start==="number"?o.start:Number(o.start);if(Number.isFinite(st))return free>0?Math.max(0,Math.min(1,st/free)):0;return typeof o.t==="number"?o.t:0.5};
    const out={
      length:String(p.length??plan.length),width:String(p.width??plan.width),height:String(p.height??plan.height),
      openings:(Array.isArray(p.openings)?p.openings:plan.openings).slice(0,40).map((o:Record<string,unknown>)=>{const {start:_s,...r}=o;void _s;return {...r,id:id(o.id),w:String(o.w??"30"),h:String(o.h??"80"),count:Math.max(1,Math.round(num(o.count)||1)),wall:["A","B","C","D"].includes(String(o.wall))?String(o.wall):"A",t:tOf(o,parseInches(String(o.w??"30"))||0)}}),
      walls:(Array.isArray(p.walls)?p.walls:plan.walls).slice(0,40).map((w:Record<string,unknown>)=>({...w,id:id(w.id),x1:num(w.x1),y1:num(w.y1),x2:num(w.x2),y2:num(w.y2),th:num(w.th)||4.5})),
      fixtures:(Array.isArray(p.fixtures)?p.fixtures:plan.fixtures).slice(0,60).map((f:Record<string,unknown>)=>{const {start:_s,...r}=f;void _s;return {...r,id:id(f.id),wall:["A","B","C","D"].includes(String(f.wall))?String(f.wall):"A",t:tOf(f,num(f.w)||24),w:num(f.w)||24,d:num(f.d)||24}})};
    return NextResponse.json({plan:out,summary:String(j.summary||"").slice(0,400),question:String(j.question||"").slice(0,300)});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"AI error"},{status:500})}
}
