export const pushCtl:{result:number;fail:boolean}={result:1,fail:false};
export const pushes:{to:string;title:string;body:string;url?:string}[]=[];
export async function sendPush(userId:string,msg:{title:string;body:string;url?:string}){pushes.push({to:"owner:"+userId,title:msg.title,body:msg.body,url:msg.url});if(pushCtl.fail)throw new Error("push failed");return pushCtl.result}
export async function sendWorkerPush(t:string|null|undefined,msg:{title:string;body:string;url?:string}){pushes.push({to:"worker:"+(t||""),title:msg.title,body:msg.body,url:msg.url})}


export async function statementTitle(){return "Test site"}
