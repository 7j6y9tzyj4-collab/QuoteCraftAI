// QuoteMaister Geometry Engine — one Undo / Redo for every tool (owner, 12 December 2026).
// The history keeps whole snapshots of the survey, not a list of edits: undo puts back the complete previous state —
// the room's sizes, outline and every door, window, partition, niche and place on the floor that depended on it —
// exactly as it was, whichever tool made the change. Snapshots share the unchanged rooms (the engine never mutates),
// so 100 steps of a large survey cost little. Pure: no storage, no network.

export type History<T> = { past: T[]; present: T; future: T[]; limit: number };

export const LIMIT = 100;

export function start<T>(present: T, limit = LIMIT): History<T> { return { past: [], present, future: [], limit }; }
/** A committed change: the new state becomes the present; redo is no longer possible. The same state is not stored twice. */
export function commit<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h;
  const past = [...h.past, h.present];
  return { past: past.length > h.limit ? past.slice(past.length - h.limit) : past, present: next, future: [], limit: h.limit };
}
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future], limit: h.limit };
}
export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1), limit: h.limit };
}
export const canUndo = <T,>(h: History<T>) => h.past.length > 0;
export const canRedo = <T,>(h: History<T>) => h.future.length > 0;
