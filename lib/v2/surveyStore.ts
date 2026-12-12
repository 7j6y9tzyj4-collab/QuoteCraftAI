// QuoteMaister 2.0 — the survey shared by the site-survey tools for this visit (inventory C05–C08 and the estimate):
// sizes, doors, windows, partitions, niches and room outlines are entered once and read by the survey, the room plan,
// the 3D view, the iPhone scan and the new estimate — nothing is typed twice. In memory only; a reload starts again
// from the sample survey. In the app the saved survey (SurveyEditor) plays this part.
import type { Room, Survey } from "../survey";
import { sampleSurvey } from "./survey";

export const GEOMETRY = ["length", "width", "height", "openings", "outline", "locks", "parts", "walls"] as const;
type Listener = () => void;
let state: Survey | null = null;
let chosen: string | null = null;           // the room the owner is working on, kept when moving between tools
// names and notes the owner typed: shown exactly as typed in every tool; sample text is shown in the interface language
const typedFields = new Set<string>();
const listeners = new Set<Listener>();
const emit = () => listeners.forEach(f => f());

export const surveyStore = {
  get(): Survey { if (!state) state = sampleSurvey(); return state; },
  set(next: Survey) { state = next; emit(); },
  /** change one room; the survey's updatedAt moves on */
  patchRoom(id: string, patch: Partial<Room>, now = new Date().toISOString()) {
    const s = surveyStore.get();
    // a change to the shape, doors / windows, niches or partitions makes the room's work plan out of date
    const stale = GEOMETRY.some(k => k in patch);
    state = { ...s, updatedAt: now, rooms: s.rooms.map(r => (r.id === id ? { ...r, ...patch, ...(stale && !("plan" in patch) ? { plan: undefined } : {}) } : r)) }; emit();
  },
  /** the room chosen in the survey or the plan, so the next tool opens on the same room (Codex, PR #28) */
  selected(): string { const s = surveyStore.get(); return chosen && s.rooms.some(r => r.id === chosen) ? chosen : s.rooms[0]!.id; },
  select(id: string) { chosen = id; },
  markTyped(id: string, field: "name" | "notes") { typedFields.add(`${id}:${field}`); },
  isTyped(id: string, field: "name" | "notes") { return typedFields.has(`${id}:${field}`); },
  /** what to show for a room's name or notes: typed text as typed, sample text translated (Codex, PR #27 / #28) */
  shown(r: Room, field: "name" | "notes", t: (s: string) => string) { return typedFields.has(`${r.id}:${field}`) ? r[field] : t(r[field]); },
  subscribe(f: Listener) { listeners.add(f); return () => { listeners.delete(f); }; },
  reset() { state = null; chosen = null; typedFields.clear(); emit(); },
};
