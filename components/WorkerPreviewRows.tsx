"use client";
import {useEffect,useState} from "react";
import type {User} from "@supabase/supabase-js";
import {supabase} from "@/lib/supabase";

// 🍏 «Ще» → «👁 Як бачить помічник»: відкрити кабінет помічника (той самий, що в нього на телефоні) без пересилання посилань.
export default function WorkerPreviewRows({user}:{user:User|null}){
  const [links,setLinks]=useState<{token:string;worker:string}[]>([]);
  useEffect(()=>{if(!user)return;supabase.from("worker_links").select("token,worker,revoked").eq("user_id",user.id).then(({data}:{data:{token:string;worker:string;revoked:boolean}[]|null})=>setLinks((data||[]).filter(l=>!l.revoked&&String(l.worker||"").trim())))},[user]);
  if(!links.length)return null;
  return <><h3 style={{margin:"18px 4px 6px",fontSize:13,color:"#6c6c70",textTransform:"uppercase",letterSpacing:.4}}>Помічники</h3>
    <div className="apCard">{links.map(l=><a key={l.token} className="apRow" href={`/w/${l.token}?preview=1`} style={{textDecoration:"none",color:"inherit"}}><span style={{fontSize:22,flex:"none",width:30}}>👁</span><span style={{flex:1,minWidth:0}}><b>Як бачить {l.worker}</b><small>Його кабінет — як у нього на телефоні</small></span><span style={{color:"#c7c7cc",fontSize:20}}>›</span></a>)}</div></>;
}
