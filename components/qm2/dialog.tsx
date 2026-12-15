"use client";
// In-app replacement for the browser's confirm() / alert() in the Apple theme, drawn in the QuoteMaister 2.0 style.
// qmConfirm resolves to the same true / false the system dialog returned, so callers keep their logic and only `await` it.
// Outside the Apple theme (other themes, helper and client pages) the system dialogs are used as before.
import {useEffect,useRef,useState} from "react";

type Ask={kind:"confirm"|"alert";text:string;done:(ok:boolean)=>void};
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

const DANGER=/^(Видалити|Прибрати|Забути|Заблокувати|Забрати|Скасувати)/;

export default function QmDialogHost(){
  const [queue,setQueue]=useState<Ask[]>([]);
  const okRef=useRef<HTMLButtonElement>(null);
  useEffect(()=>{show=a=>setQueue(q=>[...q,a]);return()=>{show=null}},[]);
  const cur=queue[0];
  const close=(ok:boolean)=>{if(!cur)return;cur.done(ok);setQueue(q=>q.slice(1))};
  useEffect(()=>{if(!cur)return;okRef.current?.focus();
    const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.preventDefault();close(false)}};
    document.addEventListener("keydown",onKey);return()=>document.removeEventListener("keydown",onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[cur]);
  if(!cur)return null;
  const danger=cur.kind==="confirm"&&DANGER.test(cur.text);
  return <div className="qmDlgBack" role="presentation">
    <div className="qmDlg" role="alertdialog" aria-modal="true" aria-label={cur.text.slice(0,80)}>
      <p>{cur.text}</p>
      <div className="qmDlgBtns">
        {cur.kind==="confirm"&&<button onClick={()=>close(false)}>Скасувати</button>}
        <button ref={okRef} className={danger?"danger":"ok"} onClick={()=>close(true)}>OK</button>
      </div>
    </div>
  </div>;
}
