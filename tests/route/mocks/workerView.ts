// Test double: one worker link and a set of projects, configurable per test.
export type WorkerLink={token:string;user_id:string;worker:string;rate:number;projects:string[];revoked:boolean;expo_token?:string|null};
export const world:{link:WorkerLink|null;projects:{sid:string;client:string;project:string;address:string;days:{date:string}[]}[];today:{sid:string}[]}={link:null,projects:[],today:[]};
export async function loadLink(token:string){return world.link&&world.link.token===token?world.link:null}
export async function workerView(_l:WorkerLink){return {projects:world.projects,today:world.today} as any}
export type WorkerView=any;
