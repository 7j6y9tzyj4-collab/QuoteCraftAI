// Test double: one worker link and a set of projects, configurable per test.
// loadLink applies the REAL link guard (lib/linkGuard.ts), so the purpose each route asks for is tested.
import {usableLink,type LinkPurpose} from "../../../lib/linkGuard";
export type WorkerLink={token:string;user_id:string;worker:string;rate:number;projects:string[];revoked:boolean;expo_token?:string|null;self?:boolean;gps_domain?:string|null};
export const world:{link:WorkerLink|null;projects:{sid:string;client:string;project:string;address:string;days:{date:string}[]}[];today:{sid:string}[];
  ownerProjects:{sid:string;client:string;project:string;address:string;days:{date:string}[]}[];ownerToday:{sid:string}[];ownerFail:boolean}={link:null,projects:[],today:[],ownerProjects:[],ownerToday:[],ownerFail:false};
export const extraLinks:WorkerLink[]=[];   // more people at once (owner + helper, several cleaners)
export async function loadLink(token:string,purpose:LinkPurpose="helper"){const l=[world.link,...extraLinks].find(x=>x&&x.token===token);return l?usableLink(l,purpose):null}
export async function workerView(_l:WorkerLink){return {projects:world.projects,today:world.today} as any}
export async function ownerView(_l:WorkerLink){if(world.ownerFail)throw new Error("owner sites read failed");return {projects:world.ownerProjects,today:world.ownerToday} as any}
export type WorkerView=any;
