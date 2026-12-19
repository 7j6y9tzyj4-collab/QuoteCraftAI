import {NextRequest,NextResponse} from "next/server";
import {remindUnresolved} from "@/lib/geoReview";

export const runtime="nodejs";
export const maxDuration=60;

// Morning catch-up only. Never run evening shift reminders or the stale-shift closer here.
export async function GET(req:NextRequest){
  const secret=process.env.CRON_SECRET||"";
  if(secret.length<16||req.headers.get("authorization")!=="Bearer "+secret)
    return NextResponse.json({error:"unauthorized"},{status:401});
  return NextResponse.json({ok:true,reviews:await remindUnresolved()});
}
