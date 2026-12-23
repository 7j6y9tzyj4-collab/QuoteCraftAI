import {parseReceiptAI} from "@/lib/parseReceiptAI";
import {fixReceiptYear} from "@/lib/receiptGuard";
import {redact} from "@/lib/redact";
import {aiGuard} from "@/lib/aiGuard";
import {NextRequest,NextResponse} from "next/server";

export const runtime="nodejs";
export const maxDuration=60;

// Фото чека (Home Depot, Menards, Floor & Decor…) → дата, магазин, короткий перелік, сума з податком.
export async function POST(request:NextRequest){
  const _ai=await aiGuard(request,"parse-receipt",0.008);if(!_ai.ok)return _ai.res;
  try{
    if(!process.env.OPENAI_API_KEY){
      return NextResponse.json({error:"OPENAI_API_KEY is not configured in Vercel."},{status:503});
    }
    const body=await request.json();
    const photo=String(body?.photo||"");
    if(photo.length>750000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(photo)){
      return NextResponse.json({error:"Додай фото чека JPEG, PNG або WebP."},{status:400});
    }
    const strips=Math.max(0,Math.min(4,Math.floor(Number(body?.strips)||0)));
    const dbg=String(body?.dbg||"").replace(/[^\w:.,=|-]/g,"").slice(0,120);
    const r=await parseReceiptAI(photo,strips,dbg);
    return NextResponse.json({...r,...fixReceiptYear(r.date)});
  }catch(error){
    console.error(redact(error instanceof Error?error.message:error));
    return NextResponse.json({error:error instanceof Error?error.message:"Unknown server error"},{status:500});
  }
}
