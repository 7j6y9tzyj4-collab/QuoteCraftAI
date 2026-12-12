// Floor-plan geometry, moved out of components/FloorDraft.tsx unchanged so the current floor plan and the 2.0 room plan
// share one implementation. A room is a polygon in inches (room.outline) with H / V locks on its walls and a place on
// the floor canvas (room.floorPos). Pure: no imports but the survey types and parser.
import {parseInches,type Room} from "./survey";

export type P=[number,number];export type Lock=""|"H"|"V";
export type Geo={pts:P[];locks:Lock[];pos:P};

export const r16=(n:number)=>Math.round(n*16)/16;
export function inStr(n:number){const r=r16(n);const w=Math.floor(r);let a=Math.round((r-w)*16),b=16;if(!a)return String(w);while(a%2===0){a/=2;b/=2}return `${w?w+" ":""}${a}/${b}`}
export const autoLock=(a:P,b:P):Lock=>Math.abs(a[1]-b[1])<0.5?"H":Math.abs(a[0]-b[0])<0.5?"V":"";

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
export function fwd(pts:P[],locks:Lock[],from:number,stop:number){const n=pts.length;let j=from;
  for(let k=0;k<n;k++){const b=(j+1)%n;if(b===stop)break;const L=locks[j];if(!L)break;const a=pts[j],pb=pts[b];const nb:P=L==="H"?[pb[0],a[1]]:[a[0],pb[1]];if(Math.abs(nb[0]-pb[0])<1e-6&&Math.abs(nb[1]-pb[1])<1e-6)break;pts[b]=nb;j=b}}
export function bwd(pts:P[],locks:Lock[],from:number,stop:number){const n=pts.length;let j=from;
  for(let k=0;k<n;k++){const p=(j-1+n)%n;if(p===stop)break;const L=locks[p];if(!L)break;const a=pts[j],pp=pts[p];const np:P=L==="H"?[pp[0],a[1]]:[a[0],pp[1]];if(Math.abs(np[0]-pp[0])<1e-6&&Math.abs(np[1]-pp[1])<1e-6)break;pts[p]=np;j=p}}
export function setEdgeLen(g:Geo,i:number,len:number):Geo{
  const pts=g.pts.map(p=>[p[0],p[1]] as P),n=pts.length,a=pts[i],b=pts[(i+1)%n];
  let dx=b[0]-a[0],dy=b[1]-a[1];const d=Math.hypot(dx,dy);
  if(d<1e-6){if(g.locks[i]==="V"){dx=0;dy=1}else{dx=1;dy=0}}else{dx/=d;dy/=d}
  pts[(i+1)%n]=[a[0]+dx*len,a[1]+dy*len];fwd(pts,g.locks,(i+1)%n,i);
  return {...g,pts};
}
export function moveVertex(g:Geo,k:number,p:P):Geo{const pts=g.pts.map(q=>[q[0],q[1]] as P);pts[k]=p;fwd(pts,g.locks,k,k);bwd(pts,g.locks,k,k);return {...g,pts}}
/** нормалізація: найменший x,y контуру = 0, зсув переходить у позицію кімнати на полотні */
export function toPatch(g:Geo):Partial<Room>{
  const xs=g.pts.map(p=>p[0]),ys=g.pts.map(p=>p[1]);const mx=Math.min(...xs),my=Math.min(...ys);
  const pts=g.pts.map(p=>[r16(p[0]-mx),r16(p[1]-my)] as [number,number]);
  const W=Math.max(...pts.map(p=>p[0])),H=Math.max(...pts.map(p=>p[1]));
  return {outline:{pts},locks:g.locks,length:inStr(W),width:inStr(H),floorPos:{x:r16(g.pos[0]+mx),y:r16(g.pos[1]+my)}};
}
export const area=(pts:P[])=>{let s=0;for(let i=0;i<pts.length;i++){const u=pts[i],v=pts[(i+1)%pts.length];s+=u[0]*v[1]-v[0]*u[1]}return s/2};
/** length of wall i (from corner i to the next) */
export const edgeLen=(g:Geo,i:number)=>{const a=g.pts[i],b=g.pts[(i+1)%g.pts.length];return Math.hypot(b[0]-a[0],b[1]-a[1])};
