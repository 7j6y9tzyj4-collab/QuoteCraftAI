export enum GeofencingEventType{Enter=1,Exit=2}
export enum Accuracy{Lowest=1,Low=2,Balanced=3,High=4,Highest=5,BestForNavigation=6}
export type LocationObject={coords:{latitude:number;longitude:number;accuracy:number|null};timestamp:number};
export type LocationRegion={identifier?:string};
export const loc:{next:()=>Promise<LocationObject|null>;started:boolean;regions:unknown[]}={next:async()=>null,started:false,regions:[]};
export async function getCurrentPositionAsync(_o?:unknown){const p=await loc.next();if(!p)throw new Error("no fix");return p}
export async function requestForegroundPermissionsAsync(){return {status:"granted"}}
export async function requestBackgroundPermissionsAsync(){return {status:"granted"}}
export async function hasStartedGeofencingAsync(_t:string){return loc.started}
export async function startGeofencingAsync(_t:string,r:unknown[]){loc.started=true;loc.regions=r}
export async function stopGeofencingAsync(_t:string){loc.started=false}
