// expo-notifications double: local notifications are recorded
export const sent:{title:string;body:string;data?:unknown}[]=[];
export async function scheduleNotificationAsync(o:{content:{title:string;body:string;data?:unknown}}){sent.push({title:o.content.title,body:o.content.body,data:o.content.data});return "n"+sent.length}
