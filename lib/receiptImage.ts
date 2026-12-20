// Фото чека: обрізаємо по межах чека і трохи вирівнюємо яскравість. Колір і дрібні написи зберігаємо (без ч/б).
import {detectPaperBox,type Box} from "./paperBox";
export type {Box};

// межі чека на самому пристрої: зменшена сіра копія → найбільша світла пляма
function localBox(img:HTMLImageElement):Box|null{
  const s=240/Math.max(img.naturalWidth,img.naturalHeight);
  const w=Math.max(1,Math.round(img.naturalWidth*s)),h=Math.max(1,Math.round(img.naturalHeight*s));
  const c=document.createElement("canvas");c.width=w;c.height=h;
  const ctx=c.getContext("2d");if(!ctx)return null;
  ctx.drawImage(img,0,0,w,h);
  const p=ctx.getImageData(0,0,w,h).data;const g=new Uint8ClampedArray(w*h);
  for(let i=0;i<w*h;i++)g[i]=0.299*p[i*4]+0.587*p[i*4+1]+0.114*p[i*4+2];
  return detectPaperBox(g,w,h);
}

const loadImage=(src:string)=>new Promise<HTMLImageElement>((ok,fail)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>fail(new Error("image"));i.src=src});

export async function scanReceipt(src:string,aiBox:Box|null,maxSide=2200,quality=.86):Promise<string>{
  const img=await loadImage(src);
  // спершу власне визначення (точніше), якщо не вийшло — межі від AI
  const aiOk=aiBox&&!(aiBox.x<=0.01&&aiBox.y<=0.01&&aiBox.w>=0.98&&aiBox.h>=0.98)?aiBox:null;
  const box=localBox(img)||aiOk;
  const W=img.naturalWidth,H=img.naturalHeight;
  const ok=box&&box.w>0.1&&box.h>0.1&&box.x>=0&&box.y>=0&&box.x<1&&box.y<1;
  const pad=0.03;
  const x0=ok?Math.max(0,(box!.x-pad))*W:0, y0=ok?Math.max(0,(box!.y-pad))*H:0;
  const x1=ok?Math.min(1,box!.x+box!.w+pad)*W:W, y1=ok?Math.min(1,box!.y+box!.h+pad)*H:H;
  const cw=Math.max(1,x1-x0),ch=Math.max(1,y1-y0);
  const scale=Math.min(1,maxSide/Math.max(cw,ch));
  const c=document.createElement("canvas");
  c.width=Math.round(cw*scale);c.height=Math.round(ch*scale);
  const ctx=c.getContext("2d");
  if(!ctx)return src;
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(img,x0,y0,cw,ch,0,0,c.width,c.height);
  // м'яке вирівнювання: темне трохи темніше, папір трохи світліший — у кольорі, без порогу
  const d=ctx.getImageData(0,0,c.width,c.height),p=d.data;
  const hist=new Uint32Array(256);
  for(let i=0;i<p.length;i+=16)hist[(0.299*p[i]+0.587*p[i+1]+0.114*p[i+2])|0]++;
  let n=0;for(let v=0;v<256;v++)n+=hist[v];
  let acc=0,lo=0,hi=255;
  for(let v=0;v<256;v++){acc+=hist[v];if(acc<n*0.01)lo=v;if(acc<n*0.99)hi=v}
  lo=Math.min(lo,60);hi=Math.max(hi,190);
  const k=255/Math.max(1,hi-lo);
  if(k>1.05){
    const lut=new Uint8ClampedArray(256);
    for(let v=0;v<256;v++)lut[v]=Math.round(0.4*v+0.6*Math.max(0,Math.min(255,(v-lo)*k)));
    for(let i=0;i<p.length;i+=4){p[i]=lut[p[i]];p[i+1]=lut[p[i+1]];p[i+2]=lut[p[i+2]]}
    ctx.putImageData(d,0,0);
  }
  return c.toDataURL("image/jpeg",quality);
}

// просто зменшити (для запасної копії без акаунта)
export async function shrinkImage(src:string,maxSide=1000,quality=.6):Promise<string>{
  const img=await loadImage(src);
  const s=Math.min(1,maxSide/Math.max(img.naturalWidth,img.naturalHeight));
  const c=document.createElement("canvas");c.width=Math.round(img.naturalWidth*s);c.height=Math.round(img.naturalHeight*s);
  const ctx=c.getContext("2d");if(!ctx)return src;
  ctx.drawImage(img,0,0,c.width,c.height);
  return c.toDataURL("image/jpeg",quality);
}

export function dataUrlToBlob(dataUrl:string):Blob{
  const [head,b64]=dataUrl.split(",");
  const mime=/data:([^;]+)/.exec(head)?.[1]||"image/jpeg";
  const bin=atob(b64);const u=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  return new Blob([u],{type:mime});
}

export const blobToDataUrl=(b:Blob)=>new Promise<string>((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=()=>fail(r.error);r.readAsDataURL(b)});

export async function imageSize(dataUrl:string){const i=await loadImage(dataUrl);return {w:i.naturalWidth,h:i.naturalHeight}}

