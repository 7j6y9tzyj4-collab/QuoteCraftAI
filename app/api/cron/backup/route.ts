import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {runBackup} from "@/lib/backup";

export const runtime="nodejs";
export const maxDuration=300;

// Щоденна резервна копія (Vercel Cron, див. vercel.json). Vercel env: CRON_SECRET (≥16 символів). Правила — у lib/backup.ts.
// Чи копія справді зробилась, увечері перевіряє інше завдання (/api/cron/shifts). Відновлення — лише вручну.
export async function GET(req:NextRequest){
  const secret=process.env.CRON_SECRET||"";
  if(secret.length<16||req.headers.get("authorization")!==`Bearer ${secret}`)return NextResponse.json({error:"unauthorized"},{status:401});
  const r=await runBackup(supabaseAdmin);
  if(!r.ok)console.error("backup incomplete",JSON.stringify({errors:r.errors,users:r.users.filter(u=>!u.ok).map(u=>({user:u.user,errors:u.errors}))}));
  return NextResponse.json(r,{status:r.ok?200:500});
}
