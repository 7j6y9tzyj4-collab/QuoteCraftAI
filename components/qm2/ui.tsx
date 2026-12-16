"use client";
// QuoteMaister 2.0 building blocks for the current app. Badge and Segmented are copied 1:1 from the approved demo
// (redesign-v2, components/v2/ui.tsx); Row is the demo Row rendered as a button (the app navigates with callbacks,
// not links). Styles come from app/qm2-app.css, so they work only inside a `.qmh` container.
import type {ReactNode} from "react";
import {ChevronLeft,ChevronRight} from "lucide-react";

export function Badge({tone,children}:{tone:"blue"|"green"|"orange"|"red"|"gray";children:ReactNode}){
  return <span className={"qm2-badge "+tone}>{children}</span>;
}

export function Segmented<T extends string>({value,options,onChange,label,wrap}:{value:T;options:{value:T;label:string}[];onChange:(v:T)=>void;label:string;wrap?:boolean}){
  return <div className={"qm2-seg"+(wrap?" wrap":"")} role="group" aria-label={label}>
    {options.map(o=><button key={o.value} aria-pressed={o.value===value} onClick={()=>onChange(o.value)}>{o.label}</button>)}
  </div>;
}

export function Row({onClick,icon,iconBg,title,sub,end,chevron=true,wrap}:{onClick?:()=>void;icon?:ReactNode;iconBg?:string;title:ReactNode;sub?:ReactNode;end?:ReactNode;chevron?:boolean;wrap?:boolean}){
  const inner=<>
    {icon&&<span className="qm2-row-ico" style={iconBg?{background:iconBg}:undefined}>{icon}</span>}
    <span className={"qm2-row-main"+(wrap?" wrap":"")}><span className="qm2-row-title" style={{display:"block"}}>{title}</span>{sub&&<span className="qm2-row-sub" style={{display:"block"}}>{sub}</span>}</span>
    {end!==undefined&&end!==null&&<span className="qm2-row-end">{end}</span>}
    {chevron&&onClick&&<ChevronRight size={18} className="qm2-chev"/>}
  </>;
  const cls="qm2-row"+(icon?"":" noicon");
  return onClick?<button className={cls} onClick={onClick}>{inner}</button>:<div className={cls}>{inner}</div>;
}

/** Demo BackBar (components/v2/ui.tsx) with a callback instead of a link. */
export function BackBar({label,onBack,right}:{label:string;onBack:()=>void;right?:ReactNode}){
  return <div className="qm2-top">
    <button className="qm2-back" onClick={onBack}><ChevronLeft size={24}/>{label}</button>
    <div className="qm2-top-actions">{right}</div>
  </div>;
}

/** Demo Avatar (components/v2/ui.tsx + lib/v2/format.ts initials), verbatim. */
export function Avatar({name,lg}:{name:string;lg?:boolean}){
  const hues=[211,262,152,28,340,190];
  const h=hues[[...name].reduce((a,c)=>a+c.charCodeAt(0),0)%hues.length];
  const ini=name.split(/[\s&]+/).filter(Boolean).slice(0,2).map(w=>w[0]!.toUpperCase()).join("");
  return <span className={"qm2-avatar"+(lg?" lg":"")} style={{background:`linear-gradient(160deg, hsl(${h} 70% 62%), hsl(${h} 60% 48%))`}} aria-hidden>{ini}</span>;
}
