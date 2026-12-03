"use client";
// 📐 Креслення поверху (як Draft у BOLDR): усі кімнати огляду на одному полотні.
// Кімната — довільний багатокутник (room.outline), кути тягаються, стіни мають замки H/V,
// довжину стіни вводиш руками або рулеткою в режимі клавіатури (Enter/Tab → наступна стіна).
import {useEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {parseInches,fmtInches,roomAreas,type Room} from "@/lib/survey";

type P=[number,number];type Lock=""|"H"|"V";
type Geo={pts:P[];locks:Lock[];pos:P};
type Sel={id:string;kind:"room"|"edge"|"vertex";i:number}|null;

const r16=(n:number)=>Math.round(n*16)/16;
function inStr(n:number){const r=r16(n);const w=Math.floor(r);let a=Math.round((r-w)*16),b=16;if(!a)return String(w);while(a%2===0){a/=2;b/=2}return `${w?w+" ":""}${a}/${b}`}
const autoLock=(a:P,b:P):Lock=>Math.abs(a[1]-b[1])<0.5?"H":Math.abs(a[0]-b[0])<0.5?"V":"";

/** форма кімнати: намальований контур (якщо збігається з довжиною/шириною) або прямокутник */
export function roomGeo(r:Room,fallbackPos:P):Geo{
  const L=parseInches(r.length)||120,W=parseInches(r.width)||96;
  let pts:P[]=[[0,0],[L,0],[L,W],[0,W]];
  const o=r.outline?.pts;
  if(o&&o.length>=3){const xs=o.map(p=>p[0]),ys=o.map(p=>p[1]);if(Math.abs(Math.max(...xs)-Math.min(...xs)-L)<0.2&&Math.abs(Math.max(...ys)-Math.min(...ys)-W)<0.2)pts=o.map(p=>[p[0],p[1]] as P)}
  const locks:Lock[]=r.locks&&r.locks.length===pts.length?r.locks.map(x=>(x||"") as Lock):pts.map((p,i)=>autoLock(p,pts[(i+1)%pts.length]));
  return {pts,locks,pos:r.floorPos?[r.floorPos.x,r.floorPos.y]:fallbackPos};
}
// після зміни кута j тягнемо сусідів по замкнених стінах, поки замок не виконано
function fwd(pts:P[],locks:Lock[],from:number,stop:number){const n=pts.length;let j=from;
  for(let k=0;k<n;k++){const b=(j+1)%n;if(b===stop)break;const L=locks[j];if(!L)break;const a=pts[j],pb=pts[b];const nb:P=L==="H"?[pb[0],a[1]]:[a[0],pb[1]];if(Math.abs(nb[0]-pb[0])<1e-6&&Math.abs(nb[1]-pb[1])<1e-6)break;pts[b]=nb;j=b}}
function bwd(pts:P[],locks:Lock[],from:number,stop:number){const n=pts.length;let j=from;
  for(let k=0;k<n;k++){const p=(j-1+n)%n;if(p===stop)break;const L=locks[p];if(!L)break;const a=pts[j],pp=pts[p];const np:P=L==="H"?[pp[0],a[1]]:[a[0],pp[1]];if(Math.abs(np[0]-pp[0])<1e-6&&Math.abs(np[1]-pp[1])<1e-6)break;pts[p]=np;j=p}}
export function setEdgeLen(g:Geo,i:number,len:number):Geo{
  const pts=g.pts.map(p=>[p[0],p[1]] as P),n=pts.length,a=pts[i],b=pts[(i+1)%n];
  let dx=b[0]-a[0],dy=b[1]-a[1];const d=Math.hypot(dx,dy);
  if(d<1e-6){if(g.locks[i]==="V"){dx=0;dy=1}else{dx=1;dy=0}}else{dx/=d;dy/=d}
  pts[(i+1)%n]=[a[0]+dx*len,a[1]+dy*len];fwd(pts,g.locks,(i+1)%n,i);
  return {...g,pts};
}
function moveVertex(g:Geo,k:number,p:P):Geo{const pts=g.pts.map(q=>[q[0],q[1]] as P);pts[k]=p;fwd(pts,g.locks,k,k);bwd(pts,g.locks,k,k);return {...g,pts}}
/** нормалізація: найменший x,y контуру = 0, зсув переходить у позицію кімнати на полотні */
function toPatch(g:Geo):Partial<Room>{
  const xs=g.pts.map(p=>p[0]),ys=g.pts.map(p=>p[1]);const mx=Math.min(...xs),my=Math.min(...ys);
  const pts=g.pts.map(p=>[r16(p[0]-mx),r16(p[1]-my)] as [number,number]);
  const W=Math.max(...pts.map(p=>p[0])),H=Math.max(...pts.map(p=>p[1]));
  return {outline:{pts},locks:g.locks,length:inStr(W),width:inStr(H),floorPos:{x:r16(g.pos[0]+mx),y:r16(g.pos[1]+my)}};
}
const area=(pts:P[])=>{let s=0;for(let i=0;i<pts.length;i++){const u=pts[i],v=pts[(i+1)%pts.length];s+=u[0]*v[1]-v[0]*u[1]}return s/2};

export default function FloorDraft({rooms,onRoom,onAdd,onClose}:{rooms:Room[];onRoom:(id:string,patch:Partial<Room>)=>void;onAdd:(r:Partial<Room>)=>void;onClose:()=>void}){
  // кімнати без місця на полотні ставимо в ряд
  const base=useMemo(()=>{let x=0;const m=new Map<string,Geo>();for(const r of rooms){const g=roomGeo(r,[x,0]);m.set(r.id,g);const w=Math.max(...g.pts.map(p=>p[0]));if(!r.floorPos)x+=w+36;else x=Math.max(x,g.pos[0]+w+36)}return m},[rooms]);
  const [live,setLive]=useState<{id:string;g:Geo}|null>(null);
  const geo=(id:string)=>live&&live.id===id?live.g:base.get(id)!;
  const [sel,setSel]=useState<Sel>(null);
  const [view,setView]=useState({s:2,tx:40,ty:120});
  const svgRef=useRef<SVGSVGElement|null>(null);
  const [vw,setVw]=useState(390),[vh,setVh]=useState(700);
  useEffect(()=>{const f=()=>{setVw(window.innerWidth);setVh(window.innerHeight)};f();window.addEventListener("resize",f);return()=>window.removeEventListener("resize",f)},[]);
  const hist=useRef<{id:string;patch:Partial<Room>}[]>([]);const [hn,setHn]=useState(0);
  const commit=(id:string,g:Geo)=>{const r=rooms.find(x=>x.id===id);if(!r)return;hist.current.push({id,patch:{outline:r.outline,locks:r.locks,length:r.length,width:r.width,floorPos:r.floorPos}});setHn(hist.current.length);onRoom(id,toPatch(g));setLive(null)};
  const undo=()=>{const h=hist.current.pop();setHn(hist.current.length);if(h)onRoom(h.id,h.patch)};
  const fit=()=>{let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(const r of rooms){const g=geo(r.id);for(const p of g.pts){x0=Math.min(x0,p[0]+g.pos[0]);y0=Math.min(y0,p[1]+g.pos[1]);x1=Math.max(x1,p[0]+g.pos[0]);y1=Math.max(y1,p[1]+g.pos[1])}}
    if(x0>x1)return;const top=110,bot=sel?260:90;const s=Math.min((vw-110)/(x1-x0+24),(vh-top-bot)/(y1-y0+24));setView({s,tx:(vw-(x1-x0)*s)/2-x0*s,ty:top+((vh-top-bot)-(y1-y0)*s)/2-y0*s})};
  useEffect(()=>{fit()},[vw,vh]);// eslint-disable-line react-hooks/exhaustive-deps
  const toW=(cx:number,cy:number):P=>{const b=svgRef.current!.getBoundingClientRect();return [(cx-b.left-view.tx)/view.s,(cy-b.top-view.ty)/view.s]};
  // ---- жести: перетягування кута/кімнати, панорама одним пальцем, масштаб двома
  const drag=useRef<{kind:"v"|"room"|"pan";id?:string;i?:number;start:P;g0?:Geo;moved:boolean;v0?:typeof view}|null>(null);
  const ptrs=useRef(new Map<number,P>());const pinch=useRef<{d:number;c:P;v:typeof view}|null>(null);
  const down=(e:React.PointerEvent,kind:"v"|"room"|"pan",id?:string,i?:number)=>{e.stopPropagation();(e.target as Element).setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId,[e.clientX,e.clientY]);
    if(ptrs.current.size===2){const [a,b]=[...ptrs.current.values()];pinch.current={d:Math.hypot(a[0]-b[0],a[1]-b[1]),c:[(a[0]+b[0])/2,(a[1]+b[1])/2],v:view};drag.current=null;return}
    drag.current={kind,id,i,start:[e.clientX,e.clientY],g0:id?geo(id):undefined,moved:false,v0:view}};
  const move=(e:React.PointerEvent)=>{if(!ptrs.current.has(e.pointerId))return;ptrs.current.set(e.pointerId,[e.clientX,e.clientY]);
    const pz=pinch.current;if(pz&&ptrs.current.size>=2){const [a,b]=[...ptrs.current.values()];const d=Math.hypot(a[0]-b[0],a[1]-b[1]);const s=Math.max(0.3,Math.min(20,pz.v.s*d/pz.d));const c:P=[(a[0]+b[0])/2,(a[1]+b[1])/2];const bb=svgRef.current!.getBoundingClientRect();
      const wx=(pz.c[0]-bb.left-pz.v.tx)/pz.v.s,wy=(pz.c[1]-bb.top-pz.v.ty)/pz.v.s;setView({s,tx:c[0]-bb.left-wx*s,ty:c[1]-bb.top-wy*s});return}
    const d=drag.current;if(!d)return;const dx=e.clientX-d.start[0],dy=e.clientY-d.start[1];if(!d.moved&&Math.hypot(dx,dy)<5)return;d.moved=true;
    if(d.kind==="pan"){setView({...d.v0!,tx:d.v0!.tx+dx,ty:d.v0!.ty+dy});return}
    const g0=d.g0!;const wdx=dx/view.s,wdy=dy/view.s;
    if(d.kind==="room"){setLive({id:d.id!,g:{...g0,pos:[Math.round(g0.pos[0]+wdx),Math.round(g0.pos[1]+wdy)]}});return}
    const p0=g0.pts[d.i!];setLive({id:d.id!,g:moveVertex(g0,d.i!,[Math.round(p0[0]+wdx),Math.round(p0[1]+wdy)])})};
  const up=(e:React.PointerEvent,tap?:()=>void)=>{ptrs.current.delete(e.pointerId);if(ptrs.current.size<2)pinch.current=null;
    const d=drag.current;drag.current=null;if(!d)return;
    if(!d.moved){tap?.();return}
    if((d.kind==="v"||d.kind==="room")&&live&&live.id===d.id)commit(d.id!,live.g)};
  // ---- вибрана стіна: довжина, замок, розрізати; рулетка друкує число + Enter/Tab → наступна стіна
  const inRef=useRef<HTMLInputElement|null>(null);
  const selG=sel?geo(sel.id):null;const n=selG?selG.pts.length:0;
  const edgeLen=(g:Geo,i:number)=>{const a=g.pts[i],b=g.pts[(i+1)%g.pts.length];return Math.hypot(b[0]-a[0],b[1]-a[1])};
  const [txt,setTxt]=useState("");
  useEffect(()=>{if(sel?.kind==="edge"&&selG){setTxt(inStr(edgeLen(selG,sel.i)));setTimeout(()=>{inRef.current?.focus();inRef.current?.select()},30)}},[sel?.id,sel?.kind,sel?.i,n]);// eslint-disable-line react-hooks/exhaustive-deps
  const applyLen=(next:boolean)=>{if(!sel||sel.kind!=="edge"||!selG)return;const v=parseInches(txt);
    if(v!==null&&v>0&&Math.abs(v-edgeLen(selG,sel.i))>0.01)commit(sel.id,setEdgeLen(selG,sel.i,v));
    if(next)setSel({...sel,i:(sel.i+1)%n})};
  const setLock=(L:Lock)=>{if(!sel||!selG)return;const locks=[...selG.locks];locks[sel.i]=L;let g:Geo={...selG,locks};
    if(L){const a=g.pts[sel.i];g=moveVertex(g,(sel.i+1)%n,L==="H"?[g.pts[(sel.i+1)%n][0],a[1]]:[a[0],g.pts[(sel.i+1)%n][1]])}commit(sel.id,g)};
  const split=()=>{if(!sel||!selG)return;const i=sel.i,a=selG.pts[i],b=selG.pts[(i+1)%n];const m:P=[r16((a[0]+b[0])/2),r16((a[1]+b[1])/2)];
    const pts=[...selG.pts.slice(0,i+1),m,...selG.pts.slice(i+1)];const locks=[...selG.locks.slice(0,i+1),selG.locks[i],...selG.locks.slice(i+1)];commit(sel.id,{...selG,pts,locks});setSel({...sel,i})};
  const delVertex=()=>{if(!sel||!selG||n<=3)return;const k=sel.i;const pts=selG.pts.filter((_,j)=>j!==k);const locks=selG.locks.filter((_,j)=>j!==k);const p=(k-1+n)%n;const lk=[...locks];const pi=p>k?p-1:p;lk[pi]=autoLock(pts[pi],pts[(pi+1)%pts.length]);commit(sel.id,{...selG,pts,locks:lk});setSel({id:sel.id,kind:"room",i:0})};
  const addRoom=()=>{let x1=0;for(const r of rooms){const g=geo(r.id);x1=Math.max(x1,g.pos[0]+Math.max(...g.pts.map(p=>p[0])))}
    onAdd({name:`Кімната ${rooms.length+1}`,length:"120",width:"96",outline:{pts:[[0,0],[120,0],[120,96],[0,96]]},locks:["H","V","H","V"],floorPos:{x:x1+36,y:0}})};
  const X=(g:Geo,p:P)=>(p[0]+g.pos[0])*view.s+view.tx,Y=(g:Geo,p:P)=>(p[1]+g.pos[1])*view.s+view.ty;
  const grid=useMemo(()=>{const st=12*view.s;if(st<6)return null;const ls=[];const x0=((view.tx%st)+st)%st,y0=((view.ty%st)+st)%st;
    for(let x=x0;x<vw;x+=st)ls.push(<line key={"x"+x} x1={x} y1={0} x2={x} y2={vh} stroke="#2a2f36" strokeWidth={1}/>);for(let y=y0;y<vh;y+=st)ls.push(<line key={"y"+y} x1={0} y1={y} x2={vw} y2={y} stroke="#2a2f36" strokeWidth={1}/>);return ls},[view,vw,vh]);
  const btn:React.CSSProperties={border:"none",borderRadius:999,background:"#3a3f47",color:"#fff",padding:"10px 14px",fontWeight:800,fontSize:15};
  const ov=<div style={{position:"fixed",inset:0,zIndex:1000,background:"#1b1d21",color:"#fff",touchAction:"none",userSelect:"none"}}>
    <svg ref={svgRef} width={vw} height={vh} style={{display:"block",touchAction:"none"}}
      onPointerDown={e=>down(e,"pan")} onPointerMove={move} onPointerUp={e=>up(e,()=>setSel(null))} onPointerCancel={e=>up(e)}
      onWheel={e=>{const bb=svgRef.current!.getBoundingClientRect();const s=Math.max(0.3,Math.min(20,view.s*Math.exp(-e.deltaY*0.002)));const wx=(e.clientX-bb.left-view.tx)/view.s,wy=(e.clientY-bb.top-view.ty)/view.s;setView({s,tx:e.clientX-bb.left-wx*s,ty:e.clientY-bb.top-wy*s})}}>
      {grid}
      {rooms.map(r=>{const g=geo(r.id);const on=sel?.id===r.id;const pts=g.pts;const d=pts.map((p,i)=>`${i?"L":"M"}${X(g,p)},${Y(g,p)}`).join(" ")+"Z";
        const cx=pts.reduce((a,p)=>a+p[0],0)/pts.length,cy=pts.reduce((a,p)=>a+p[1],0)/pts.length;const sq=Math.abs(area(pts))/144;
        return <g key={r.id}>
          <path d={d} fill={on?"rgba(47,109,246,.22)":"rgba(120,140,170,.14)"} stroke="#e4e7ec" strokeWidth={2} onPointerDown={e=>down(e,"pan")} onPointerUp={e=>up(e,()=>setSel({id:r.id,kind:"room",i:0}))}/>
          {(r.walls||[]).map(w=><line key={w.id} x1={X(g,[w.x1,w.y1])} y1={Y(g,[w.x1,w.y1])} x2={X(g,[w.x2,w.y2])} y2={Y(g,[w.x2,w.y2])} stroke="#98a2b3" strokeWidth={Math.max(2,(w.th||4.5)*view.s)} strokeLinecap="butt" pointerEvents="none"/>)}
          {pts.map((a,i)=>{const b=pts[(i+1)%pts.length];const x1=X(g,a),y1=Y(g,a),x2=X(g,b),y2=Y(g,b);const len=Math.hypot(b[0]-a[0],b[1]-a[1]);const nx=(y2-y1)/(Math.hypot(x2-x1,y2-y1)||1),ny=-(x2-x1)/(Math.hypot(x2-x1,y2-y1)||1);
            const es=on&&sel?.kind==="edge"&&sel.i===i;const mx=(x1+x2)/2,my=(y1+y2)/2;const L=g.locks[i];
            return <g key={i}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={es?"#fdb022":"transparent"} strokeWidth={es?5:22} strokeLinecap="round" onPointerDown={e=>down(e,"pan")} onPointerUp={e=>up(e,()=>setSel({id:r.id,kind:"edge",i}))}/>
              {es&&<line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={22} onPointerDown={e=>down(e,"pan")} onPointerUp={e=>up(e,()=>setSel({id:r.id,kind:"edge",i}))}/>}
              <text x={mx+nx*16} y={my+ny*16+4} textAnchor="middle" fontSize={12} fontWeight={700} fill={es?"#fdb022":"#d0d5dd"} pointerEvents="none">{fmtInches(len)}</text>
              {on&&L&&<g pointerEvents="none"><rect x={mx+nx*36-9} y={my+ny*36-9} width={18} height={18} rx={4} fill="#1b1d21" stroke="#98a2b3"/><text x={mx+nx*36} y={my+ny*36+4} textAnchor="middle" fontSize={11} fontWeight={800} fill="#e4e7ec">{L}</text></g>}
            </g>})}
          {on&&pts.map((p,i)=><circle key={"v"+i} cx={X(g,p)} cy={Y(g,p)} r={sel?.kind==="vertex"&&sel.i===i?11:9} fill={sel?.kind==="vertex"&&sel.i===i?"#fdb022":"#1b1d21"} stroke="#fff" strokeWidth={2} style={{cursor:"move"}}
            onPointerDown={e=>down(e,"v",r.id,i)} onPointerUp={e=>up(e,()=>setSel({id:r.id,kind:"vertex",i}))}/>)}
          <text x={X(g,[cx,cy])} y={Y(g,[cx,cy])-22} textAnchor="middle" fontSize={14} fontWeight={800} fill="#e4e7ec" pointerEvents="none">{r.name||"Кімната"}</text>
          <text x={X(g,[cx,cy])} y={Y(g,[cx,cy])-6} textAnchor="middle" fontSize={11} fill="#98a2b3" pointerEvents="none">{sq.toFixed(1)} sq ft</text>
          <g style={{cursor:"move"}} onPointerDown={e=>down(e,"room",r.id)} onPointerUp={e=>up(e,()=>setSel({id:r.id,kind:"room",i:0}))}>
            <circle cx={X(g,[cx,cy])} cy={Y(g,[cx,cy])+14} r={16} fill="transparent"/>
            <circle cx={X(g,[cx,cy])} cy={Y(g,[cx,cy])+14} r={7} fill="#e4e7ec"/>
            <line x1={X(g,[cx,cy])-13} y1={Y(g,[cx,cy])+14} x2={X(g,[cx,cy])+13} y2={Y(g,[cx,cy])+14} stroke="#e4e7ec" strokeWidth={1.5}/>
            <line x1={X(g,[cx,cy])} y1={Y(g,[cx,cy])+1} x2={X(g,[cx,cy])} y2={Y(g,[cx,cy])+27} stroke="#e4e7ec" strokeWidth={1.5}/>
          </g>
        </g>})}
    </svg>
    <div style={{position:"absolute",top:"max(12px, env(safe-area-inset-top))",left:12,right:12,display:"flex",gap:8,alignItems:"center"}}>
      <button style={btn} onClick={onClose}>← Назад</button>
      <b style={{flex:1,textAlign:"center",fontSize:16}}>📐 Креслення</b>
      <button style={{...btn,opacity:hn?1:.4}} disabled={!hn} onClick={undo}>↶</button>
      <button style={btn} onClick={fit}>⤢</button>
      <button style={{...btn,background:"#2f6df6"}} onClick={addRoom}>＋ Кімната</button>
    </div>
    {!sel&&<div style={{position:"absolute",bottom:"max(14px, env(safe-area-inset-bottom))",left:12,right:12,textAlign:"center",fontSize:13,color:"#98a2b3"}}>Торкнись кімнати, стіни або кута. Хрестик у центрі — посунути кімнату. Двома пальцями — масштаб.</div>}
    {sel&&selG&&(()=>{const r=rooms.find(x=>x.id===sel.id);if(!r)return null;const a=roomAreas({...r,...toPatch(selG)} as Room);
      const box:React.CSSProperties={position:"absolute",left:8,right:8,bottom:"max(8px, env(safe-area-inset-bottom))",background:"#2a2e35",borderRadius:16,padding:12,display:"grid",gap:8,boxShadow:"0 -4px 20px rgba(0,0,0,.4)"};
      if(sel.kind==="edge")return <div style={box}>
        <div style={{display:"flex",gap:8,alignItems:"center"}}><b style={{flex:1}}>{r.name||"Кімната"} · стіна {sel.i+1} з {n}</b>
          <button style={btn} onClick={()=>setSel({...sel,i:(sel.i-1+n)%n})}>◀</button><button style={btn} onClick={()=>setSel({...sel,i:(sel.i+1)%n})}>▶</button></div>
        <input ref={inRef} value={txt} onChange={e=>setTxt(e.target.value)} onFocus={e=>e.target.select()} inputMode="decimal" placeholder='довжина, напр. 75 7/8'
          onKeyDown={e=>{if(e.key==="Enter"||e.key==="Tab"){e.preventDefault();applyLen(true)}}} onBlur={()=>applyLen(false)}
          style={{fontSize:26,fontWeight:800,padding:"10px 12px",borderRadius:12,border:"2px solid #fdb022",background:"#1b1d21",color:"#fff",width:"100%",boxSizing:"border-box"}}/>
        <small style={{color:"#98a2b3"}}>{(()=>{const v=parseInches(txt);return v?`= ${fmtInches(v)} · Enter/Tab або рулетка → наступна стіна`:"Введи довжину або зміряй рулеткою (режим клавіатури)"})()}</small>
        <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
          {(["H","V",""] as Lock[]).map(L=><button key={L||"free"} style={{...btn,background:selG.locks[sel.i]===L?"#2f6df6":"#3a3f47"}} onClick={()=>setLock(L)}>{L==="H"?"H — горизонт.":L==="V"?"V — вертик.":"вільна (коса)"}</button>)}
          <button style={btn} onClick={split}>✂️ Розрізати</button>
          <button style={btn} onClick={()=>setSel(null)}>Готово</button>
        </div>
      </div>;
      if(sel.kind==="vertex")return <div style={box}><div style={{display:"flex",gap:8,alignItems:"center"}}><b style={{flex:1}}>Кут {sel.i+1} · тягни, щоб змінити форму</b>
        <button style={{...btn,background:n>3?"#d92d20":"#3a3f47"}} disabled={n<=3} onClick={delVertex}>Прибрати кут</button><button style={btn} onClick={()=>setSel(null)}>Готово</button></div></div>;
      return <div style={box}><div style={{display:"flex",gap:8,alignItems:"center"}}><b style={{flex:1}}>{r.name||"Кімната"}</b><button style={btn} onClick={()=>setSel({id:r.id,kind:"edge",i:0})}>📏 Міряти стіни</button><button style={btn} onClick={()=>setSel(null)}>Готово</button></div>
        <small style={{color:"#d0d5dd"}}>Підлога {a.floorSqft??"—"} sq ft · периметр {a.perimeterFt??"—"} ft · стіни {a.wallsSqft??"—"} sq ft · {n} стін</small></div>;
    })()}
  </div>;
  return typeof document!=="undefined"?createPortal(ov,document.body):ov;
}
