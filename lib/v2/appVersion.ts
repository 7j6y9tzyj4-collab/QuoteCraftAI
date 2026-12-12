// QuoteMaister 2.0 — "new version" (inventory S12). The current application asks /api/version every 5 minutes and
// when the page becomes visible; the first answer is the running version, a later different answer means a new
// version is out (components/UpdateButton.tsx). In the iPhone app the button is shown only when a new version is
// out. The preview has no API, so the version source is a sample the owner can advance from More › About.
import { L } from "./i18n";

export type VersionState = { first: string | null; latest: string | null };
/** The current button's rule: remember the first version seen; any later answer is the latest. An empty answer
 *  (offline, error) changes nothing. */
export function nextVersionState(s: VersionState, v: string | null | undefined): VersionState {
  if (!v) return s;
  return { first: s.first ?? v, latest: v };
}
export const isFresh = (s: VersionState) => !!s.first && !!s.latest && s.first !== s.latest;
/** Shown always in a browser; in the iPhone app only when a new version is out (the current button's rule). */
export const showUpdate = (fresh: boolean, inApp: boolean) => fresh || !inApp;

export const RUNNING = { version: "2.0.0", build: "fad6f02", date: "2026-12-11" };
export const NEXT_RELEASE = { version: "2.0.1", build: "b7e41c9", notes: [L("Hours calendar and On site card"), L("Faster receipt import")] };

// ---------- the preview's version source ----------
let state: VersionState = nextVersionState({ first: null, latest: null }, RUNNING.build);
let released = false;
const subs = new Set<() => void>();
export const versionStore = {
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  version: () => state,
  /** "check": the sample server answers with the running build, or the next one after a release */
  check() { state = nextVersionState(state, released ? NEXT_RELEASE.build : RUNNING.build); subs.forEach(f => f()); return isFresh(state); },
  /** demo only: publish the next release on the sample server, then check */
  release() { released = true; return versionStore.check(); },
  reset() { state = nextVersionState({ first: null, latest: null }, RUNNING.build); released = false; },
};
