export const AFTER_FIRST_UNLOCK=1;
export type SecureStoreOptions={keychainAccessible?:number};
export const store=new Map<string,string>();
export const fail={get:new Set<string>(),set:new Set<string>()};
export async function getItemAsync(k:string,_o?:unknown){if(fail.get.has(k))throw new Error("keychain read failed");return store.has(k)?store.get(k)!:null}
export async function setItemAsync(k:string,v:string,_o?:unknown){if(fail.set.has(k))throw new Error("keychain write failed");store.set(k,v)}
export async function deleteItemAsync(k:string,_o?:unknown){store.delete(k)}
