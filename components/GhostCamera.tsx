"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {X,RotateCcw,Check} from "lucide-react";

/**
 * Full-screen camera with an optional semi-transparent "ghost" of an earlier photo on top of the live
 * picture, so the "after" shot can be lined up with the "before" one. The frame has the ghost's aspect
 * ratio and the saved picture is exactly what the frame shows, so the two photos overlap edge to edge.
 * After the shot the overlay is hidden, so the preview is the clean result.
 */
export default function GhostCamera({ghostUrl,title,onSave,onClose}:{ghostUrl?:string;title:string;onSave:(jpeg:Blob)=>Promise<void>|void;onClose:()=>void}){
  const video=useRef<HTMLVideoElement>(null);const stream=useRef<MediaStream|null>(null);const file=useRef<HTMLInputElement>(null);
  const [aspect,setAspect]=useState(3/4);          // width / height of the frame
  const [opacity,setOpacity]=useState(50);
  const [err,setErr]=useState("");const [ready,setReady]=useState(false);
  const [zoom,setZoom]=useState<{min:number;max:number;v:number}|null>(null);
  const [shot,setShot]=useState<{blob:Blob;url:string}|null>(null);const [busy,setBusy]=useState(false);
  const [box,setBox]=useState({w:0,h:0});const [res,setRes]=useState("");

  useEffect(()=>{ // frame size: as large as fits between the top bar and the controls
    const fit=()=>{const W=window.innerWidth,H=Math.max(200,window.innerHeight-270);let w=W,h=W/aspect;if(h>H){h=H;w=H*aspect}setBox({w:Math.round(w),h:Math.round(h)})};
    fit();window.addEventListener("resize",fit);return()=>window.removeEventListener("resize",fit);
  },[aspect]);

  useEffect(()=>{
    let dead=false;
    (async()=>{
      try{
        if(!navigator.mediaDevices?.getUserMedia)throw new Error("no camera api");
        // Phones answer differently to the same request, so ask for the two largest modes (4K video and the 4:3 photo size)
        // and keep whichever stream really has more pixels.
        const px=(m:MediaStream)=>{const z=m.getVideoTracks()[0]?.getSettings()||{};return (Number(z.width)||0)*(Number(z.height)||0)};
        const open=async(w:number,h:number)=>{try{return await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:w},height:{ideal:h}}})}catch{return null}};
        let best=await open(3840,2160);
        if(!best||px(best)<8_000_000){
          best?.getTracks().forEach(t=>t.stop());
          const alt=await open(4032,3024);const again=alt&&px(alt)>=8_000_000?null:await open(3840,2160);
          if(alt&&again){if(px(alt)>=px(again)){again.getTracks().forEach(t=>t.stop());best=alt}else{alt.getTracks().forEach(t=>t.stop());best=again}}
          else best=alt||again;
        }
        const s=best||await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"}}});
        if(dead){s.getTracks().forEach(t=>t.stop());return}
        stream.current=s;const v=video.current;if(v){v.srcObject=s;await v.play().catch(()=>{})}
        const tr=s.getVideoTracks()[0];const caps=(tr.getCapabilities?.()||{}) as {zoom?:{min:number;max:number}};
        if(caps.zoom&&caps.zoom.max>caps.zoom.min)setZoom({min:caps.zoom.min,max:Math.min(caps.zoom.max,5),v:Number((tr.getSettings() as {zoom?:number}).zoom)||caps.zoom.min});
        setReady(true);const z=tr.getSettings();if(z.width&&z.height)setRes(`${z.width}×${z.height} · ${(z.width*z.height/1e6).toFixed(1)} МП`);
      }catch{if(!dead)setErr("Камера недоступна. Дозволь доступ до камери в налаштуваннях телефона або зніми звичайною камерою.")}
    })();
    return()=>{dead=true;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null};
  },[]);
  useEffect(()=>()=>{if(shot)URL.revokeObjectURL(shot.url)},[shot]);

  const applyZoom=(v:number)=>{setZoom(z=>z?{...z,v}:z);const tr=stream.current?.getVideoTracks()[0];tr?.applyConstraints({advanced:[{zoom:v} as MediaTrackConstraintSet]}).catch(()=>{})};
  const take=()=>{
    const v=video.current;if(!v||!v.videoWidth)return;
    const vw=v.videoWidth,vh=v.videoHeight;let sw=vw,sh=vw/aspect;if(sh>vh){sh=vh;sw=vh*aspect} // same crop as object-fit: cover
    // full camera resolution, no downscaling; encoded once at high quality
    const c=document.createElement("canvas");c.width=Math.round(sw);c.height=Math.round(sh);
    c.getContext("2d")!.drawImage(v,(vw-sw)/2,(vh-sh)/2,sw,sh,0,0,c.width,c.height);
    c.toBlob(b=>{if(b)setShot({blob:b,url:URL.createObjectURL(b)})},"image/jpeg",0.95);
  };
  const save=async(b:Blob)=>{setBusy(true);try{await onSave(b)}finally{setBusy(false)}};
  const bar:React.CSSProperties={display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"10px 16px",color:"#fff"};
  const round:React.CSSProperties={width:44,height:44,borderRadius:22,background:"rgba(255,255,255,.16)",color:"#fff",border:0,display:"grid",placeItems:"center",padding:0};

  // drawn on <body>, above the app shell and its bottom menu (inside the scrolling page the menu would cover the buttons)
  return createPortal(<div role="dialog" aria-label={title} style={{position:"fixed",inset:0,zIndex:2147483000,background:"#000",display:"flex",flexDirection:"column",paddingTop:"env(safe-area-inset-top)",paddingBottom:"env(safe-area-inset-bottom)",touchAction:"none"}}>
    <div style={bar}><button type="button" aria-label="Закрити" style={round} onClick={onClose}><X size={22}/></button><span style={{textAlign:"center"}}><b style={{display:"block",fontSize:17,fontWeight:600}}>{title}</b>{res&&<small style={{fontSize:12,color:"rgba(255,255,255,.6)"}}>камера {res}</small>}</span><span style={{width:44}}/></div>
    <div style={{flex:1,display:"grid",placeItems:"center",minHeight:0}}>
      <div style={{position:"relative",width:box.w,height:box.h,overflow:"hidden",background:"#111",borderRadius:6}}>
        <video ref={video} playsInline muted autoPlay style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",display:shot?"none":"block"}}/>
        {shot&&<img src={shot.url} alt="" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover"}}/>}
        {ghostUrl&&<img src={ghostUrl} alt="" hidden={!!shot} onLoad={e=>{const i=e.currentTarget;if(i.naturalWidth&&i.naturalHeight)setAspect(i.naturalWidth/i.naturalHeight)}}
          style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",opacity:opacity/100,pointerEvents:"none"}}/>}
        {err&&<div style={{position:"absolute",inset:0,display:"grid",placeItems:"center",padding:24,color:"#fff",textAlign:"center",fontSize:16,lineHeight:1.4}}>{err}</div>}
      </div>
    </div>
    <div style={{padding:"8px 20px 0",color:"#fff",display:"grid",gap:8}}>
      {ghostUrl&&!shot&&<label style={{display:"flex",alignItems:"center",gap:12,fontSize:14,margin:0,color:"#fff"}}><span style={{width:124,whiteSpace:"nowrap"}}>Фото «до» {opacity}%</span>
        <input type="range" min={0} max={100} step={5} value={opacity} onChange={e=>setOpacity(Number(e.target.value))} style={{flex:1}} aria-label="Прозорість фото «до»"/></label>}
      {zoom&&!shot&&<label style={{display:"flex",alignItems:"center",gap:12,fontSize:14,margin:0,color:"#fff"}}><span style={{width:124,whiteSpace:"nowrap"}}>Зум {zoom.v.toFixed(1)}×</span>
        <input type="range" min={zoom.min} max={zoom.max} step={0.1} value={zoom.v} onChange={e=>applyZoom(Number(e.target.value))} style={{flex:1}} aria-label="Зум"/></label>}
    </div>
    <div style={{...bar,justifyContent:"center",gap:36,padding:"14px 16px 18px"}}>
      {shot?<>
        <button type="button" style={{...round,width:"auto",padding:"0 18px",gap:8,display:"flex",fontSize:16}} disabled={busy} onClick={()=>setShot(null)}><RotateCcw size={20}/>Ще раз</button>
        <button type="button" style={{...round,width:"auto",padding:"0 22px",gap:8,display:"flex",fontSize:16,fontWeight:600,background:"#0A84FF"}} disabled={busy} onClick={()=>save(shot.blob)}><Check size={20}/>{busy?"Зберігаю…":"Зберегти"}</button>
      </>:err?<>
        <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={e=>{const f=e.target.files?.[0];if(f)void save(f)}}/>
        <button type="button" style={{...round,width:"auto",padding:"0 22px",fontSize:16,background:"#0A84FF"}} disabled={busy} onClick={()=>file.current?.click()}>{busy?"Зберігаю…":"Зняти звичайною камерою"}</button>
      </>:<button type="button" aria-label="Зняти" disabled={!ready} onClick={take} style={{width:74,height:74,borderRadius:37,background:"#fff",border:"5px solid rgba(255,255,255,.35)",backgroundClip:"padding-box",opacity:ready?1:.4,padding:0}}/>}
    </div>
  </div>,document.body);
}