/**
 * The photo that the AI reads. A long receipt shot from a distance is a thin strip in a big photo: shrinking the whole photo
 * leaves the letters a few pixels tall, and the AI then reads for a long time and fails. So: crop to the paper at full
 * resolution, and cut a tall receipt into 2–4 numbered strips laid side by side (with a small overlap), so the letters stay big.
 * Returns the image and the number of strips (0 = sent as one piece).
 */
/** white paper on a darker or warmer ground (a floor, a table): the longest run of mostly-white columns, then its rows */
function whiteBox(img:HTMLImageElement):Box|null{
  const s=480/Math.max(img.naturalWidth,img.naturalHeight);
  const w=Math.max(1,Math.round(img.naturalWidth*s)),h=Math.max(1,Math.round(img.naturalHeight*s));
  const c=document.createElement("canvas");c.width=w;c.height=h;
  const ctx=c.getContext("2d");if(!ctx)return null;
  ctx.drawImage(img,0,0,w,h);
  const p=ctx.getImageData(0,0,w,h).data,m=new Uint8Array(w*h);
  for(let i=0;i<w*h;i++){const r=p[i*4],g=p[i*4+1],b=p[i*4+2],lo=Math.min(r,g,b),hi=Math.max(r,g,b);m[i]=lo>185&&hi-lo<28?1:0}
  const run=(n:number,frac:(i:number)=>number,min:number)=>{let best=[0,-1],a=-1;for(let i=0;i<=n;i++){const on=i<n&&frac(i)>min;if(on&&a<0)a=i;if(!on&&a>=0){if(i-1-a>best[1]-best[0])best=[a,i-1];a=-1}}return best};
  const [cx0,cx1]=run(w,x=>{let k=0;for(let y=0;y<h;y++)k+=m[y*w+x];return k/h},0.25);
  if(cx1<cx0)return null;
  const [ry0,ry1]=run(h,y=>{let k=0;for(let x=cx0;x<=cx1;x++)k+=m[y*w+x];return k/(cx1-cx0+1)},0.5);
  if(ry1<ry0)return null;
  const b={x:cx0/w,y:ry0/h,w:(cx1-cx0+1)/w,h:(ry1-ry0+1)/h};
  return b.w*b.h>0.9||b.w<0.03||b.h<0.1?null:b;
}

export async function aiReceiptPhoto(src:string,maxSide=2048,limit=740000):Promise<{dataUrl:string;strips:number;dbg?:string}>{
  const img=await loadImage(src);
  const W=img.naturalWidth,H=img.naturalHeight,lb=localBox(img),box=whiteBox(img)||(lb&&lb.w*lb.h<0.9?lb:null);
  const ok=box&&box.w>0.05&&box.h>0.1&&box.x>=0&&box.y>=0&&box.x<1&&box.y<1;
  const pad=0.02;
  const x0=ok?Math.max(0,box!.x-pad)*W:0,y0=ok?Math.max(0,box!.y-pad)*H:0;
  const x1=ok?Math.min(1,box!.x+box!.w+pad)*W:W,y1=ok?Math.min(1,box!.y+box!.h+pad)*H:H;
  const cw=Math.max(1,x1-x0),ch=Math.max(1,y1-y0),ratio=ch/cw;
  // only a clearly tall receipt is cut; a normal one is just cropped
  const k=ratio>2.4?Math.max(2,Math.min(4,Math.round(Math.sqrt(ratio/1.3)))):1;
  const ov=k>1?ch*0.03:0,sh=(ch+ov*(k-1))/k,gap=k>1?Math.round(cw*0.06):0;
  const fullW=cw*k+gap*(k-1),fullH=sh;
  const scale=Math.min(1,maxSide/Math.max(fullW,fullH));
  const c=document.createElement("canvas");
  c.width=Math.max(1,Math.round(fullW*scale));c.height=Math.max(1,Math.round(fullH*scale));
  const ctx=c.getContext("2d");if(!ctx)throw new Error("canvas");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);
  ctx.imageSmoothingQuality="high";
  for(let i=0;i<k;i++){
    const sy=y0+i*(sh-ov),dx=i*(cw+gap)*scale;
    ctx.drawImage(img,x0,sy,cw,Math.min(sh,y1-sy),dx,0,cw*scale,Math.min(sh,y1-sy)*scale);
    if(k>1){
      // the strip's number, so the AI reads them in order
      const z=Math.max(14,Math.round(cw*scale*0.09));
      ctx.fillStyle="#d00";ctx.font=`bold ${z}px sans-serif`;ctx.textBaseline="top";
      ctx.fillText(String(i+1),dx+4,4);
      if(i>0){ctx.fillStyle="#888";ctx.fillRect(dx-gap*scale/2-1,0,2,c.height)}
    }
  }
  let q=0.85,dataUrl=c.toDataURL("image/jpeg",q);
  while(dataUrl.length>limit&&q>0.45){q-=0.1;dataUrl=c.toDataURL("image/jpeg",q)}
  if(dataUrl.length>limit)throw new Error("Фото чека завелике — сфотографуйте ближче.");
  // size facts only (no content), for the server log
  return {dataUrl,strips:k>1?k:0,dbg:`src=${W}x${H},box=${box?(box===lb?"edge":"white"):"none"},crop=${Math.round(cw)}x${Math.round(ch)},out=${c.width}x${c.height},q=${q.toFixed(2)}`};
}
