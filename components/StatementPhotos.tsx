"use client";
import {qmConfirm,qmAlert} from "@/components/qm2/dialog";
import {useEffect,useRef,useState} from "react";
import {Camera,Images,X,Trash2,ExternalLink} from "lucide-react";
import {supabase} from "@/lib/supabase";
import type {Statement} from "@/lib/statement";
import FoldTitle from "@/components/FoldTitle";
import GhostCamera from "@/components/GhostCamera";
import {useFold} from "@/lib/useFold";

type Photo=NonNullable<Statement["photos"]>[number];
const uid=()=>crypto.randomUUID();
const usToday=()=>new Date().toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"});
/** phone photos are 12 MP and more; 2400 px on the long side is plenty for a before / after pair */
const shrink=(f:Blob)=>new Promise<Blob>(res=>{const u=URL.createObjectURL(f);const i=new Image();
  i.onload=()=>{const k=Math.min(1,2400/Math.max(i.naturalWidth,i.naturalHeight));const c=document.createElement("canvas");c.width=Math.round(i.naturalWidth*k);c.height=Math.round(i.naturalHeight*k);
    c.getContext("2d")!.drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(u);c.toBlob(b=>res(b||f),"image/jpeg",0.9)};
  i.onerror=()=>{URL.revokeObjectURL(u);res(f)};i.src=u});

