"use client";
import {useEffect,useState} from "react";

// Кнопка «🔄 Оновити» в шапці: перезавантажує програму (значок на екрані iPhone не має кнопки оновлення).
// Коли на сайті з'явилась нова версія — кнопка стає зеленою «Нова версія».
// The version seen when the app was opened. Module-level, so it survives the button being unmounted and mounted again
// (the new home and projects screens hide the old header): a deployment that happens meanwhile is still detected.
let baseline:string|null=null;
export default function UpdateButton({onlyFresh=false}:{onlyFresh?:boolean}){
  const [fresh,setFresh]=useState(false);
  useEffect(()=>{
    let on=true;
    const check=async()=>{
      try{
        const r=await fetch("/api/version",{cache:"no-store"});
        const {v}=await r.json();
        if(!on||!v)return;
        if(baseline===null)baseline=v;
        else if(v!==baseline)setFresh(true);
      }catch{/* офлайн — пропускаємо */}
    };
    check();
    const onVis=()=>{if(document.visibilityState==="visible")check()};
    document.addEventListener("visibilitychange",onVis);
    const t=setInterval(check,5*60*1000);
    return()=>{on=false;document.removeEventListener("visibilitychange",onVis);clearInterval(t)};
  },[]);
  // у застосунку на iPhone кнопка потрібна лише тоді, коли на сайті справді є нова версія — інакше вона тільки займає місце
  if(!fresh&&typeof window!=="undefined"&&(window as unknown as {ReactNativeWebView?:unknown}).ReactNativeWebView)return null;
  // in the new screens' top bar the button appears only when a new version is available
  if(!fresh&&onlyFresh)return null;
  return <button onClick={()=>window.location.reload()} title="Оновити програму"
    style={{borderRadius:13,padding:"10px 12px",fontWeight:800,background:fresh?"#12b76a":"#2f6df6",color:"#fff",whiteSpace:"nowrap"}}>
    🔄 {fresh?"Нова версія":"Оновити"}
  </button>;
}
