import {lookup} from "dns/promises";
import net from "net";

// 🛡 Завантаження зовнішнього URL з сервера без SSRF: лише https, без IP-адрес у назві, без внутрішніх мереж
// (перевіряються всі IP домену й кожен редірект), з тайм-аутом і обмеженням розміру.
function privateIp(ip:string):boolean{
  if(net.isIPv4(ip)){
    const [a,b]=ip.split(".").map(Number);
    return a===10||a===127||a===0||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127)||a>=224;
  }
  const v=ip.toLowerCase();
  return v==="::1"||v==="::"||v.startsWith("fc")||v.startsWith("fd")||v.startsWith("fe80")||v.startsWith("::ffff:")&&privateIp(v.slice(7));
}
export async function assertPublicUrl(raw:string,allowHosts?:RegExp):Promise<URL>{
  const u=new URL(raw);
  if(u.protocol!=="https:")throw new Error("only https");
  if(u.username||u.password)throw new Error("credentials in url");
  if(u.port&&u.port!=="443")throw new Error("port not allowed");
  const host=u.hostname.replace(/^\[|\]$/g,"");
  if(net.isIP(host)||/^(localhost|.*\.local|.*\.internal)$/i.test(host))throw new Error("host not allowed");
  if(allowHosts&&!allowHosts.test(host))throw new Error("host not in allow-list");
  const addrs=await lookup(host,{all:true});
  if(!addrs.length||addrs.some(a=>privateIp(a.address)))throw new Error("private address");
  return u;
}
export async function safeFetch(raw:string,{maxBytes=8_000_000,timeoutMs=10_000,allowHosts,accept}:{maxBytes?:number;timeoutMs?:number;allowHosts?:RegExp;accept?:RegExp}={}){
  let url=raw;
  for(let hop=0;hop<4;hop++){
    const u=await assertPublicUrl(url,allowHosts);
    const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),timeoutMs);
    try{
      const r=await fetch(u.toString(),{redirect:"manual",signal:ctl.signal,cache:"no-store"});
      if(r.status>=300&&r.status<400&&r.headers.get("location")){url=new URL(r.headers.get("location")!,u).toString();continue}
      if(!r.ok)throw new Error(`HTTP ${r.status}`);
      const type=r.headers.get("content-type")||"";
      if(accept&&!accept.test(type))throw new Error("unexpected content-type");
      const len=Number(r.headers.get("content-length")||0);if(len>maxBytes)throw new Error("too large");
      const reader=r.body?.getReader();const chunks:Uint8Array[]=[];let size=0;
      if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){ctl.abort();throw new Error("too large")}chunks.push(value)}
      return {buf:Buffer.concat(chunks),type,url:u.toString()};
    }finally{clearTimeout(to)}
  }
  throw new Error("too many redirects");
}