// Project photos (mine or a helper's) and "before / after" pairs: the "after" shot is taken through a
// camera that shows the "before" photo half-transparent on top, so both line up.
export default function StatementPhotos({st,onPatch,forceOpen=false}:{st:Statement;onPatch:(p:Partial<Statement>)=>void;forceOpen?:boolean}){
  const photos=st.photos||[];
  const stRef=useRef(st);stRef.current=st; // after anything async, patch from the current statement
  const [open,toggle]=useFold("photos",false);
  const [urls,setUrls]=useState<Record<string,string>>({});
  const [cam,setCam]=useState<null|{before?:Photo}>(null);   // camera: plain shot, or the "after" for a photo
  const [view,setView]=useState<string|null>(null);          // opened photo id
  const [split,setSplit]=useState(50);const [busy,setBusy]=useState(false);
  const pick=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const paths=photos.map(p=>p.path).filter(p=>!urls[p]);if(!paths.length)return;
    supabase.storage.from("receipts").createSignedUrls(paths,86400).then(({data}:{data:any[]|null})=>{const m:Record<string,string>={};for(const x of data||[])if(x.path&&x.signedUrl)m[x.path]=x.signedUrl;setUrls(u=>({...u,...m}))});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[photos.length]);

  const upload=async(blob:Blob,extra:Partial<Photo>)=>{
    const {data}=await supabase.auth.getSession();const me=data.session?.user?.id;if(!me)throw new Error("no session");
    const id=uid();const path=`${me}/${stRef.current.id}/photos/${id}.jpg`;
    const {error}=await supabase.storage.from("receipts").upload(path,blob,{contentType:"image/jpeg",upsert:true});if(error)throw error;
    return {id,path,date:usToday(),at:new Date().toISOString(),...extra} as Photo;
  };
  const saveShot=async(blob:Blob)=>{
    const before=cam?.before;
    try{
      const p=await upload(await shrink(blob),before?{kind:"after",pair:before.id}:{});
      const cur=stRef.current.photos||[];
      // a retake replaces the previous "after" of the same photo
      const old=before?cur.filter(x=>x.pair===before.id):[];
      if(old.length)void supabase.storage.from("receipts").remove(old.map(x=>x.path));
      onPatch({photos:[...cur.filter(x=>!old.includes(x)).map(x=>before&&x.id===before.id?{...x,kind:"before" as const}:x),p]});
      setCam(null);if(before){setView(before.id);setSplit(50)}
    }catch{void qmAlert("Не вдалося зберегти фото. Перевір інтернет і спробуй ще раз.")}
  };
  const addFiles=async(files:FileList|null)=>{
    if(!files?.length)return;setBusy(true);
    try{const added:Photo[]=[];for(const f of Array.from(files).slice(0,20))added.push(await upload(await shrink(f),{}));
      onPatch({photos:[...(stRef.current.photos||[]),...added]})}
    catch{void qmAlert("Не всі фото вдалося додати. Перевір інтернет і спробуй ще раз.")}
    finally{setBusy(false);if(pick.current)pick.current.value=""}
  };
  const del=async(p:Photo)=>{
    const after=(stRef.current.photos||[]).filter(x=>x.pair===p.id);
    if(!await qmConfirm(after.length?"Видалити це фото разом із фото «після»?":"Видалити фото?"))return;
    void supabase.storage.from("receipts").remove([p.path,...after.map(x=>x.path)]);
    onPatch({photos:(stRef.current.photos||[]).filter(x=>x.id!==p.id&&x.pair!==p.id)});setView(null);
  };
  const delAfter=async(a:Photo)=>{
    if(!await qmConfirm("Видалити фото «після»? Фото «до» залишиться."))return;
    void supabase.storage.from("receipts").remove([a.path]);
    onPatch({photos:(stRef.current.photos||[]).filter(x=>x.id!==a.id)});
  };

  const afterOf=(id:string)=>photos.find(x=>x.pair===id);
  const tiles=[...photos].filter(p=>!(p.pair&&photos.some(x=>x.id===p.pair))).reverse(); // an "after" lives on its "before" tile
  const pairs=tiles.filter(p=>afterOf(p.id)).length;
  const btn:React.CSSProperties={display:"inline-flex",alignItems:"center",gap:8,minHeight:44,padding:"0 16px",borderRadius:12,fontSize:16,fontWeight:600};
  const cur=view?photos.find(p=>p.id===view):undefined;const curAfter=cur?afterOf(cur.id):undefined;
  const shown=open||forceOpen;

  return <section className="panel">
    <div className="head"><FoldTitle open={shown} onToggle={toggle} title={`Фото роботи · ${photos.length}`}/></div>
    {shown&&<>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}>
        <button type="button" className="primary" style={btn} onClick={()=>setCam({})}><Camera size={20}/>Зняти фото</button>
        <button type="button" className="secondary" style={btn} disabled={busy} onClick={()=>pick.current?.click()}><Images size={20}/>{busy?"Додаю…":"З галереї"}</button>
        <input ref={pick} type="file" accept="image/*" multiple hidden onChange={e=>void addFiles(e.target.files)}/>
      </div>
      {!photos.length&&<p className="muted" style={{margin:"10px 0 0"}}>Зніми фото «до» перед початком роботи. Після ремонту відкрий його тут і зніми «після» з того самого місця.</p>}
      {photos.length>0&&<small className="muted" style={{display:"block",marginTop:10}}>Натисни на фото, щоб зняти «після» з того самого місця.{pairs?` Пар «до / після»: ${pairs}.`:""}</small>}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(100px,1fr))",gap:6,marginTop:8}}>
        {tiles.map(p=>{const a=afterOf(p.id);return <button type="button" key={p.id} data-rid={p.id} onClick={()=>{setView(p.id);setSplit(50)}} style={{position:"relative",padding:0,border:0,background:"none",borderRadius:10,overflow:"hidden"}}>
          <img src={urls[p.path]} alt="" style={{display:"block",width:"100%",aspectRatio:"1",objectFit:"cover",background:"#eef2f7"}}/>
          {a&&<img src={urls[a.path]} alt="" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",clipPath:"inset(0 0 0 50%)",borderLeft:0}}/>}
          {a&&<span style={{position:"absolute",top:0,bottom:0,left:"50%",width:2,background:"#fff"}}/>}
          <small style={{position:"absolute",left:4,bottom:4,background:"#000a",color:"#fff",borderRadius:6,padding:"0 5px",fontSize:11}}>{a?"до / після":p.date}{!a&&p.by?` · ${p.by}`:""}</small>
        </button>})}
      </div>
    </>}

    {cur&&<div role="dialog" aria-label="Фото" style={{position:"fixed",inset:0,zIndex:2147482000,background:"#000",display:"flex",flexDirection:"column",paddingTop:"env(safe-area-inset-top)",paddingBottom:"env(safe-area-inset-bottom)"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 16px",color:"#fff"}}>
        <button type="button" aria-label="Закрити" onClick={()=>setView(null)} style={{width:44,height:44,borderRadius:22,background:"rgba(255,255,255,.16)",color:"#fff",border:0,display:"grid",placeItems:"center",padding:0}}><X size={22}/></button>
        <span style={{fontSize:15}}>{cur.date}{cur.by?` · ${cur.by}`:""}{cur.note?` · ${cur.note}`:""}</span>
        <button type="button" aria-label="Видалити фото" onClick={()=>void del(cur)} style={{width:44,height:44,borderRadius:22,background:"rgba(255,255,255,.16)",color:"#FF6961",border:0,display:"grid",placeItems:"center",padding:0}}><Trash2 size={20}/></button>
      </div>
      <div style={{flex:1,minHeight:0,display:"grid",placeItems:"center",padding:"0 0 8px"}}>
        <div style={{position:"relative",maxWidth:"100%",maxHeight:"100%",lineHeight:0}}>
          <img src={urls[cur.path]} alt="До" style={{display:"block",maxWidth:"100vw",maxHeight:"calc(100vh - 340px)",objectFit:"contain"}}/>
          {curAfter&&<img src={urls[curAfter.path]} alt="Після" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",clipPath:`inset(0 0 0 ${split}%)`}}/>}
          {curAfter&&<span style={{position:"absolute",top:0,bottom:0,left:`${split}%`,width:2,marginLeft:-1,background:"#fff"}}/>}
          {curAfter&&<><small style={{position:"absolute",left:8,top:8,background:"#000a",color:"#fff",borderRadius:6,padding:"8px 6px",fontSize:12,lineHeight:0}}>ДО</small><small style={{position:"absolute",right:8,top:8,background:"#000a",color:"#fff",borderRadius:6,padding:"8px 6px",fontSize:12,lineHeight:0}}>ПІСЛЯ</small></>}
        </div>
      </div>
      <div style={{padding:"0 20px 16px",display:"grid",gap:12,color:"#fff"}}>
        {curAfter&&<input type="range" min={0} max={100} value={split} onChange={e=>setSplit(Number(e.target.value))} aria-label="Порівняти до і після" style={{width:"100%"}}/>}
        <button type="button" style={{...btn,justifyContent:"center",background:"#0A84FF",color:"#fff",border:0,minHeight:50}} onClick={()=>setCam({before:cur})}><Camera size={20}/>{curAfter?"Перезняти «після»":"Зняти «після» з цього місця"}</button>
        <div style={{display:"flex",gap:18,justifyContent:"center",flexWrap:"wrap",fontSize:15}}>
          <a href={urls[cur.path]} target="_blank" rel="noreferrer" style={{color:"#fff",display:"inline-flex",gap:6,alignItems:"center",minHeight:44}}><ExternalLink size={16}/>Фото «до»</a>
          {curAfter&&<a href={urls[curAfter.path]} target="_blank" rel="noreferrer" style={{color:"#fff",display:"inline-flex",gap:6,alignItems:"center",minHeight:44}}><ExternalLink size={16}/>Фото «після»</a>}
          {curAfter&&<button type="button" onClick={()=>void delAfter(curAfter)} style={{background:"none",border:0,color:"#FF6961",fontSize:15,minHeight:44,padding:0}}>Видалити «після»</button>}
        </div>
      </div>
    </div>}
    {cam&&<GhostCamera title={cam.before?"Фото «після»":"Нове фото"} ghostUrl={cam.before?urls[cam.before.path]:undefined} onSave={saveShot} onClose={()=>setCam(null)}/>}
  </section>;
}
