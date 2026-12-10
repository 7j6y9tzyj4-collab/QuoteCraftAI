import {supabaseAdmin} from "./supabaseAdmin";
import {isAdmin} from "./aiGuard";

// 💳 Підписка QuoteMaister: 14 днів безкоштовно від реєстрації, далі — активна підписка Stripe.
export const TRIAL_DAYS=Number(process.env.TRIAL_DAYS||14);
export type Access={ok:boolean;status:"admin"|"active"|"trial"|"expired";daysLeft:number;periodEnd?:string|null};

export async function accessOf(uid:string):Promise<Access>{
  if(isAdmin(uid))return {ok:true,status:"admin",daysLeft:9999};
  const [{data:s},{data:u}]=await Promise.all([
    supabaseAdmin.from("user_settings").select("sub_status,sub_period_end,trial_ends").eq("user_id",uid).maybeSingle(),
    supabaseAdmin.auth.admin.getUserById(uid),
  ]);
  const st=(s as any)?.sub_status as string|undefined;
  if(st==="active"||st==="trialing"||st==="past_due")return {ok:true,status:"active",daysLeft:0,periodEnd:(s as any)?.sub_period_end};
  const created=u?.user?.created_at?new Date(u.user.created_at).getTime():Date.now();
  const end=(s as any)?.trial_ends?new Date((s as any).trial_ends).getTime():created+TRIAL_DAYS*864e5;
  const daysLeft=Math.ceil((end-Date.now())/864e5);
  return daysLeft>0?{ok:true,status:"trial",daysLeft}:{ok:false,status:"expired",daysLeft:0};
}

/** Stripe subscription object → рядок user_settings */
export async function saveSub(uid:string,sub:any){
  await supabaseAdmin.from("user_settings").upsert({user_id:uid,sub_status:String(sub?.status||""),sub_id:String(sub?.id||""),sub_customer:String(sub?.customer||""),
    sub_period_end:sub?.current_period_end?new Date(sub.current_period_end*1000).toISOString():(sub?.items?.data?.[0]?.current_period_end?new Date(sub.items.data[0].current_period_end*1000).toISOString():null),
    updated_at:new Date().toISOString()},{onConflict:"user_id"});
}
