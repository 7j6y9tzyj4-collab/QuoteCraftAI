"use client";
import {Eye} from "lucide-react";
import {Row} from "@/components/qm2/ui";
import {useEffect,useState} from "react";
import type {User} from "@supabase/supabase-js";
import {supabase} from "@/lib/supabase";

// 🍏 «Ще» → «👁 Як бачить помічник»: відкрити кабінет помічника (той самий, що в нього на телефоні) без пересилання посилань.
export default function WorkerPreviewRows({user}:{user:User|null}){
  const [links,setLinks]=useState<{token:string;worker:string}[]>([]);
  useEffect(()=>{if(!user)return;supabase.from("worker_links").select("*").eq("user_id",user.id).then(({data}:{data:{token:string;worker:string;revoked:boolean;self?:boolean}[]|null})=>setLinks((data||[]).filter(l=>!l.revoked&&!l.self&&String(l.worker||"").trim())))},[user]);
  if(!links.length)return null;
  // demo grouped list (caption + rows); opens the helper's cabinet as he sees it
  return <><div className="qm2-caption">Помічники</div>
    <div className="qm2-list">{links.map(l=><Row key={l.token} onClick={()=>{window.location.href=`/w/${l.token}?preview=1`}} icon={<Eye size={18}/>} iconBg="#30B0C7" title={`Як бачить ${l.worker}`} sub="Його кабінет — як у нього на телефоні"/>)}</div></>;
}
