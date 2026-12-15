// Stage C4 — dimension text recognition in the four QuoteMaister languages (EN, UK, PL, ES): the baseline for a
// future fix of F5 / F6 / F7 (owner, 14 December 2026). Nothing is fixed here. Every case says what a person meant
// (`want`); the test records what each formula reads today (`outcome`: read / wrong / nothing). The regression keeps
// that baseline, so a fix shows up as a reviewed change of these outcomes — the target is `read` for every case.
// Test code only.
import { calculateBathroomAreas } from "../../../lib/bathroomGeometry.ts";

// room paint: walls net = 2(L + W)H − doors, ceiling = L × W (sq ft)
const ROOM_FT = { wallNet: 2 * 22 * 8 - 21, ceiling: 120 };                      // 12 × 10 ft, 8 ft, one 3 × 7 door
const ROOM_IN = { wallNet: 2 * 22 * 8 - (32 * 80) / 144, ceiling: 120 };          // 144 × 120 in, 96 in, one 32 × 80 door
const BATH = { floorTotal: 40, showerWalls: (5 + 2 * 2.5) * 8 };                  // 96 × 60 in, 96 in, shower 60 × 30 in
// a shower narrower than the room and deeper than the 30" default: only a reading of the shower size gets it right
const BATH_SHOWER = { floorTotal: 40, showerWalls: (40 / 12 + 2 * 3) * 8 };       // shower 40 × 36 in
export const LANG_CASES = [
  { lang: "EN", id: "room-ft", text: "Paint room 12x10 ft, ceiling 8 ft, 1 door 3x7", want: ROOM_FT },
  { lang: "EN", id: "room-in", text: "Paint bedroom 144 x 120 inches, height 96 inches, 1 door 32x80", want: ROOM_IN },
  { lang: "EN", id: "bath", text: "Bathroom 96x60 inches, ceiling 96 inches, shower 60x30 inches", want: BATH },
  { lang: "EN", id: "bath-shower", text: "Bathroom 96x60 inches, ceiling 96 inches, shower 40x36 inches", want: BATH_SHOWER },
  { lang: "UK", id: "room-ft", text: "Пофарбувати кімнату 12 на 10 фут, висота 8 фут, 1 двері 3 на 7", want: ROOM_FT },
  { lang: "UK", id: "room-ft-стеля", text: "Пофарбувати кімнату 12 на 10 фут, стеля 8 фут, 1 двері 3 на 7", want: ROOM_FT },
  { lang: "UK", id: "room-in", text: "Пофарбувати спальню 144 на 120 дюймів, висота 96 дюймів, 1 двері 32 на 80", want: ROOM_IN },
  { lang: "UK", id: "bath", text: "Ванна кімната 96 на 60 дюймів, висота 96 дюймів, душ 60 на 30 дюймів", want: BATH },
  { lang: "UK", id: "bath-shower", text: "Ванна кімната 96 на 60 дюймів, висота 96 дюймів, душ 40 на 36 дюймів", want: BATH_SHOWER },
  { lang: "PL", id: "room-ft", text: "Pomalować pokój 12 x 10 stóp, wysokość 8 stóp, 1 drzwi 3x7", want: ROOM_FT },
  { lang: "PL", id: "room-in", text: "Pomalować sypialnię 144 x 120 cali, wysokość 96 cali, 1 drzwi 32x80", want: ROOM_IN },
  { lang: "PL", id: "bath", text: "Łazienka 96 x 60 cali, wysokość 96 cali, prysznic 60x30 cali", want: BATH },
  { lang: "PL", id: "bath-shower", text: "Łazienka 96 x 60 cali, wysokość 96 cali, prysznic 40x36 cali", want: BATH_SHOWER },
  { lang: "ES", id: "room-ft", text: "Pintar habitación 12 x 10 pies, altura 8 pies, 1 puerta 3x7", want: ROOM_FT },
  { lang: "ES", id: "room-in", text: "Pintar dormitorio 144 x 120 pulgadas, altura 96 pulgadas, 1 puerta 32x80", want: ROOM_IN },
  { lang: "ES", id: "bath", text: "Baño 96 x 60 pulgadas, altura 96 pulgadas, ducha 60x30 pulgadas", want: BATH },
  { lang: "ES", id: "bath-shower", text: "Baño 96 x 60 pulgadas, altura 96 pulgadas, ducha 40x36 pulgadas", want: BATH_SHOWER },
];

const near = (a, b) => typeof a === "number" && Math.abs(a - b) <= 0.01;
/** What each formula reads today, per case. */
export function langBaseline(F6, F7) {
  const rows = [];
  for (const c of LANG_CASES) {
    const fs = c.id.startsWith("bath") ? [["F5", t => calculateBathroomAreas(t)]] : [["F6", F6], ["F7", F7]];
    for (const [name, fn] of fs) {
      const got = fn(c.text), keys = Object.keys(c.want);
      const outcome = !got ? "nothing" : keys.every(k => near(got[k], c.want[k])) ? "read" : "wrong";
      rows.push({ lang: c.lang, id: c.id, formula: name, text: c.text, outcome, got: got ? Object.fromEntries(keys.map(k => [k, +Number(got[k]).toFixed(4)])) : null, want: Object.fromEntries(keys.map(k => [k, +c.want[k].toFixed(4)])) });
    }
  }
  return rows;
}
