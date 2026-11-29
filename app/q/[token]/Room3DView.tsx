"use client";
import {useState} from "react";
import dynamic from "next/dynamic";
import type {Room} from "@/lib/survey";
const Room3D=dynamic(()=>import("@/components/Room3D"),{ssr:false,loading:()=><div style={{height:420,display:"grid",placeItems:"center",color:"#667085"}}>Loading 3D…</div>});
export default function Room3DView({room}:{room:Room}){
  const [dims,setDims]=useState(1);const [full,setFull]=useState(false);const [pt,setPt]=useState(false);
  const btn=(on:boolean)=>({padding:"8px 14px",borderRadius:10,fontWeight:800,border:"none",background:on?"#2f6df6":"#eef2f7",color:on?"#fff":"#344054",fontSize:15});
  const bar=<div style={{display:"flex",gap:8,marginBottom:8,flexWrap:"wrap"}}>
    <button type="button" style={btn(dims>0)} onClick={()=>setDims(d=>d?0:1)}>📏 Dimensions {dims?"on":"off"}</button>
    <button type="button" style={btn(pt)} onClick={()=>setPt(v=>!v)}>✨ {pt?"Normal view":"Photo-realistic"}</button>
    <button type="button" style={btn(full)} onClick={()=>setFull(f=>!f)}>{full?"✕ Close":"⛶ Full screen"}</button></div>;
  const view=<Room3D en room={room} dims={dims} pt={pt} height={full?"100%":420}/>;
  if(full)return <div style={{position:"fixed",inset:0,zIndex:9999,background:"#fff",display:"flex",flexDirection:"column",padding:"max(10px,env(safe-area-inset-top)) 10px max(10px,env(safe-area-inset-bottom))"}}>{bar}<div style={{flex:1,minHeight:0}}>{view}</div></div>;
  return <div>{bar}{view}<p style={{color:"#667085",fontSize:13,marginTop:8}}>One finger — rotate · two fingers — zoom and move. This is a layout sketch, not a final design.</p></div>;
}
