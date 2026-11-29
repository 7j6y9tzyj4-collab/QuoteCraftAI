"use client";
import {useEffect} from "react";
// якщо щось у програмі впало — замість білого екрана кнопка «Оновити», а помилка йде в логи
export default function Error({error,reset}:{error:Error&{digest?:string};reset:()=>void}){
  useEffect(()=>{try{fetch("/api/client-error",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:error.message,stack:error.stack,digest:error.digest,url:location.href,ua:navigator.userAgent})})}catch{}},[error]);
  return <div style={{padding:24,fontFamily:"system-ui",textAlign:"center",marginTop:60}}>
    <h2 style={{margin:"0 0 8px"}}>Щось пішло не так</h2>
    <p style={{color:"#667085",margin:"0 0 16px"}}>Дані збережені. Натисни «Оновити».</p>
    <button onClick={()=>{try{reset()}catch{};location.reload()}} style={{padding:"12px 22px",borderRadius:12,border:"none",background:"#2f6df6",color:"#fff",fontWeight:800,fontSize:17}}>Оновити</button>
  </div>;
}
