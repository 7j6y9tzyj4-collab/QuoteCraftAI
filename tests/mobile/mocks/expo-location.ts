export enum GeofencingEventType{Enter=1,Exit=2}
export enum Accuracy{Lowest=1,Low=2,Balanced=3,High=4,Highest=5,BestForNavigation=6}
export type LocationObject={coords:{latitude:number;longitude:number;accuracy:number|null};timestamp:number};
export type LocationRegion={identifier?:string};
export const loc:{next:()=>Promise<LocationObject|null>;started:boolean;regions:unknown[];byTask:Map<string,unknown[]>}={next:async()=>null,started:false,regions:[],byTask:new Map()};
export async function getCurrentPositionAsync(_o?:unknown){const p=await loc.next();if(!p)throw new Error("no fix");return p}
export async function requestForegroundPermissionsAsync(){return {status:"granted"}}
export async function requestBackgroundPermissionsAsync(){return {status:"granted"}}
/** per task (the whole app shares iOS's 20-region limit); `started`/`regions` mirror the last change for older tests */
export async function hasStartedGeofencingAsync(t:string){return loc.byTask.has(t)||(t==="qc-geofence"&&loc.started&&!loc.byTask.size)}
export async function startGeofencingAsync(t:string,r:unknown[]){loc.started=true;loc.regions=r;loc.byTask.set(t,r)}
export async function stopGeofencingAsync(t:string){loc.byTask.delete(t);loc.started=loc.byTask.size>0}

/** background location updates (GPS-7b short session after an arrival) */
export const updates:{running:Set<string>;starts:number;refuse:boolean}={running:new Set(),starts:0,refuse:false};
export async function hasStartedLocationUpdatesAsync(t:string){return updates.running.has(t)}
export async function startLocationUpdatesAsync(t:string,_o:unknown){if(updates.refuse)throw new Error("not allowed");updates.running.add(t);updates.starts++}
export async function stopLocationUpdatesAsync(t:string){updates.running.delete(t)}
