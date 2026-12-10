import {NextResponse} from "next/server";
import {redact} from "@/lib/redact";
// ⚠️ збій інтерфейсу на телефоні → пишемо у логи Vercel, щоб знайти причину «білого екрана»
export async function POST(req:Request){
  try{const j=await req.json();console.error("client-error",redact({m:String(j.message||"").slice(0,500),s:String(j.stack||"").slice(0,2000),u:String(j.url||"").slice(0,200),ua:String(j.ua||"").slice(0,200),d:String(j.digest||"")}))}catch{}
  return NextResponse.json({ok:true});
}
