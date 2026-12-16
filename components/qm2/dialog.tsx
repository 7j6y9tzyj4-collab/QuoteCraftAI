"use client";
// In-app replacement for the browser's confirm() / alert() in the Apple theme, drawn in the QuoteMaister 2.0 style.
// qmConfirm resolves to the same true / false the system dialog returned, so callers keep their logic and only `await` it.
// Outside the Apple theme (other themes, helper and client pages) the system dialogs are used as before.
import {useEffect,useRef,useState} from "react";

type Ask={kind:"confirm"|"alert";text:string;done:(ok:boolean)=>void}|{kind:"choose";text:string;options:string[];pick:(i:number|null)=>void};
let show:((a:Ask)=>void)|null=null;
const themed=()=>typeof document!=="undefined"&&!!show&&!!document.querySelector(".shell.app.apple");

export function qmConfirm(text:string):Promise<boolean>{
  if(!themed())return Promise.resolve(typeof window!=="undefined"?window.confirm(text):false);
  return new Promise(res=>show!({kind:"confirm",text,done:res}));
}
export function qmAlert(text:string):Promise<void>{
  if(!themed()){if(typeof window!=="undefined")window.alert(text);return Promise.resolve()}
  return new Promise(res=>show!({kind:"alert",text,done:()=>res()}));
}

/** One of several named options (replaces a numbered prompt()). Resolves to the option's index, or null when cancelled. */
export function qmChoose(text:string,options:string[]):Promise<number|null>{
  if(!themed()){
    if(typeof window==="undefined")return Promise.resolve(null);
    const a=window.prompt(`${text}\n${options.map((o,i)=>`${i+1} — ${o}`).join("\n")}`,"");const n=Number(a);
    return Promise.resolve(n>=1&&n<=options.length&&Number.isInteger(n)?n-1:null);
  }
  return new Promise(res=>show!({kind:"choose",text,options,pick:res}));
}

const DANGER=/^(Видалити|Прибрати|Забути|Заблокувати|Забрати|Скасувати)/;

export default function QmDialogHost(){
  const [queue,setQueue]=useState<Ask[]>([]);
  const okRef=useRef<HTMLButtonElement>(null);const boxRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{show=a=>setQueue(q=>[...q,a]);return()=>{show=null}},[]);
  const cur=queue[0];
  const close=(ok:boolean)=>{if(!cur)return;if(cur.kind==="choose")cur.pick(null);else cur.done(ok);setQueue(q=>q.slice(1))};
  const pick=(i:number)=>{if(!cur||cur.kind!=="choose")return;cur.pick(i);setQueue(q=>q.slice(1))};
  useEffect(()=>{if(!cur)return;
    const before=document.activeElement as HTMLElement|null;okRef.current?.focus();
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){e.preventDefault();close(false);return}
      if(e.key!=="Tab")return; // keep Tab inside the dialog
      const b=Array.from(boxRef.current?.querySelectorAll<HTMLElement>("button")||[]);if(!b.length)return;
      const i=b.indexOf(document.activeElement as HTMLElement);e.preventDefault();
      b[(i+(e.shiftKey?-1:1)+b.length)%b.length].focus();
    };
    document.addEventListener("keydown",onKey);
    return()=>{document.removeEventListener("keydown",onKey);try{before?.focus?.()}catch{}};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[cur]);
  if(!cur)return null;
  const danger=cur.kind==="confirm"&&DANGER.test(cur.text);
  return <div className="qmDlgBack" role="presentation">
    <div ref={boxRef} className="qmDlg" role="alertdialog" aria-modal="true" aria-label={cur.text.slice(0,80)}>
      <p>{cur.text}</p>
      {cur.kind==="choose"?<div className="qmDlgList">
        {cur.options.map((o,i)=><button key={i} ref={i===0?okRef:undefined} onClick={()=>pick(i)}>{o}</button>)}
        <button className="cancel" onClick={()=>close(false)}>Скасувати</button>
      </div>:<div className="qmDlgBtns">
        {cur.kind==="confirm"&&<button onClick={()=>close(false)}>Скасувати</button>}
        <button ref={okRef} className={danger?"danger":"ok"} onClick={()=>close(true)}>OK</button>
      </div>}
    </div>
  </div>;
}
