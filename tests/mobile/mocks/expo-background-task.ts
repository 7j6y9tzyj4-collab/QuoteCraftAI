import {__register} from "./expo-task-manager";
export enum BackgroundTaskStatus{Restricted=1,Available=2}
export enum BackgroundTaskResult{Success=1,Failed=2}
export async function getStatusAsync(){return BackgroundTaskStatus.Available}
export async function registerTaskAsync(n:string,_o?:unknown){__register(n)}
export async function unregisterTaskAsync(_n:string){}
