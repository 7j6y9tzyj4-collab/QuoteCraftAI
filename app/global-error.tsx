"use client";
import {useEffect} from "react";
export default function GlobalError({error}:{error:Error&{digest?:string}}){
  useEffect(()=>{try{fetch("/api/client-error",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:error.message,stack:error.stack,digest:error.digest,url:location.href,ua:navigator.userAgent,global:true})})}catch{}},[error]);
  return <html><body style={{background:"#fff"}}><div style={{padding:24,fontFamily:"system-ui",textAlign:"center",marginTop:60}}>
    <h2 style={{margin:"0 0 8px"}}>Щось пішло не так</h2>
    <p style={{color:"#667085",margin:"0 0 16px"}}>Дані збережені. Натисни «Оновити».</p>
    <button onClick={()=>location.reload()} style={{padding:"12px 22px",borderRadius:12,border:"none",background:"#2f6df6",color:"#fff",fontWeight:800,fontSize:17}}>Оновити</button>
  </div></body></html>;
}
