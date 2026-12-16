import {loadLink,workerView} from "@/lib/workerView";
import WorkerPortal from "./WorkerPortal";

export const dynamic="force-dynamic";
export async function generateMetadata({params}:{params:Promise<{token:string}>}){
  const {token}=await params;
  return {title:"Робочий кабінет",robots:{index:false},manifest:`/api/manifest?start=${encodeURIComponent("/w/"+token)}`,appleWebApp:{capable:true,title:"Робота",statusBarStyle:"default" as const}};
}

// Сторінка помічника: свої проєкти, години, чеки, фото. Без цін клієнта.
export default async function WorkerPage({params,searchParams}:{params:Promise<{token:string}>;searchParams:Promise<{preview?:string}>}){
  const {token}=await params;const preview=(await searchParams)?.preview==="1";
  const link=await loadLink(token);
  if(!link)return <main className="shared"><div className="sharedCard" style={{textAlign:"center"}}><h1>Посилання не дійсне</h1><p>Попроси у Василя нове посилання.</p></div></main>;
  const v=await workerView(link);
  return <main className="shared">{preview&&<div style={{maxWidth:560,margin:"0 auto 12px",background:"rgba(255,149,0,0.14)",color:"#1D1D1F",padding:"10px 14px",borderRadius:14,fontSize:14,fontWeight:500,display:"flex",gap:10,alignItems:"center"}}><span style={{flex:1}}>👁 Так бачить {link.worker}. Нічого не натискай — дії підуть від його імені.</span><a href="/" style={{color:"#2f6df6",textDecoration:"none",whiteSpace:"nowrap"}}>← QuoteMaister</a></div>}<WorkerPortal token={token} v={v} preview={preview}/></main>;
}
