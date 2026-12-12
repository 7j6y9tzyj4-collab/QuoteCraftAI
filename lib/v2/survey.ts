// QuoteMaister 2.0 — site survey (inventory C05), demo. The survey's shape and every measurement come from the
// current app's lib/survey.ts unchanged (Survey, Room, Opening, parseInches, fmtInches, roomAreas, DOOR, WINDOW):
// sizes in feet and inches with fractions, doors and windows on walls A–D, exact floor / wall / ceiling areas.
// In the app the work plan is written by AI from the photos, sizes, notes and the price list (api/room-plan, one paid
// request). Here a sample plan is built from the same areas in the same RoomPlan shape — no AI, no network.
import { DOOR, WINDOW, newRoom, roomAreas, type Opening, type PlanTask, type Room, type RoomPlan, type Survey } from "../survey";
import { featureById } from "./aiUsage";
import { L } from "./i18n";

export const PLAN_FEATURE = featureById("room-plan")!;          // what the real plan would cost in AI credits
export const MAX_PHOTOS = 24;                                   // api/room-plan takes up to 24 photos
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];   // api/room-plan accepts these
export const WALLS = ["A", "B", "C", "D"] as const;

let seq = 0;
const id = (p: string) => `${p}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** A new room exactly as the current app makes it (lib/survey.ts newRoom: height 96", no openings, no photos). */
export const emptyRoom = (name: string): Room => newRoom(name);
export function opening(kind: "door" | "window", wall: string): Opening {
  const base = kind === "door" ? DOOR : WINDOW;
  return { id: id("op"), name: kind === "door" ? L("Door") : L("Window"), w: base.w, h: base.h, count: 1, wall };
}

/** A fictional sample survey: one bathroom with a door and a window, and a hallway. */
export function sampleSurvey(): Survey {
  const bath: Room = { ...newRoom(L("Main bathroom")), id: "room-bath", length: "8'6\"", width: "5'", height: "96",
    openings: [{ ...opening("door", "C"), id: "op-door", w: "30" }, { ...opening("window", "A"), id: "op-window", w: "24", h: "36" }],
    notes: L("Client wants a walk-in shower instead of the tub, new floor tile and a 36\" vanity.") };
  const hall: Room = { ...newRoom(L("Hallway")), id: "room-hall", length: "12'", width: "3'6\"", height: "96", notes: "" };
  return { id: "survey-demo", date: "12/12/2026", title: L("Site survey"), address: "722 Linden St, Elmhurst, IL", rooms: [bath, hall], notes: "", createdAt: "2026-12-12T15:00:00.000Z", updatedAt: "2026-12-12T15:00:00.000Z" };
}

export type Areas = ReturnType<typeof roomAreas>;
export const areasOf = (r: Room): Areas => roomAreas(r);

/** What is still missing before a plan makes sense (shown as questions, never invented). */
export function missing(r: Room): string[] {
  const a = roomAreas(r), out: string[] = [];
  if (a.floorSqft === null) out.push(L("Length and width are needed for the floor and wall areas."));
  if (a.heightFt === null) out.push(L("The ceiling height is needed for the wall area."));
  return out;
}

/** The sample plan: the same RoomPlan shape as api/room-plan, quantities taken from the exact areas. */
export function samplePlan(r: Room, photoCount: number, now: string): RoomPlan | null {
  const a = roomAreas(r);
  if (a.floorSqft === null) return null;
  const tasks: PlanTask[] = [];
  const add = (name: string, qty: number | null, unit: string, basis: string) => { if (qty !== null && qty > 0) tasks.push({ name, qty, unit, basis }); };
  add(L("Remove existing floor"), a.floorSqft, "sq ft", L("floor area"));
  add(L("Install floor tile"), a.floorSqft, "sq ft", L("floor area"));
  add(L("Paint walls"), a.wallsSqft, "sq ft", L("wall area without doors and windows"));
  add(L("Paint ceiling"), a.ceilingSqft, "sq ft", L("ceiling area"));
  add(L("Install baseboard"), a.perimeterFt, "lin ft", L("perimeter"));
  const questions = [...missing(r)];
  if (photoCount === 0) questions.push(L("Add photos so the plan can see what is in the room now."));
  if (!r.notes.trim()) questions.push(L("Add a note about what the client wants."));
  return { summary: L("Sample plan from the measured areas."), condition: photoCount ? L("Photos added — in the app AI describes what it sees in them.") : L("No photos yet."), tasks, questions, createdAt: now };
}
