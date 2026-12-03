// Тристороннє злиття (base = що було, коли відкрили; local = мої правки; cloud = що зараз в акаунті).
// Щоб збереження з вкладки зі старими даними не затирало зміни, зроблені з іншого пристрою чи Claude.
// Масиви об'єктів з id зливаються поелементно; при справжньому конфлікті (одне поле змінили обидва) перемагає local.
const J=(x:unknown)=>JSON.stringify(x);
const isObj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const idArr=(x:unknown):x is {id:string}[]=>Array.isArray(x)&&x.every(e=>isObj(e)&&typeof e.id==="string");

export function merge3<T>(base:T,local:T,cloud:T):T{
  const jb=J(base),jl=J(local),jc=J(cloud);
  if(jl===jb)return cloud;
  if(jc===jb||jc===jl)return local;
  if(isObj(base)&&isObj(local)&&isObj(cloud)){
    const out:Record<string,unknown>={};
    for(const k of new Set([...Object.keys(cloud),...Object.keys(local)])){
      const inB=k in base,inL=k in local,inC=k in cloud;
      if(inL&&inC)out[k]=merge3(base[k],local[k],cloud[k]);
      else if(inL){if(!inB||J(local[k])!==J(base[k]))out[k]=local[k]}      // в хмарі видалили: лишаємо, лише якщо я змінював
      else if(inC){if(!inB||J(cloud[k])!==J(base[k]))out[k]=cloud[k]}      // я видалив: повертаємо, лише якщо в хмарі змінили
    }
    return out as T;
  }
  if(idArr(local)&&idArr(cloud)&&(base===undefined||idArr(base))){
    const b=new Map((base as {id:string}[]|undefined||[]).map(e=>[e.id,e]));
    const l=new Map(local.map(e=>[e.id,e])),c=new Map(cloud.map(e=>[e.id,e]));
    const order=[...cloud.map(e=>e.id),...local.map(e=>e.id).filter(id=>!c.has(id))];
    const out:unknown[]=[];
    for(const id of order){
      const be=b.get(id),le=l.get(id),ce=c.get(id);
      if(le&&ce)out.push(merge3(be,le,ce));
      else if(le){if(!be||J(le)!==J(be))out.push(le)}
      else if(ce){if(!be||J(ce)!==J(be))out.push(ce)}
    }
    return out as T;
  }
  return local;
}
