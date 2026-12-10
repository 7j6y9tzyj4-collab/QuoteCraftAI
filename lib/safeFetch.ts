import dns from "dns";
import https from "https";
import net from "net";
import type {LookupFunction} from "net";

// 🛡 Завантаження зовнішнього URL з сервера без SSRF.
// Лише https, без IP у назві, без внутрішніх мереж, з тайм-аутом і лімітом розміру.
// DNS-rebinding закрито: адреса перевіряється в тому самому lookup, яким користується сокет,
// тож з'єднання йде саме на перевірену IP (немає другого DNS-запиту між перевіркою і з'єднанням).
// TLS не послаблено: SNI і перевірка сертифіката йдуть по оригінальному імені хоста.

export function privateIp(ip:string):boolean{
  if(net.isIPv4(ip)){
    const [a,b,c]=ip.split(".").map(Number);
    return a===0||a===10||a===127||a>=224
      ||(a===100&&b>=64&&b<=127)          // CGNAT
      ||(a===169&&b===254)                // link-local / cloud metadata
      ||(a===172&&b>=16&&b<=31)
      ||(a===192&&b===168)
      ||(a===192&&b===0&&(c===0||c===2))  // IETF / TEST-NET-1
      ||(a===198&&(b===18||b===19))       // benchmarking
      ||(a===198&&b===51&&c===100)||(a===203&&b===0&&c===113);
  }
  if(!net.isIPv6(ip))return true;
  const v=ip.toLowerCase();
  if(v.startsWith("::ffff:")){const t=v.slice(7);return net.isIPv4(t)?privateIp(t):true}
  return v==="::1"||v==="::"||/^f[cd]/.test(v)||/^fe[89ab]/.test(v)||v.startsWith("ff")
    ||v.startsWith("2001:db8")||v.startsWith("64:ff9b")||v.startsWith("2002:")||v.startsWith("100::");
}

type Resolver=(host:string)=>Promise<{address:string;family:number}[]>;
const sysResolve:Resolver=host=>dns.promises.lookup(host,{all:true,verbatim:true});

function checkUrl(raw:string,allowHosts?:RegExp):URL{
  const u=new URL(raw);
  if(u.protocol!=="https:")throw new Error("only https");
  if(u.username||u.password)throw new Error("credentials in url");
  if(u.port&&u.port!=="443")throw new Error("port not allowed");
  const host=u.hostname.replace(/^\[|\]$/g,"");
  if(net.isIP(host)||/^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa)$/i.test(host))throw new Error("host not allowed");
  if(allowHosts&&!allowHosts.test(host))throw new Error("host not in allow-list");
  return u;
}

// Resolves once, rejects if ANY address is private, returns the validated addresses.
export async function resolvePublic(host:string,resolve:Resolver=sysResolve){
  const addrs=await resolve(host);
  if(!addrs.length)throw new Error("no address");
  for(const a of addrs)if(privateIp(a.address))throw new Error("private address");
  return addrs;
}

// lookup() for the socket: the address it returns is the one that was just validated.
export function pinnedLookup(resolve:Resolver=sysResolve):LookupFunction{
  return ((host:string,opts:any,cb:any)=>{
    if(typeof opts==="function"){cb=opts;opts={}}
    resolvePublic(host,resolve).then(addrs=>{
      const fam=opts?.family===4||opts?.family===6?opts.family:0;
      const list=fam?addrs.filter(a=>a.family===fam):addrs;
      if(!list.length)return cb(Object.assign(new Error("no address for family"),{code:"ENOTFOUND"}));
      if(opts?.all)cb(null,list.map(a=>({address:a.address,family:a.family})));
      else cb(null,list[0].address,list[0].family);
    },e=>cb(Object.assign(e,{code:e.code||"ENOTFOUND"})));
  }) as LookupFunction;
}

export async function assertPublicUrl(raw:string,allowHosts?:RegExp,resolve:Resolver=sysResolve):Promise<URL>{
  const u=checkUrl(raw,allowHosts);
  await resolvePublic(u.hostname.replace(/^\[|\]$/g,""),resolve);
  return u;
}

type Opts={maxBytes?:number;timeoutMs?:number;allowHosts?:RegExp;accept?:RegExp;
  /** test hooks only */ _resolve?:Resolver;_ca?:string|Buffer;_port?:number};

// Request options in one place so tests can prove TLS is not weakened.
export function requestOptions(u:URL,o:Opts):https.RequestOptions{
  return {
    protocol:"https:",hostname:u.hostname,port:o._port??443,path:u.pathname+u.search,method:"GET",
    servername:u.hostname,            // SNI = original host
    lookup:pinnedLookup(o._resolve),  // socket connects only to the validated IP
    agent:false,                      // no pooled socket from another host
    rejectUnauthorized:true,          // never disable cert checks
    ...(o._ca?{ca:o._ca}:{}),
    headers:{"user-agent":"QuoteMaister/1.0","accept":"*/*"},
    timeout:o.timeoutMs??10_000,
  };
}

function getOnce(u:URL,o:Opts,optsOverride?:Partial<https.RequestOptions>):Promise<{status:number;headers:Record<string,any>;buf:Buffer}>{
  const {maxBytes=8_000_000,timeoutMs=10_000}=o;
  return new Promise((resolve,reject)=>{
    const req=https.request({...requestOptions(u,o),...optsOverride},res=>{
      const status=res.statusCode||0;
      if(status>=300&&status<400){res.resume();return resolve({status,headers:res.headers,buf:Buffer.alloc(0)})}
      const len=Number(res.headers["content-length"]||0);
      if(len>maxBytes){res.destroy();return reject(new Error("too large"))}
      const chunks:Buffer[]=[];let size=0;
      res.on("data",(c:Buffer)=>{size+=c.length;if(size>maxBytes){res.destroy();req.destroy();reject(new Error("too large"))}else chunks.push(c)});
      res.on("end",()=>resolve({status,headers:res.headers,buf:Buffer.concat(chunks)}));
      res.on("error",reject);
    });
    const hard=setTimeout(()=>req.destroy(new Error("timeout")),timeoutMs);
    req.on("timeout",()=>req.destroy(new Error("timeout")));
    req.on("error",e=>{clearTimeout(hard);reject(e)});
    req.on("close",()=>clearTimeout(hard));
    req.end();
  });
}

export const _getOnceForTest=getOnce;

export async function safeFetch(raw:string,o:Opts={}){
  let url=raw;
  for(let hop=0;hop<4;hop++){
    const u=checkUrl(url,o.allowHosts);
    const r=await getOnce(u,o);
    if(r.status>=300&&r.status<400&&r.headers.location){url=new URL(String(r.headers.location),u).toString();continue}
    if(r.status<200||r.status>=300)throw new Error(`HTTP ${r.status}`);
    const type=String(r.headers["content-type"]||"");
    if(o.accept&&!o.accept.test(type))throw new Error("unexpected content-type");
    return {buf:r.buf,type,url:u.toString()};
  }
  throw new Error("too many redirects");
}
