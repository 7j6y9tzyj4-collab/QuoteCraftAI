import * as THREE from "three";
/** плитка для 3D: фото однієї плитки (data URL, стиснене) + розмір у дюймах, шов, укладка */
export type Tile={img?:string;color?:string;w:number;h:number;grout?:string;joint?:number;pattern?:"grid"|"brick"|"vertical"};
export type RoomTiles={floor?:Tile;shower?:Tile};

const cache=new Map<string,Promise<HTMLImageElement|null>>();
function loadImg(src:string){
  if(!cache.has(src))cache.set(src,new Promise(ok=>{const im=new Image();im.crossOrigin="anonymous";im.onload=()=>ok(im);im.onerror=()=>ok(null);im.src=src}));
  return cache.get(src)!;
}
/** малює повторюваний фрагмент: одна плитка (сітка) або дві з половинним зсувом (цегла); шов — колір затирки */
export async function tileTexture(t:Tile):Promise<{tex:THREE.CanvasTexture;tw:number;th:number}>{
  const im=t.img?await loadImg(t.img):null;
  const vertical=t.pattern==="vertical";
  const tw=vertical?t.h:t.w,th=vertical?t.w:t.h; // розмір плитки на стіні/підлозі
  const brick=t.pattern==="brick";
  const S=512;const cw=S,ch=Math.max(32,Math.round(S*th/tw));
  const c=document.createElement("canvas");c.width=cw;c.height=brick?ch*2:ch;const x=c.getContext("2d")!;
  const j=Math.max(1,Math.round((t.joint??0.125)/tw*S)); // ширина шва в пікселях
  x.fillStyle=t.grout||"#d8d4cc";x.fillRect(0,0,c.width,c.height);
  const draw=(dx:number,dy:number)=>{
    if(im){x.save();x.beginPath();x.rect(dx+j/2,dy+j/2,cw-j,ch-j);x.clip();
      // фото «cover»: заповнюємо плитку, зберігаючи пропорції; вертикальна укладка — повертаємо фото
      if(vertical){x.translate(dx+cw/2,dy+ch/2);x.rotate(Math.PI/2);const w=ch,h=cw;const k=Math.max(w/im.width,h/im.height);x.drawImage(im,-im.width*k/2,-im.height*k/2,im.width*k,im.height*k)}
      else{const k=Math.max(cw/im.width,ch/im.height);x.drawImage(im,dx+cw/2-im.width*k/2,dy+ch/2-im.height*k/2,im.width*k,im.height*k)}
      x.restore()}
    else{x.fillStyle=t.color||"#ece8e1";x.fillRect(dx+j/2,dy+j/2,cw-j,ch-j)}
  };
  draw(0,0);
  if(brick){draw(-cw/2,ch);draw(cw/2,ch)}
  const tex=new THREE.CanvasTexture(c);tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.anisotropy=8;tex.colorSpace=THREE.SRGBColorSpace;
  return {tex,tw,th:brick?th*2:th};
}
/** стиснути фото плитки до ~512px JPEG, щоб зберігати прямо в даних кімнати */
export function compressTileImage(file:File):Promise<string>{
  return new Promise((ok,bad)=>{const r=new FileReader();r.onerror=()=>bad(new Error("read"));r.onload=()=>{const im=new Image();im.onerror=()=>bad(new Error("img"));im.onload=()=>{
    const k=Math.min(1,640/Math.max(im.width,im.height));const c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext("2d")!.drawImage(im,0,0,c.width,c.height);ok(c.toDataURL("image/jpeg",0.82))};im.src=String(r.result)};r.readAsDataURL(file)});
}
