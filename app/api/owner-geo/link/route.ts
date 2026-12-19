import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {rateOk} from "@/lib/rateLimit";

export const runtime="nodejs";

// GPS-7a: the owner's own GPS identity. The signed-in owner (JWT) gets his service GPS token — created once, the same one
// afterwards. The token works ONLY for GPS events (/api/worker-geo); it is never a helper link. "self" is decided here, on
// the server (database function owner_self_link), never taken from the request. In GPS-7a its events are test data only.
export async function POST(req:NextRequest){
  try{
    const jwt=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
    const {data:u}=jwt?await supabaseAdmin.auth.getUser(jwt):{data:null};
    const uid=u?.user?.id;if(!uid)return NextResponse.json({error:"auth"},{status:401});
    if(!(await rateOk(`selflink:${uid}`,10,60)))return NextResponse.json({error:"too many requests"},{status:429});
    const {data,error}=await supabaseAdmin.rpc("owner_self_link",{p_user:uid,p_domain:"renovation"});
    if(error){
      // before the GPS-7a migration the function does not exist → the feature is simply not available yet
      if(String((error as {code?:string}).code||"")==="PGRST202"||/owner_self_link/.test(String((error as {message?:string}).message||"")))
        return NextResponse.json({error:"not available"},{status:404});
      return NextResponse.json({error:"try again"},{status:503});
    }
    if(typeof data!=="string"||!/^[0-9a-f-]{36}$/i.test(data))return NextResponse.json({error:"try again"},{status:503});
    return NextResponse.json({token:data,mode:"test"});
  }catch{return NextResponse.json({error:"error"},{status:500})}
}
