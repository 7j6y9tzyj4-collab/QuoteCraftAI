"use client";
import {qmAlert} from "@/components/qm2/dialog";
import {useRef,useState,useEffect} from "react";
import dynamic from "next/dynamic";
import {createPortal} from "react-dom";
const Room3D=dynamic(()=>import("@/components/Room3D"),{ssr:false,loading:()=>null});
import type {ExportFn,ExportFmt,CaptureFn} from "@/components/Room3D";
import {cloudTopView} from "@/lib/scanCloudLoad";
import {placeFixture,rotateFixture,nudgeFixture,fixtureCenter,nearestWall} from "@/lib/fixtureEdit";
import {compressTileImage,type Tile} from "@/lib/tiles";
import {parseInches,fmtInches,roomAreas,FIXTURES,FIXTURE_MODELS,type Room,type Opening,type Part,type Fixture,type InnerWall,octagonPts} from "@/lib/survey";

// Ескіз кімнати з розмірів: вид зверху з нішами/вирізами й дверима/вікнами, розгортка 4 стін.
const WALLS=["A","B","C","D"] as const; // A — верх (довжина), B — право (ширина), C — низ, D — ліво
type V=[number,number];
const add=(a:V,b:V,k=1):V=>[a[0]+b[0]*k,a[1]+b[1]*k];


