"use client";
import {useMemo,useRef} from "react";
import * as THREE from "three";
import {Canvas,useFrame,useThree} from "@react-three/fiber";
import {OrbitControls,Html,useGLTF,Line,Edges,ContactShadows,Environment,Lightformer} from "@react-three/drei";
import {tileTexture,type Tile} from "@/lib/tiles";
import {Suspense,useEffect,useState} from "react";
import {fmtInches,fixtureModel,octagonPts,type TrayCeiling} from "@/lib/survey";
import type {Room} from "@/lib/survey";
import {MSofa,MTvStand,MTv,MPlant,MRug,MFloorLamp,MAc,MBed,MChair,MTable,MShelf,MWardrobe,MAppliance,MBox,MToilet,MVanity,MWallSink,MTub,MShower,MWasher,MCabinet,MMirror,MVanityLight,MTowelBar,MCeilingLight,MHeater} from "@/components/Modern3D";
import {supabase} from "@/lib/supabase";
import TexturedScan from "@/components/TexturedScan";
import {loadRoomCloud} from "@/lib/scanCloudLoad";
import {roomGeom,onSeg,type V,type WallSeg,type FixBox} from "@/lib/roomGeom";
export type ExportFmt="obj"|"glb"|"usdz";
export type ExportFn=(fmt:ExportFmt)=>Promise<Blob>;

// 3D кімната: стіни з прорізами, підлога з плиткою, сантехніка з простих форм. Одиниці — фути (дюйми/12).
const IN=1/12;
const T=4; // товщина стіни, дюйми
const WALL_COLOR="#efe9df",FLOOR_COLOR="#e8e4dc",PORC="#fbfbfd",CHROME="#b8c0cc",WOOD="#c9a77c",GLASS="#cfe3ff";

function Wall({a,b,H,segs,camRef,color}:{a:V;b:V;H:number;segs:WallSeg[];camRef:React.MutableRefObject<THREE.Vector3>;color?:string}){
  const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const ang=Math.atan2(b[1]-a[1],b[0]-a[0]);
  // прорізи на цій стіні у відстанях від a
  const ops=segs.filter(s=>onSeg(a,b)(s.p)&&onSeg(a,b)(s.q)).map(s=>({s0:Math.hypot(s.p[0]-a[0],s.p[1]-a[1]),s1:Math.hypot(s.q[0]-a[0],s.q[1]-a[1]),z0:s.z0,z1:s.z1,door:s.door})).sort((x,y)=>x.s0-y.s0);
  const pieces:{x0:number;x1:number;z0:number;z1:number}[]=[];
  let cur=0;
  for(const o of ops){const lo=Math.min(o.s0,o.s1),hi=Math.max(o.s0,o.s1);if(lo>cur)pieces.push({x0:cur,x1:lo,z0:0,z1:H});if(o.z0>0)pieces.push({x0:lo,x1:hi,z0:0,z1:o.z0});if(o.z1<H)pieces.push({x0:lo,x1:hi,z0:o.z1,z1:H});cur=hi}
  if(cur<len)pieces.push({x0:cur,x1:len,z0:0,z1:H});
  // зовнішня нормаль стіни (вправо від напрямку a→b при обході за годинниковою)
  const nx=(b[1]-a[1])/len,ny=-(b[0]-a[0])/len;
  const grp=useRef<THREE.Group>(null);
  useFrame(()=>{
    const c=camRef.current;const mx=(a[0]+b[0])/2*IN,my=(a[1]+b[1])/2*IN;
    const dot=(c.x-mx)*nx+(c.z-my)*ny; // камера з боку зовнішньої нормалі → стіна між нами й кімнатою → ховаємо повністю
    const vis=dot<=0;
    if(grp.current&&grp.current.visible!==vis)grp.current.visible=vis;
  });
  return <group ref={grp} position={[a[0]*IN,0,a[1]*IN]} rotation={[0,-ang,0]}>
    {pieces.map((p,i)=><mesh key={i} position={[(p.x0+p.x1)/2*IN,(p.z0+p.z1)/2*IN,-T/2*IN]} castShadow receiveShadow>
      <boxGeometry args={[(p.x1-p.x0)*IN,(p.z1-p.z0)*IN,T*IN]}/>
      <meshStandardMaterial color={color||WALL_COLOR} roughness={0.95}/>
      <Edges color="#4b5563" lineWidth={1} threshold={15}/>
    </mesh>)}
    {ops.map((o,i)=>o.door?<mesh key={"d"+i} position={[(o.s0+o.s1)/2*IN,o.z1/2*IN,-T/2*IN]}><boxGeometry args={[(o.s1-o.s0)*IN,o.z1*IN,1*IN]}/><meshStandardMaterial color="#d9cbb3" transparent opacity={0.35}/></mesh>
      :<mesh key={"w"+i} position={[(o.s0+o.s1)/2*IN,(o.z0+o.z1)/2*IN,-T/2*IN]}><boxGeometry args={[(o.s1-o.s0)*IN,(o.z1-o.z0)*IN,0.5*IN]}/><meshStandardMaterial color={GLASS} transparent opacity={0.35}/></mesh>)}
  </group>;
}

