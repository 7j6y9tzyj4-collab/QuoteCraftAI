"use client";
/* eslint-disable @next/next/no-img-element -- private signed links from Supabase storage, not optimizable by next/image */
// Project cover: a thumbnail in the projects list and a hero picture on the project page.
// The cover is a chosen work photo or an AI visualization of the finished job ("✨ Як буде").
// Images live in the private "receipts" bucket under the owner's folder; we only show short-lived signed links.
import {useEffect,useMemo,useState} from "react";
import {supabase} from "@/lib/supabase";
import {dataUrlToBlob} from "@/lib/receiptImage";
import type {Statement,ProjectCover} from "@/lib/statement";
import {coverOf,workIcon,scopeOf,coverPath} from "@/lib/projectCover";
import {prepareJobPhoto} from "@/lib/jobPhotos";

const BUCKET="receipts";
const urlCache=new Map<string,{url:string;until:number}>();

/** signed links for many paths at once (cached ~50 min) */
export function useSignedUrls(paths:string[]):Record<string,string>{
  const key=[...new Set(paths.filter(Boolean))].sort().join("|");
  const [map,setMap]=useState<Record<string,string>>({});
  useEffect(()=>{
    const all=key?key.split("|"):[];const now=Date.now();
    const have:Record<string,string>={};const need:string[]=[];
    for(const p of all){const c=urlCache.get(p);if(c&&c.until>now)have[p]=c.url;else need.push(p)}
    setMap(have);
    if(!need.length)return;
    let off=false;
    supabase.storage.from(BUCKET).createSignedUrls(need,3600).then(({data})=>{
      if(off||!data)return;
      const add:Record<string,string>={};
      for(const d of data){if(d.signedUrl&&d.path){add[d.path]=d.signedUrl;urlCache.set(d.path,{url:d.signedUrl,until:Date.now()+50*60e3})}}
      setMap(m=>({...m,...add}));
    }).catch(()=>{});
    return ()=>{off=true};
  },[key]);
  return map;
}

/** the list thumbnail: cover picture, else an icon by the kind of work */
export function CoverThumb({s,url}:{s:Statement;url?:string}){
  const c=coverOf(s);
  return <div className="qmCoverThumb" aria-hidden>
    {c&&url?<img src={url} alt="" loading="lazy" decoding="async"/>:<span>{workIcon(s)}</span>}
    {c?.kind==="render"&&url&&<em>✨</em>}
  </div>;
}
export const thumbPathOf=(s:Statement)=>{const c=coverOf(s);return c?(c.thumb||c.path):""};

function loadImg(src:string):Promise<HTMLImageElement>{return new Promise((ok,bad)=>{const im=new Image();im.crossOrigin="anonymous";im.onload=()=>ok(im);im.onerror=()=>bad(new Error("Не вдалося відкрити фото"));im.src=src})}
/** draw an image into a JPEG data URL with the longest side ≤ max (crop to w:h when given) */
async function toJpeg(src:string,max:number,q=.82,aspect?:number):Promise<string>{
  const im=await loadImg(src);
  let sx=0,sy=0,sw=im.naturalWidth,sh=im.naturalHeight;
  if(aspect){const a=sw/sh;if(a>aspect){const w=sh*aspect;sx=(sw-w)/2;sw=w}else{const h=sw/aspect;sy=(sh-h)/2;sh=h}}
  const k=Math.min(1,max/Math.max(sw,sh));const cv=document.createElement("canvas");cv.width=Math.round(sw*k);cv.height=Math.round(sh*k);
  const g=cv.getContext("2d");if(!g)throw new Error("canvas");g.drawImage(im,sx,sy,sw,sh,0,0,cv.width,cv.height);
  return cv.toDataURL("image/jpeg",q);
}

