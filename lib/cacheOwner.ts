// Keeps one account's locally cached data from showing up (or being synced) under another account on the same device.
// The app caches estimates, clients, statements, prices… in localStorage under fixed keys. When a different user signs in,
// the previous account's keys are parked under "qcu:<previousUserId>:<key>" (moved, not copied — nothing is lost, including
// changes that had not synced yet) and this user's own parked keys, if any, are brought back. The caller then reloads the
// page so no in-memory state from the previous account survives.
// Not moved: Supabase auth storage (sb-…), worker-portal keys (qc_w_…), the 2.0 preview (qm2-…), parked data and the marker.
export const OWNER_KEY = "qc:cache_owner";
export const STASH = "qcu:";
const keep = (k: string) => k === OWNER_KEY || k.startsWith(STASH) || k.startsWith("sb-") || k.startsWith("qm2-") || k.startsWith("qc_w_");
type KV = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
export type CacheSwitch = "same" | "claimed" | "switched" | "partial" | "unavailable";

export function switchCacheOwner(ls: KV, uid: string): CacheSwitch {
  try {
    if (!/^[0-9a-f-]{36}$/i.test(uid)) return "unavailable";
    const prev = ls.getItem(OWNER_KEY);
    if (prev === uid) return "same";
    if (!prev) { ls.setItem(OWNER_KEY, uid); return "claimed"; }       // first run with this code: the cache belongs to whoever is signed in
    const keys: string[] = [];
    for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k !== null) keys.push(k); }
    let ok = true;
    for (const k of keys) {                                             // 1) park the previous account's data
      if (keep(k)) continue;
      const v = ls.getItem(k);
      if (v === null) continue;
      ls.removeItem(k);
      try { ls.setItem(`${STASH}${prev}:${k}`, v); }
      catch { try { ls.setItem(k, v); } catch { /* storage full both ways */ } ok = false; }
    }
    const mine = `${STASH}${uid}:`;
    for (const k of keys) {                                             // 2) bring back this account's parked data
      if (!k.startsWith(mine)) continue;
      const v = ls.getItem(k);
      if (v === null) continue;
      ls.removeItem(k);
      try { ls.setItem(k.slice(mine.length), v); } catch { try { ls.setItem(k, v); } catch { /* keep trying next */ } ok = false; }
    }
    if (ok) ls.setItem(OWNER_KEY, uid);                                 // on a partial move the marker stays, so the next load retries
    return ok ? "switched" : "partial";
  } catch { return "unavailable"; }
}
