import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {geocode} from "@/lib/geo";
import {ownerSites} from "@/lib/ownerSites";

export const runtime="nodejs";
export const maxDuration=30;

// 📍 Об'єкти власника для застосунку на iPhone: адреси проєктів «В роботі» та тих, що сьогодні в графіку.
// Застосунок ставить на них геозони й нагадує: «Ви приїхали до клієнта — почати облік часу?»
const RADIUS=120;
const n=(s:string)=>String(s||"").trim().toLowerCase();

async function coords(address:string){
  const key=n(address);if(key.length<5)return null;
  const {data}=await supabaseAdmin.from("geo_cache").select("lat,lng").eq("address",key).maybeSingle();
  if(data)return data.lat==null?null:{lat:data.lat as number,lng:data.lng as number};
  const g=await geocode(address);
  await supabaseAdmin.from("geo_cache").upsert({address:key,lat:g?.lat??null,lng:g?.lng??null});
  return g;
}

export async function GET(req:NextRequest){
  try{
    const jwt=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
    const {data:u}=jwt?await supabaseAdmin.auth.getUser(jwt):{data:null};
    const uid=u?.user?.id;if(!uid)return NextResponse.json({error:"auth"},{status:401});
    const groups=await ownerSites(uid);
    const sites:{id:string;lat:number;lng:number;radius:number;title:string}[]=[];
    for(const g of groups){
      const c=await coords(g.address);
      if(c)sites.push({id:g.sid,lat:c.lat,lng:c.lng,radius:RADIUS,title:g.title});
    }
    return NextResponse.json({sites});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"error"},{status:500})}
}