// Умовні позначення як на планах: у дюймах, (0,0) — на стіні ліворуч, y — углиб кімнати
const SW=1.2; // товщина лінії в дюймах (масштабується)
function fixtureSymbol(type:string,w:number,d:number){
  const st={fill:"#fff",stroke:"#344054",strokeWidth:SW,vectorEffect:"non-scaling-stroke" as const};
  const thin={fill:"none",stroke:"#667085",strokeWidth:SW*0.7,vectorEffect:"non-scaling-stroke" as const};
  switch(type){
    case "toilet":{const tw=w*0.9,td=d*0.3;return <g><rect x={(w-tw)/2} y={0} width={tw} height={td} rx={1.5} {...st}/><ellipse cx={w/2} cy={td+(d-td)/2} rx={w*0.42} ry={(d-td)/2*0.95} {...st}/><ellipse cx={w/2} cy={td+(d-td)/2+1} rx={w*0.28} ry={(d-td)/2*0.6} {...thin}/></g>}
    case "vanity":return <g><rect x={0} y={0} width={w} height={d} rx={1} {...st}/><ellipse cx={w/2} cy={d*0.5} rx={Math.min(w*0.3,9)} ry={Math.min(d*0.32,6.5)} {...st}/><circle cx={w/2} cy={d*0.18} r={0.9} {...thin}/></g>;
    case "sink":return <g><rect x={0} y={0} width={w} height={d} rx={3} {...st}/><ellipse cx={w/2} cy={d*0.55} rx={w*0.36} ry={d*0.32} {...thin}/><circle cx={w/2} cy={d*0.2} r={0.9} {...thin}/></g>;
    case "tub":return <g><rect x={0} y={0} width={w} height={d} rx={2} {...st}/><rect x={2.5} y={2.5} width={w-5} height={d-5} rx={Math.min(w,d)*0.35} {...thin}/><circle cx={w*0.12} cy={d/2} r={1.6} {...thin}/></g>;
    case "shower":return <g><rect x={0} y={0} width={w} height={d} {...st}/><line x1={0} y1={0} x2={w} y2={d} {...thin}/><line x1={w} y1={0} x2={0} y2={d} {...thin}/><circle cx={w/2} cy={d/2} r={2} {...st}/></g>;
    case "washer":case "dryer":return <g><rect x={0} y={0} width={w} height={d} rx={1} {...st}/><circle cx={w/2} cy={d*0.55} r={Math.min(w,d)*0.33} {...thin}/><rect x={2} y={1.5} width={w-4} height={3} {...thin}/></g>;
    case "fan":return <g><circle cx={w/2} cy={d/2} r={Math.min(w,d)/2} {...st}/><path d={`M${w/2},${d/2} m-4,-4 l8,8 m0,-8 l-8,8`} {...thin}/></g>;
    case "light":return <g><circle cx={w/2} cy={d/2} r={Math.min(w,d)/2} {...st}/><circle cx={w/2} cy={d/2} r={Math.min(w,d)/5} {...thin}/></g>;
    case "heater":return <g><rect x={0} y={0} width={w} height={d} {...st}/>{Array.from({length:Math.max(2,Math.floor(w/3))},(_,i)=><line key={i} x1={(i+1)*w/(Math.max(2,Math.floor(w/3))+1)} y1={0} x2={(i+1)*w/(Math.max(2,Math.floor(w/3))+1)} y2={d} {...thin}/>)}</g>;
    case "cabinet":return <g><rect x={0} y={0} width={w} height={d} {...st}/><line x1={0} y1={0} x2={w} y2={d} {...thin}/><line x1={w} y1={0} x2={0} y2={d} {...thin}/></g>;
    case "mirror":return <g><rect x={0} y={0} width={w} height={Math.max(d,1.5)} {...st}/><line x1={0} y1={0} x2={w} y2={Math.max(d,1.5)} {...thin}/></g>;
    case "vanityLight":return <g>{[0.2,0.5,0.8].map((t,i)=><circle key={i} cx={w*t} cy={Math.max(d,2)/2} r={Math.max(d,2)/2} {...st}/>)}</g>;
    case "towelBar":return <line x1={0} y1={Math.max(d,1.5)/2} x2={w} y2={Math.max(d,1.5)/2} stroke="#344054" strokeWidth={SW*1.5} vectorEffect="non-scaling-stroke"/>;
    default:return <rect x={0} y={0} width={w} height={d} rx={1} {...st}/>;
  }
}
// дюйми з дробом без футів: 58 3/8
function inStr(n:number){const r=Math.round(n*16)/16;const w=Math.floor(r);let a=Math.round((r-w)*16),b=16;if(!a)return String(w);while(a%2===0){a/=2;b/=2}return `${w?w+" ":""}${a}/${b}`}
// поле для розміру: приймає 58 3/8, 4' 10", 58.375; зберігає по Enter або коли відпустив
function NumIn({v,on,w=64,title}:{v:number;on:(n:number)=>void;w?:number;title?:string}){
  const [t,setT]=useState(inStr(v));useEffect(()=>setT(inStr(v)),[v]);
  const go=()=>{const n=parseInches(t);if(n!==null&&Math.abs(n-v)>0.001)on(n);else setT(inStr(v))};
  return <input value={t} title={title} onChange={e=>setT(e.target.value)} onBlur={go} onKeyDown={e=>{if(e.key==="Enter")(e.target as HTMLInputElement).blur()}} onFocus={e=>e.target.select()} style={{width:w,padding:"5px 6px",fontSize:15,textAlign:"center"}}/>;
}
// знімок 3D для рендеру: на iPhone (3× екран) PNG виходить >2 МБ і сервер його не приймав → зменшуємо до 1280px JPEG
function shrinkShot(url:string):Promise<string>{return new Promise(ok=>{const im=new Image();im.onload=()=>{const k=Math.min(1,1280/Math.max(im.width,im.height));const c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);const g=c.getContext("2d")!;g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);ok(c.toDataURL("image/jpeg",0.9))};im.onerror=()=>ok(url);im.src=url})}
// 📐 змінити розмір кімнати так, щоб двері/вікна/предмети/перегородки лишились на тій самій відстані від нерухомого кута
type RzBase={L:number;W:number;openings:Opening[];fixtures:Fixture[];walls:InnerWall[];ceiling?:Room["ceiling"]};
function resizePatch(b:RzBase,nL:number,nW:number,fixX:"start"|"end",fixY:"start"|"end"):Partial<Room>{
  const dx=nL-b.L,dy=nW-b.W,sx=fixX==="end"?dx:0,sy=fixY==="end"?dy:0;
  const oldLen=[b.L,b.W,b.L,b.W],newLen=[nL,nW,nL,nW],shift=[sx,sy,dx-sx,dy-sy];
  const ix=(wl?:string)=>Math.max(0,["A","B","C","D"].indexOf(wl||"A"));
  const reT=(wl:string|undefined,t:number|undefined,w:number)=>{const k=ix(wl);const of=Math.max(0,oldLen[k]-w),nf=Math.max(0,newLen[k]-w);const st=(typeof t==="number"?t:0.5)*of+shift[k];return nf>0?Math.max(0,Math.min(1,st/nf)):0};
  return {length:inStr(nL),width:inStr(nW),outline:undefined,
    openings:b.openings.map(o=>({...o,t:reT(o.wall,o.t,parseInches(o.w)||0)})),
    fixtures:b.fixtures.map(f=>({...f,t:reT(f.wall,f.t,f.w||24)})),
    walls:b.walls.map(w=>({...w,x1:w.x1+sx,x2:w.x2+sx,y1:w.y1+sy,y2:w.y2+sy})),
    ...(b.ceiling?{ceiling:{...b.ceiling,cx:b.ceiling.cx+sx,cy:b.ceiling.cy+sy}}:{})};
}
const FROM=["від лівого кута","від верхнього кута","від правого кута","від нижнього кута"];
const FIX_H:Record<string,number>={toilet:30,vanity:34,sink:34,tub:20,shower:80,washer:36,dryer:36,fan:6,light:6,heater:24,cabinet:84,other:30};
const CEIL=new Set(["fan","light"]);
export default function RoomSketch({room,onRoom,onOpening,onPart,onFixture,onRender,rendering}:{room:Room;onRoom?:(patch:Partial<Room>)=>void;onOpening?:(id:string,patch:Partial<Opening>)=>void;onPart?:(id:string,patch:Partial<Part>)=>void;onFixture?:(id:string,patch:Partial<Fixture>|null)=>void;onRender?:(sketchPng:string,view?:string,aspect?:number)=>void;rendering?:boolean}){
  const captureRef=useRef<CaptureFn|null>(null);
  const exportRef=useRef<ExportFn|null>(null);
  const [exp,setExp]=useState(false);
  async function download(fmt:ExportFmt){
    const fn=exportRef.current;if(!fn){void qmAlert("3D ще не готове — спробуй за секунду.");return}
    try{const blob=await fn(fmt);const name=`${(room.name||"room").replace(/[^\w\u0400-\u04ff -]+/g,"").trim()||"room"}.${fmt}`;
      const file=new File([blob],name,{type:blob.type});
      // iPhone: USDZ → одразу AR Quick Look (посилання rel="ar" з картинкою всередині); інше — через share sheet («Зберегти у Файли»)
      const ios=/iPhone|iPad/.test(navigator.userAgent);
      if(ios&&fmt==="usdz"){const url=URL.createObjectURL(blob);const a=document.createElement("a");a.rel="ar";a.href=url;const img=document.createElement("img");img.alt="";img.style.display="none";a.appendChild(img);document.body.appendChild(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(url)},60000);return}
      if(ios&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:name});return}
      const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
    catch(e){void qmAlert("Експорт не вийшов: "+(e instanceof Error?e.message:String(e)))}
  }
  // Усі хуки — до раннього return (інакше React #310, коли розміри з'являються після першого рендера)
  const [view,setView]=useState<"2d"|"3d">("2d");
  const [pt,setPt]=useState(false);const [tilesOpen,setTilesOpen]=useState(false);
  const [dims,setDims]=useState(1); // 0 вимк · 1 основні · 2 всі
  const [full,setFull]=useState(false);
  const [sel,setSel]=useState<string|null>(null);
  const [edit,setEdit]=useState(false);
  const [anc,setAnc]=useState<"start"|"end">("start");
  const [aiTxt,setAiTxt]=useState("");const [aiBusy,setAiBusy]=useState(false);const [aiMsg,setAiMsg]=useState("");
  const [scanView,setScanView]=useState(false);
  // «привид» скану під моделями і на плані — щоб ставити моделі точно на реальні предмети
  const [ghost,setGhost]=useState(false);const [top,setTop]=useState<string|null>(null);
  useEffect(()=>{let dead=false;setTop(null);if(room.scanCloud)cloudTopView(room).then(u=>{if(!dead)setTop(u)});return()=>{dead=true}},[room.scanCloud?.path,room.length,room.width,room.height]);// eslint-disable-line react-hooks/exhaustive-deps
  const drag=useRef<{id:string;sx:number;sy:number;cx:number;cy:number;moved:boolean;mi?:DOMMatrix|null}|null>(null);
  const [selOp,setSelOp]=useState<string|null>(null);const [selW,setSelW]=useState<string|null>(null);const [selEdge,setSelEdge]=useState<number|null>(null);
  const drag2=useRef<{kind:"op"|"w"|"p1"|"p2"|"c";id:string;p0:[number,number];orig:InnerWall|null;moved:boolean;mi?:DOMMatrix|null;ci?:number;base?:RzBase}|null>(null);
  const hist=useRef<string[]>([]);const [histN,setHistN]=useState(0);
  const svgRef=useRef<SVGSVGElement|null>(null);
  // 🔍 план: зум / пересування / поворот двома пальцями (як у magicplan)
  const vpRef=useRef<SVGGElement|null>(null);
  const [pv,setPv]=useState({s:1,tx:0,ty:0,a:0});
  const gest=useRef<{pts:Map<number,[number,number]>;start?:{pv:{s:number;tx:number;ty:number;a:number};pts:[number,number][]}}>({pts:new Map()});
  const fut=useRef<string[]>([]);const [futN,setFutN]=useState(0);
  const [rot,setRot]=useState({yaw:35,pitch:30});
  const dragRef=useRef<{x:number;y:number;yaw:number;pitch:number}|null>(null);
  const L=parseInches(room.length),W=parseInches(room.width),H=parseInches(room.height);
  if(!L||!W)return null;
  const corner:V[]=[[0,0],[L,0],[L,W],[0,W]];
  const dir:V[]=[[1,0],[0,1],[-1,0],[0,-1]];
  const nrm:V[]=[[0,-1],[1,0],[0,1],[-1,0]];
  const len=[L,W,L,W];
  const parts=(room.parts||[]).map((p,i)=>({...p,a:parseInches(p.length)||0,d:parseInches(p.depth)||0,wall:p.wall||(p.kind==="cut"?["AB","BC","CD","DA"][i%4]:WALLS[i%4]),pos:p.pos||"end"})).filter(p=>p.a>0&&p.d>0);
  const cut:Record<number,{a:number;d:number}|undefined>={};
  for(const p of parts)if(p.kind==="cut"){const k=["AB","BC","CD","DA"].indexOf(p.wall);if(k>=0&&!cut[k])cut[k]={a:Math.min(p.a,len[k]-1),d:Math.min(p.d,len[(k+1)%4]-1)}}
  const pts:V[]=[];
  for(let k=0;k<4;k++){
    const startOff=cut[(k+3)%4]?.d||0,endOff=cut[k]?.a||0;
    pts.push(add(corner[k],dir[k],startOff));
    const alc=parts.filter(p=>p.kind==="add"&&p.wall===WALLS[k]).map(p=>{const free=len[k]-startOff-endOff;const a=Math.min(p.a,free);const t=p.pos==="start"?startOff:p.pos==="middle"?startOff+(free-a)/2:len[k]-endOff-a;return {t,a,d:p.d}}).sort((x,y)=>x.t-y.t);
    for(const x of alc){const p1=add(corner[k],dir[k],x.t);pts.push(p1,add(p1,nrm[k],x.d),add(add(p1,nrm[k],x.d),dir[k],x.a),add(p1,dir[k],x.a))}
    const endPt=add(corner[k],dir[k],len[k]-endOff);pts.push(endPt);
    const c=cut[k];if(c){const q=add(endPt,dir[(k+1)%4],c.d);pts.push(q,add(q,dir[k],c.a))}
  }
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const vw=340,pad=38;
  const k=Math.min((vw-2*pad)/(maxX-minX),(250-2*pad)/(maxY-minY));
  const X=(x:number)=>pad+(x-minX)*k,Y=(y:number)=>pad+(y-minY)*k;
  const vh=(maxY-minY)*k+2*pad;
  const poly=pts.map(p=>`${X(p[0])},${Y(p[1])}`).join(" ");
  // ---- редагування плану пальцем ----
  const cur=()=>JSON.stringify({length:room.length,width:room.width,openings:room.openings||[],fixtures:room.fixtures||[],walls:room.walls||[],outline:room.outline??null,parts:room.parts||[]});
  const snap=()=>{if(!onRoom)return;hist.current.push(cur());if(hist.current.length>40)hist.current.shift();setHistN(hist.current.length);fut.current=[];setFutN(0)};
  const undo=()=>{const h=hist.current.pop();setHistN(hist.current.length);if(!h||!onRoom)return;fut.current.push(cur());setFutN(fut.current.length);const o=JSON.parse(h);onRoom({...o,outline:o.outline||undefined})};
  const redo=()=>{const h=fut.current.pop();setFutN(fut.current.length);if(!h||!onRoom)return;hist.current.push(cur());setHistN(hist.current.length);const o=JSON.parse(h);onRoom({...o,outline:o.outline||undefined})};
  // екранна точка → координати viewBox (без зуму/повороту плану)
  const toView=(e:{clientX:number;clientY:number}):[number,number]|null=>{const sv=svgRef.current;const m=sv?.getScreenCTM();if(!sv||!m)return null;const pt=sv.createSVGPoint();pt.x=e.clientX;pt.y=e.clientY;const q=pt.matrixTransform(m.inverse());return [q.x,q.y]};
  const gestOn=full||edit;
  const pvTf=`translate(${pv.tx} ${pv.ty}) translate(${vw/2} ${vh/2}) rotate(${pv.a}) scale(${pv.s}) translate(${-vw/2} ${-vh/2})`;
  // точка плану (у координатах viewBox до трансформації), що зараз під екранною точкою q
  const unTf=(q:[number,number],v:{s:number;tx:number;ty:number;a:number}):[number,number]=>{const r=-v.a*Math.PI/180;const x=q[0]-v.tx-vw/2,y=q[1]-v.ty-vh/2;return [(x*Math.cos(r)-y*Math.sin(r))/v.s+vw/2,(x*Math.sin(r)+y*Math.cos(r))/v.s+vh/2]};
  const gDown=(e:React.PointerEvent)=>{clearSel();if(!gestOn)return;const q=toView(e);if(!q)return;try{svgRef.current?.setPointerCapture(e.pointerId)}catch{}const g=gest.current;g.pts.set(e.pointerId,q);g.start={pv,pts:[...g.pts.values()]}};
  const gMove=(e:React.PointerEvent)=>{const g=gest.current;if(!g.pts.has(e.pointerId)||!g.start){if(edit)dragMove(e);return}
    const q=toView(e);if(!q)return;g.pts.set(e.pointerId,q);const now=[...g.pts.values()];const st=g.start;
    if(now.length===1&&st.pts.length===1){setPv({...st.pv,tx:st.pv.tx+now[0][0]-st.pts[0][0],ty:st.pv.ty+now[0][1]-st.pts[0][1]});return}
    if(now.length>=2&&st.pts.length>=2){const [a0,b0]=st.pts,[a1,b1]=now;const d0=Math.hypot(b0[0]-a0[0],b0[1]-a0[1])||1,d1=Math.hypot(b1[0]-a1[0],b1[1]-a1[1])||1;
      const ang0=Math.atan2(b0[1]-a0[1],b0[0]-a0[0]),ang1=Math.atan2(b1[1]-a1[1],b1[0]-a1[0]);
      const s2=Math.max(0.4,Math.min(8,st.pv.s*d1/d0));let a2=st.pv.a+(ang1-ang0)*180/Math.PI;const near=Math.round(a2/90)*90;if(Math.abs(a2-near)<6)a2=near;
      const m0:[number,number]=[(a0[0]+b0[0])/2,(a0[1]+b0[1])/2],m1:[number,number]=[(a1[0]+b1[0])/2,(a1[1]+b1[1])/2];
      const p=unTf(m0,st.pv);const r=a2*Math.PI/180;const x=(p[0]-vw/2)*s2,y=(p[1]-vh/2)*s2;
      setPv({s:s2,a:a2,tx:m1[0]-vw/2-(x*Math.cos(r)-y*Math.sin(r)),ty:m1[1]-vh/2-(x*Math.sin(r)+y*Math.cos(r))})}};
  const gUp=(e:React.PointerEvent)=>{const g=gest.current;if(g.pts.delete(e.pointerId)){g.start=g.pts.size?{pv,pts:[...g.pts.values()]}:undefined;return}if(edit)dragEnd()};
  const gWheel=(e:React.WheelEvent)=>{if(!gestOn)return;const q=toView(e);if(!q)return;const s2=Math.max(0.4,Math.min(8,pv.s*Math.exp(-e.deltaY*0.002)));const p=unTf(q,pv);const r=pv.a*Math.PI/180;const x=(p[0]-vw/2)*s2,y=(p[1]-vh/2)*s2;setPv({...pv,s:s2,tx:q[0]-vw/2-(x*Math.cos(r)-y*Math.sin(r)),ty:q[1]-vh/2-(x*Math.sin(r)+y*Math.cos(r))})};
  const pvDefault=pv.s===1&&pv.tx===0&&pv.ty===0&&pv.a===0;
  const pvBtns=view==="2d"&&<span style={{display:"inline-flex",gap:4}}>
    <button type="button" title="Повернути план на 90°" onClick={()=>setPv(v=>({...v,a:(Math.round(v.a/90)*90+90)%360}))} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:"#eef2f7",color:"#344054"}}>⟳ 90°</button>
    {!pvDefault&&<button type="button" title="Вмістити план" onClick={()=>setPv({s:1,tx:0,ty:0,a:0})} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:"#eef2f7",color:"#344054"}}>⤢ Вмістити</button>}</span>;
  const clearSel=()=>{setSel(null);setSelOp(null);setSelW(null);setSelEdge(null)};
  // mInv — матриця, «заморожена» на початку перетягування: коли під пальцем з'являється панель (план зсувається вниз), предмет не стрибає
  const ctmInv=()=>(vpRef.current||svgRef.current)?.getScreenCTM()?.inverse()||null;
  const toPlan=(e:{clientX:number;clientY:number},mInv?:DOMMatrix|null):V|null=>{const sv=svgRef.current;const mi=mInv||ctmInv();if(!sv||!mi)return null;const pt=sv.createSVGPoint();pt.x=e.clientX;pt.y=e.clientY;const q=pt.matrixTransform(mi);return [(q.x-pad)/k+minX,(q.y-pad)/k+minY]};
  const iwalls=room.walls||[];
  const q4=(n:number)=>Math.round(n*4)/4;
  // прилипання до стін кімнати й кінців інших стін (2")
  const snapV=(v:number,cands:number[])=>{let b=v,bd=2;for(const c of cands){const d=Math.abs(c-v);if(d<bd){bd=d;b=c}}return q4(b)};
  const setWalls=(list:InnerWall[])=>onRoom?.({walls:list});
  const updWall=(id:string,patch:Partial<InnerWall>)=>setWalls(iwalls.map(w=>w.id===id?{...w,...patch}:w));
  const dragMove=(e:React.PointerEvent)=>{const d=drag2.current;if(!d)return;const p=toPlan(e,d.mi);if(!p)return;const dx=p[0]-d.p0[0],dy=p[1]-d.p0[1];if(!d.moved&&Math.hypot(dx,dy)<0.8)return;d.moved=true;
    if(d.kind==="c"&&d.base){const b=d.base,ci=d.ci||0;const right=ci===1||ci===2,bottom=ci===2||ci===3;
      const nL=Math.max(12,q4(right?b.L+dx:b.L-dx)),nW=Math.max(12,q4(bottom?b.W+dy:b.W-dy));
      onRoom?.(resizePatch(b,nL,nW,right?"start":"end",bottom?"start":"end"));return}
    if(d.kind==="op"){const o=(room.openings||[]).find(x=>x.id===d.id);if(!o)return;const wl=nearestWall(room,p[0],p[1]);const kk=WALLS.indexOf(wl as any);const ow=parseInches(o.w)||0;const along=(p[0]-corner[kk][0])*dir[kk][0]+(p[1]-corner[kk][1])*dir[kk][1];const free=len[kk]-ow;const st=Math.max(0,Math.min(free,q4(along-ow/2)));onOpening?.(o.id,{wall:wl,t:free>0?st/free:0});return}
    const w=d.orig;if(!w)return;const xs=[0,L,...iwalls.filter(x=>x.id!==w.id).flatMap(x=>[x.x1,x.x2])],ys=[0,W,...iwalls.filter(x=>x.id!==w.id).flatMap(x=>[x.y1,x.y2])];
    if(d.kind==="w"){const nx1=snapV(w.x1+dx,xs),ny1=snapV(w.y1+dy,ys);updWall(w.id,{x1:nx1,y1:ny1,x2:q4(w.x2+(nx1-w.x1)),y2:q4(w.y2+(ny1-w.y1))});return}
    // кінець стіни: тримаємо рівно по горизонталі/вертикалі
    const fx=d.kind==="p1"?w.x2:w.x1,fy=d.kind==="p1"?w.y2:w.y1;let nx=p[0],ny=p[1];if(Math.abs(nx-fx)>Math.abs(ny-fy))ny=fy;else nx=fx;nx=snapV(Math.max(0,Math.min(L,nx)),xs);ny=snapV(Math.max(0,Math.min(W,ny)),ys);
    updWall(w.id,d.kind==="p1"?{x1:nx,y1:ny}:{x2:nx,y2:ny})};
  const dragEnd=()=>{drag2.current=null};
  const startDrag=(e:React.PointerEvent,kind:"op"|"w"|"p1"|"p2",id:string)=>{e.stopPropagation();const mi=ctmInv();const p=toPlan(e,mi);if(!p)return;try{svgRef.current?.setPointerCapture(e.pointerId)}catch{}snap();drag2.current={kind,id,p0:p,orig:iwalls.find(w=>w.id===id)||null,moved:false,mi};clearSel();if(kind==="op")setSelOp(id);else setSelW(id)};
  const baseNow=():RzBase=>({L,W,openings:room.openings||[],fixtures:room.fixtures||[],walls:iwalls,ceiling:room.ceiling});
  const startCorner=(e:React.PointerEvent,ci:number)=>{e.stopPropagation();const mi=ctmInv();const p=toPlan(e,mi);if(!p)return;try{svgRef.current?.setPointerCapture(e.pointerId)}catch{}snap();drag2.current={kind:"c",id:"c"+ci,p0:p,orig:null,moved:false,mi,ci,base:baseNow()};clearSel()};
  async function sharePlan(){const sv=svgRef.current;if(!sv)return;const c0=sv.cloneNode(true) as SVGSVGElement;c0.setAttribute("width",String(vw*3));c0.setAttribute("height",String(vh*3));c0.style.border="none";
    const xml=new XMLSerializer().serializeToString(c0);const img=new Image();const url=URL.createObjectURL(new Blob([xml],{type:"image/svg+xml"}));
    await new Promise<void>((ok,bad)=>{img.onload=()=>ok();img.onerror=()=>bad(new Error("svg"));img.src=url});
    const cv=document.createElement("canvas");cv.width=vw*3;cv.height=vh*3;const g=cv.getContext("2d")!;g.fillStyle="#fff";g.fillRect(0,0,cv.width,cv.height);g.drawImage(img,0,0,cv.width,cv.height);URL.revokeObjectURL(url);
    const blob:Blob|null=await new Promise(r=>cv.toBlob(r,"image/png"));if(!blob)return;const name=`${(room.name||"plan").replace(/[^\w\u0400-\u04ff -]+/g,"").trim()||"plan"} - plan.png`;const file=new File([blob],name,{type:"image/png"});
    try{if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:name});return}}catch{return}
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove()}

  // прорізи — по головних стінах, по черзі
  const ops=(room.openings||[]).map((o,i)=>({...o,wall:o.wall||WALLS[i%4],ow:parseInches(o.w)||0}));
  const byWall:Record<string,typeof ops>={A:[],B:[],C:[],D:[]};for(const o of ops)byWall[o.wall].push(o);
  const segs:{p:V;q:V;k:number;door:boolean;swing:"in"|"out";hinge:"left"|"right";id:string}[]=[];
  for(let k=0;k<4;k++){const list=byWall[WALLS[k]];const total=list.reduce((a,o)=>a+o.ow*(o.count||1),0);const gap=Math.max(0,(len[k]-total)/(list.length+1));let cur=gap;
    for(const o of list)for(let c=0;c<(o.count||1);c++){const start=typeof o.t==="number"&&c===0?Math.max(0,Math.min(len[k]-o.ow,o.t*(len[k]-o.ow))):cur;segs.push({p:add(corner[k],dir[k],start),q:add(corner[k],dir[k],start+o.ow),k,door:/двер|door/i.test(o.name),swing:o.swing||"in",hinge:o.hinge||"left",id:o.id});cur=start+o.ow+gap}}
  const f=(i:number)=>inStr(i)+"\"";
  const mid=(k:number)=>add(corner[k],dir[k],len[k]/2);
  const lbl=(kk:number)=>{const m=mid(kk);const edge=kk===0?minY:kk===1?maxX:kk===2?maxY:minX;const o:V=kk%2?[edge,m[1]]:[m[0],edge];const oo=add(o,nrm[kk],14/k);return {x:X(oo[0]),y:Y(oo[1]),rot:kk%2?90*(kk===1?1:-1):0}};
  // 📏 живі розміри для вибраного: відстань до кутів уздовж стіни / до стін кімнати (видно, поки тягнеш)
  const dimLn=(key:string,a:V,b:V,off:V,txt:string)=>{const A=add(a,off,1),Bp=add(b,off,1);const mx=(X(A[0])+X(Bp[0]))/2,my=(Y(A[1])+Y(Bp[1]))/2;const ln=Math.hypot(b[0]-a[0],b[1]-a[1]);if(ln<0.5)return null;
    return <g key={key} pointerEvents="none"><line x1={X(A[0])} y1={Y(A[1])} x2={X(Bp[0])} y2={Y(Bp[1])} stroke="#f04438" strokeWidth={1.2}/>
      <line x1={X(A[0])} y1={Y(A[1])-0} x2={X(a[0])} y2={Y(a[1])} stroke="#f04438" strokeWidth={0.8} strokeDasharray="2 2"/><line x1={X(Bp[0])} y1={Y(Bp[1])} x2={X(b[0])} y2={Y(b[1])} stroke="#f04438" strokeWidth={0.8} strokeDasharray="2 2"/>
      <circle cx={X(A[0])} cy={Y(A[1])} r={2} fill="#f04438"/><circle cx={X(Bp[0])} cy={Y(Bp[1])} r={2} fill="#f04438"/>
      <text x={mx} y={my} textAnchor="middle" dominantBaseline="middle" fontSize={11} fontWeight={800} fill="#b42318" stroke="#fff" strokeWidth={3} paintOrder="stroke">{txt}</text></g>};
  const liveDims=(()=>{if(!edit)return null;const out:React.ReactNode[]=[];const inw=(kk:number,d:number):V=>[-nrm[kk][0]*d/k,-nrm[kk][1]*d/k];
    if(selOp){const sg=segs.find(x=>x.id===selOp);if(sg){const kk=sg.k;const c0=corner[kk],c1=corner[(kk+1)%4];const o=inw(kk,22);
      out.push(dimLn("lo0",c0,sg.p,o,f(Math.hypot(sg.p[0]-c0[0],sg.p[1]-c0[1]))),dimLn("lo1",sg.q,c1,o,f(Math.hypot(c1[0]-sg.q[0],c1[1]-sg.q[1]))))}}
    if(sel){const fx=(room.fixtures||[]).find(x=>x.id===sel);const kk=fx?WALLS.indexOf(fx.wall as any):-1;if(fx&&kk>=0){const w=fx.w||24;const st=Math.max(0,Math.min(1,fx.t||0))*(len[kk]-w);const a=add(corner[kk],dir[kk],st),b=add(a,dir[kk],w);const c0=corner[kk],c1=corner[(kk+1)%4];const o=inw(kk,(fx.d||24)+(fx.off||0)+10);
      out.push(dimLn("lf0",c0,a,o,f(st)),dimLn("lf1",b,c1,o,f(Math.max(0,len[kk]-w-st))))}}
    if(selW){const w=iwalls.find(x=>x.id===selW);if(w){const hor=Math.abs(w.y2-w.y1)<Math.abs(w.x2-w.x1);const th=(w.th||4.5)/2;
      if(hor){const y=(w.y1+w.y2)/2,x=(Math.min(w.x1,w.x2)+Math.max(w.x1,w.x2))/2,x0=Math.min(w.x1,w.x2),x1=Math.max(w.x1,w.x2);
        out.push(dimLn("lw0",[x,0],[x,y-th],[0,0],f(y-th)),dimLn("lw1",[x,y+th],[x,W],[0,0],f(W-y-th)));
        if(x0>1)out.push(dimLn("lw2",[0,y],[x0,y],[0,-8/k],f(x0)));if(L-x1>1)out.push(dimLn("lw3",[x1,y],[L,y],[0,-8/k],f(L-x1)))}
      else{const x=(w.x1+w.x2)/2,y=(Math.min(w.y1,w.y2)+Math.max(w.y1,w.y2))/2,y0=Math.min(w.y1,w.y2),y1=Math.max(w.y1,w.y2);
        out.push(dimLn("lw0",[0,y],[x-th,y],[0,0],f(x-th)),dimLn("lw1",[x+th,y],[L,y],[0,0],f(L-x-th)));
        if(y0>1)out.push(dimLn("lw2",[x,0],[x,y0],[8/k,0],f(y0)));if(W-y1>1)out.push(dimLn("lw3",[x,y1],[x,W],[8/k,0],f(W-y1)))}}}
    return out.length?out:null})();
  const areas=roomAreas(room);
  const ed=edit?onFixture:undefined; // тапи по предметах працюють лише в режимі «Редагувати»
  // 🧱 плитка для 3D: фото плитки (з телефону або скрін з сайту магазину) + розмір, шов, укладка
  const tilesPanel=view==="3d"&&tilesOpen&&onRoom&&(()=>{
    const T=room.tiles||{};
    const set=(k:"floor"|"shower",v:Tile|undefined)=>onRoom({tiles:{...T,[k]:v}});
    const row=(k:"floor"|"shower",name:string)=>{const t=T[k];const def:Tile={w:12,h:24,grout:"#d8d4cc",joint:0.125,pattern:"grid"};const cur=t||def;
      return <div key={k} style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",padding:"6px 0",borderTop:"1px solid #e4e7ec"}}>
        <b style={{minWidth:90}}>{name}</b>
        {t?.img&&<img src={t.img} alt="" style={{width:34,height:34,objectFit:"cover",borderRadius:6,border:"1px solid #d0d5dd"}}/>}
        <label style={{padding:"6px 10px",borderRadius:10,fontWeight:800,background:"#eef2f7",color:"#344054",cursor:"pointer",fontSize:14}}>📷 {t?.img?"Інше фото":"Фото плитки"}
          <input type="file" accept="image/*" style={{display:"none"}} onChange={async e=>{const f=e.target.files?.[0];e.target.value="";if(!f)return;try{const img=await compressTileImage(f);set(k,{...cur,img})}catch{void qmAlert("Не вдалося прочитати фото")}}}/></label>
        <span>розмір</span><NumIn w={46} v={cur.w} on={n=>set(k,{...cur,w:n})}/><span>×</span><NumIn w={46} v={cur.h} on={n=>set(k,{...cur,h:n})}/>
        <span>шов</span><input type="color" value={cur.grout||"#d8d4cc"} onChange={e=>set(k,{...cur,grout:e.target.value})} style={{width:36,height:30,padding:0,border:"1px solid #d0d5dd",borderRadius:6}}/>
        {!t?.img&&<><span>колір</span><input type="color" value={cur.color||"#ece8e1"} onChange={e=>set(k,{...cur,color:e.target.value})} style={{width:36,height:30,padding:0,border:"1px solid #d0d5dd",borderRadius:6}}/></>}
        <select value={cur.pattern||"grid"} onChange={e=>set(k,{...cur,pattern:e.target.value as Tile["pattern"]})} style={{width:"auto",padding:"5px 6px",fontSize:14}}><option value="grid">рівно</option><option value="brick">зі зсувом ½</option><option value="vertical">вертикально</option></select>
        {t&&<button type="button" onClick={()=>set(k,undefined)} style={{padding:"6px 10px",borderRadius:10,fontWeight:800,background:"#fff0ee",color:"#b42318"}}>🗑</button>}
      </div>};
    return <div style={{margin:"0 0 6px",padding:"6px 10px",background:"#f9fafb",border:"1px solid #e4e7ec",borderRadius:12,fontSize:14}}>
      <div className="muted" style={{fontSize:12}}>Сфотографуй плитку або зроби скрін з сайту магазину. Розмір — у дюймах (напр. 12 × 24). Плитка ляже в 3D на підлогу і в душ / навколо ванни.</div>
      {row("floor","Підлога")}{row("shower","Душ / ванна")}
    </div>})();
  const exportRow=exp&&view==="3d"&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:6,fontSize:12,alignItems:"center"}}>
    <button type="button" onClick={()=>download("obj")} className="secondary" style={{padding:"5px 10px",borderRadius:10}}>⬇ OBJ — SketchUp</button>
    <button type="button" onClick={()=>download("glb")} className="secondary" style={{padding:"5px 10px",borderRadius:10}}>⬇ GLB</button>
    <button type="button" onClick={()=>download("usdz")} className="secondary" style={{padding:"5px 10px",borderRadius:10}}>⬇ USDZ — AR на iPhone</button>
    <span className="muted">SketchUp Pro: File → Import → OBJ, Units: Feet</span>
  </div>;

  // ---- 3D, яке можна крутити пальцем (як у SketchUp): поворот навколо центру кімнати ----
  const Hh=H||96;
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2,cz=Hh/2;
  const ya=rot.yaw*Math.PI/180,pa=rot.pitch*Math.PI/180;
  const P=(x:number,y:number,z:number):V=>{const x1=(x-cx)*Math.cos(ya)-(y-cy)*Math.sin(ya),y1=(x-cx)*Math.sin(ya)+(y-cy)*Math.cos(ya);return [x1,y1*Math.sin(pa)-(z-cz)*Math.cos(pa)]};
  const depth=(x:number,y:number,z:number)=>{const y1=(x-cx)*Math.sin(ya)+(y-cy)*Math.cos(ya);return y1*Math.cos(pa)+(z-cz)*Math.sin(pa)};
  const R=Math.hypot(maxX-minX,maxY-minY,Hh)/2;
  const ik=(Math.min(vw,320)-2*pad)/(2*R);
  const IX=(p:V)=>vw/2+p[0]*ik,IY=(p:V)=>160+p[1]*ik;
  const ivh=320;
  const walls3=pts.map((a,i)=>{const b=pts[(i+1)%pts.length];return {a,b,d:(depth(a[0],a[1],Hh/2)+depth(b[0],b[1],Hh/2))/2,nx:(b[1]-a[1]),ny:-(b[0]-a[0])}}).filter(w=>w.a[0]!==w.b[0]||w.a[1]!==w.b[1]).sort((x,y)=>x.d-y.d);
  // зовнішня нормаль стіни дивиться на глядача → стіна передня (малюємо прозоро)
  const facing=(w:{nx:number;ny:number})=>{const vx=-Math.sin(ya)*Math.cos(pa),vy=-Math.cos(ya)*Math.cos(pa);return w.nx*vx+w.ny*vy<0};
  const quad=(a:V,b:V,z0:number,z1:number)=>[P(a[0],a[1],z0),P(b[0],b[1],z0),P(b[0],b[1],z1),P(a[0],a[1],z1)].map(q=>`${IX(q)},${IY(q)}`).join(" ");
  const onSeg=(a:V,b:V)=>(q:V)=>Math.abs((b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0]))<0.01&&Math.min(a[0],b[0])-0.01<=q[0]&&q[0]<=Math.max(a[0],b[0])+0.01&&Math.min(a[1],b[1])-0.01<=q[1]&&q[1]<=Math.max(a[1],b[1])+0.01;
  const openH=(o:{door:boolean})=>o.door?[0,80]:[36,84];
  const floorUp=depth(cx,cy,0)<depth(cx,cy,Hh); // дивимось зверху → підлогу малюємо першою
  // сантехніка в 3D: коробки заданої висоти (вентилятор/світильник — під стелею)
  const boxes=(room.fixtures||[]).map(fx=>{const kk=WALLS.indexOf(fx.wall as any);if(kk<0)return null;const w=fx.w||24,d=fx.d||24;const h=Math.min(FIX_H[fx.type]||30,Hh);const t=Math.max(0,Math.min(1,fx.t||0));
    const p0=add(corner[kk],dir[kk],t*(len[kk]-w));const p1=add(p0,dir[kk],w);const p2=add(p1,nrm[kk],-d);const p3=add(p0,nrm[kk],-d);
    const z0=CEIL.has(fx.type)?Hh-h:0,z1=z0+h;const base=[p0,p1,p2,p3];
    const pt=(q:V,z:number)=>{const r=P(q[0],q[1],z);return `${IX(r)},${IY(r)}`};
    const col=fx.type==="tub"||fx.type==="shower"?"#dbe7ff":fx.type==="toilet"||fx.type==="sink"||fx.type==="vanity"?"#e0f2fe":"#eef2f7";
    const faces=[
      {pts:base.map(q=>pt(q,z1)).join(" "),fill:col,dep:depth((p0[0]+p2[0])/2,(p0[1]+p2[1])/2,z1)},
      ...base.map((q,i)=>{const r=base[(i+1)%4];return {pts:[pt(q,z0),pt(r,z0),pt(r,z1),pt(q,z1)].join(" "),fill:"#f8fafc",dep:depth((q[0]+r[0])/2,(q[1]+r[1])/2,(z0+z1)/2)}}),
    ].sort((a,b)=>a.dep-b.dep);
    return {faces,dep:depth((p0[0]+p2[0])/2,(p0[1]+p2[1])/2,(z0+z1)/2)};
  }).filter(Boolean).sort((a,b)=>a!.dep-b!.dep) as {faces:{pts:string;fill:string;dep:number}[];dep:number}[];
  const floorPoly=<polygon points={pts.map(q=>`${IX(P(q[0],q[1],0))},${IY(P(q[0],q[1],0))}`).join(" ")} fill="#e4e7ec" stroke="#98a2b3" strokeWidth={1}/>;
  const view3d=<svg viewBox={`0 0 ${vw} ${ivh}`} width="100%" style={{maxWidth:440,display:"block",background:"#fff",border:"1px solid #e4e7ec",borderRadius:12,touchAction:"none",cursor:"grab",userSelect:"none"}}
    onPointerDown={e=>{dragRef.current={x:e.clientX,y:e.clientY,yaw:rot.yaw,pitch:rot.pitch};(e.target as Element).setPointerCapture?.(e.pointerId)}}
    onPointerMove={e=>{const d=dragRef.current;if(!d)return;setRot({yaw:d.yaw+(e.clientX-d.x)*0.6,pitch:Math.max(5,Math.min(85,d.pitch+(e.clientY-d.y)*0.4))})}}
    onPointerUp={()=>{dragRef.current=null}} onPointerCancel={()=>{dragRef.current=null}}>
    {floorUp&&floorPoly}
    {walls3.filter(w=>!facing(w)).map((w,i)=><g key={"b"+i}>
      <polygon points={quad(w.a,w.b,0,Hh)} fill="#f2f4f7" stroke="#101828" strokeWidth={2}/>
      {segs.filter(sg=>onSeg(w.a,w.b)(sg.p)&&onSeg(w.a,w.b)(sg.q)).map((sg,j)=>{const [z0,z1]=openH(sg);return <polygon key={j} points={quad(sg.p,sg.q,z0,Math.min(z1,Hh))} fill={sg.door?"#dbe7ff":"#d1fadf"} stroke={sg.door?"#2f6df6":"#12b76a"} strokeWidth={1}/>})}
    </g>)}
    {boxes.map((bx,i)=><g key={"f"+i}>{bx.faces.map((f,j)=><polygon key={j} points={f.pts} fill={f.fill} stroke="#475467" strokeWidth={0.8}/>)}</g>)}
    {walls3.filter(w=>facing(w)).map((w,i)=>{const front=true;return <g key={i}>
      <polygon points={quad(w.a,w.b,0,Hh)} fill={front?"none":"#f2f4f7"} stroke={front?"#b2ccff":"#101828"} strokeWidth={front?1:2} strokeDasharray={front?"4 3":undefined}/>
      {segs.filter(sg=>onSeg(w.a,w.b)(sg.p)&&onSeg(w.a,w.b)(sg.q)).map((sg,j)=>{const [z0,z1]=openH(sg);return <polygon key={j} points={quad(sg.p,sg.q,z0,Math.min(z1,Hh))} fill={sg.door?"#dbe7ff":"#d1fadf"} stroke={sg.door?"#2f6df6":"#12b76a"} strokeWidth={1} opacity={front?0.6:1}/>})}
    </g>})}
    {!floorUp&&floorPoly}
    <text x={vw/2} y={16} textAnchor="middle" fontSize={12} fontWeight={700} fill="#344054">{room.name||"Кімната"} · {f(L)} × {f(W)} × {f(Hh)}</text>
    <text x={vw/2} y={ivh-8} textAnchor="middle" fontSize={11} fill="#98a2b3">тягни пальцем, щоб покрутити</text>
  </svg>;
  const B={padding:"7px 11px",borderRadius:10,fontWeight:800,background:"#eef2f7",color:"#344054",fontSize:15} as const;
  const DEL={...B,background:"#fff0ee",color:"#b42318"} as const;
  const barBox={display:"flex",gap:6,flexWrap:"wrap" as const,alignItems:"center",margin:"0 0 6px",padding:"8px",background:"#eef4ff",border:"1px solid #c7d7fe",borderRadius:12,fontSize:14};
  const fxDo=(id:string,p:Partial<Fixture>|null)=>{snap();onFixture?.(id,p)};
  const editBar=(()=>{
    // 🧱 вибрана внутрішня стіна
    const iw=iwalls.find(x=>x.id===selW);if(iw&&edit&&onRoom){const l=Math.hypot(iw.x2-iw.x1,iw.y2-iw.y1);const hor=Math.abs(iw.y2-iw.y1)<Math.abs(iw.x2-iw.x1);const u=(p:Partial<InnerWall>)=>{snap();updWall(iw.id,p)};const mv=(dx:number,dy:number)=>u({x1:q4(iw.x1+dx),x2:q4(iw.x2+dx),y1:q4(iw.y1+dy),y2:q4(iw.y2+dy)});
      return <div style={barBox}><b>🧱 Стіна</b>
        <span>довжина</span><NumIn v={l} on={n=>{const ux=(iw.x2-iw.x1)/(l||1),uy=(iw.y2-iw.y1)/(l||1);u({x2:q4(iw.x1+ux*n),y2:q4(iw.y1+uy*n)})}}/>
        <span>від лівої</span><NumIn v={Math.min(iw.x1,iw.x2)} on={n=>{const d=n-Math.min(iw.x1,iw.x2);u({x1:q4(iw.x1+d),x2:q4(iw.x2+d)})}}/>
        <span>від верхньої</span><NumIn v={Math.min(iw.y1,iw.y2)} on={n=>{const d=n-Math.min(iw.y1,iw.y2);u({y1:q4(iw.y1+d),y2:q4(iw.y2+d)})}}/>
        <span>товщина</span><NumIn w={48} v={iw.th||4.5} on={n=>u({th:n})}/>
        <span>висота</span><NumIn w={56} v={iw.h||parseInches(room.height)||96} on={n=>u({h:n>=(parseInches(room.height)||96)?undefined:n})}/>
        {!iw.niche?<button type="button" style={B} onClick={()=>u({niche:{at:Math.max(0,Math.round(l/2-6)),w:12,h:48,y:32,side:1,shelves:3}})}>＋ ніша</button>:<>
          <b>ніша</b><span>ширина</span><NumIn w={48} v={iw.niche.w} on={n=>u({niche:{...iw.niche!,w:n}})}/><span>висота</span><NumIn w={48} v={iw.niche.h} on={n=>u({niche:{...iw.niche!,h:n}})}/>
          <span>від підлоги</span><NumIn w={48} v={iw.niche.y} on={n=>u({niche:{...iw.niche!,y:n}})}/><span>від краю</span><NumIn w={48} v={iw.niche.at} on={n=>u({niche:{...iw.niche!,at:n}})}/>
          <span>полиць</span><NumIn w={40} v={iw.niche.shelves||0} on={n=>u({niche:{...iw.niche!,shelves:Math.round(n)}})}/>
          <button type="button" style={B} onClick={()=>u({niche:{...iw.niche!,side:iw.niche!.side===1?-1:1}})} title="на інший бік стіни">⇅ бік</button>
          <button type="button" style={DEL} onClick={()=>u({niche:undefined})}>🗑 ніша</button></>}
        {!iw.door?<button type="button" style={B} onClick={()=>u({door:{at:Math.max(0,Math.round(l/2-15)),w:Math.min(30,Math.max(12,Math.round(l-4))),h:80}})}>＋ 🚪 двері</button>:<>
          <b>двері</b><span>ширина</span><NumIn w={48} v={iw.door.w} on={n=>u({door:{...iw.door!,w:n}})}/><span>висота</span><NumIn w={48} v={iw.door.h} on={n=>u({door:{...iw.door!,h:n}})}/>
          <span>від краю</span><NumIn w={48} v={iw.door.at} on={n=>u({door:{...iw.door!,at:n}})}/>
          <button type="button" style={DEL} onClick={()=>u({door:undefined})}>🗑 двері</button></>}
        <select value={iw.glass||""} onChange={e=>u({glass:(e.target.value||undefined) as InnerWall["glass"]})} style={{width:"auto",padding:"5px 6px",fontSize:15}}><option value="">🧱 стіна</option><option value="panel">🪟 скляна панель</option><option value="door">🚪 скляні двері</option></select>
        <button type="button" style={iw.glassTop?{...B,background:"#dbeafe",color:"#1d4ed8"}:B} onClick={()=>u(iw.glassTop?{glassTop:undefined}:{glassTop:true,h:iw.h||42})} title="низька стінка, зверху скло до стелі">🪟 скло зверху{iw.glassTop?" ✓":""}</button>
        <button type="button" style={B} onClick={()=>u(hor?{x2:iw.x1,y2:q4(iw.y1+(iw.x2-iw.x1))}:{y2:iw.y1,x2:q4(iw.x1-(iw.y2-iw.y1))})} title="повернути на 90°">⟳ 90°</button>
        <button type="button" style={B} onClick={()=>mv(-1,0)}>←</button><button type="button" style={B} onClick={()=>mv(1,0)}>→</button><button type="button" style={B} onClick={()=>mv(0,-1)}>↑</button><button type="button" style={B} onClick={()=>mv(0,1)}>↓</button>
        <button type="button" style={DEL} onClick={()=>{snap();setWalls(iwalls.filter(x=>x.id!==iw.id));setSelW(null)}}>🗑</button>
        <button type="button" style={{...B,marginLeft:"auto"}} onClick={()=>setSelW(null)}>Ок</button>
        <span className="muted" style={{flexBasis:"100%",fontSize:12}}>Тягни стіну — пересунути; тягни синій кружок на кінці — довше/коротше. Стрілки — по 1". Розміри можна вписувати з дробом: 58 3/8</span></div>}
    // 🚪 вибрані двері / вікно
    const op=(room.openings||[]).find(x=>x.id===selOp);if(op&&edit&&onOpening){const kk=Math.max(0,WALLS.indexOf((op.wall||"A") as any));const ow=parseInches(op.w)||0;const free=Math.max(0,len[kk]-ow);const sg=segs.find(x=>x.id===op.id);const st=sg?Math.hypot(sg.p[0]-corner[kk][0],sg.p[1]-corner[kk][1]):0;const isDoor=/двер|door/i.test(op.name);const u=(p:Partial<Opening>)=>{snap();onOpening(op.id,p)};
      return <div style={barBox}><b>{isDoor?"🚪":"🪟"} {op.name}</b>
        <select value={op.wall||"A"} onChange={e=>u({wall:e.target.value})} style={{width:"auto",padding:"5px 6px",fontSize:15}}>{WALLS.map(x=><option key={x}>{x}</option>)}</select>
        <span>{FROM[kk]}</span><NumIn v={st} on={n=>u({t:free>0?Math.max(0,Math.min(1,n/free)):0})}/>
        <span>до іншого кута</span><NumIn v={Math.max(0,free-st)} on={n=>u({t:free>0?Math.max(0,Math.min(1,(free-n)/free)):0})}/>
        <span>ширина</span><NumIn v={ow} on={n=>{const nf=Math.max(0,len[kk]-n);u({w:inStr(n),t:nf>0?Math.max(0,Math.min(1,st/nf)):0})}}/>
        <span>висота</span><NumIn v={parseInches(op.h)||0} on={n=>u({h:inStr(n)})}/>
        <button type="button" style={B} onClick={()=>u({t:free>0?Math.max(0,st-1)/free:0})}>←</button><button type="button" style={B} onClick={()=>u({t:free>0?Math.min(free,st+1)/free:0})}>→</button>
        {isDoor&&<><button type="button" style={B} onClick={()=>u({swing:op.swing==="out"?"in":"out"})}>{op.swing==="out"?"назовні":"всередину"} ⇅</button><button type="button" style={B} onClick={()=>u({hinge:op.hinge==="right"?"left":"right"})}>петлі {op.hinge==="right"?"справа":"зліва"} ⇆</button></>}
        {onRoom&&<button type="button" style={DEL} onClick={()=>{snap();onRoom({openings:(room.openings||[]).filter(x=>x.id!==op.id)});setSelOp(null)}}>🗑</button>}
        <button type="button" style={{...B,marginLeft:"auto"}} onClick={()=>setSelOp(null)}>Ок</button>
        <span className="muted" style={{flexBasis:"100%",fontSize:12}}>Тягни пальцем уздовж стіни або на іншу стіну. Стрілки — по 1".</span></div>}
    // 📏 вибрана стіна кімнати — вписати довжину
    if(selEdge!==null&&edit&&onRoom){const kk=selEdge;const ax=kk%2===0;const setLen=(n:number)=>{if(n<=0)return;snap();onRoom(room.outline?(ax?{length:inStr(n)}:{width:inStr(n)}):resizePatch(baseNow(),ax?n:L,ax?W:n,anc,anc))};
      return <div style={barBox}><b>Стіна {WALLS[kk]}</b><span>довжина</span><NumIn w={90} v={len[kk]} on={setLen}/>
      {!room.outline&&<span style={{display:"inline-flex",gap:4}} title="який кут лишається на місці, коли міняєш довжину">
        <button type="button" style={anc==="start"?{...B,background:"#2f6df6",color:"#fff"}:B} onClick={()=>setAnc("start")}>📌 {ax?"лівий":"верхній"} кут на місці</button>
        <button type="button" style={anc==="end"?{...B,background:"#2f6df6",color:"#fff"}:B} onClick={()=>setAnc("end")}>📌 {ax?"правий":"нижній"} кут на місці</button></span>}
      {(()=>{// 🧱 стіна поділена перегородками → окремі відрізки по кімнатах
        const alongX=kk%2===0;const edgeC=kk===0?0:kk===2?W:kk===1?L:0;
        const cut=iwalls.filter(w=>!w.glass&&!w.float).filter(w=>{const perp=alongX?Math.abs(w.x2-w.x1)<Math.abs(w.y2-w.y1):Math.abs(w.y2-w.y1)<Math.abs(w.x2-w.x1);if(!perp)return false;const th=w.th||4.5;const e=alongX?[w.y1,w.y2]:[w.x1,w.x2];return e.some(v=>Math.abs(v-edgeC)<=th+1)})
          .map(w=>({w,c:alongX?(w.x1+w.x2)/2:(w.y1+w.y2)/2,th:w.th||4.5})).sort((a,b)=>a.c-b.c);
        if(!cut.length)return null;const tot=alongX?L:W;
        const segsL:number[]=[];let prev=0;cut.forEach(x=>{segsL.push(x.c-x.th/2-prev);prev=x.c+x.th/2});segsL.push(tot-prev);
        const setSeg=(j:number,n:number)=>{const d=n-segsL[j];if(Math.abs(d)<0.01)return;snap();
          const moved=iwalls.map(w=>{const i=cut.findIndex(x=>x.w.id===w.id);if(i<0||i<j)return w;return alongX?{...w,x1:q4(w.x1+d),x2:q4(w.x2+d)}:{...w,y1:q4(w.y1+d),y2:q4(w.y2+d)}});
          onRoom({walls:moved,outline:undefined,...(alongX?{length:inStr(tot+d)}:{width:inStr(tot+d)})})};
        return <>{segsL.map((v,j)=><span key={j} style={{display:"inline-flex",gap:4,alignItems:"center"}}><span>{j===0?(alongX?"ліва кімната":"верхня кімната"):j===segsL.length-1?(alongX?"права кімната":"нижня кімната"):"кімната "+(j+1)}</span><NumIn w={70} v={Math.round(v*16)/16} on={n=>setSeg(j,n)}/></span>)}
          <span className="muted" style={{fontSize:12}}>міряй кожну кімнату окремо — до перегородки</span></>})()}
      <span className="muted" style={{fontSize:12}}>{kk%2?"B і D":"A і C"} міняються разом (кімната — прямокутник)</span>
      <button type="button" style={{...B,marginLeft:"auto"}} onClick={()=>setSelEdge(null)}>Ок</button></div>}
    const fx=(room.fixtures||[]).find(x=>x.id===sel);if(!fx||!ed||!onFixture)return null;const nm=fx.label||FIXTURES[fx.type]?.name||fx.type;
      const nd=(dx:number,dy:number)=>fxDo(fx.id,nudgeFixture(room,fx,dx,dy));const kk=Math.max(0,WALLS.indexOf(fx.wall as any));const fw=fx.w||24;const free=Math.max(0,len[kk]-fw);const st=Math.max(0,Math.min(1,fx.t||0))*free;
      return <div style={barBox}>
        <b style={{marginRight:4}}>✋ {nm}</b>
        <select value={fx.type} onChange={e=>{const t=e.target.value;const d=FIXTURES[t];fxDo(fx.id,{type:t,w:d?.w||fx.w,d:d?.d||fx.d,model:undefined,label:undefined})}} style={{width:"auto",padding:"5px 6px",fontSize:15}} title="замінити на інший предмет">{Object.entries(FIXTURES).map(([kx,v])=><option key={kx} value={kx}>{v.name}</option>)}</select>
        <span>ширина</span><NumIn w={56} v={fw} on={n=>fxDo(fx.id,{w:n})}/><span>глибина</span><NumIn w={56} v={fx.d||24} on={n=>fxDo(fx.id,{d:n})}/>
        <span>{FROM[kk]}</span><NumIn w={56} v={st} on={n=>fxDo(fx.id,{t:free>0?Math.max(0,Math.min(1,n/free)):0})}/>
        <span>від стіни {fx.wall}</span><NumIn w={48} v={fx.off||0} on={n=>fxDo(fx.id,{off:n>0?n:undefined})}/>
        <button type="button" style={B} onClick={()=>fxDo(fx.id,rotateFixture(room,fx,-1))} title="повернути проти годинникової">⟲</button>
        <button type="button" style={B} onClick={()=>fxDo(fx.id,rotateFixture(room,fx,1))} title="повернути за годинниковою">⟳</button>
        <button type="button" style={B} onClick={()=>nd(-1,0)}>←</button><button type="button" style={B} onClick={()=>nd(1,0)}>→</button><button type="button" style={B} onClick={()=>nd(0,-1)}>↑</button><button type="button" style={B} onClick={()=>nd(0,1)}>↓</button>
        <button type="button" style={B} onClick={()=>fxDo(fx.id,{w:fx.d,d:fx.w})} title="поміняти ширину і глибину">⇄</button>
        <button type="button" style={DEL} onClick={()=>{fxDo(fx.id,null);setSel(null)}}>🗑</button>
        <button type="button" style={{...B,marginLeft:"auto"}} onClick={()=>setSel(null)}>Ок</button>
        <span className="muted" style={{flexBasis:"100%",fontSize:12}}>Тягни пальцем на плані · стрілки — по 1" · ⟲⟳ — повернути спиною до іншої стіни · список — замінити (напр. унітаз на інший предмет)</span>
      </div>})();
  // ➕ додати на план
  const addBar=edit&&onRoom&&!sel&&!selOp&&!selW&&selEdge===null&&<div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",margin:"0 0 6px"}}>
    <button type="button" style={B} onClick={()=>{snap();const id=crypto.randomUUID();const cx=q4(L/2),cy=q4(W/2);setWalls([...iwalls,{id,x1:cx-24,y1:cy,x2:cx+24,y2:cy,th:4.5}]);clearSel();setSelW(id)}}>＋ 🧱 Стіна</button>
    <button type="button" style={B} onClick={()=>{snap();const id=crypto.randomUUID();onRoom({openings:[...(room.openings||[]),{id,name:"Двері",w:"30",h:"80",count:1,wall:"C",t:0.5}]});clearSel();setSelOp(id)}}>＋ 🚪 Двері</button>
    <button type="button" style={B} onClick={()=>{snap();const id=crypto.randomUUID();onRoom({openings:[...(room.openings||[]),{id,name:"Вікно",w:"36",h:"48",count:1,wall:"A",t:0.5}]});clearSel();setSelOp(id)}}>＋ 🪟 Вікно</button>
    <select value="" onChange={e=>{const t=e.target.value;if(!t)return;const f=FIXTURES[t];const id=crypto.randomUUID();fxDo(id,{id,type:t,wall:"A",t:0.5,w:f.w,d:f.d});clearSel();setSel(id)}} style={{width:"auto",padding:"6px 8px",fontSize:15}}><option value="">＋ Предмет…</option>{Object.entries(FIXTURES).map(([kx,v])=><option key={kx} value={kx}>{v.name}</option>)}</select>
    {histN>0&&<button type="button" style={B} onClick={undo}>↶ Назад</button>}
    {futN>0&&<button type="button" style={B} onClick={redo}>↷ Вперед</button>}
  </div>;
  // 🤖 правка плану словами (вбудований AI) — для тих, хто не хоче шукати кнопки
  async function aiEdit(){const c=aiTxt.trim();if(!c||!onRoom||aiBusy)return;setAiBusy(true);setAiMsg("");
    try{const r=await fetch("/api/plan-edit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({command:c,lang:document.documentElement.lang==="en"?"en":"uk",room:{length:room.length,width:room.width,height:room.height,openings:room.openings||[],walls:room.walls||[],fixtures:room.fixtures||[]}}),signal:AbortSignal.timeout(60000)});
      const j=await r.json();if(!r.ok)throw new Error(j?.error||"AI");
      if(j.question){setAiMsg("❓ "+j.question);return}
      snap();const pl=j.plan;onRoom({length:pl.length,width:pl.width,height:pl.height,openings:pl.openings,walls:pl.walls,fixtures:pl.fixtures});setAiTxt("");setAiMsg("✅ "+(j.summary||"Готово")+" · якщо не так — ↶ Назад");clearSel()}
    catch(e){setAiMsg("⚠️ Не вийшло: "+(e instanceof Error?e.message:String(e)))}finally{setAiBusy(false)}}
  const aiBox=edit&&onRoom&&view==="2d"&&<div style={{...barBox,background:"#f4f3ff",borderColor:"#d9d6fe"}}>
    <b>🤖</b><input value={aiTxt} onChange={e=>setAiTxt(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")aiEdit()}} placeholder="Скажи, що змінити: «пересунь двері на 6 дюймів вліво»" style={{flex:1,minWidth:180,padding:"6px 8px",fontSize:15}}/>
    <button type="button" disabled={aiBusy||!aiTxt.trim()} onClick={aiEdit} style={{...B,background:"#7a5af8",color:"#fff",opacity:aiBusy||!aiTxt.trim()?.6:1}}>{aiBusy?"⏳…":"Зробити"}</button>
    {aiMsg&&<span style={{flexBasis:"100%",fontSize:13}}>{aiMsg}{aiMsg.startsWith("✅")&&histN>0&&<> <button type="button" style={B} onClick={()=>{undo();setAiMsg("")}}>↶ Назад</button></>}</span>}
    {!aiMsg&&<span className="muted" style={{flexBasis:"100%",fontSize:12}}>Можна голосом — 🎤 на клавіатурі. Приклади: «двері на стіні C зроби 32 на 80», «додай перегородку 38 дюймів від лівої стіни», «кімната 101 3/8 на 86 13/16».</span>}
  </div>;
  const undoBtn=edit&&(histN>0||futN>0)&&(sel||selOp||selW||selEdge!==null)&&<div style={{display:"flex",gap:6,margin:"0 0 6px"}}>{histN>0&&<button type="button" style={B} onClick={undo}>↶ Назад</button>}{futN>0&&<button type="button" style={B} onClick={redo}>↷ Вперед</button>}</div>;
  const editHint=<div className="muted" style={{fontSize:12,margin:"0 0 6px"}}>✏️ Тапни предмет, двері, вікно, стіну або розмір стіни (A · …), щоб посунути чи вписати розмір. Помаранчеві кружки в кутах — тягни, щоб змінити розмір кімнати (двері й предмети лишаються на місці). Двома пальцями — збільшити, пересунути, повернути план. Для зручності — ⛶ на весь екран.</div>;
  return <div style={{marginTop:10}}>
    <div style={{display:"flex",gap:6,marginBottom:6,flexWrap:"wrap"}}>{(["2d","3d"] as const).map(v=><button key={v} type="button" onClick={()=>{setView(v);if(v==="3d")setRot({yaw:35,pitch:30})}} style={{padding:"5px 12px",borderRadius:10,fontWeight:800,background:view===v?"#2f6df6":"#eef2f7",color:view===v?"#fff":"#344054"}}>{v==="2d"?"План":"3D"}</button>)}
      <button type="button" onClick={()=>setDims(d=>(d+1)%3)} title="вимкнено → основні → усі" style={{padding:"5px 12px",borderRadius:10,fontWeight:800,background:dims?"#12b76a":"#eef2f7",color:dims?"#fff":"#344054",marginLeft:"auto"}}>📏 {dims===0?"Розміри: вимк":dims===1?"Основні":"Усі"}</button>
      {room.scanCloud&&(view==="2d"||!scanView||edit)&&<button type="button" onClick={()=>setGhost(g=>!g)} title="Показати скан під моделями" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:ghost?"#6941c6":"#eef2f7",color:ghost?"#fff":"#344054"}}>👻 Скан</button>}
      {view==="3d"&&(room.scanCloud||room.scanMesh)&&<button type="button" onClick={()=>setScanView(v=>!v)} title="Справжній 3D-скан або моделі" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:scanView?"#0e9384":"#eef2f7",color:scanView?"#fff":"#344054"}}>{scanView?(room.scanMesh?"📷 3D-фото":"🧊 Скан"):"🪑 Моделі"}</button>}
      {onFixture&&<button type="button" onClick={()=>{setEdit(e=>!e);clearSel()}} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:edit?"#2f6df6":"#eef2f7",color:edit?"#fff":"#344054"}}>{edit?"✓ Готово":"✏️ Редагувати"}</button>}
      {view==="3d"&&onRender&&<button type="button" disabled={!!rendering} onClick={()=>{const c=captureRef.current?.();if(c)shrinkShot(c.url).then(u=>onRender(u,c.view,c.h/c.w));else void qmAlert("3D ще не готове — спробуй за секунду.")}} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:"#7a5af8",color:"#fff",opacity:rendering?.6:1}}>{rendering?"⏳ Рендер…":"📸 Фото-рендер"}</button>}
      {view==="3d"&&<button type="button" onClick={()=>setPt(v=>!v)} title="Фото-реальний 3D (світло, відблиски, тіні)" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:pt?"#f59e0b":"#fef3c7",color:pt?"#fff":"#92400e"}}>{pt?"✨ Звичайний":"✨ Фото-реальний"}</button>}
      {view==="3d"&&onRoom&&<button type="button" onClick={()=>setTilesOpen(v=>!v)} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:tilesOpen?"#344054":"#eef2f7",color:tilesOpen?"#fff":"#344054"}}>🧱 Плитка</button>}
      {view==="3d"&&<button type="button" onClick={()=>setExp(e=>!e)} title="Експорт 3D" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:exp?"#344054":"#eef2f7",color:exp?"#fff":"#344054"}}>⬇ 3D</button>}
      {view==="2d"&&<button type="button" onClick={()=>{clearSel();setTimeout(()=>sharePlan().catch(e=>void qmAlert("Не вийшло: "+(e instanceof Error?e.message:String(e)))),50)}} title="Скинути план картинкою" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:"#eef2f7",color:"#344054"}}>📤 План</button>}
      {(full||edit)&&pvBtns}
      <button type="button" onClick={()=>setFull(f=>!f)} title="На весь екран" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:full?"#344054":"#eef2f7",color:full?"#fff":"#344054"}}>{full?"✕":"⛶"}</button></div>
    {exportRow}{tilesPanel}
    {!full&&editBar}{!full&&undoBtn}{!full&&addBar}{!full&&aiBox}
    {!full&&edit&&!sel&&!selOp&&!selW&&selEdge===null&&editHint}
    {(()=>{const body=view==="3d"?<Room3D room={room} pt={pt&&!edit} ghost={ghost&&!!room.scanCloud} scan={scanView&&!!(room.scanCloud||room.scanMesh)&&!edit} dims={dims} height={full?"100%":340} captureRef={captureRef} exportRef={exportRef} selected={edit?sel:null} onSelect={edit?setSel:undefined} onMove={ed?((id:string,px:number,py:number)=>{const f=(room.fixtures||[]).find(x=>x.id===id);if(f)ed?.(id,placeFixture(room,f,px,py))}):undefined}/>:<svg ref={svgRef} onPointerDown={gDown} onPointerMove={gMove} onPointerUp={gUp} onPointerCancel={gUp} onWheel={gWheel} viewBox={`0 0 ${vw} ${vh}`} width="100%" height={full?"100%":undefined} style={{touchAction:sel||gestOn?"none":undefined,overflow:"hidden",maxWidth:full?undefined:440,maxHeight:full?"100%":undefined,display:"block",background:"#fff",border:"1px solid #e4e7ec",borderRadius:12}}>
      <g ref={vpRef} transform={pvTf}>
      {room.floorTile&&room.floorTile.w>0&&room.floorTile.h>0&&<defs><pattern id={"tile"+room.id} x={X(0)} y={Y(0)} width={room.floorTile.w*k} height={room.floorTile.h*k} patternUnits="userSpaceOnUse"><rect width={room.floorTile.w*k} height={room.floorTile.h*k} fill="#f8fafc" stroke="#d0d5dd" strokeWidth={0.6}/></pattern></defs>}
      <polygon points={poly} fill={room.floorTile?`url(#tile${room.id})`:"#f8fafc"} stroke="#101828" strokeWidth={3} strokeLinejoin="miter"/>
      {ghost&&top&&<image href={top} x={X(0)} y={Y(0)} width={L*k} height={W*k} preserveAspectRatio="none" opacity={0.7} style={{pointerEvents:"none"}}/>}
      {(room.fixtures||[]).map(fx=>{const kk=WALLS.indexOf(fx.wall as any);if(kk<0)return null;const w=fx.w||24,d=fx.d||24;const t=Math.max(0,Math.min(1,fx.t||0));const start=t*(len[kk]-w);const p0=add(add(corner[kk],dir[kk],start),nrm[kk],-(fx.off||0));
        // локальні координати: x — вздовж стіни, y — від стіни в кімнату; одиниці — дюйми
        const m=`matrix(${k*dir[kk][0]} ${k*dir[kk][1]} ${-k*nrm[kk][0]} ${-k*nrm[kk][1]} ${X(p0[0])} ${Y(p0[1])})`;
        const c=add(add(p0,dir[kk],w/2),nrm[kk],-d/2);const lab=fx.label||FIXTURES[fx.type]?.name||fx.type;
        const isSel=sel===fx.id;
        return <g key={fx.id} style={{cursor:ed?"grab":undefined,touchAction:"none"}}
          onPointerDown={ed?(e=>{e.stopPropagation();(e.target as Element).setPointerCapture?.(e.pointerId);snap();const [cx,cy]=fixtureCenter(room,fx);const mi=ctmInv();const p0=toPlan(e,mi)||[0,0];drag.current={id:fx.id,sx:p0[0],sy:p0[1],cx,cy,moved:false,mi};clearSel();setSel(fx.id)}):undefined}
          onPointerMove={ed?(e=>{const dr=drag.current;if(!dr||dr.id!==fx.id)return;const pp=toPlan(e,dr.mi);if(!pp)return;const dx=pp[0]-dr.sx,dy=pp[1]-dr.sy;if(Math.abs(dx)+Math.abs(dy)<1&&!dr.moved)return;dr.moved=true;ed?.(fx.id,placeFixture(room,fx,dr.cx+dx,dr.cy+dy))}):undefined}
          onPointerUp={ed?(()=>{drag.current=null}):undefined}>
          <g transform={m}>{fixtureSymbol(fx.type,w,d)}{isSel&&<rect x={-1.5} y={-1.5} width={w+3} height={d+3} fill="rgba(47,109,246,.12)" stroke="#2f6df6" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeDasharray="4 3"/>}</g>{(fx.type==="other"||fx.type==="cabinet"||fx.label)&&<text x={X(c[0])} y={Y(c[1])} textAnchor="middle" dominantBaseline="middle" fontSize={9} fill="#344054">{lab.length>12?lab.slice(0,11)+"…":lab}</text>}</g>})}
      {segs.map((s,i)=><g key={i}>
        <line x1={X(s.p[0])} y1={Y(s.p[1])} x2={X(s.q[0])} y2={Y(s.q[1])} stroke="#fff" strokeWidth={5}/>
        <line x1={X(s.p[0])} y1={Y(s.p[1])} x2={X(s.q[0])} y2={Y(s.q[1])} stroke={s.door?"#2f6df6":"#12b76a"} strokeWidth={s.door?2:4} strokeDasharray={s.door?undefined:"3 3"}/>
        {s.door&&!/проріз|opening|арк/i.test(room.openings.find(o=>o.id===s.id)?.name||"")&&(()=>{const w=Math.hypot(s.q[0]-s.p[0],s.q[1]-s.p[1]);const inward=s.swing==="in"?-1:1;const hingeAt=s.hinge==="left"?s.p:s.q;const free=s.hinge==="left"?s.q:s.p;const e=add(hingeAt,nrm[s.k],inward*w);const sweep=(s.hinge==="left")!==(s.swing==="in")?0:1;return <g><line x1={X(hingeAt[0])} y1={Y(hingeAt[1])} x2={X(e[0])} y2={Y(e[1])} stroke="#2f6df6" strokeWidth={1.5}/><path d={`M${X(free[0])},${Y(free[1])} A${w*k},${w*k} 0 0 ${sweep} ${X(e[0])},${Y(e[1])}`} fill="none" stroke="#2f6df6" strokeWidth={1}/></g>})()}
      </g>)}
      {room.ceiling&&(room.ceiling.tiers||[]).map((t,i)=><polygon key={"ct"+i} points={octagonPts(room.ceiling!.cx,room.ceiling!.cy,t.w,t.h).map(p=>`${X(p[0])},${Y(p[1])}`).join(" ")} fill="none" stroke="#b7862b" strokeWidth={1.5} strokeDasharray={i?"2 3":"6 4"} pointerEvents="none"/>)}
      {iwalls.map(w=>{const isS=selW===w.id;const th=Math.max(2,(w.th||4.5)*k);const l=Math.hypot(w.x2-w.x1,w.y2-w.y1);const mx=(w.x1+w.x2)/2,my=(w.y1+w.y2)/2;const hor=Math.abs(w.y2-w.y1)<Math.abs(w.x2-w.x1);
        return <g key={"iw"+w.id}>
          {w.glass?<line x1={X(w.x1)} y1={Y(w.y1)} x2={X(w.x2)} y2={Y(w.y2)} stroke={isS?"#2f6df6":"#4fb3e8"} strokeWidth={3}/>:<line x1={X(w.x1)} y1={Y(w.y1)} x2={X(w.x2)} y2={Y(w.y2)} stroke={isS?"#2f6df6":w.float?"#98a2b3":"#101828"} strokeWidth={th} strokeDasharray={w.float?"4 3":undefined} strokeOpacity={w.door?0:1}/>}
          {w.door&&!w.glass&&(()=>{const dr=w.door;const ux=(w.x2-w.x1)/(l||1),uy=(w.y2-w.y1)/(l||1);const a0=Math.max(0,Math.min(l,dr.at)),a1=Math.max(a0,Math.min(l,dr.at+dr.w));const P=(t:number)=>[w.x1+ux*t,w.y1+uy*t];const c=isS?"#2f6df6":"#101828";const p0=P(a0),p1=P(a1);const nx=-uy,ny=ux;const r=(a1-a0)*k;const ex=X(p0[0])+nx*r,ey=Y(p0[1])+ny*r;
            return <>{a0>0.5&&<line x1={X(w.x1)} y1={Y(w.y1)} x2={X(p0[0])} y2={Y(p0[1])} stroke={c} strokeWidth={th}/>}{a1<l-0.5&&<line x1={X(p1[0])} y1={Y(p1[1])} x2={X(w.x2)} y2={Y(w.y2)} stroke={c} strokeWidth={th}/>}
              <line x1={X(p0[0])} y1={Y(p0[1])} x2={ex} y2={ey} stroke="#667085" strokeWidth={1.5}/><path d={`M${X(p1[0])},${Y(p1[1])} A${r},${r} 0 0 ${(ux*ny-uy*nx)>0?0:1} ${ex},${ey}`} fill="none" stroke="#98a2b3" strokeDasharray="3 3"/></>})()}
          {w.niche&&(()=>{const ni=w.niche;const ux=(w.x2-w.x1)/(l||1),uy=(w.y2-w.y1)/(l||1);const nx=-uy*(ni.side||1),ny=ux*(ni.side||1);const t0=(w.th||4.5)/2;const a=[w.x1+ux*ni.at+nx*t0,w.y1+uy*ni.at+ny*t0],b=[a[0]+ux*ni.w,a[1]+uy*ni.w];const c=[b[0]-nx*4,b[1]-ny*4],d=[a[0]-nx*4,a[1]-ny*4];return <polygon points={[a,b,c,d].map(p=>`${X(p[0])},${Y(p[1])}`).join(" ")} fill="#fff" stroke="#667085" strokeDasharray="2 2"/>})()}
          {w.glass==="door"&&(()=>{const r=l*k;const ux=(w.x2-w.x1)/(l||1),uy=(w.y2-w.y1)/(l||1);const nx=-uy,ny=ux;const sgn=((L/2-mx)*nx+(W/2-my)*ny)>0?1:-1;const ex=X(w.x2)+nx*sgn*r,ey=Y(w.y2)+ny*sgn*r;return <><line x1={X(w.x2)} y1={Y(w.y2)} x2={ex} y2={ey} stroke="#4fb3e8" strokeWidth={2}/><path d={`M${X(w.x1)},${Y(w.y1)} A${r},${r} 0 0 ${sgn*(ux*ny-uy*nx)>0?1:0} ${ex},${ey}`} fill="none" stroke="#4fb3e8" strokeDasharray="4 3"/></>})()}
          {w.glassTop&&<line x1={X(w.x1)} y1={Y(w.y1)} x2={X(w.x2)} y2={Y(w.y2)} stroke="#7cc4f5" strokeWidth={Math.max(1.5,th/3)}/>}
          {edit&&<line x1={X(w.x1)} y1={Y(w.y1)} x2={X(w.x2)} y2={Y(w.y2)} stroke="transparent" strokeWidth={Math.max(th,18)} style={{cursor:"grab"}} onPointerDown={e=>startDrag(e,"w",w.id)}/>}
          {(dims>0||isS)&&<text x={X(mx)+(hor?0:-10)} y={Y(my)+(hor?-th/2-5:0)} textAnchor={hor?"middle":"end"} dominantBaseline="middle" fontSize={10} fontWeight={700} fill="#1d4ed8">{f(l)}</text>}
          {isS&&<>
            <line x1={X(0)} y1={Y(my)} x2={X(Math.min(w.x1,w.x2))} y2={Y(my)} stroke="#f79009" strokeDasharray="3 3"/><text x={X(Math.min(w.x1,w.x2)/2)} y={Y(my)+10} textAnchor="middle" fontSize={9} fill="#b54708">{f(Math.min(w.x1,w.x2))}</text>
            <line x1={X(mx)} y1={Y(0)} x2={X(mx)} y2={Y(Math.min(w.y1,w.y2))} stroke="#f79009" strokeDasharray="3 3"/><text x={X(mx)+4} y={Y(Math.min(w.y1,w.y2)/2)} fontSize={9} fill="#b54708">{f(Math.min(w.y1,w.y2))}</text>
            <circle cx={X(w.x1)} cy={Y(w.y1)} r={11} fill="#fff" stroke="#2f6df6" strokeWidth={3} onPointerDown={e=>startDrag(e,"p1",w.id)}/>
            <circle cx={X(w.x2)} cy={Y(w.y2)} r={11} fill="#fff" stroke="#2f6df6" strokeWidth={3} onPointerDown={e=>startDrag(e,"p2",w.id)}/></>}
        </g>})}
      {edit&&onOpening&&segs.map((sg,i)=><line key={"oh"+i} x1={X(sg.p[0])} y1={Y(sg.p[1])} x2={X(sg.q[0])} y2={Y(sg.q[1])} stroke={selOp===sg.id?"rgba(47,109,246,.35)":"transparent"} strokeWidth={18} style={{cursor:"grab"}} onPointerDown={e=>startDrag(e,"op",sg.id)}/>)}
      {dims&&segs.map((sg,i)=>{const w=Math.hypot(sg.q[0]-sg.p[0],sg.q[1]-sg.p[1]);const off=Math.hypot(sg.p[0]-corner[sg.k][0],sg.p[1]-corner[sg.k][1]);const m=add(add(sg.p,dir[sg.k],w/2),nrm[sg.k],-9/k);const o=add(add(corner[sg.k],dir[sg.k],off/2),nrm[sg.k],-9/k);
        return <g key={"dm"+i} fontSize={9} fill="#1d4ed8"><text x={X(m[0])} y={Y(m[1])} textAnchor="middle" dominantBaseline="middle">{f(w)}</text>{off>6&&segs.filter(x=>x.k===sg.k).length<=2&&<text x={X(o[0])} y={Y(o[1])} textAnchor="middle" dominantBaseline="middle" fill="#98a2b3">{f(off)}</text>}</g>})}
      {dims>=2&&(room.fixtures||[]).map(fx=>{const kk=WALLS.indexOf(fx.wall as any);if(kk<0)return null;const w=fx.w||24,d=fx.d||24;const t=Math.max(0,Math.min(1,fx.t||0));const start=t*(len[kk]-w);const p0=add(corner[kk],dir[kk],start);const c=add(add(p0,dir[kk],w/2),nrm[kk],-(d+7/k));
        return <text key={"fd"+fx.id} x={X(c[0])} y={Y(c[1])} textAnchor="middle" dominantBaseline="middle" fontSize={8} fill="#475467">{f(w)} × {f(d)}{fx.h?` · h ${f(fx.h)}`:""}{fx.y?` · ↑${f(fx.y)}`:""}</text>})}
      {edit&&onRoom&&!room.outline&&!sel&&!selOp&&!selW&&selEdge===null&&corner.map((c,ci)=><g key={"cn"+ci} style={{cursor:"nwse-resize",touchAction:"none"}} onPointerDown={e=>startCorner(e,ci)}>
        <circle cx={X(c[0])} cy={Y(c[1])} r={16} fill="transparent"/><circle cx={X(c[0])} cy={Y(c[1])} r={8} fill="#fff" stroke="#f79009" strokeWidth={3}/></g>)}
      {[0,1,2,3].map(kk=>{const l=lbl(kk);const tap=edit&&!!onRoom;return <text key={kk} x={l.x} y={l.y} textAnchor="middle" dominantBaseline="middle" fontSize={12} fontWeight={700} fill={selEdge===kk?"#2f6df6":tap?"#1d4ed8":"#344054"} textDecoration={tap?"underline":undefined} style={tap?{cursor:"pointer"}:undefined} onPointerDown={tap?(e=>{e.stopPropagation();clearSel();setSelEdge(kk)}):undefined} transform={l.rot?`rotate(${l.rot} ${l.x} ${l.y})`:undefined}>{WALLS[kk]} · {f(len[kk])}</text>})}
      {parts.map((p,i)=>{if(p.kind!=="cut")return null;const kk=["AB","BC","CD","DA"].indexOf(p.wall);if(kk<0)return null;const c=add(add(corner[(kk+1)%4],dir[kk],-p.a/2),dir[(kk+1)%4],p.d/2);return <text key={"c"+i} x={X(c[0])} y={Y(c[1])} textAnchor="middle" dominantBaseline="middle" fontSize={10} fill="#98a2b3">{f(p.a)}×{f(p.d)}</text>})}
      {parts.map((p,i)=>{if(p.kind!=="add")return null;const kk=WALLS.indexOf(p.wall as any);if(kk<0)return null;const free=len[kk];const t=p.pos==="start"?0:p.pos==="middle"?(free-p.a)/2:free-p.a;const c=add(add(corner[kk],dir[kk],t+p.a/2),nrm[kk],p.d/2);return <text key={"a"+i} x={X(c[0])} y={Y(c[1])} textAnchor="middle" dominantBaseline="middle" fontSize={10} fill="#344054">{p.name||"ніша"} {f(p.a)}×{f(p.d)}</text>})}
      {dims===0&&<><text x={X(L/2)} y={Y(W/2)-4} textAnchor="middle" fontSize={13} fontWeight={800} fill="#101828" opacity={0.7}>{room.name||"Кімната"}</text>
      <text x={X(L/2)} y={Y(W/2)+12} textAnchor="middle" fontSize={11} fill="#667085">{areas.floorSqft} sq ft{H?` · стеля ${f(H)}`:""}</text></>}
      {dims>0&&room.ceiling&&(()=>{const c=room.ceiling;const T=c.tiers||[];const out:React.ReactNode[]=[];const col="#8a6420";
        T.forEach((t,i)=>{const y0=c.cy-t.h/2;out.push(<text key={"cl"+i} x={X(c.cx)} y={Y(y0)+11} textAnchor="middle" fontSize={10} fontWeight={800} fill={col}>{t.w===t.h?f(t.w):`${f(t.w)}×${f(t.h)}`}</text>)});
        const b=T[0];if(b&&dims===2){const x0=c.cx-b.w/2,x1=c.cx+b.w/2,y0=c.cy-b.h/2,y1=c.cy+b.h/2;
          const ln=(k:string,ax:number,ay:number,bx:number,by:number,tx:number,ty:number,txt:string)=>out.push(<g key={k}><line x1={X(ax)} y1={Y(ay)} x2={X(bx)} y2={Y(by)} stroke={col} strokeDasharray="2 2"/><text x={X(tx)} y={Y(ty)} textAnchor="middle" dominantBaseline="middle" fontSize={9} fontWeight={700} fill={col} stroke="#fff" strokeWidth={3} paintOrder="stroke">{txt}</text></g>);
          ln("cx0",0,c.cy,x0,c.cy,x0/2,c.cy-5,f(x0));ln("cx1",x1,c.cy,L,c.cy,(x1+L)/2,c.cy-5,f(L-x1));
          ln("cy0",c.cx,0,c.cx,y0,c.cx+12,y0/2,f(y0));ln("cy1",c.cx,y1,c.cx,W,c.cx+12,(y1+W)/2,f(W-y1));}
        return out})()}
      {liveDims}
      </g>
    </svg>;
    if(!full)return body;
    const ov=<div style={{position:"fixed",inset:0,zIndex:2147483000,background:"#fff",display:"flex",flexDirection:"column",padding:"max(10px,env(safe-area-inset-top)) 10px max(10px,env(safe-area-inset-bottom))"}}>
      <div style={{display:"flex",gap:6,marginBottom:8,alignItems:"center",flexWrap:"wrap"}}>
        <b style={{fontSize:15}}>{room.name||"Кімната"}</b>
        {(["2d","3d"] as const).map(v=><button key={v} type="button" onClick={()=>{setView(v);if(v==="3d")setRot({yaw:35,pitch:30})}} style={{padding:"5px 12px",borderRadius:10,fontWeight:800,background:view===v?"#2f6df6":"#eef2f7",color:view===v?"#fff":"#344054"}}>{v==="2d"?"План":"3D"}</button>)}
        <button type="button" onClick={()=>setDims(d=>(d+1)%3)} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:dims?"#12b76a":"#eef2f7",color:dims?"#fff":"#344054",marginLeft:"auto"}}>📏 {dims===0?"вимк":dims===1?"основні":"усі"}</button>
        {room.scanCloud&&(view==="2d"||!scanView||edit)&&<button type="button" onClick={()=>setGhost(g=>!g)} title="Показати скан під моделями" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:ghost?"#6941c6":"#eef2f7",color:ghost?"#fff":"#344054"}}>👻 Скан</button>}
      {view==="3d"&&(room.scanCloud||room.scanMesh)&&<button type="button" onClick={()=>setScanView(v=>!v)} title="Справжній 3D-скан або моделі" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:scanView?"#0e9384":"#eef2f7",color:scanView?"#fff":"#344054"}}>{scanView?(room.scanMesh?"📷 3D-фото":"🧊 Скан"):"🪑 Моделі"}</button>}
      {onFixture&&<button type="button" onClick={()=>{setEdit(e=>!e);clearSel()}} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:edit?"#2f6df6":"#eef2f7",color:edit?"#fff":"#344054"}}>{edit?"✓ Готово":"✏️ Редагувати"}</button>}
      {view==="3d"&&onRender&&<button type="button" disabled={!!rendering} onClick={()=>{const c=captureRef.current?.();if(c)shrinkShot(c.url).then(u=>onRender(u,c.view,c.h/c.w));else void qmAlert("3D ще не готове — спробуй за секунду.")}} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:"#7a5af8",color:"#fff",opacity:rendering?.6:1}}>{rendering?"⏳ Рендер…":"📸 Фото-рендер"}</button>}
      {view==="3d"&&<button type="button" onClick={()=>setPt(v=>!v)} title="Фото-реальний 3D (світло, відблиски, тіні)" style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:pt?"#f59e0b":"#fef3c7",color:pt?"#fff":"#92400e"}}>{pt?"✨ Звичайний":"✨ Фото-реальний"}</button>}
      {view==="3d"&&onRoom&&<button type="button" onClick={()=>setTilesOpen(v=>!v)} style={{padding:"5px 10px",borderRadius:10,fontWeight:800,background:tilesOpen?"#344054":"#eef2f7",color:tilesOpen?"#fff":"#344054"}}>🧱 Плитка</button>}
        {pvBtns}
        <button type="button" onClick={()=>setFull(false)} style={{padding:"5px 12px",borderRadius:10,fontWeight:800,background:"#344054",color:"#fff"}}>✕</button>
      </div>
      {exportRow}{tilesPanel}
      {editBar}{undoBtn}{addBar}{aiBox}
      <div style={{flex:1,minHeight:0,display:"flex",alignItems:view==="3d"?"stretch":"center",justifyContent:"center"}}>{body}</div>
    </div>;return typeof document!=="undefined"?createPortal(ov,document.body):ov;})()}
    <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:6,marginTop:8}}>
      {WALLS.map((wl,kk)=>{const opsA=byWall[wl].reduce((a,o)=>a+(parseInches(o.w)||0)*(parseInches(o.h)||0)/144*(o.count||1),0);const extra=parts.filter(p=>p.kind==="add"&&p.wall===wl).reduce((a,p)=>a+2*p.d,0);const area=H?Math.round(((len[kk]+extra)*H/144-opsA)*10)/10:null;
        return <div key={wl} className="linetotal" style={{padding:8}}><span>Стіна {wl}</span><b style={{fontSize:13}}>{f(len[kk])}{H?` × ${f(H)}`:""}</b><small className="muted" style={{display:"block",fontSize:11}}>{area!==null?`${area} sq ft`:"висота?"}{extra?" (з нішею)":""}{byWall[wl].length?` · ${byWall[wl].map(o=>o.name).join(", ")}`:""}</small></div>})}
    </div>
    {onOpening&&ops.length>0&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8,alignItems:"center"}}><small className="muted">Де на плані:</small>
      {onOpening&&ops.map(o=><span key={o.id} style={{display:"inline-flex",gap:4,alignItems:"center",fontSize:13,flexWrap:"wrap"}}>{o.name}
        <select value={o.wall} onChange={e=>onOpening(o.id,{wall:e.target.value})} style={{width:"auto",padding:"4px 6px"}}>{WALLS.map(x=><option key={x}>{x}</option>)}</select>
        <input type="range" min={0} max={1} step={0.05} value={typeof o.t==="number"?o.t:0.5} onChange={e=>onOpening(o.id,{t:Number(e.target.value)})} style={{width:100,padding:0}} title="де на стіні"/>
        {/двер|door/i.test(o.name)&&<><select value={o.swing||"in"} onChange={e=>onOpening(o.id,{swing:e.target.value as "in"|"out"})} style={{width:"auto",padding:"4px 6px"}}><option value="in">всередину</option><option value="out">назовні</option></select>
        <select value={o.hinge||"left"} onChange={e=>onOpening(o.id,{hinge:e.target.value as "left"|"right"})} style={{width:"auto",padding:"4px 6px"}}><option value="left">петлі зліва</option><option value="right">петлі справа</option></select></>}
      </span>)}
    </div>}
    {onFixture&&<div style={{marginTop:8}}>
      <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}><small className="muted">Що в кімнаті:</small>
        <select value="" onChange={e=>{const t=e.target.value;if(!t)return;const f=FIXTURES[t];const id=crypto.randomUUID();onFixture(id,{id,type:t,wall:"A",t:0.5,w:f.w,d:f.d})}} style={{width:"auto",padding:"4px 6px",fontSize:13}}><option value="">＋ додати…</option>{Object.entries(FIXTURES).map(([kk,v])=><option key={kk} value={kk}>{v.name}</option>)}</select>
      </div>
      {(room.fixtures||[]).map(fx=><div key={fx.id} style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",marginTop:6,fontSize:13}}>
        <b style={{minWidth:90}}>{fx.label||FIXTURES[fx.type]?.name||fx.type}{fx.fromPhoto?" 📷":""}</b>
        <select value={fx.wall} onChange={e=>onFixture(fx.id,{wall:e.target.value})} style={{width:"auto",padding:"4px 6px"}}>{WALLS.map(x=><option key={x}>{x}</option>)}</select>
        {(FIXTURE_MODELS[fx.type]||[]).length>1&&<select value={fx.model||FIXTURE_MODELS[fx.type][0].id} onChange={e=>onFixture(fx.id,{model:e.target.value})} style={{width:"auto",padding:"4px 6px"}} title="вигляд у 3D">{FIXTURE_MODELS[fx.type].map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select>}
        <input type="range" min={0} max={1} step={0.05} value={fx.t} onChange={e=>onFixture(fx.id,{t:Number(e.target.value)})} style={{width:110,padding:0}}/>
        <input inputMode="decimal" defaultValue={fx.w} onBlur={e=>onFixture(fx.id,{w:Number(e.target.value)||fx.w})} style={{width:52,padding:"4px 6px"}} title="ширина, дюйми"/>×<input inputMode="decimal" defaultValue={fx.d} onBlur={e=>onFixture(fx.id,{d:Number(e.target.value)||fx.d})} style={{width:52,padding:"4px 6px"}} title="глибина, дюйми"/>
        <span className="muted" style={{fontSize:11}}>h</span><input inputMode="decimal" defaultValue={fx.h||""} placeholder="—" onBlur={e=>onFixture(fx.id,{h:Number(e.target.value)||undefined})} style={{width:48,padding:"4px 6px"}} title="висота предмета, дюйми"/>
        <span className="muted" style={{fontSize:11}}>↑</span><input inputMode="decimal" defaultValue={fx.y||""} placeholder="0" onBlur={e=>onFixture(fx.id,{y:Number(e.target.value)||undefined})} style={{width:48,padding:"4px 6px"}} title="низ над підлогою, дюйми (навісні)"/>
        <button onClick={()=>onFixture(fx.id,null)} style={{background:"#fff0ee",color:"#b42318",borderRadius:8,padding:"2px 8px"}}>×</button>
      </div>)}
    </div>}
    <small className="muted">Схема за твоїми розмірами, не креслення. Розміри стін A–D — головного прямокутника.</small>
  </div>;
}
