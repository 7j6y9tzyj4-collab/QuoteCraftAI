import OpenAI,{toFile} from "openai";
import {redact} from "@/lib/redact";
import {aiGuard} from "@/lib/aiGuard";
import {NextRequest,NextResponse} from "next/server";
export const runtime="nodejs";
export const maxDuration=120;

// Фотореалістичний рендер кімнати: 3D-ескіз (ракурс + розстановка) + фото кімнати + побажання → картинка «як буде після ремонту».
const IMG=/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
function toBuf(d:string){const i=d.indexOf(",");return {buf:Buffer.from(d.slice(i+1),"base64"),mime:d.slice(5,d.indexOf(";"))}}
export async function POST(req:NextRequest){
  const _ai=await aiGuard(req,"render",0.12);if(!_ai.ok)return _ai.res;
  try{
    if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"OPENAI_API_KEY is not configured."},{status:503});
    const b=await req.json();
    const sketch=String(b.sketch||"");
    if(!IMG.test(sketch)||sketch.length>2_000_000){console.error("render bad sketch",sketch.slice(0,40),sketch.length);return NextResponse.json({error:"Нема 3D-ескізу (PNG до 2 МБ)."},{status:400})}
    const photos:string[]=(Array.isArray(b.photos)?b.photos:[]).filter((p:unknown)=>typeof p==="string"&&IMG.test(p)&&p.length<=750000).slice(0,1);
    const view=String(b.view||"").slice(0,1500);const aspect=Number(b.aspect)||1;
    const size=aspect>1.2?"1024x1536":aspect<0.83?"1536x1024":"1024x1024";
    const roomName=String(b.room||"").slice(0,120),kind=String(b.kind||"").slice(0,40);
    const room=kind||"room";void roomName;
    const wish=String(b.wish||"").slice(0,1500),fixtures=String(b.fixtures||"").slice(0,2000),tile=String(b.tile||"").slice(0,60),openings=String(b.openings||"").slice(0,300),look=String(b.look||"").slice(0,120);
    const prompt=[
      `Turn the FIRST image (a simple 3D model of a ${room}) into a photorealistic render of the same room after renovation.`,
      `STRICT: keep the exact same camera position, angle, perspective and framing as the first image; every wall, door, window and object must stay exactly where it is in the image, with the same size and shape. Only replace the flat grey model surfaces with realistic materials and lighting. The open cutaway sides of the model stay open (dollhouse view).`,
      view,
      fixtures?`The ONLY fixtures and furniture in the room are: ${fixtures}. The simple boxes in the sketch are exactly these items — render each as that item, in the same place and size as in the sketch.`:`The room is EMPTY: only walls, floor, ceiling, the door(s) and window(s). Do not add any furniture, plumbing fixtures, toilets, sinks, vanities or bathtubs.`,
      `Do not add anything that is not listed: no extra shelves, racks, rugs, mats, plants, decor or windows. This is NOT a bathroom unless a toilet, tub or shower is listed.`,
      photos.length?`The second image is a photo of the real room: use it ONLY as a reference for colors and materials, never for layout, camera angle, windows or objects.`:"",
      openings?`Openings: ${openings}. A full-height gap in a wall of the sketch is a door or an open passage, not a window, unless listed as window.`:"",
      tile?`Floor: ${tile} tile.`:"",
      look&&!wish?`Current colors to keep unless the wishes say otherwise: ${look}.`:"",
      wish?`Client wishes / finishes: ${wish}`:"Finishes: modern, light, neutral; clean painted walls, warm lighting.",
      "Realistic materials, soft natural light, high detail. No people, no text, no labels, no dimension tags, no watermark.",
    ].filter(Boolean).join(" ");
    const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY,timeout:110000,maxRetries:0});
    const files=[];
    const s=toBuf(sketch);files.push(await toFile(s.buf,`sketch.${s.mime==="image/jpeg"?"jpg":s.mime.split("/")[1]}`,{type:s.mime}));
    for(let i=0;i<photos.length;i++){const p=toBuf(photos[i]);files.push(await toFile(p.buf,`photo${i}.${p.mime==="image/jpeg"?"jpg":p.mime.split("/")[1]}`,{type:p.mime}))}
    // gpt-image-1 вимкнули 23.10.2026 → пробуємо нові моделі по черзі (перша, що існує й доступна)
    const models=[...new Set([process.env.OPENAI_IMAGE_MODEL,"gpt-image-2.6-flare","gpt-image-2.6-sunburst","gpt-image-2","gpt-image-1.5"].filter(Boolean) as string[])];
    let r:any=null,model="",lastErr:any=null;
    for(const m of models){
      model=m;
      try{r=await client.images.edit({model:m,image:files,prompt,size,quality:"medium",n:1,input_fidelity:"high"} as any);break}
      catch(e:any){
        const em=String(e?.error?.message||e?.message||"");
        if(/input_fidelity|unknown parameter|unsupported parameter/i.test(em)){try{r=await client.images.edit({model:m,image:files,prompt,size,quality:"medium",n:1} as any);break}catch(e2:any){lastErr=e2;continue}}
        if(e?.status===404||e?.status===403||/does not exist|not found|not allowed|does not have access|verif|deprecated|shut ?down/i.test(em)){lastErr=e;continue}
        throw e;
      }
    }
    if(!r)throw lastErr||new Error("Немає доступної моделі для рендеру");
    const b64=r.data?.[0]?.b64_json;
    if(!b64)return NextResponse.json({error:"Порожня відповідь від моделі."},{status:502});
    return NextResponse.json({image:"data:image/png;base64,"+b64,model});
  }catch(e:any){
    const msg=e?.error?.message||e?.message||String(e);console.error("render failed",e?.status,redact(msg));
    return NextResponse.json({error:msg},{status:e?.status&&e.status>=400&&e.status<600?e.status:500});
  }
}
