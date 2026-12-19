export const tasks=new Map<string,(a:any)=>Promise<unknown>>();
export function defineTask(name:string,fn:(a:any)=>Promise<unknown>){tasks.set(name,fn)}
const registered=new Set<string>();
export async function isTaskRegisteredAsync(n:string){return registered.has(n)}
export function __register(n:string){registered.add(n)}
