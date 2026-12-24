// native module double: iOS background time (modules/qc-bg). Off by default = an app build without the module.
export type Hold={id:string;label:string;began:number;ended:number|null;reason:string|null};
export const bg:{on:boolean;refuse:boolean;build:string;holds:Hold[]}={on:false,refuse:false,build:"26",holds:[]};
let n=0;
const close=(id:string,reason:string)=>{const h=bg.holds.find(x=>x.id===id);if(h&&h.ended==null){h.ended=Date.now();h.reason=reason}};
export const expire=(id?:string)=>{for(const h of bg.holds)if(h.ended==null&&(!id||h.id===id))close(h.id,"expired")};
const QcBg={
  buildNumber:()=>bg.build,
  begin:(label:string)=>{if(!bg.on||bg.refuse)return null;const id="hold-"+(++n);bg.holds.push({id,label,began:Date.now(),ended:null,reason:null});return id},
  end:(id:string,reason:string)=>close(id,reason),
  isHeld:(id:string)=>bg.holds.some(h=>h.id===id&&h.ended==null),
  history:()=>JSON.stringify(bg.holds.filter(h=>h.ended!=null)),
};
export function requireOptionalNativeModule(name:string){return name==="QcBg"?QcBg:null}
