import OpenAI,{toFile} from "openai";
import {redact} from "@/lib/redact";
import {aiGuard,userFromReq} from "@/lib/aiGuard";
import {NextRequest,NextResponse} from "next/server";
export const runtime="nodejs";
export const maxDuration=120;

// ✨ Project cover: a photorealistic picture of the FINISHED job.
// With a "before" photo of the room: the same room, same camera and layout, renovated per the job's scope.
// Without a photo: an illustration from the scope alone (not the client's real room — the page labels it as a visualization).
// The job's scope arrives as plain descriptions only (no prices, no names). Owner-only (signed in; AI limits as everywhere).
const IMG=/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
function toBuf(d:string){const i=d.indexOf(",");return {buf:Buffer.from(d.slice(i+1),"base64"),mime:d.slice(5,d.indexOf(";"))}}
const MODELS=()=>[...new Set([process.env.OPENAI_IMAGE_MODEL,"gpt-image-2.6-flare","gpt-image-2.6-sunburst","gpt-image-2","gpt-image-1.5"].filter(Boolean) as string[])];
const skip=(e:any)=>{const em=String(e?.error?.message||e?.message||"");return e?.status===404||e?.status===403||/does not exist|not found|not allowed|does not have access|verif|deprecated|shut ?down/i.test(em)};

export async function POST(req:NextRequest){
  // owner only (signed in) — a helper's link never pays for this
  const uid=await userFromReq(req);if(!uid)return NextResponse.json({error:"Увійдіть в акаунт."},{status:401});
  const g=await aiGuard(req,"render",0.12,uid);if(!g.ok)return g.res;
  try{
    if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"OPENAI_API_KEY is not configured."},{status:503});
    const b=await req.json();
    const scope=String(b.scope||"").slice(0,1500).trim();
    const wish=String(b.wish||"").slice(0,600).trim();
    const photo=typeof b.photo==="string"&&IMG.test(b.photo)&&b.photo.length<=2_000_000?b.photo:"";
    if(!scope&&!wish)return NextResponse.json({error:"Немає опису робіт для візуалізації."},{status:400});
    const finish=[scope?`The finished renovation includes: ${scope}.`:"",wish?`Owner's wishes / finishes: ${wish}.`:"Finishes: modern, clean, light and neutral."].filter(Boolean).join(" ");
    const common="Photorealistic interior/exterior photograph as by a professional real-estate photographer, natural soft light, realistic materials, high detail. Everything brand new and clean. No people, no text, no labels, no watermark, no logos.";
    const prompt=photo
      ?[`The image is a photo of the real space BEFORE renovation. Show the SAME space AFTER the renovation.`,
        `STRICT: keep the exact same camera position, angle, perspective and framing; keep walls, windows, doors and the room size exactly where they are.`,
        finish,common].join(" ")
      :[`A photo of the finished renovation project.`,finish,common].join(" ");
    const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY,timeout:110000,maxRetries:0});
    let r:any=null,model="",lastErr:any=null;
    for(const m of MODELS()){
      model=m;
      try{
        if(photo){
          const p=toBuf(photo);const file=await toFile(p.buf,`before.${p.mime==="image/jpeg"?"jpg":p.mime.split("/")[1]}`,{type:p.mime});
          try{r=await client.images.edit({model:m,image:[file],prompt,size:"1536x1024",quality:"medium",n:1,input_fidelity:"high"} as any)}
          catch(e:any){if(/input_fidelity|unknown parameter|unsupported parameter/i.test(String(e?.error?.message||e?.message||"")))r=await client.images.edit({model:m,image:[file],prompt,size:"1536x1024",quality:"medium",n:1} as any);else throw e}
        }else r=await client.images.generate({model:m,prompt,size:"1536x1024",quality:"medium",n:1} as any);
        break;
      }catch(e:any){if(skip(e)){lastErr=e;continue}throw e}
    }
    if(!r)throw lastErr||new Error("Немає доступної моделі для зображення");
    const b64=r.data?.[0]?.b64_json;
    if(!b64)return NextResponse.json({error:"Порожня відповідь від моделі."},{status:502});
    return NextResponse.json({image:"data:image/png;base64,"+b64,model,fromPhoto:!!photo});
  }catch(e:any){
    const msg=e?.error?.message||e?.message||String(e);console.error("project render failed",e?.status,redact(msg));
    return NextResponse.json({error:msg},{status:e?.status&&e.status>=400&&e.status<600?e.status:500});
  }
}
