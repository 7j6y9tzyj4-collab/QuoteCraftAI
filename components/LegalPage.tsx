// Проста сторінка правил (Privacy / Terms) — потрібна Google, Apple і Stripe. Без входу, без даних користувача.
import type {ReactNode} from "react";
export default function LegalPage({title,updated,children}:{title:string;updated:string;children:ReactNode}){
  return <main style={{maxWidth:760,margin:"0 auto",padding:"32px 20px 64px",lineHeight:1.6,fontSize:16,color:"#1d1d1f",background:"#fff",minHeight:"100vh"}}>
    <a href="/" style={{color:"#0a66c2",textDecoration:"none",fontWeight:600}}>← QuoteMaister</a>
    <h1 style={{fontSize:30,margin:"18px 0 4px"}}>{title}</h1>
    <p style={{color:"#6e6e73",marginTop:0}}>Last updated: {updated}</p>
    {children}
  </main>;
}
