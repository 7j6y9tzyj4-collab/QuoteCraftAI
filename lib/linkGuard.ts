// GPS-7a: which link may be used for what. The owner's self link (worker_links.self, set only by the server) is a SERVICE GPS
// token: it may send GPS events and read its zones (/api/worker-geo) and nothing else — never the helper portal, hours, receipts,
// photos, push registration or AI on a helper's account. The flag is read from the database row, never from the request.
export type LinkPurpose="helper"|"gps";
export type LinkRow={token?:string;user_id?:string;revoked?:boolean|null;self?:boolean|null};
export function usableLink<T extends LinkRow>(row:T|null|undefined,purpose:LinkPurpose):T|null{
  if(!row||row.revoked)return null;
  if(row.self===true&&purpose!=="gps")return null;
  return row;
}
export const isSelfLink=(row:LinkRow|null|undefined)=>row?.self===true;
/** The owner's own GPS writes REAL hours only from `self_live_since` on (set by the server with the owner's permission);
 *  before it — and for any event older than it — owner events stay test data. Helpers are unaffected. */
export function selfLive(row:{self?:boolean|null;self_live_since?:string|null}|null|undefined,at:number):boolean{
  if(row?.self!==true)return false;
  const since=row.self_live_since?Date.parse(row.self_live_since):NaN;
  return Number.isFinite(since)&&Number.isFinite(at)&&at>=since;
}
