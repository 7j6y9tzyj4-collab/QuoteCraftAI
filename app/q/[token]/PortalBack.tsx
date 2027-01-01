"use client";
import {useEffect,useState} from "react";

const KEY="qm_client_page";
const TOKEN=/^[0-9a-f-]{36}$/i;

/** Back to the client's own page. In the phone app there is no browser bar, so without this link an opened document is a dead end.
 *  The client page (hub) remembers itself for this tab; a document opened from a direct link has nowhere to go back to and shows nothing. */
export default function PortalBack({token,hub}:{token:string;hub?:boolean}){
  const [to,setTo]=useState("");
  useEffect(()=>{
    try{
      if(hub){sessionStorage.setItem(KEY,token);return}
      const t=sessionStorage.getItem(KEY)||"";
      if(TOKEN.test(t)&&t!==token)setTo(t);
    }catch{/* storage is closed: no link */}
  },[token,hub]);
  if(hub||!to)return null;
  return <nav className="portalBack noPrint"><a href={`/q/${to}`}><span aria-hidden="true">‹</span> Back</a></nav>;
}