// ---- сантехніка з простих форм (локальні координати: x вздовж стіни 0..w, z від стіни в кімнату 0..d, y вгору) ----
function Toilet({w,d}:{w:number;d:number}){
  const tw=Math.min(w,20),td=7,th=14,bowlR=Math.min(w,16)/2;
  return <group>
    <mesh position={[w/2*IN,(15+th/2)*IN,td/2*IN]}><boxGeometry args={[tw*IN,th*IN,td*IN]}/><meshStandardMaterial color={PORC}/></mesh>
    <mesh position={[w/2*IN,15*IN,(td+bowlR*0.9)*IN]} scale={[1,0.45,1.25]}><sphereGeometry args={[bowlR*IN,24,16]}/><meshStandardMaterial color={PORC}/></mesh>
    <mesh position={[w/2*IN,7*IN,(td+bowlR*0.9)*IN]}><cylinderGeometry args={[bowlR*0.5*IN,bowlR*0.75*IN,14*IN,20]}/><meshStandardMaterial color={PORC}/></mesh>
    <mesh position={[w/2*IN,16.2*IN,(td+bowlR*0.9)*IN]} rotation={[-Math.PI/2,0,0]} scale={[1,1.25,1]}><ringGeometry args={[bowlR*0.55*IN,bowlR*0.98*IN,28]}/><meshStandardMaterial color="#f1f1f3" side={THREE.DoubleSide}/></mesh>
  </group>;
}
function Vanity({w,d}:{w:number;d:number}){
  const h=34;
  return <group>
    <mesh position={[w/2*IN,(h-1)/2*IN,d/2*IN]}><boxGeometry args={[w*IN,(h-1)*IN,d*IN]}/><meshStandardMaterial color={WOOD}/></mesh>
    <mesh position={[w/2*IN,(h+0.5)*IN,(d/2+0.5)*IN]}><boxGeometry args={[(w+1)*IN,1.2*IN,(d+1)*IN]}/><meshStandardMaterial color="#e9e6df"/></mesh>
    <mesh position={[w/2*IN,(h+1.2)*IN,(d/2+1)*IN]} rotation={[-Math.PI/2,0,0]}><circleGeometry args={[Math.min(w*0.3,8)*IN,28]}/><meshStandardMaterial color="#dfe3ea"/></mesh>
    <mesh position={[w/2*IN,(h+4)*IN,3*IN]}><cylinderGeometry args={[0.5*IN,0.5*IN,6*IN,10]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
    {w>=24&&<mesh position={[w/2*IN,(h/2)*IN,(d+0.05)*IN]}><boxGeometry args={[0.3*IN,(h-6)*IN,0.2*IN]}/><meshStandardMaterial color="#8a6a44"/></mesh>}
  </group>;
}
function Sink({w,d}:{w:number;d:number}){
  return <group>
    <mesh position={[w/2*IN,16*IN,d/2*IN]}><cylinderGeometry args={[3*IN,4*IN,32*IN,14]}/><meshStandardMaterial color={PORC}/></mesh>
    <mesh position={[w/2*IN,33*IN,d/2*IN]} scale={[1,0.35,1]}><sphereGeometry args={[Math.min(w,d)/2*IN,24,12]}/><meshStandardMaterial color={PORC}/></mesh>
    <mesh position={[w/2*IN,38*IN,2*IN]}><cylinderGeometry args={[0.5*IN,0.5*IN,6*IN,10]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
  </group>;
}
function Tub({w,d}:{w:number;d:number}){
  const h=20,t=3;
  const side=(x:number,z:number,sx:number,sz:number)=><mesh position={[x*IN,h/2*IN,z*IN]}><boxGeometry args={[sx*IN,h*IN,sz*IN]}/><meshStandardMaterial color={PORC}/></mesh>;
  return <group>
    <mesh position={[w/2*IN,2*IN,d/2*IN]}><boxGeometry args={[w*IN,4*IN,d*IN]}/><meshStandardMaterial color={PORC}/></mesh>
    {side(w/2,t/2,w,t)}{side(w/2,d-t/2,w,t)}{side(t/2,d/2,t,d)}{side(w-t/2,d/2,t,d)}
    <mesh position={[w/2*IN,4.3*IN,d/2*IN]} rotation={[-Math.PI/2,0,0]}><planeGeometry args={[(w-2*t)*IN,(d-2*t)*IN]}/><meshStandardMaterial color="#eef1f5"/></mesh>
    <mesh position={[6*IN,(h+2)*IN,d/2*IN]}><cylinderGeometry args={[0.6*IN,0.6*IN,5*IN,10]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
  </group>;
}
function Shower({w,d,wallSide,noGlass}:{w:number;d:number;wallSide:boolean;noGlass?:boolean}){
  const h=78;
  return <group>
    <mesh position={[w/2*IN,2*IN,d/2*IN]}><boxGeometry args={[w*IN,4*IN,d*IN]}/><meshStandardMaterial color="#dfe3ea"/></mesh>
    <mesh position={[w/2*IN,4.1*IN,d/2*IN]} rotation={[-Math.PI/2,0,0]}><circleGeometry args={[1.5*IN,16]}/><meshStandardMaterial color={CHROME}/></mesh>
    {/* скло: передня панель і бік, якого нема біля стіни */}
    {!noGlass&&<mesh position={[w/2*IN,(4+h/2)*IN,(d-0.3)*IN]}><boxGeometry args={[w*IN,h*IN,0.4*IN]}/><meshStandardMaterial color={GLASS} transparent opacity={0.28}/></mesh>}
    {!noGlass&&!wallSide&&<mesh position={[(w-0.3)*IN,(4+h/2)*IN,d/2*IN]}><boxGeometry args={[0.4*IN,h*IN,d*IN]}/><meshStandardMaterial color={GLASS} transparent opacity={0.28}/></mesh>}
    <mesh position={[w/2*IN,78*IN,6*IN]} rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[0.5*IN,0.5*IN,12*IN,8]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
    <mesh position={[w/2*IN,77*IN,12*IN]} rotation={[-Math.PI/2.4,0,0]}><cylinderGeometry args={[3*IN,3*IN,0.6*IN,20]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
  </group>;
}
function Washer({w,d,dryer}:{w:number;d:number;dryer?:boolean}){
  const h=36;
  return <group>
    <mesh position={[w/2*IN,h/2*IN,d/2*IN]}><boxGeometry args={[w*IN,h*IN,d*IN]}/><meshStandardMaterial color="#f3f4f6"/></mesh>
    <mesh position={[w/2*IN,(h*0.5)*IN,(d+0.1)*IN]} rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[Math.min(w,h)*0.3*IN,Math.min(w,h)*0.3*IN,0.4*IN,28]}/><meshStandardMaterial color={dryer?"#cfd4dc":"#9fb4d6"} metalness={0.3}/></mesh>
    <mesh position={[w/2*IN,(h-2)*IN,(d+0.1)*IN]}><boxGeometry args={[(w-4)*IN,2.5*IN,0.3*IN]}/><meshStandardMaterial color="#2b2f36"/></mesh>
  </group>;
}
function Flat({w,d,H,light}:{w:number;d:number;H:number;light?:boolean}){
  return <mesh position={[w/2*IN,(H-1)*IN,d/2*IN]}>{light?<cylinderGeometry args={[Math.min(w,d)/2*IN,Math.min(w,d)/2*IN,1.5*IN,24]}/>:<boxGeometry args={[w*IN,1.5*IN,d*IN]}/>}<meshStandardMaterial color={light?"#fff7d6":"#f3f4f6"} emissive={light?"#ffe9a8":"#000"} emissiveIntensity={light?0.6:0}/></mesh>;
}
// Аксесуари (малюються кодом): дзеркало, світло над дзеркалом, тримач рушників. y — низ над підлогою, дюйми.
function Mirror({w,h,y,round}:{w:number;h:number;y:number;round:boolean}){
  const r=Math.min(w,h)/2;
  return <group position={[w/2*IN,(y+h/2)*IN,1*IN]}>
    {round?<mesh rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[r*IN,r*IN,0.8*IN,48]}/><meshStandardMaterial color="#2b2f36"/></mesh>:<mesh><boxGeometry args={[w*IN,h*IN,0.8*IN]}/><meshStandardMaterial color="#2b2f36"/></mesh>}
    {round?<mesh rotation={[Math.PI/2,0,0]} position={[0,0,0.5*IN]}><cylinderGeometry args={[(r-0.6)*IN,(r-0.6)*IN,0.4*IN,48]}/><meshStandardMaterial color="#d6e4f0" metalness={0.2} roughness={0.15}/></mesh>:<mesh position={[0,0,0.5*IN]}><boxGeometry args={[(w-1.2)*IN,(h-1.2)*IN,0.4*IN]}/><meshStandardMaterial color="#d6e4f0" metalness={0.2} roughness={0.15}/></mesh>}
  </group>;
}
function VanityLight({w,y,n}:{w:number;y:number;n:number}){
  const sp=w/n;
  return <group>
    <mesh position={[w/2*IN,(y+6)*IN,2*IN]}><boxGeometry args={[w*IN,1*IN,1*IN]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
    {Array.from({length:n},(_,i)=><group key={i} position={[(sp*(i+0.5))*IN,0,3*IN]}>
      <mesh position={[0,(y+3)*IN,0]}><cylinderGeometry args={[1.8*IN,1.8*IN,5*IN,20,1,true]}/><meshStandardMaterial color={GLASS} transparent opacity={0.35} side={THREE.DoubleSide}/></mesh>
      <mesh position={[0,(y+3)*IN,0]}><sphereGeometry args={[1*IN,12,8]}/><meshStandardMaterial color="#fff3c4" emissive="#ffd166" emissiveIntensity={1.2}/></mesh>
      <mesh position={[0,(y+5.8)*IN,0]}><cylinderGeometry args={[2*IN,2*IN,0.6*IN,20]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
    </group>)}
  </group>;
}
function TowelBar({w,y,ring}:{w:number;y:number;ring:boolean}){
  return ring?<mesh position={[w/2*IN,(y+4)*IN,2*IN]}><torusGeometry args={[3.5*IN,0.3*IN,10,32]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
  :<group><mesh position={[w/2*IN,(y+1)*IN,2.5*IN]} rotation={[0,0,Math.PI/2]}><cylinderGeometry args={[0.35*IN,0.35*IN,w*IN,12]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>
    {[1.5,w-1.5].map((x,i)=><mesh key={i} position={[x*IN,(y+1)*IN,1.2*IN]} rotation={[Math.PI/2,0,0]}><cylinderGeometry args={[0.4*IN,0.4*IN,2.5*IN,10]}/><meshStandardMaterial color={CHROME} metalness={0.8} roughness={0.3}/></mesh>)}</group>;
}
// Меблі за назвою (з фото/скану): диван, ТВ, тумба, рослина, килим, торшер, кондиціонер, ліжко, стіл…
function M({p,s,c,r=0.7,e=true}:{p:[number,number,number];s:[number,number,number];c:string;r?:number;e?:boolean}){
  return <mesh position={[p[0]*IN,p[1]*IN,p[2]*IN]} castShadow receiveShadow><boxGeometry args={[s[0]*IN,s[1]*IN,s[2]*IN]}/><meshStandardMaterial color={c} roughness={r}/>{e&&<Edges color="#6b7280" lineWidth={1}/>}</mesh>;
}
function Furniture({f,all=[]}:{f:FixBox;all?:FixBox[]}){
  const lab=(f.label||"").toLowerCase();const w=f.w,d=f.d,y=f.y||0;
  // секції кутового дивана: якщо кінець торкається іншого дивана — без підлокітника з того боку (виглядає цілим)
  const touches=(pt:V)=>all.some(o=>o.id!==f.id&&/диван|sofa|couch|секц/i.test(o.label||"")&&(()=>{const xs=[o.p0[0],o.p1[0],o.p2[0],o.p3[0]],ys=[o.p0[1],o.p1[1],o.p2[1],o.p3[1]];const m=10;return pt[0]>=Math.min(...xs)-m&&pt[0]<=Math.max(...xs)+m&&pt[1]>=Math.min(...ys)-m&&pt[1]<=Math.max(...ys)+m})());
  const midL:V=[(f.p0[0]+f.p3[0])/2,(f.p0[1]+f.p3[1])/2],midR:V=[(f.p1[0]+f.p2[0])/2,(f.p1[1]+f.p2[1])/2];
  const joinL=touches(midL),joinR=touches(midR);
  let body:React.ReactNode;
  if(/диван|sofa|couch|секц/.test(lab))body=<MSofa w={w} d={d} h={f.h||30} joinL={joinL} joinR={joinR}/>;
  else if(/тумба під тв|tv stand|тв-тумба|комод|dresser/.test(lab))body=<MTvStand w={w} d={d} h={f.h||20}/>;
  else if(/тв|tv|телев/.test(lab))body=<MTv w={w} h={f.h||Math.round(w*0.565)} y={y||20}/>;
  else if(/рослин|plant|вазон|квіт/.test(lab))body=<MPlant w={w} d={d} h={f.h||60}/>;
  else if(/килим|rug|carpet/.test(lab))body=<MRug w={w} d={d}/>;
  else if(/торшер|floor lamp|лампа/.test(lab))body=<MFloorLamp w={w} d={d} h={f.h||64}/>;
  else if(/кондиц|\bac\b|air cond/.test(lab))body=<MAc w={w} d={d} h={f.h||12} y={y||72}/>;
  else if(/ліжко|bed/.test(lab))body=<MBed w={w} d={d} h={f.h||22}/>;
  else if(/стілець|крісло|chair|armchair/.test(lab))body=<MChair w={w} d={d} h={f.h||32}/>;
  else if(/стіл|table|desk/.test(lab))body=<MTable w={w} d={d} h={f.h||30}/>;
  else if(/полиц|shelf|book/.test(lab))body=<MShelf w={w} d={d} h={f.h||72}/>;
  else if(/шаф|storage|closet|wardrobe/.test(lab))body=<MWardrobe w={w} d={d} h={f.h||84}/>;
  else if(/холод|refrig/.test(lab))body=<MAppliance w={w} d={d} h={f.h||70} kind="fridge"/>;
  else if(/посудом|dish/.test(lab))body=<MAppliance w={w} d={d} h={f.h||34} kind="dish"/>;
  else if(/плит|духов|stove|oven/.test(lab))body=<MAppliance w={w} d={d} h={f.h||36} kind="stove"/>;
  else body=<MBox w={w} d={d} h={f.h||30}/>;
  return <group position={[0,(/тв|tv|кондиц|\bac\b/.test(lab)?0:y)*IN,0]}>{body}</group>;
}
function Box({w,d,h,color}:{w:number;d:number;h:number;color:string}){
  return <mesh position={[w/2*IN,h/2*IN,d/2*IN]} castShadow receiveShadow><boxGeometry args={[w*IN,h*IN,d*IN]}/><meshStandardMaterial color={color} roughness={0.7}/><Edges color="#6b7280" lineWidth={1}/></mesh>;
}
// Готові моделі (Kenney Furniture Kit, CC0, /public/models) — варіанти в lib/survey FIXTURE_MODELS. Вписуються в габарит w×h×d, перед — у кімнату.
function GlbFixture({f,H,tint}:{f:FixBox;H:number;tint?:string}){
  const m=fixtureModel(f.type,f.model)!;
  const {scene}=useGLTF("/models/"+m.file);
  const [obj,setObj]=useState<THREE.Object3D|null>(null);
  useEffect(()=>{
    const o=scene.clone(true);
    o.updateMatrixWorld(true);
    const box=new THREE.Box3().setFromObject(o);const sz=new THREE.Vector3();box.getSize(sz);
    const h=Math.min(f.h||m.h,H-2);
    const sx=f.w*IN/Math.max(sz.x,1e-6),sy=h*IN/Math.max(sz.y,1e-6),sz2=f.d*IN/Math.max(sz.z,1e-6);
    // ширина і глибина — точно за введеними розмірами (модель трохи розтягується); унітаз і п'єдестал — пропорційно
    const keepRatio=f.type==="toilet"||(f.type==="sink"&&(f.model||"pedestal")==="pedestal")||(f.type==="vanity"&&f.model==="pedestal");
    const su=Math.min(sx,sz2);
    const g=new THREE.Group();g.add(o);o.scale.set(keepRatio?su:sx,sy,keepRatio?su:sz2);o.updateMatrixWorld(true);
    const b2=new THREE.Box3().setFromObject(o);
    // ставимо: лівий край на x=0, задня стінка до стіни (z=0), низ на підлогу (або під стелю)
    const cx=(b2.min.x+b2.max.x)/2;
    const y0=m.ceiling?Math.max(0,H*IN-(b2.max.y-b2.min.y)):Math.min((m.y||0)*IN,Math.max(0,H*IN-(b2.max.y-b2.min.y)));
    o.position.set(f.w*IN/2-cx,-(b2.min.y)+y0,-(b2.min.z)+(f.d*IN-(b2.max.z-b2.min.z))/2*(m.ceiling?1:0));
    o.traverse(n=>{const mm=n as THREE.Mesh;if(mm.isMesh){mm.castShadow=true;mm.receiveShadow=true;
      if(tint){const mat=mm.material as THREE.MeshStandardMaterial;if(mat&&/wood/i.test(mat.name||"")){const c=mat.clone();c.color.set(tint);mm.material=c}}}});
    setObj(g);
  },[scene,f.w,f.d,f.h,H,m,tint]);
  return obj?<primitive object={obj}/>:null;
}
type Pick={selected?:string|null;onDown?:(id:string,e:any)=>void};
function Fixture({f,H,geom,look,selected,onDown}:{f:FixBox;H:number;geom:NonNullable<ReturnType<typeof roomGeom>>;look?:Room["look"]}&Pick){
  // локальна система: початок у p0, x вздовж стіни, z у кімнату
  const ang=Math.atan2(geom.dir[f.k][1],geom.dir[f.k][0]);
  const mdl=fixtureModel(f.type,f.model);
  const tint=(f.type==="vanity"||f.type==="sink"||f.type==="cabinet")&&look?.vanity?look.vanity:undefined;
  const mid=mdl&&!mdl.file&&mdl.id.startsWith("m-")?mdl.id:"";const mh=f.h||mdl?.h||30,my=f.y??mdl?.y??0;
  const modern=mid?(()=>{switch(mid){
    case "m-one":return <MToilet w={f.w} d={f.d}/>;case "m-hung":return <MToilet w={f.w} d={f.d} hung/>;
    case "m-float":return <MVanity w={f.w} d={f.d} tint={tint} variant="float"/>;case "m-vessel":return <MVanity w={f.w} d={f.d} tint={tint} variant="vessel"/>;case "m-floor":return <MVanity w={f.w} d={f.d} tint={tint} variant="floor"/>;
    case "m-wallsink":return <MWallSink w={f.w} d={f.d}/>;
    case "m-free":return <MTub w={f.w} d={f.d} free/>;case "m-alcove":return <MTub w={f.w} d={f.d}/>;
    case "m-walk":return <MShower w={f.w} d={f.d} noGlass={f.noGlass} H={H}/>;case "m-door":return <MShower w={f.w} d={f.d} door noGlass={f.noGlass} H={H}/>;
    case "m-washer":return <MWasher w={f.w} d={f.d}/>;case "m-stack":return <MWasher w={f.w} d={f.d} stacked/>;case "m-dryer":return <MWasher w={f.w} d={f.d} dryer/>;
    case "m-base":return <MCabinet w={f.w} d={f.d} kind="base" tint={tint}/>;case "m-upper":return <MCabinet w={f.w} d={f.d} kind="upper" tint={tint}/>;case "m-tall":return <MCabinet w={f.w} d={f.d} kind="tall" tint={tint}/>;
    case "m-disk":return <MCeilingLight w={f.w} d={f.d} H={H} kind="disk"/>;case "m-pendant":return <MCeilingLight w={f.w} d={f.d} H={H} kind="pendant"/>;case "m-fan":return <MCeilingLight w={f.w} d={f.d} H={H} kind="fan"/>;
    case "m-roundled":return <MMirror w={f.w} h={mh} y={Math.min(my,H-mh-2)} kind="roundLed"/>;case "m-rectled":return <MMirror w={f.w} h={mh} y={Math.min(my,H-mh-2)} kind="rectLed"/>;case "m-roundblack":return <MMirror w={f.w} h={mh} y={Math.min(my,H-mh-2)} kind="roundBlack"/>;
    case "m-linear":return <MVanityLight w={f.w} y={Math.min(my,H-6)} kind="linear"/>;case "m-globes":return <MVanityLight w={f.w} y={Math.min(my,H-10)} kind="globes"/>;
    case "m-bar":return <MTowelBar w={f.w} y={my}/>;case "m-ring":return <MTowelBar w={f.w} y={my} ring/>;
    case "m-panel":return <MHeater w={f.w} d={f.d}/>;
  }return null})():null;
  const inner=modern?modern:mdl&&mdl.file?<Suspense fallback={<Box w={f.w} d={f.d} h={mdl.h} color="#e5e7eb"/>}><GlbFixture f={f} H={H} tint={tint}/></Suspense>:(()=>{switch(f.type){
    case "mirror":return <Mirror w={f.w} h={mdl?.h||24} y={Math.min(mdl?.y||40,H-(mdl?.h||24)-2)} round={(f.model||"round")==="round"}/>;
    case "vanityLight":return <VanityLight w={f.w} y={Math.min(mdl?.y||72,H-10)} n={f.model==="bar2"?2:f.model==="bar3"?3:4}/>;
    case "towelBar":return <TowelBar w={f.w} y={mdl?.y||48} ring={f.model==="ring"}/>;
    case "toilet":return <Toilet w={f.w} d={f.d}/>;
    case "vanity":return <Vanity w={f.w} d={f.d}/>;
    case "sink":return <Sink w={f.w} d={f.d}/>;
    case "tub":return <Tub w={f.w} d={f.d}/>;
    case "shower":return <Shower w={f.w} d={f.d} wallSide={false} noGlass={f.noGlass}/>;
    case "washer":return <Washer w={f.w} d={f.d}/>;
    case "dryer":return <Washer w={f.w} d={f.d} dryer/>;
    case "fan":return <Flat w={f.w} d={f.d} H={H}/>;
    case "light":return <Flat w={f.w} d={f.d} H={H} light/>;
    case "heater":return <Box w={f.w} d={f.d} h={24} color="#e5e7eb"/>;
    case "cabinet":return <Box w={f.w} d={f.d} h={Math.min(84,H-2)} color={WOOD}/>;
    default:return <Furniture f={f} all={geom.fixtures}/>;
  }})();
  // локальне z у кімнату = −nrm; у three локальна вісь z після повороту на -ang вказує... будуємо явно: x→dir, z→(−nrm)
  const nx=-geom.nrm[f.k][0],ny=-geom.nrm[f.k][1];
  const m=new THREE.Matrix4().makeBasis(new THREE.Vector3(geom.dir[f.k][0],0,geom.dir[f.k][1]),new THREE.Vector3(0,1,0),new THREE.Vector3(nx,0,ny));
  m.setPosition(f.p0[0]*IN,0,f.p0[1]*IN);
  const isSel=selected===f.id;const top=fixTop(f,H);const bot=Math.min(f.y||0,top-1);
  return <group matrixAutoUpdate={false} matrix={m} onPointerDown={onDown?(e=>{e.stopPropagation();onDown(f.id,e)}):undefined}>{inner}
    {isSel&&<mesh position={[f.w*IN/2,(bot+top)/2*IN,f.d*IN/2]}><boxGeometry args={[f.w*IN+0.05,(top-bot)*IN+0.05,f.d*IN+0.05]}/><meshBasicMaterial color="#2f6df6" transparent opacity={0.18} depthWrite={false}/><Edges color="#2f6df6" lineWidth={2.5}/></mesh>}
  </group>;
}


// 3D-скан як у Roborock: хмара кольорових точок LiDAR. Стіни/підлогу/стелю зі скану прибираємо (їх малює кімната) — лишаються предмети.
// ghost — напівпрозорий «привид» під моделями: видно, де реально стоїть кожна річ
function ScanCloud({room,ghost}:{room:Room;H:number;ghost?:boolean}){
  const [geo,setGeo]=useState<THREE.BufferGeometry|null>(null);
  useEffect(()=>{let dead=false;loadRoomCloud(room).then(cl=>{if(dead||!cl)return;const p=new Float32Array(cl.n*3),c=new Float32Array(cl.n*3);
      for(let i=0;i<cl.n*3;i++){p[i]=cl.pos[i]*IN;c[i]=cl.col[i]/255}
      const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(p,3));g.setAttribute("color",new THREE.BufferAttribute(c,3));setGeo(g)});
    return()=>{dead=true}},[room.scanCloud?.path,room.length,room.width,room.height]);// eslint-disable-line react-hooks/exhaustive-deps
  if(!geo)return null;
  const sc=room.scanCloud!;
  return <points geometry={geo} raycast={()=>null}><pointsMaterial size={(sc.n>600000?0.55:0.9)*IN} vertexColors sizeAttenuation toneMapped={false} map={dotTex()} alphaTest={ghost?0.05:0.5} transparent={!!ghost} opacity={ghost?0.4:1} depthWrite={!ghost}/></points>;
}
// кругла «крапка» замість квадратика
let _dot:THREE.Texture|null=null;
function dotTex(){if(_dot)return _dot;const c=document.createElement("canvas");c.width=c.height=32;const x=c.getContext("2d")!;x.fillStyle="#fff";x.beginPath();x.arc(16,16,15,0,Math.PI*2);x.fill();_dot=new THREE.CanvasTexture(c);return _dot}
function parseInchesSafe(s:string){const n=parseFloat(String(s||"").replace(",","."));return Number.isFinite(n)?n:0}

export type CaptureFn=()=>{url:string;view:string;w:number;h:number}|null;
type Edit={scan?:boolean;ghost?:boolean;selected?:string|null;onSelect?:(id:string|null)=>void;onMove?:(id:string,px:number,py:number)=>void};
// 🧱 текстура плитки з фото (асинхронно); null поки вантажиться або нема плитки
function useTile(t?:Tile){
  const [r,setR]=useState<{tex:THREE.CanvasTexture;tw:number;th:number}|null>(null);
  const key=t?JSON.stringify([t.img?.length,t.img?.slice(-40),t.color,t.w,t.h,t.grout,t.joint,t.pattern]):"";
  useEffect(()=>{let dead=false;if(!t||!(t.w>0&&t.h>0)){setR(null);return}tileTexture(t).then(x=>{if(!dead)setR(x)});return()=>{dead=true}},[key]); // eslint-disable-line react-hooks/exhaustive-deps
  return r;
}
// плитка в душі/навколо ванни: на кожну сторону душу, де є стіна (периметр або внутрішня), кладемо площину з плиткою
function ShowerTiles({g,room,H,tile}:{g:NonNullable<ReturnType<typeof roomGeom>>;room:Room;H:number;tile:{tex:THREE.CanvasTexture;tw:number;th:number}}){
  const planes=useMemo(()=>{
    const out:{x:number;z:number;ang:number;len:number;h:number;y0:number;key:string}[]=[];
    const segs:{a:V;b:V;th:number;h:number}[]=[];
    g.pts.forEach((a,i)=>{const b=g.pts[(i+1)%g.pts.length];segs.push({a,b,th:0,h:H})});
    (room.walls||[]).forEach(w=>{if(w.glass||w.float)return;const h=Math.min(H,w.h&&w.h>0?w.h:H),th=w.th||4.5;const l=Math.hypot(w.x2-w.x1,w.y2-w.y1);
      if(w.door&&l>1){const ux=(w.x2-w.x1)/l,uy=(w.y2-w.y1)/l;const a0=Math.max(0,Math.min(l,w.door.at)),a1=Math.max(a0,Math.min(l,w.door.at+w.door.w));const P=(t:number):V=>[w.x1+ux*t,w.y1+uy*t];if(a0>1)segs.push({a:[w.x1,w.y1],b:P(a0),th,h});if(a1<l-1)segs.push({a:P(a1),b:[w.x2,w.y2],th,h});return}
      segs.push({a:[w.x1,w.y1],b:[w.x2,w.y2],th,h})});
    g.fixtures.filter(f=>f.type==="shower"||f.type==="tub").forEach(f=>{
      const P=[f.p0,f.p1,f.p2,f.p3];const cx=(f.p0[0]+f.p2[0])/2,cy=(f.p0[1]+f.p2[1])/2;
      for(let i=0;i<4;i++){const a=P[i],b=P[(i+1)%4];const len=Math.hypot(b[0]-a[0],b[1]-a[1]);if(len<2)continue;const ux=(b[0]-a[0])/len,uy=(b[1]-a[1])/len;
        for(const sg of segs){const sl=Math.hypot(sg.b[0]-sg.a[0],sg.b[1]-sg.a[1]);if(sl<1)continue;const vx=(sg.b[0]-sg.a[0])/sl,vy=(sg.b[1]-sg.a[1])/sl;
          if(Math.abs(ux*vy-uy*vx)>0.05)continue; // не паралельні
          const dist=Math.abs((sg.a[0]-a[0])*(-uy)+(sg.a[1]-a[1])*ux);if(dist>sg.th/2+3)continue; // стіна не на цій стороні
          const t1=(sg.a[0]-a[0])*ux+(sg.a[1]-a[1])*uy,t2=(sg.b[0]-a[0])*ux+(sg.b[1]-a[1])*uy;const lo=Math.max(0,Math.min(t1,t2)),hi=Math.min(len,Math.max(t1,t2));if(hi-lo<2)continue;
          // площина на лиці стіни з боку душу
          let nx=-uy,ny=ux;if((cx-a[0])*nx+(cy-a[1])*ny<0){nx=-nx;ny=-ny}
          const sd=((a[0]-sg.a[0])*(-vy)+(a[1]-sg.a[1])*vx); // з якого боку стіни лежить сторона душу
          const wx=sg.a[0]+vx*(((a[0]+ux*(lo+hi)/2)-sg.a[0])*vx+((a[1]+uy*(lo+hi)/2)-sg.a[1])*vy),wy=sg.a[1]+vy*(((a[0]+ux*(lo+hi)/2)-sg.a[0])*vx+((a[1]+uy*(lo+hi)/2)-sg.a[1])*vy);
          const off=sg.th/2+0.12;void sd;
          out.push({x:wx+nx*off,z:wy+ny*off,ang:Math.atan2(ny,nx),len:hi-lo,h:sg.h,y0:0,key:f.id+i+":"+sg.a.join(",")});
        }}
    });
    return out;
  },[g,room.walls,H]);
  return <>{planes.map(p=>{const t=tile.tex.clone();t.needsUpdate=true;t.repeat.set(p.len/tile.tw,p.h/tile.th);
    return <mesh key={p.key} position={[p.x*IN,p.h/2*IN,p.z*IN]} rotation={[0,Math.PI/2-p.ang,0]} receiveShadow><planeGeometry args={[p.len*IN,p.h*IN]}/><meshStandardMaterial map={t} roughness={0.22} metalness={0}/></mesh>})}</>;
}
const PT_TARGET=250;
// ✨ фото-реальний режим: path tracing (як Enscape) — кадр «доростає» за 10–30 с
function PathTrace({onSamples}:{onSamples:(n:number,err?:string)=>void}){
  const {gl,scene,camera}=useThree();const pt=useRef<any>(null);const last=useRef(new THREE.Matrix4());
  useEffect(()=>{let dead=false;const prevEnv=scene.environment,prevBg=scene.background;
    (async()=>{try{const m:any=await import("three-gpu-pathtracer");if(dead)return;
      // небо-градієнт як освітлення (рівномірне світле, трохи тепліше знизу)
      const W=64,Hh=32,d=new Float32Array(W*Hh*4);for(let y=0;y<Hh;y++)for(let x=0;x<W;x++){const k=1-y/Hh;const i=(y*W+x)*4;d[i]=0.9+0.25*k;d[i+1]=0.92+0.22*k;d[i+2]=0.95+0.2*k;d[i+3]=1}
      const env=new THREE.DataTexture(d,W,Hh,THREE.RGBAFormat,THREE.FloatType);env.mapping=THREE.EquirectangularReflectionMapping;env.needsUpdate=true;
      scene.environment=env;scene.background=new THREE.Color("#f4f6f9");
      const p=new m.WebGLPathTracer(gl);p.tiles.set(2,2);p.filterGlossyFactor=0.5;p.minSamples=1;p.setScene(scene,camera);pt.current=p;last.current.copy(camera.matrixWorld)}
      catch(e){onSamples(0,e instanceof Error?e.message:String(e))}})();
    return()=>{dead=true;try{pt.current?.dispose?.()}catch{};pt.current=null;scene.environment=prevEnv;scene.background=prevBg};
  },[gl,scene,camera]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(()=>{const p=pt.current;if(!p){gl.render(scene,camera);return}
    if(!last.current.equals(camera.matrixWorld)){last.current.copy(camera.matrixWorld);p.updateCamera()}
    // досить ~250 проходів: далі картинка не змінюється — зупиняємось, щоб не гріти телефон
    if(p.samples>=PT_TARGET)return
    try{p.renderSample();onSamples(p.samples)}catch(e){onSamples(0,e instanceof Error?e.message:String(e))}},1);
  return null;
}
function Scene({room,dims,captureRef,exportRef,selected,onSelect,onMove,scan,ghost,pt,onPt}:{room:Room;dims:number;pt?:boolean;onPt?:(n:number,err?:string)=>void;captureRef?:React.MutableRefObject<CaptureFn|null>;exportRef?:React.MutableRefObject<ExportFn|null>}&Edit){
  const g=useMemo(()=>roomGeom(room),[room]);
  const camRef=useRef(new THREE.Vector3());
  const {camera,gl,scene}=useThree();
  // перетягування предмета по підлозі: промінь з пальця → площина підлоги (y=0) → дюйми плану
  const ctl=useRef<any>(null);const dragR=useRef<{id:string;ox:number;oy:number}|null>(null);
  const moveRef=useRef(onMove);moveRef.current=onMove;
  const floorAt=(clientX:number,clientY:number)=>{const r=gl.domElement.getBoundingClientRect();const v=new THREE.Vector2((clientX-r.left)/r.width*2-1,-((clientY-r.top)/r.height)*2+1);const rc=new THREE.Raycaster();rc.setFromCamera(v,camera);const p=new THREE.Vector3();return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),p)?[p.x/IN,p.z/IN] as [number,number]:null};
  const onDown=(id:string,e:any)=>{onSelect?.(id);if(!onMove)return;const fb=g?.fixtures.find(x=>x.id===id);const pt=floorAt(e.nativeEvent?.clientX??e.clientX,e.nativeEvent?.clientY??e.clientY);if(!fb||!pt)return;
    const cx=(fb.p0[0]+fb.p2[0])/2,cy=(fb.p0[1]+fb.p2[1])/2;dragR.current={id,ox:cx-pt[0],oy:cy-pt[1]};if(ctl.current)ctl.current.enabled=false};
  useEffect(()=>{const el=gl.domElement;
    const mv=(ev:PointerEvent)=>{const d=dragR.current;if(!d)return;const pt=floorAt(ev.clientX,ev.clientY);if(pt)moveRef.current?.(d.id,pt[0]+d.ox,pt[1]+d.oy)};
    const up=()=>{if(dragR.current){dragR.current=null;if(ctl.current)ctl.current.enabled=true}};
    window.addEventListener("pointermove",mv);window.addEventListener("pointerup",up);window.addEventListener("pointercancel",up);
    return()=>{window.removeEventListener("pointermove",mv);window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",up)}},[gl,camera]);
  useEffect(()=>{if(captureRef)captureRef.current=()=>{try{const d=scene.getObjectByName("dims");if(d)d.visible=false;gl.render(scene,camera);const src=gl.domElement;const k=Math.min(1,1280/Math.max(src.width,src.height));const c2=document.createElement("canvas");c2.width=Math.round(src.width*k);c2.height=Math.round(src.height*k);const x2=c2.getContext("2d")!;x2.fillStyle="#fff";x2.fillRect(0,0,c2.width,c2.height);x2.drawImage(src,0,0,c2.width,c2.height);const url=c2.toDataURL("image/jpeg",0.9);if(d)d.visible=true;gl.render(scene,camera);return {url,view:describeView(),w:gl.domElement.width,h:gl.domElement.height}}catch{return null}};return()=>{if(captureRef)captureRef.current=null}});
  // опис кадру словами для AI: де на картинці (ліво/центр/право, низ/верх) кожен предмет і проріз, і під яким кутом камера
  const describeView=()=>{if(!g)return "";const out:string[]=[];const HH=g.H;
    const dirv=new THREE.Vector3();camera.getWorldDirection(dirv);const pitch=Math.round(-Math.asin(Math.max(-1,Math.min(1,dirv.y)))*180/Math.PI);
    out.push(pitch>35?`Camera: high elevated viewpoint looking DOWN into the room at about ${pitch} degrees (cutaway dollhouse view from above). Keep this exact high angle, do NOT switch to eye level.`:pitch>15?`Camera: slightly elevated, looking down about ${pitch} degrees.`:`Camera: eye level.`);
    const where=(x:number,y:number,z:number)=>{const v=new THREE.Vector3(x*IN,y*IN,z*IN).project(camera);if(v.z>1||Math.abs(v.x)>1.05||Math.abs(v.y)>1.05)return null;const hx=v.x<-0.33?"left":v.x>0.33?"right":"center";const vy=v.y<-0.33?"bottom":v.y>0.33?"top":"middle";return `${vy}-${hx}`};
    const NM:Record<string,string>={toilet:"toilet",vanity:"vanity cabinet with sink",sink:"sink",tub:"bathtub",shower:"shower",washer:"washer",dryer:"dryer",fan:"ceiling fan",light:"ceiling light",heater:"radiator",cabinet:"tall cabinet",mirror:"mirror",vanityLight:"wall light",towelBar:"towel bar"};
    const label=(f:FixBox)=>f.type!=="other"?(NM[f.type]||f.type):(f.label?`"${f.label}"`:"item");
    const vis:string[]=[],hid:string[]=[];
    for(const f of g.fixtures){const top=fixTop(f,HH);const cx=(f.p0[0]+f.p2[0])/2,cz=(f.p0[1]+f.p2[1])/2;const w=where(cx,((f.y||0)+top)/2,cz);if(w)vis.push(`${label(f)} at ${w} of the image`);else hid.push(label(f))}
    const seen=new Set<string>();
    for(const sg of g.segs){if(seen.has(sg.id))continue;seen.add(sg.id);const w=where((sg.p[0]+sg.q[0])/2,(sg.z0+sg.z1)/2,(sg.p[1]+sg.q[1])/2);const o=room.openings.find(x=>x.id===sg.id);const nm=o&&/вікно|window/i.test(o.name)?"window":o&&/проріз|opening/i.test(o.name)?"open passage":"door";if(w)vis.push(`${nm} at ${w} of the image`);else hid.push(nm)}
    if(vis.length)out.push("Visible in the frame: "+vis.join("; ")+".");
    if(hid.length)out.push("Outside the frame (do not show): "+hid.join(", ")+".");
    if(!room.openings.some(o=>/вікно|window/i.test(o.name)))out.push("The room has NO windows: do not add any window.");
    return out.join(" ")};
  // Експорт сцени: OBJ (SketchUp Pro → File → Import, одиниці: feet), GLB (будь-який 3D-в'юер), USDZ (iPhone AR Quick Look)
  useEffect(()=>{if(!exportRef)return;exportRef.current=async(fmt)=>{
    // без підписів і світла — тільки геометрія кімнати
    const src=scene.clone(true);src.traverse(n=>{n.userData={}});
    if(fmt==="obj"){const {OBJExporter}=await import("three/examples/jsm/exporters/OBJExporter.js");return new Blob([new OBJExporter().parse(src)],{type:"model/obj"})}
    if(fmt==="usdz"){const {USDZExporter}=await import("three/examples/jsm/exporters/USDZExporter.js");const u8=await new USDZExporter().parseAsync(src);return new Blob([u8 as unknown as BlobPart],{type:"model/vnd.usdz+zip"})}
    const {GLTFExporter}=await import("three/examples/jsm/exporters/GLTFExporter.js");
    const buf=await new GLTFExporter().parseAsync(src,{binary:true}) as ArrayBuffer;return new Blob([buf],{type:"model/gltf-binary"});
  };return()=>{if(exportRef)exportRef.current=null}},[exportRef,scene]);
  useFrame(()=>{camRef.current.copy(camera.position)});
  const pts=g?.pts||[],H=g?.H||96,L=g?.L||0,W=g?.W||0;const diag=Math.hypot(L,W,H)*IN;
  const shape=useMemo(()=>{const s=new THREE.Shape();pts.forEach((p,i)=>{if(i===0)s.moveTo(p[0]*IN,p[1]*IN);else s.lineTo(p[0]*IN,p[1]*IN)});s.closePath();return s},[pts]);
  const tile=room.floorTile;
  // кольори з фото робимо світлішими (змішуємо з білим), інакше кімната виглядає сірою
  const lighten=(hex?:string,k=0.55)=>{if(!hex)return undefined;const c=new THREE.Color(hex);c.lerp(new THREE.Color("#ffffff"),k);return "#"+c.getHexString()};
  const look={wall:lighten(room.look?.wall),floor:lighten(room.look?.floor,0.35),vanity:room.look?.vanity};
  // плитка: текстура з однієї плитки, повторюється за розміром (ShapeGeometry має UV у світових одиницях)
  const tex=useMemo(()=>{
    const c=document.createElement("canvas");
    const noise=(ctx:CanvasRenderingContext2D,w:number,h:number,a:number)=>{for(let i=0;i<w*h/6;i++){ctx.fillStyle=`rgba(0,0,0,${Math.random()*a})`;ctx.fillRect(Math.random()*w,Math.random()*h,2,2)}};
    let tw:number,th:number;
    if(tile&&tile.w>0&&tile.h>0){
      const S=256;c.width=S;c.height=Math.max(16,Math.round(S*tile.h/tile.w));const ctx=c.getContext("2d")!;
      ctx.fillStyle=look?.floor||"#e6e1d8";ctx.fillRect(0,0,c.width,c.height);noise(ctx,c.width,c.height,0.06);
      ctx.strokeStyle="rgba(60,55,50,.45)";ctx.lineWidth=4;ctx.strokeRect(2,2,c.width-4,c.height-4);
      tw=tile.w;th=tile.h;
    }else{
      // дошки 6"×48": світле дерево з волокнами
      const S=256;c.width=S;c.height=S*8;const ctx=c.getContext("2d")!;
      const base=look?.floor||"#d9c4a3";ctx.fillStyle=base;ctx.fillRect(0,0,c.width,c.height);
      for(let i=0;i<60;i++){ctx.strokeStyle=`rgba(90,60,30,${0.05+Math.random()*0.08})`;ctx.lineWidth=1+Math.random()*2;ctx.beginPath();const x=Math.random()*S;ctx.moveTo(x,0);ctx.bezierCurveTo(x+20,c.height/3,x-20,c.height*2/3,x+Math.random()*30-15,c.height);ctx.stroke()}
      ctx.strokeStyle="rgba(50,35,20,.5)";ctx.lineWidth=3;ctx.strokeRect(1.5,1.5,c.width-3,c.height-3);
      tw=6;th=48;
    }
    const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(1/(tw*IN),1/(th*IN));t.anisotropy=8;t.colorSpace=THREE.SRGBColorSpace;return t;
  },[tile,look?.floor]);
  const floorT=useTile(room.tiles?.floor);const showerT=useTile(room.tiles?.shower);
  const floorTex=useMemo(()=>{if(!floorT)return tex;const t=floorT.tex.clone();t.needsUpdate=true;t.repeat.set(1/(floorT.tw*IN),1/(floorT.th*IN));return t},[floorT,tex]);
  if(!g)return null;
  const photo3d=!!(scan&&room.scanMesh);
  return <>
    {/* світло як від справжньої кімнати: відблиски на хромі, склі й глянцевій плитці */}
    {!photo3d&&<Environment resolution={256} frames={1}>
      <color attach="background" args={["#8f969f"]}/>
      <Lightformer form="rect" intensity={1.4} position={[L/2*IN,H*IN*1.2,W/2*IN]} rotation-x={Math.PI/2} scale={[L*IN*0.8,W*IN*0.8,1]}/>
      <Lightformer form="rect" intensity={1.2} position={[-L*IN*0.6,H*IN*0.6,W/2*IN]} rotation-y={Math.PI/2} scale={[W*IN,H*IN*0.6,1]} color="#fff6e8"/>
      <Lightformer form="rect" intensity={0.8} position={[L*IN*1.6,H*IN*0.6,W/2*IN]} rotation-y={-Math.PI/2} scale={[W*IN,H*IN*0.6,1]}/>
      <Lightformer form="ring" intensity={0.6} position={[L/2*IN,H*IN*0.4,W*IN*2]} scale={3}/>
    </Environment>}
    {!photo3d&&showerT&&<ShowerTiles g={g} room={room} H={H} tile={showerT}/>}
    {pt&&onPt&&<PathTrace onSamples={onPt}/>}
    <ambientLight intensity={0.3}/>
    <hemisphereLight args={["#ffffff","#b9ad9c",0.7]}/>
    <directionalLight position={[L*IN*0.8,H*IN*2.2,W*IN*1.6]} intensity={2.2} castShadow shadow-mapSize={[2048,2048]} shadow-bias={-0.0004} shadow-camera-left={-diag} shadow-camera-right={diag} shadow-camera-top={diag} shadow-camera-bottom={-diag} shadow-camera-near={0.1} shadow-camera-far={diag*6}/>
    <directionalLight position={[-L*IN,H*IN*1.2,-W*IN*0.5]} intensity={0.6}/>
    <pointLight position={[L/2*IN,(H-6)*IN,W/2*IN]} intensity={2.5} distance={diag*2} decay={1.6} color="#fff4df"/>
    {!photo3d&&<mesh rotation={[Math.PI/2,0,0]} receiveShadow><shapeGeometry args={[shape]}/><meshStandardMaterial map={floorTex} roughness={floorT?0.35:0.75} side={THREE.DoubleSide}/><Edges color="#5b6475" lineWidth={1.2}/></mesh>}
    {!photo3d&&<ContactShadows position={[L/2*IN,0.02,W/2*IN]} scale={diag*1.2} blur={2.2} opacity={0.45} far={H*IN} resolution={512} frames={1}/>}
    {/* плінтус по периметру */}
    {!photo3d&&pts.map((a,i)=>{const b=pts[(i+1)%pts.length];const l=Math.hypot(b[0]-a[0],b[1]-a[1]);if(l<1)return null;const ang=Math.atan2(b[1]-a[1],b[0]-a[0]);return <mesh key={"bb"+i} position={[(a[0]+b[0])/2*IN,2*IN,(a[1]+b[1])/2*IN]} rotation={[0,-ang,0]}><boxGeometry args={[l*IN,4*IN,0.6*IN]}/><meshStandardMaterial color="#ffffff" roughness={0.5}/></mesh>})}
    {!photo3d&&pts.map((a,i)=>{const b=pts[(i+1)%pts.length];if(a[0]===b[0]&&a[1]===b[1])return null;return <Wall key={i} a={a} b={b} H={H} segs={g.segs} camRef={camRef} color={look?.wall}/>})}
    {!photo3d&&room.ceiling&&<Tray c={room.ceiling} H={H}/>}
    {!photo3d&&(room.walls||[]).map(w=>{const l=Math.hypot(w.x2-w.x1,w.y2-w.y1);if(l<1)return null;const ang=Math.atan2(w.y2-w.y1,w.x2-w.x1);const wh=Math.min(H,w.h&&w.h>0?w.h:H);const cx=(w.x1+w.x2)/2*IN,cz=(w.y1+w.y2)/2*IN;
      if(w.glass){const gh=Math.min(H,w.h&&w.h>0?w.h:H);const ux=(w.x2-w.x1)/l,uz=(w.y2-w.y1)/l;return <group key={"iw"+w.id}>
        <mesh position={[cx,gh/2*IN,cz]} rotation={[0,-ang,0]}><boxGeometry args={[l*IN,gh*IN,0.4*IN]}/><meshPhysicalMaterial color="#cfe8f7" transparent opacity={0.3} roughness={0.05}/><Edges color={w.glass==="door"?"#4a90c2":"#7fb2d6"}/></mesh>
        {w.glass==="door"&&<mesh position={[(w.x2-ux*3)*IN,40*IN,(w.y2-uz*3)*IN]}><boxGeometry args={[0.8*IN,18*IN,0.8*IN]}/><meshStandardMaterial color="#c8cdd3" metalness={0.75} roughness={0.3}/></mesh>}
        {w.glass==="door"&&<Html position={[cx,(gh+3)*IN,cz]} center><div style={{background:"#fff",border:"1.5px solid #4a90c2",borderRadius:8,padding:"1px 6px",fontSize:11,fontWeight:800,color:"#2563a6",whiteSpace:"nowrap"}}>{EN?"Glass door":"Скляні двері"} {fmtInches(l)}</div></Html>}
      </group>}
      const ni=w.niche;const nx=-(w.y2-w.y1)/l,nz=(w.x2-w.x1)/l;const niEl=ni?(()=>{const sd=ni.side||1;const off=((w.th||4.5)/2+0.15)*sd;const ax=w.x1+(w.x2-w.x1)/l*(ni.at+ni.w/2),az=w.y1+(w.y2-w.y1)/l*(ni.at+ni.w/2);const px=(ax+nx*off)*IN,pz=(az+nz*off)*IN;const n=Math.max(0,ni.shelves||0);
        return <group>
          <mesh position={[px,(ni.y+ni.h/2)*IN,pz]} rotation={[0,-ang,0]}><boxGeometry args={[ni.w*IN,ni.h*IN,0.2*IN]}/><meshStandardMaterial color="#9aa3ad" roughness={0.6}/><Edges color="#5b6475"/></mesh>
          {Array.from({length:n},(_,i)=><mesh key={i} position={[px+nx*sd*0.3*IN,(ni.y+ni.h*(i+1)/(n+1))*IN,pz+nz*sd*0.3*IN]} rotation={[0,-ang,0]}><boxGeometry args={[ni.w*IN,0.6*IN,0.5*IN]}/><meshStandardMaterial color="#e5e7eb"/></mesh>)}
          {(()=>{const lx=px+nx*sd*2*IN,lz=pz+nz*sd*2*IN;return <Html position={[lx,(ni.y+ni.h+3)*IN,lz]} center><div style={{background:"#fff",border:"1.5px solid #5b6475",borderRadius:8,padding:"1px 6px",fontSize:11,fontWeight:800,color:"#344054",whiteSpace:"nowrap"}}>{EN?"Niche":"Ніша"} {fmtInches(ni.w)} × {fmtInches(ni.h)}</div></Html>})()}
        </group>})():null;
      const acEl=w.access?(()=>{const sd=w.access;const off=((w.th||4.5)/2+0.15)*sd;const px=(cx/IN+nx*off)*IN,pz=(cz/IN+nz*off)*IN;const aw=Math.max(6,l-4),ah=Math.max(6,wh-6);
        return <group><mesh position={[px,(3+ah/2)*IN,pz]} rotation={[0,-ang,0]}><boxGeometry args={[aw*IN,ah*IN,0.3*IN]}/><meshStandardMaterial color="#e4e7ec" roughness={0.6}/><Edges color="#667085"/></mesh>
          <mesh position={[px+nx*sd*0.5*IN,(3+ah*0.75)*IN,pz+nz*sd*0.5*IN]} rotation={[0,-ang,0]}><boxGeometry args={[4*IN,0.6*IN,0.6*IN]}/><meshStandardMaterial color="#c8cdd3" metalness={0.75} roughness={0.3}/></mesh></group>})():null;
      const lbEl=w.label&&EN?<Html position={[cx,(wh+4)*IN,cz]} center><div style={{background:"#fff",border:"1.5px solid #475467",borderRadius:8,padding:"1px 6px",fontSize:11,fontWeight:800,color:"#344054",whiteSpace:"nowrap"}}>{w.label}</div></Html>:null;
      const fy0=w.float&&w.float>0?Math.max(0,wh-w.float):0;
      // 🚪 двері в стіні: дві частини обабіч прорізу + перемичка над ним
      const pieces:{t0:number;t1:number;y0:number;y1:number}[]=[];
      if(w.door&&!w.float){const a0=Math.max(0,Math.min(l,w.door.at)),a1=Math.max(a0,Math.min(l,w.door.at+w.door.w)),dh=Math.min(wh,w.door.h);if(a0>0.5)pieces.push({t0:0,t1:a0,y0:0,y1:wh});if(a1<l-0.5)pieces.push({t0:a1,t1:l,y0:0,y1:wh});if(dh<wh)pieces.push({t0:a0,t1:a1,y0:dh,y1:wh})}
      else pieces.push({t0:0,t1:l,y0:fy0,y1:wh});
      const ux=(w.x2-w.x1)/l,uz=(w.y2-w.y1)/l;
      return <group key={"iw"+w.id}>{niEl}{acEl}{lbEl}{pieces.map((pc,i)=><mesh key={i} position={[(w.x1+ux*(pc.t0+pc.t1)/2)*IN,(pc.y0+pc.y1)/2*IN,(w.y1+uz*(pc.t0+pc.t1)/2)*IN]} rotation={[0,-ang,0]} castShadow receiveShadow><boxGeometry args={[(pc.t1-pc.t0)*IN,(pc.y1-pc.y0)*IN,(w.th||4.5)*IN]}/><meshStandardMaterial color={look?.wall||"#f2f4f7"} roughness={0.85}/><Edges color="#5b6475"/></mesh>)}
      {w.glassTop&&wh<H&&<mesh position={[cx,(wh+(H-wh)/2)*IN,cz]} rotation={[0,-ang,0]}><boxGeometry args={[l*IN,(H-wh)*IN,0.4*IN]}/><meshPhysicalMaterial color="#cfe8f7" transparent opacity={0.28} roughness={0.05} metalness={0} /><Edges color="#7fb2d6"/></mesh>}</group>})}
    {photo3d?<TexturedScan room={room} wallColor={look?.wall}/>:scan&&room.scanCloud?<ScanCloud room={room} H={H}/>:ghost&&room.scanCloud&&<ScanCloud room={room} H={H} ghost/>}
    {!(scan&&(room.scanCloud||room.scanMesh))&&g.fixtures.map(f=><Fixture key={f.id} f={f} H={H} geom={g} look={look} selected={selected} onDown={onSelect?onDown:undefined}/>)}
    {dims>0&&<group name="dims"><Dims g={g} level={dims}/></group>}
    <OrbitControls ref={ctl} target={[L/2*IN,H/3*IN,W/2*IN]} enableDamping dampingFactor={0.1} maxPolarAngle={Math.PI/2.05} minDistance={3} maxDistance={60}/>
  </>;
}

// багаторівнева стеля: на кожен рівень — бортик (вертикальні грані) і напівпрозора полиця/верх
function Tray({c,H}:{c:TrayCeiling;H:number}){
  const tiers=c.tiers||[];
  const items=useMemo(()=>tiers.map((t,i)=>{const pts=octagonPts(c.cx,c.cy,t.w,t.h);const prevUp=i?tiers[i-1].up:0;
    const sh=new THREE.Shape(pts.map(p=>new THREE.Vector2(p[0]*IN,-p[1]*IN)));
    const nx=tiers[i+1];if(nx){const q=octagonPts(c.cx,c.cy,nx.w,nx.h);sh.holes.push(new THREE.Path(q.map(p=>new THREE.Vector2(p[0]*IN,-p[1]*IN))))}
    return {pts,z0:H+prevUp,z1:H+t.up,geo:new THREE.ShapeGeometry(sh)}}),[c.cx,c.cy,JSON.stringify(tiers),H]);
  const gold={color:"#d4a03c",transparent:true,opacity:0.55,side:THREE.DoubleSide,roughness:0.6} as const;
  const top=tiers[tiers.length-1];
  return <group>{items.map((it,i)=><group key={i}>
    {it.pts.map((a,j)=>{const b=it.pts[(j+1)%it.pts.length];const l=Math.hypot(b[0]-a[0],b[1]-a[1]);const ang=Math.atan2(b[1]-a[1],b[0]-a[0]);const hh=it.z1-it.z0;
      return <mesh key={j} position={[(a[0]+b[0])/2*IN,(it.z0+hh/2)*IN,(a[1]+b[1])/2*IN]} rotation={[0,-ang,0]}><boxGeometry args={[l*IN,hh*IN,0.5*IN]}/><meshStandardMaterial {...gold}/><Edges color="#8a6420"/></mesh>})}
    <mesh geometry={it.geo} rotation={[-Math.PI/2,0,0]} position={[0,it.z1*IN,0]}><meshStandardMaterial color="#f5efe2" transparent opacity={0.35} side={THREE.DoubleSide}/></mesh>
  </group>)}
  {top&&EN&&<Html position={[c.cx*IN,(H+top.up+6)*IN,c.cy*IN]} center><div style={{background:"#fff",border:"1.5px solid #8a6420",borderRadius:8,padding:"1px 6px",fontSize:11,fontWeight:800,color:"#6b4c14",whiteSpace:"nowrap"}}>{c.label||tiers.map(t=>t.w===t.h?`${fmtInches(t.w)}`:`${fmtInches(t.w)} × ${fmtInches(t.h)}`).join(" / ")}</div></Html>}
  </group>;
}
const Tag=({p,text,color="#1d4ed8"}:{p:[number,number,number];text:string;color?:string})=><Html position={p} center zIndexRange={[10,0]} occlude={false} style={{pointerEvents:"none"}}><div style={{background:"rgba(255,255,255,.92)",border:`1px solid ${color}`,color,borderRadius:6,padding:"1px 5px",fontSize:11,fontWeight:700,whiteSpace:"nowrap"}}>{text}</div></Html>;
// Розмірна лінія як на кресленні: виносні лінії від країв, лінія зі стрілками, підпис посередині. Координати — дюйми (x, y вгору, z).
function DimLine({a,b,off,up,text,color="#1d4ed8"}:{a:[number,number,number];b:[number,number,number];off:[number,number,number];up?:boolean;text:string;color?:string}){
  const A=new THREE.Vector3(...a).multiplyScalar(IN),B=new THREE.Vector3(...b).multiplyScalar(IN),O=new THREE.Vector3(...off).multiplyScalar(IN);
  const P=A.clone().add(O),Q=B.clone().add(O);const ext=O.clone().normalize().multiplyScalar(3*IN);
  const dir=Q.clone().sub(P);const L=dir.length();if(L<1e-4)return null;dir.normalize();
  const mid=P.clone().add(Q).multiplyScalar(0.5);
  const arrow=(tip:THREE.Vector3,d:THREE.Vector3)=>{const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d);return <mesh position={tip.clone().sub(d.clone().multiplyScalar(2*IN))} quaternion={q}><coneGeometry args={[0.9*IN,4*IN,8]}/><meshBasicMaterial color={color}/></mesh>};
  return <group>
    <Line points={[A,P.clone().add(ext)]} color={color} lineWidth={1} opacity={0.6} transparent/>
    <Line points={[B,Q.clone().add(ext)]} color={color} lineWidth={1} opacity={0.6} transparent/>
    <Line points={[P,Q]} color={color} lineWidth={1.5}/>
    {arrow(P,dir.clone().negate())}{arrow(Q,dir)}
    <Html position={mid.clone().add(up?new THREE.Vector3(0,4*IN,0):O.clone().normalize().multiplyScalar(4*IN))} center zIndexRange={[10,0]} style={{pointerEvents:"none"}}><div style={{background:"rgba(255,255,255,.95)",border:`1.5px solid ${color}`,color,borderRadius:6,padding:"1px 6px",fontSize:12,fontWeight:800,whiteSpace:"nowrap"}}>{text}</div></Html>
  </group>;
}
// level 1 — стіни, висота, прорізи; level 2 — плюс сантехніка/меблі
function Dims({g,level}:{g:NonNullable<ReturnType<typeof roomGeom>>;level:number}){
  const {pts,H}=g;const n=pts.length;
  // зовнішня нормаль ребра (обхід за годинниковою у площині x/z з y вгору → нормаль вправо від напрямку)
  const outward=(a:V,b:V):V=>{const dx=b[0]-a[0],dz=b[1]-a[1];const l=Math.hypot(dx,dz)||1;return [dz/l,-dx/l]};
  const dimOff=14; // відступ розмірної лінії від стіни, дюйми
  return <>
    {pts.map((a,i)=>{const b=pts[(i+1)%n];const l=Math.hypot(b[0]-a[0],b[1]-a[1]);if(l<12)return null;const nn=outward(a,b);
      return <DimLine key={"w"+i} a={[a[0],0.5,a[1]]} b={[b[0],0.5,b[1]]} off={[nn[0]*dimOff,0,nn[1]*dimOff]} text={fmtInches(l)}/>})}
    {/* висота: вертикальна лінійка у двох протилежних кутах, винесена назовні по діагоналі */}
    {[0,Math.floor(n/2)].map(ci=>{const c=pts[ci];const prev=pts[(ci+n-1)%n],next=pts[(ci+1)%n];const n1=outward(prev,c),n2=outward(c,next);const d:V=[n1[0]+n2[0],n1[1]+n2[1]];const dl=Math.hypot(d[0],d[1])||1;
      return <DimLine key={"h"+ci} a={[c[0],0,c[1]]} b={[c[0],H,c[1]]} off={[d[0]/dl*dimOff,0,d[1]/dl*dimOff]} text={"H "+fmtInches(H)} color="#067647"/>})}
    {/* прорізи: ширина над прорізом (лінія на висоті верху + 6"), всередині кімнати */}
    {g.segs.filter((s,i,arr)=>arr.findIndex(x=>Math.abs(x.p[0]-s.p[0])<1&&Math.abs(x.p[1]-s.p[1])<1&&Math.abs(x.z0-s.z0)<1)===i).map((s,i)=>{const nn=g.nrm[s.k];const w=Math.hypot(s.q[0]-s.p[0],s.q[1]-s.p[1]);
      return <group key={"o"+i}>
        <DimLine a={[s.p[0],s.z1,s.p[1]]} b={[s.q[0],s.z1,s.q[1]]} off={[-nn[0]*2,6,-nn[1]*2]} up text={`${s.door?(EN?"Door":"Двері"):(EN?"Window":"Вікно")} ${fmtInches(w)} × ${fmtInches(s.z1-s.z0)}`} color="#7a5af8"/>
      </group>})}
    {EN&&level<2&&g.fixtures.filter(f=>f.label).map(f=><Tag key={"fl"+f.id} p={[(f.p0[0]+f.p2[0])/2*IN,(fixTop(f,H)+3)*IN,(f.p0[1]+f.p2[1])/2*IN]} text={f.label!} color="#475467"/>)}
    {level>=2&&g.fixtures.map(f=><Tag key={"f"+f.id} p={[(f.p0[0]+f.p2[0])/2*IN,(fixTop(f,H)+3)*IN,(f.p0[1]+f.p2[1])/2*IN]} text={`${f.label||FIX_NAME[f.type]||f.type} ${fmtInches(f.w)} × ${fmtInches(f.d)}${f.h?` × h ${fmtInches(f.h)}`:""}${f.y?` · від підлоги ${fmtInches(f.y)}`:""}`} color="#475467"/>)}
  </>;
}
const FIX_NAME:Record<string,string>={toilet:"Унітаз",vanity:"Тумба",sink:"Раковина",tub:"Ванна",shower:"Душ",washer:"Пральна",dryer:"Сушка",fan:"Вентилятор",light:"Світло",heater:"Радіатор",cabinet:"Шафа",mirror:"Дзеркало",vanityLight:"Світло",towelBar:"Рушники",other:""};
function fixTop(f:FixBox,H:number){const m=fixtureModel(f.type,f.model);if(!m)return (f.y||0)+(f.h||FIX_H3[f.type]||30);return m.ceiling?H-12:(m.y||0)+m.h}
const FIX_H3:Record<string,number>={toilet:30,vanity:36,sink:34,tub:20,shower:82,washer:36,dryer:36,fan:90,light:90,heater:24,cabinet:84,other:30};
let EN=false; // сторінка для клієнта — підписи англійською
export default function Room3D({room,dims=1,height=340,captureRef,exportRef,selected,onSelect,onMove,scan,ghost,en,pt}:{room:Room;en?:boolean;pt?:boolean;dims?:number;height?:number|string;captureRef?:React.MutableRefObject<CaptureFn|null>;exportRef?:React.MutableRefObject<ExportFn|null>}&Edit){
  EN=!!en;const g=roomGeom(room);
  if(!g)return null;
  const diag=Math.hypot(g.L,g.W,g.H)*IN;
  return <Room3DInner room={room} dims={dims} height={height} captureRef={captureRef} exportRef={exportRef} selected={selected} onSelect={onSelect} onMove={onMove} scan={scan} ghost={ghost} pt={pt} g={g} diag={diag}/>;
}
function Room3DInner({room,dims,height,captureRef,exportRef,selected,onSelect,onMove,scan,ghost,pt,g,diag}:{room:Room;dims:number;height:number|string;captureRef?:React.MutableRefObject<CaptureFn|null>;exportRef?:React.MutableRefObject<ExportFn|null>;pt?:boolean;g:NonNullable<ReturnType<typeof roomGeom>>;diag:number}&Edit){
  const [ptN,setPtN]=useState(0);const [ptErr,setPtErr]=useState("");
  useEffect(()=>{setPtN(0);setPtErr("")},[pt]);
  const onPt=useMemo(()=>{let lastN=-1;return (n:number,err?:string)=>{if(err){setPtErr(err);return}const r=Math.floor(n);if(r!==lastN){lastN=r;setPtN(r)}}},[]);
  return <div style={{height,width:"100%",borderRadius:12,overflow:"hidden",border:"1px solid #e4e7ec",background:"#fff",touchAction:"none",position:"relative"}}>
    <Canvas shadows style={{background:"linear-gradient(#f8fafc,#e9edf3)"}} camera={{position:[g.L*IN*1.15,g.H*IN*0.7,g.W*IN+diag*0.6],fov:50}} dpr={pt?[1,1.5]:[1,2]} gl={{antialias:true,preserveDrawingBuffer:true,toneMapping:THREE.ACESFilmicToneMapping,toneMappingExposure:0.95}} onPointerMissed={()=>onSelect?.(null)}>
      <Scene room={room} dims={pt?0:dims} captureRef={captureRef} exportRef={exportRef} selected={selected} onSelect={onSelect} onMove={onMove} scan={scan} ghost={ghost} pt={pt} onPt={onPt}/>
    </Canvas>
    {pt&&<div style={{position:"absolute",left:8,top:8,background:"rgba(255,255,255,.9)",borderRadius:8,padding:"3px 8px",fontSize:12,fontWeight:800,color:ptErr?"#b42318":"#344054",pointerEvents:"none"}}>{ptErr?(EN?"Photo mode not supported on this device":"Фото-режим не підтримується на цьому пристрої"):ptN<PT_TARGET?(EN?`✨ Rendering… ${Math.round(ptN/PT_TARGET*100)}%`:`✨ Малюю… ${Math.round(ptN/PT_TARGET*100)}%`):(EN?"✨ Ready":"✨ Готово")}</div>}
    <div style={{position:"absolute",left:0,right:0,bottom:4,textAlign:"center",fontSize:11,color:"#98a2b3",pointerEvents:"none"}}>{EN?"":onSelect?"тап по предмету — виділити й тягнути · один палець — крутити · два — наблизити":"один палець — крутити · два — наблизити/посунути"}</div>
  </div>;
}
