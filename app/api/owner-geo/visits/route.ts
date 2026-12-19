import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {selfVisits,type SelfEvent} from "@/lib/geo-core";

export const runtime="nodejs";

// GPS-7a: the owner's TEST intervals for one day (Chicago) — what owner GPS accounting would record. Read only: nothing is
// written, nothing reaches "Me", hours, pay or statistics. Distances/decisions only; no coordinates exist to return.
const chicagoDay=(iso:string)=>new Date(iso).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
export async function GET(req:NextRequest){
  try{
    const jwt=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
    const {data:u}=jwt?await supabaseAdmin.auth.getUser(jwt):{data:null};
    const uid=u?.user?.id;if(!uid)return NextResponse.json({error:"auth"},{status:401});
    const day=String(req.nextUrl.searchParams.get("day")||chicagoDay(new Date().toISOString()));
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return NextResponse.json({error:"bad day"},{status:400});
    const {data:links,error:le}=await supabaseAdmin.from("worker_links").select("token").eq("user_id",uid).eq("self",true);
    if(le)return NextResponse.json({error:"not available"},{status:404});
    const tokens=((links||[]) as {token:string}[]).map(l=>l.token);
    if(!tokens.length)return NextResponse.json({day,visits:[],presenceMin:0,credited:0,orphanExits:0,test:true});
    // a Chicago day is at most 25 h: read a 2-day window and keep the day's events
    const from=new Date(Date.parse(day+"T00:00:00Z")-12*3600e3).toISOString(),to=new Date(Date.parse(day+"T00:00:00Z")+36*3600e3).toISOString();
    const {data:rows,error}=await supabaseAdmin.from("worker_geo_events").select("event,at,decision_v2,confirm_v2,fix_at,assignment_ref")
      .in("token",tokens).gte("at",from).lt("at",to).order("at",{ascending:true}).limit(2000);
    if(error)return NextResponse.json({error:"try again"},{status:503});
    const r=selfVisits(((rows||[]) as SelfEvent[]).filter(e=>chicagoDay(e.at)===day));
    return NextResponse.json({day,...r,test:true});
  }catch{return NextResponse.json({error:"error"},{status:500})}
}
