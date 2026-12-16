"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Camera,Images,X,Trash2,Share,Download} from "lucide-react";
import {qmConfirm,qmAlert} from "@/components/qm2/dialog";
import GhostCamera from "@/components/GhostCamera";

// "Before & After": pick the "before" photo from the phone's gallery, shoot the "after" through a camera that
// shows the "before" photo half-transparent on top, compare the two and save / export them with the system
// share sheet. Photos stay on this device only (IndexedDB); nothing is uploaded anywhere.
type Pair={id:string;at:string;before:Blob;after?:Blob;/** the "after" went through the share sheet */saved?:boolean};

const DB="qm-before-after",STORE="pairs";
const idb=()=>new Promise<IDBDatabase>((res,rej)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore(STORE,{keyPath:"id"})};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const tx=async<T,>(mode:IDBTransactionMode,fn:(s:IDBObjectStore)=>IDBRequest<T>)=>{const db=await idb();return new Promise<T>((res,rej)=>{const t=db.transaction(STORE,mode);const q=fn(t.objectStore(STORE));t.oncomplete=()=>res(q.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})};
const allPairs=()=>tx<Pair[]>("readonly",s=>s.getAll() as IDBRequest<Pair[]>);
const putPair=(p:Pair)=>tx("readwrite",s=>s.put(p));
const delPair=(id:string)=>tx("readwrite",s=>s.delete(id));

const stamp=(iso:string)=>iso.slice(0,16).replace(/[-:]/g,"").replace("T","-");
const ext=(b:Blob)=>b.type==="image/png"?"png":b.type==="image/heic"?"heic":"jpg";
const asFile=(b:Blob,name:string)=>new File([b],`${name}.${ext(b)}`,{type:b.type||"image/jpeg"});
/** system share sheet ("Save Image" puts the photo into the iPhone gallery) */
async function shareFiles(files:File[]):Promise<"ok"|"cancel"|"unsupported"|"fail">{
  const nav=navigator as Navigator&{canShare?:(d:ShareData)=>boolean};
  if(!nav.share||!nav.canShare||!nav.canShare({files}))return "unsupported";
  try{await nav.share({files});return "ok"}catch(e){return (e as DOMException)?.name==="AbortError"?"cancel":"fail"}
}
const download=(f:File)=>{const u=URL.createObjectURL(f);const a=document.createElement("a");a.href=u;a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)};

