export const net:{listeners:((s:{isConnected:boolean;isInternetReachable:boolean|null})=>void)[]}={listeners:[]};
export default {addEventListener(cb:(s:{isConnected:boolean;isInternetReachable:boolean|null})=>void){net.listeners.push(cb);return ()=>{}}};
