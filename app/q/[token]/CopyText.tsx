"use client";
import {useState} from "react";

/** Small "Copy" button for the client pages (Zelle number etc.). */
export default function CopyText({text,label="Copy"}:{text:string;label?:string}){
  const [ok,setOk]=useState(false);
  return <button type="button" className="invCopy noPrint" onClick={async()=>{try{await navigator.clipboard.writeText(text);setOk(true);setTimeout(()=>setOk(false),1800)}catch{}}}>{ok?"Copied":label}</button>;
}