export default function BeforeAfterTool(){
  const [pairs,setPairs]=useState<Pair[]|null>(null);
  const [view,setView]=useState<string|null>(null);const [cam,setCam]=useState<string|null>(null);
  const [split,setSplit]=useState(50);const [note,setNote]=useState("");const [busy,setBusy]=useState(false);
  const pick=useRef<HTMLInputElement>(null);
  // inside the iOS app the camera is native: the photo comes from the phone's photo sensor, in full quality
  const [native,setNative]=useState(false);const [oldApp,setOldApp]=useState(false); // oldApp: an app build without the native camera
  useEffect(()=>{const w=window as unknown as {__QC_NATIVE_BA?:boolean;ReactNativeWebView?:unknown};setNative(!!w.__QC_NATIVE_BA&&!!w.ReactNativeWebView);setOldApp(!w.__QC_NATIVE_BA&&!!w.ReactNativeWebView)},[]);
  const openNative=()=>{try{(window as unknown as {ReactNativeWebView?:{postMessage:(m:string)=>void}}).ReactNativeWebView?.postMessage("qc:ba")}catch{}};
  const load=()=>allPairs().then(l=>setPairs(l.sort((a,b)=>b.at.localeCompare(a.at)))).catch(()=>setPairs([]));
  useEffect(()=>{void load()},[]);
  // object URLs for what is on screen; released when the list changes or the tool closes
  const urls=useMemo(()=>{const m:Record<string,{b:string;a?:string}>={};for(const p of pairs||[])m[p.id]={b:URL.createObjectURL(p.before),a:p.after?URL.createObjectURL(p.after):undefined};return m},[pairs]);
  useEffect(()=>()=>{for(const u of Object.values(urls)){URL.revokeObjectURL(u.b);if(u.a)URL.revokeObjectURL(u.a)}},[urls]);

  const addBefore=async(files:FileList|null)=>{
    const f=files?.[0];if(!f)return;
    try{const p:Pair={id:crypto.randomUUID(),at:new Date().toISOString(),before:f};await putPair(p);await load();setView(p.id);setSplit(50);setNote("")}
    catch{void qmAlert("Не вдалося додати фото. Спробуй ще раз.")}
    finally{if(pick.current)pick.current.value=""}
  };
  const toGallery=async(p:Pair,files:File[],markSaved:boolean)=>{
    setBusy(true);
    try{
      const r=await shareFiles(files);
      if(r==="ok"){if(markSaved){await putPair({...p,saved:true});await load()}setNote("Меню закрито. Фото потрапляє в галерею, лише якщо ти вибрав «Зберегти зображення» — перевір у «Фото».")}
      else if(r==="cancel")setNote("Збереження скасовано. Фото лишилось тут, у програмі — можна зберегти ще раз.")
      else if(r==="unsupported"){files.forEach(download);setNote("Цей пристрій не показує меню «Поділитися» для фото. Фото завантажено файлом; воно також лишилось тут, у програмі.")}
      else setNote("Не вдалося зберегти. Фото не втрачено — воно тут, у програмі. Спробуй ще раз.");
    }finally{setBusy(false)}
  };
  // the shot is written to the device store first, so a failed or cancelled save never loses it
  const saveShot=async(blob:Blob)=>{
    const p=(pairs||[]).find(x=>x.id===cam);if(!p)return;
    const next:Pair={...p,after:blob,saved:false};
    try{await putPair(next)}catch{void qmAlert("Не вдалося записати фото в памʼять програми. Не закривай камеру і спробуй зберегти ще раз.");return}
    await load();setCam(null);setView(p.id);setSplit(50);
    await toGallery(next,[asFile(blob,`after-${stamp(new Date().toISOString())}`)],true);
  };
  const remove=async(p:Pair)=>{
    if(!await qmConfirm(p.after?"Видалити цю пару з програми? Спершу перевір, що фото «після» є в галереї телефона — тут воно зникне.":"Видалити це фото з програми? У галереї телефона воно залишиться."))return;
    await delPair(p.id);setView(null);await load();
  };

  const cur=view?(pairs||[]).find(p=>p.id===view):undefined;const camPair=cam?(pairs||[]).find(p=>p.id===cam):undefined;
  const round:React.CSSProperties={width:44,height:44,borderRadius:22,background:"rgba(255,255,255,.16)",color:"#fff",border:0,display:"grid",placeItems:"center",padding:0};
  const wide:React.CSSProperties={display:"flex",alignItems:"center",justifyContent:"center",gap:8,minHeight:50,borderRadius:14,border:0,fontSize:17,fontWeight:600,color:"#fff",padding:"0 16px"};

  return <div className="qmh">
    <h1 style={{fontSize:30,fontWeight:700,letterSpacing:"-0.02em",margin:"4px 0 6px"}}>До і після</h1>
    <p className="qm2-sub" style={{margin:"0 0 14px"}}>Вибери фото «до» з галереї, зніми «після» з того самого місця і збережи в галерею. Фото лишаються тільки на цьому телефоні.</p>
    {native&&<><button className="qm2-primary" onClick={openNative}><Camera size={22}/>Відкрити камеру «До і після»</button>
      <p className="qm2-sub" style={{margin:"10px 0 18px"}}>Камера застосунку знімає в повній якості iPhone і зберігає фото одразу в галерею.</p></>}
    {oldApp&&<p className="qm2-sub" style={{margin:"0 0 14px",color:"#C93400"}}>Щоб знімати й зберігати фото в галерею, онови застосунок у TestFlight.</p>}
    {!native&&!oldApp&&<button className="qm2-primary" onClick={()=>pick.current?.click()}><Images size={22}/>Вибрати фото «до» з галереї</button>}
    <input ref={pick} type="file" accept="image/*" hidden onChange={e=>void addBefore(e.target.files)}/>

    {pairs&&pairs.length>0&&<><div className="qm2-caption">Мої пари</div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(150px,1fr))",gap:10}}>
      {pairs.map(p=><button key={p.id} type="button" onClick={()=>{setView(p.id);setSplit(50);setNote("")}} style={{position:"relative",padding:0,border:0,borderRadius:16,overflow:"hidden",background:"#fff",boxShadow:"var(--shadow)",textAlign:"left"}}>
        <span style={{position:"relative",display:"block",aspectRatio:"1"}}>
          <img src={urls[p.id]?.b} alt="" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover"}}/>
          {urls[p.id]?.a&&<><img src={urls[p.id].a} alt="" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",clipPath:"inset(0 0 0 50%)"}}/><span style={{position:"absolute",top:0,bottom:0,left:"50%",width:2,background:"#fff"}}/></>}
        </span>
        <span style={{display:"block",padding:"8px 10px 10px",fontSize:14}}>
          <b style={{display:"block",fontWeight:600}}>{new Date(p.at).toLocaleDateString("uk-UA",{day:"numeric",month:"short",year:"numeric"})}</b>
          <span style={{color:p.after?(p.saved?"#248A3D":"#C93400"):"#636366"}}>{p.after?(p.saved?"до і після · передано":"«після» ще не збережено"):"зніми «після»"}</span>
        </span>
      </button>)}
    </div></>}
    {!native&&pairs&&pairs.length===0&&<p className="qm2-sub" style={{marginTop:16}}>Пар ще немає.</p>}

    {cur&&createPortal(<div role="dialog" aria-label="До і після" style={{position:"fixed",inset:0,zIndex:2147482000,background:"#000",display:"flex",flexDirection:"column",paddingTop:"env(safe-area-inset-top)",paddingBottom:"env(safe-area-inset-bottom)"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 16px",color:"#fff"}}>
        <button type="button" aria-label="Закрити" onClick={()=>setView(null)} style={round}><X size={22}/></button>
        <b style={{fontSize:17,fontWeight:600}}>{cur.after?"До і після":"Фото «до»"}</b>
        <button type="button" aria-label="Видалити" onClick={()=>void remove(cur)} style={{...round,color:"#FF6961"}}><Trash2 size={20}/></button>
      </div>
      <div style={{flex:1,minHeight:0,display:"grid",placeItems:"center"}}>
        <div style={{position:"relative",lineHeight:0}}>
          <img src={urls[cur.id]?.b} alt="До" style={{display:"block",maxWidth:"100vw",maxHeight:"calc(100vh - 380px)",objectFit:"contain"}}/>
          {urls[cur.id]?.a&&<><img src={urls[cur.id].a} alt="Після" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",clipPath:`inset(0 0 0 ${split}%)`}}/>
            <span style={{position:"absolute",top:0,bottom:0,left:`${split}%`,width:2,marginLeft:-1,background:"#fff"}}/>
            <small style={{position:"absolute",left:8,top:8,background:"#000a",color:"#fff",borderRadius:6,padding:"9px 6px",fontSize:12,lineHeight:0}}>ДО</small>
            <small style={{position:"absolute",right:8,top:8,background:"#000a",color:"#fff",borderRadius:6,padding:"9px 6px",fontSize:12,lineHeight:0}}>ПІСЛЯ</small></>}
        </div>
      </div>
      <div style={{padding:"10px 20px 16px",display:"grid",gap:10,color:"#fff"}}>
        {cur.after&&<input type="range" min={0} max={100} value={split} onChange={e=>setSplit(Number(e.target.value))} aria-label="Порівняти до і після" style={{width:"100%"}}/>}
        {note&&<p role="status" style={{margin:0,fontSize:14,lineHeight:1.35,color:"#EBEBF5"}}>{note}</p>}
        {cur.after&&<button type="button" disabled={busy} style={{...wide,background:"#0A84FF"}} onClick={()=>void toGallery(cur,[asFile(cur.after!,`after-${stamp(cur.at)}`)],true)}><Download size={20}/>Зберегти «після» в галерею</button>}
        {cur.after&&<button type="button" disabled={busy} style={{...wide,background:"rgba(255,255,255,.16)"}} onClick={()=>void toGallery(cur,[asFile(cur.before,`before-${stamp(cur.at)}`),asFile(cur.after!,`after-${stamp(cur.at)}`)],false)}><Share size={20}/>Експорт обох фото</button>}
        <button type="button" style={{...wide,background:cur.after?"rgba(255,255,255,.16)":"#0A84FF"}} onClick={()=>{setNote("");setCam(cur.id)}}><Camera size={20}/>{cur.after?"Перезняти «після»":"Зняти «після» з цього місця"}</button>
      </div>
    </div>,document.body)}
    {camPair&&<GhostCamera title="Фото «після»" ghostUrl={urls[camPair.id]?.b} onSave={saveShot} onClose={()=>setCam(null)}/>}
  </div>;
}
