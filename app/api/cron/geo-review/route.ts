import {NextRequest,NextResponse} from "next/server";
import {remindUnresolved,remindGaps} from "@/lib/geoReview";

export const runtime="nodejs";
export const maxDuration=60;

// Morning catch-up only. Never run evening shift reminders or the stale-shift closer here.
export async function GET(req:NextRequest){
  const secret=process.env.CRON_SECRET||"";
  if(secret.length<16||req.headers.get("authorization")!=="Bearer "+secret)
    return NextResponse.json({error:"unauthorized"},{status:401});
  const reviews=await remindUnresolved();
  let gaps=0;try{gaps=await remindGaps()}catch{/* the next morning */}
  return NextResponse.json({ok:true,reviews,gaps});
}
