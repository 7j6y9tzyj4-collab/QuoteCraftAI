// Frozen copy of lib/survey.ts parseInches / fmtInches / roomAreas as they were before the geometry engine
// (redesign-v2 @ c792f59). Test reference only: the engine-backed versions must give identical results.
import type {Room} from "../../../lib/survey";
// "70", "7 3/4", "7-3/4", "7 15/16", "70.5", "5' 3 1/2\"" → дюйми
export function parseInches(s:string):number|null{
  let t=String(s??"").trim().toLowerCase().replace(/[”″"]/g,'"').replace(/[’′]/g,"'").replace(/,/g,".");
  if(!t)return null;
  let total=0,any=false;
  const ft=t.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|фут\w*)\s*/);
  if(ft){total+=Number(ft[1])*12;t=t.slice(ft[0].length);any=true}
  t=t.replace(/(in|inch|inches|дюйм\w*|інч\w*|")\s*$/,"").trim();
  if(t){
    const m=t.match(/^(\d+)?(?:[\s-]+)?(?:(\d+)\s*\/\s*(\d+))?$/);
    if(m&&(m[1]||m[2])){
      if(m[1])total+=Number(m[1]);
      if(m[2]&&m[3]&&Number(m[3])>0)total+=Number(m[2])/Number(m[3]);
      any=true;
    }else{
      const d=Number(t);if(!Number.isFinite(d))return null;total+=d;any=true;
    }
  }
  return any&&total>0?Math.round(total*10000)/10000:null;
}
export const inchesToFt=(i:number)=>Math.round(i/12*100)/100;
export function fmtInches(i:number|null):string{
  if(i===null)return "";
  i=Math.round(i*16)/16;const ft=Math.floor(i/12),rest=i-ft*12;
  const whole=Math.floor(rest),fr=rest-whole;
  const frs=fr?` ${Math.round(fr*16)}/16`.replace(/ (\d+)\/16/,(_,n)=>{let a=Number(n),b=16;while(a%2===0&&b>1){a/=2;b/=2}return ` ${a}/${b}`}):"";
  return ft?`${ft}' ${whole}${frs}"`:`${whole}${frs}"`;
}

const r1=(n:number)=>Math.round(n*10)/10;
export function roomAreas(r:Room){
  const L=parseInches(r.length),W=parseInches(r.width),H=parseInches(r.height);
  const ok=(x:number|null):x is number=>x!==null&&x>0;
  let floor=ok(L)&&ok(W)?L*W/144:null;
  let perimIn=ok(L)&&ok(W)?2*(L+W):null;
  // нестандартна форма: ніша/виступ додає площу і 2×глибину до периметра; вирізаний кут віднімає площу, периметр не міняє
  for(const p of r.parts||[]){
    const a=parseInches(p.length),d=parseInches(p.depth);
    if(!ok(a)||!ok(d)||floor===null||perimIn===null)continue;
    if(p.kind==="add"){floor+=a*d/144;perimIn+=2*d}else{floor=Math.max(0,floor-a*d/144)}
  }
  // ✏️ намальований контур точніший за «прямокутник ± ділянки» — беремо площу й периметр з нього (якщо довжину/ширину після малювання не міняли)
  const o=r.outline?.pts;
  if(o&&o.length>=4&&ok(L)&&ok(W)){
    const xs=o.map(p=>p[0]),ys=o.map(p=>p[1]);
    if(Math.abs(Math.max(...xs)-Math.min(...xs)-L)<0.2&&Math.abs(Math.max(...ys)-Math.min(...ys)-W)<0.2){
      let ar=0,pe=0;for(let i=0;i<o.length;i++){const u=o[i],v=o[(i+1)%o.length];ar+=u[0]*v[1]-v[0]*u[1];pe+=Math.hypot(v[0]-u[0],v[1]-u[1])}
      floor=Math.abs(ar)/2/144;perimIn=pe;
    }
  }
  const perimeter=perimIn!==null?perimIn/12:null;
  let openings=0;
  for(const o of r.openings||[]){const w=parseInches(o.w),h=parseInches(o.h);if(ok(w)&&ok(h))openings+=w*h/144*(Number(o.count)||1)}
  // 🧱 внутрішні стіни/перегородки: обидві сторони + вільний торець (кінець, що впирається в стіну кімнати, закриває смугу на ній) + верх низької стінки − двері в стіні
  let inner=0;
  if(ok(H)){
    const xs=o&&o.length>=4?o.map(p=>p[0]):[0,L||0],ys=o&&o.length>=4?o.map(p=>p[1]):[0,W||0];
    const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
    for(const w of r.walls||[]){
      if(w.glass||w.float)continue;
      const len=Math.hypot(w.x2-w.x1,w.y2-w.y1);if(len<1)continue;
      const th=w.th||4.5,hh=Math.min(H,w.h&&w.h>0?w.h:H);
      let a=2*len*hh;
      if(hh<H)a+=len*th;
      for(const [px,py] of [[w.x1,w.y1],[w.x2,w.y2]]){
        const touch=Math.abs(px-x0)<=th||Math.abs(px-x1)<=th||Math.abs(py-y0)<=th||Math.abs(py-y1)<=th;
        a+=touch?-th*hh:th*hh;
      }
      if(w.door&&w.door.w>0&&w.door.h>0)a-=2*w.door.w*Math.min(w.door.h,hh);
      inner+=Math.max(0,a)/144;
    }
  }
  const wallsGross=perimIn!==null&&ok(H)?perimIn*H/144+inner:null;
  const walls=wallsGross!==null?Math.max(0,wallsGross-openings):null;
  // площа кожної стіни окремо (A/B/C/D) за вирахуванням її прорізів + що на ній стоїть — щоб AI правильно рахував «плитка на 2 стінах, шпалери на 2 інших»
  const wallsByWall:Record<string,{lengthIn:number;grossSqft:number;openingsSqft:number;netSqft:number;openings:string[];fixtures:string[]}>={};
  if(ok(L)&&ok(W)&&ok(H)){for(const k of ["A","B","C","D"]){const len=k==="A"||k==="C"?L:W;let op=0;const names:string[]=[];
    for(const o of r.openings||[]){if((o.wall||"A")!==k)continue;const w=parseInches(o.w),h=parseInches(o.h);if(ok(w)&&ok(h)){op+=w*h/144*(Number(o.count)||1);names.push(`${o.name} ${o.w}×${o.h}`)}}
    const fx=(r.fixtures||[]).filter(f=>f.wall===k&&!f.off).map(f=>f.label||f.type);
    wallsByWall[k]={lengthIn:len,grossSqft:r1(len*H/144),openingsSqft:r1(op),netSqft:r1(Math.max(0,len*H/144-op)),openings:names,fixtures:fx}}}
  return {
    wallsByWall,
    floorSqft:floor!==null?r1(floor):null,ceilingSqft:floor!==null?r1(floor):null,
    wallsSqft:walls!==null?r1(walls):null,wallsGrossSqft:wallsGross!==null?r1(wallsGross):null,
    openingsSqft:r1(openings),innerWallsSqft:r1(inner),perimeterFt:perimeter!==null?r1(perimeter):null,
    lengthFt:ok(L)?inchesToFt(L):null,widthFt:ok(W)?inchesToFt(W):null,heightFt:ok(H)?inchesToFt(H):null,
  };
}