/** the hero on the project page, with "pick from photos" and "✨ generate how it will look" */
/** a picture the owner can pick or base a visualization on: a work photo of the project, or a survey photo / render of its client */
export type CoverSource={id:string;path:string;from:"project"|"survey"|"render";label?:string};
/** the client's survey photos and renders (only those already in storage) */
export function surveySources(client:{surveys?:{id:string;title?:string;rooms:{id:string;name:string;photos?:{id:string;path?:string}[];renders?:{id:string;path?:string}[]}[]}[]}|null|undefined):CoverSource[]{
  const out:CoverSource[]=[];
  for(const sv of client?.surveys||[])for(const r of sv.rooms||[]){
    for(const p of r.renders||[])if(p.path)out.push({id:"r:"+p.id,path:p.path,from:"render",label:r.name});
    for(const p of r.photos||[])if(p.path)out.push({id:"s:"+p.id,path:p.path,from:"survey",label:r.name});
  }
  return out.slice(0,60);
}

export function ProjectHero({s,update,onMsg,extra=[]}:{s:Statement;update:(p:Partial<Statement>)=>void;onMsg:(m:string)=>void;extra?:CoverSource[]}){
  const c=coverOf(s);
  const photos:CoverSource[]=useMemo(()=>[...(s.photos||[]).filter(p=>p.path).slice().reverse().map(p=>({id:p.id,path:p.path,from:"project" as const})),...extra],[s.photos,extra]);
  const [pick,setPick]=useState(false);const [gen,setGen]=useState(false);
  const [wish,setWish]=useState("");const [base,setBase]=useState<string>("");const [busy,setBusy]=useState(false);
  const paths=useMemo(()=>[...(c?[c.path]:[]),...(pick||gen?photos.map(p=>p.path):[])],[c,pick,gen,photos]);
  const urls=useSignedUrls(paths);
  const heroUrl=c?urls[c.path]:undefined;

  async function saveCover(full:string,kind:ProjectCover["kind"],photoId?:string){
    const {data:{user}}=await supabase.auth.getUser();if(!user)throw new Error("Увійдіть в акаунт");
    const stamp=Date.now();const p=coverPath(user.id,s.id,stamp),tp=coverPath(user.id,s.id,stamp,true);
    const thumb=await toJpeg(full,320,.75,1);
    const up=async(path:string,d:string)=>{const {error}=await supabase.storage.from(BUCKET).upload(path,dataUrlToBlob(d),{contentType:"image/jpeg",upsert:true});if(error)throw error};
    await up(p,kind==="render"?await toJpeg(full,1536,.85):full);await up(tp,thumb);
    update({cover:{path:p,thumb:tp,kind,at:new Date().toISOString(),...(photoId?{photoId}:{})}});
  }
  async function choose(id:string){
    const ph=photos.find(x=>x.id===id);const u=ph&&urls[ph.path];if(!ph||!u)return;
    setBusy(true);
    try{
      // the cover keeps its own copy, so deleting the work photo later does not break it; the photo itself stays as is
      await saveCover(await toJpeg(u,1536,.85),ph.from==="render"?"render":"photo",ph.from==="project"?id:undefined);setPick(false);onMsg("Обкладинку змінено.");
    }catch(e:any){onMsg("Не вдалося: "+(e?.message||e))}finally{setBusy(false)}
  }
  // 📷 a photo of the room straight from the phone (camera or gallery): kept with the project's photos, then used as the "before" photo
  async function addFromPhone(f:File){
    setBusy(true);
    try{
      const {data:{user}}=await supabase.auth.getUser();if(!user)throw new Error("Увійдіть в акаунт");
      const ph=await prepareJobPhoto(f);const id=crypto.randomUUID();const path=`${user.id}/${s.id}/photo-${Date.now()}.jpg`;
      const {error}=await supabase.storage.from(BUCKET).upload(path,dataUrlToBlob(ph.dataUrl),{contentType:"image/jpeg",upsert:true});if(error)throw error;
      const now=new Date();
      update({photos:[...(s.photos||[]),{id,path,date:now.toISOString().slice(0,10),at:now.toISOString(),by:"Я"}]});
      setPick(false);setGen(true);setBase(id);onMsg("Фото додано. Тепер можна згенерувати, як буде.");
    }catch(e:any){onMsg("Не вдалося додати фото: "+(e?.message||e))}finally{setBusy(false)}
  }
  async function generate(){
    const scope=scopeOf(s);if(!scope&&!wish.trim()){onMsg("Додайте опис робіт або побажання.");return}
    setBusy(true);onMsg("Генерую візуалізацію… це до хвилини.");
    try{
      const bu=base?urls[(photos.find(p=>p.id===base)||{path:""}).path]:"";
      const photo=bu?await toJpeg(bu,1280,.8):undefined;
      const r=await fetch("/api/project-render",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope,wish:wish.trim(),photo})});
      const d=await r.json().catch(()=>({}));if(!r.ok||!d.image)throw new Error(d?.error||"Помилка генерації");
      await saveCover(d.image,"render");setGen(false);onMsg("✨ Візуалізацію збережено як обкладинку.");
    }catch(e:any){onMsg("Не вдалося: "+(e?.message||e))}finally{setBusy(false)}
  }

  return <section className="qmHero" aria-label="Обкладинка проєкту">
    <div className="qmHero-img">
      {c&&heroUrl?<img src={heroUrl} alt={c.kind==="render"?"Візуалізація готового проєкту":"Фото проєкту"}/>:<span className="qmHero-empty">{workIcon(s)}</span>}
      {c?.kind==="render"&&<em className="qmHero-tag">✨ Візуалізація</em>}
    </div>
    <div className="qmHero-btns">
      <label className={"qmHero-file"+(busy?" off":"")}>📷 З телефона<input type="file" accept="image/*" hidden disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void addFromPhone(f)}}/></label>
      <button disabled={busy||!photos.length} onClick={()=>{setPick(!pick);setGen(false)}}>🖼 Вибрати</button>
      <button disabled={busy} onClick={()=>{setGen(!gen);setPick(false)}}>✨ Як буде</button>
      {s.cover&&<button disabled={busy} onClick={()=>update({cover:undefined})} title="Повернути автоматичну обкладинку (останнє фото)">↺</button>}
    </div>
    {pick&&<div className="qmHero-grid">{photos.map(p=><button key={p.id} disabled={busy} onClick={()=>choose(p.id)} aria-label="Зробити обкладинкою">{urls[p.path]?<img src={urls[p.path]} alt=""/>:<span>…</span>}{p.from!=="project"&&<i>{p.from==="render"?"✨ ":""}{p.label||"Огляд"}</i>}</button>)}</div>}
    {gen&&<div className="qmHero-gen">
      <div className="qmHero-note">AI покаже, як виглядатиме готова робота, за переліком робіт{photos.length?" і фото «до»":""}. Це ілюстрація, не точний проєкт. ≈ $0.12.</div>
      {photos.length>0&&<>
        <div className="qmHero-note">Фото «до» (необов'язково — тоді збережеться ракурс кімнати):</div>
        <div className="qmHero-grid">
          <button className={!base?"on":""} onClick={()=>setBase("")}><span>Без фото</span></button>
          {photos.filter(p=>p.from!=="render").map(p=><button key={p.id} className={base===p.id?"on":""} onClick={()=>setBase(p.id)}>{urls[p.path]?<img src={urls[p.path]} alt=""/>:<span>…</span>}{p.from==="survey"&&<i>{p.label||"Огляд"}</i>}</button>)}
        </div>
      </>}
      <textarea value={wish} onChange={e=>setWish(e.target.value)} rows={2} maxLength={600} placeholder="Побажання: напр. біла плитка 12x24, чорна фурнітура, скляні двері"/>
      <button className="qmHero-go" disabled={busy} onClick={generate}>{busy?"Генерую…":"✨ Згенерувати"}</button>
    </div>}
  </section>;
}
