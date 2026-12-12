// tsx tests/unit/v2_feedback.test.mjs — QuoteMaister 2.0 feedback (S11): the current endpoint's limits, a payload it
// accepts unchanged, no double send, and nothing sent from the preview.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const F = await import("../../lib/v2/feedback.ts");

const api = read("app/api/feedback/route.ts");
t(api.includes('const text=String(b?.text||"").trim().slice(0,3000);') && api.includes("if(text.length<3)") && api.includes('screen:String(b?.screen||"").slice(0,30)'), "the endpoint still has the limits the preview follows (3–3000 text, 30 screen)");
t(F.TEXT_MIN === 3 && F.TEXT_MAX === 3000 && F.SCREEN_MAX === 30, "same limits");
t(F.composeFeedback("problem", "  ab ", "x") === null && F.composeFeedback("idea", "", "") === null, "fewer than 3 characters is not sent");
const p = F.composeFeedback("problem", "  Receipt import shows Invalid Date  ", "help");
t(p.text === "[Problem] Receipt import shows Invalid Date" && p.screen === "help" && Object.keys(p).sort().join() === "screen,text", "the payload is exactly { text, screen }; the kind is a tag at the start of the text");
t(F.composeFeedback("idea", "Dark mode for PDFs", "").text.startsWith("[Idea] ") && F.composeFeedback("other", "Hello there", "").text.startsWith("[Other] "), "each kind has its tag");
// the kind's tag counts against the endpoint's 3000 characters, and the user's text is never cut (Codex, PR #22)
for (const k of ["problem", "idea", "other"]) {
  const max = F.bodyMax(k), tag = F.FEEDBACK_KINDS.find(x => x.value === k).tag;
  t(max === 3000 - tag.length - 1, `${k}: room for ${max} characters after "${tag} "`);
  const full = F.composeFeedback(k, "y".repeat(max - 1) + "Z", "");
  t(full && full.text.length === 3000 && full.text.endsWith("Z"), `${k}: a message of exactly the room left reaches the endpoint whole (3000 with the tag)`);
  t(F.composeFeedback(k, "y".repeat(max + 1), "") === null && F.textLeft("y".repeat(max + 1), k) === -1, `${k}: one character more is refused, not cut`);
}
t(F.composeFeedback("problem", "y".repeat(3000), "") === null, "a 3000-character problem report no longer loses its last characters: it is refused with a counter below zero");
t(F.composeFeedback("other", "abc", "y".repeat(100)).screen.length === 30, "the screen name is cut to its limit");
t(F.composeFeedback("problem", "Плитка не шукається", "").text === "[Problem] Плитка не шукається" && F.composeFeedback("idea", "Szukanie po polsku: łódź", "").text.includes("łódź"), "any language is kept as written");
t(F.textLeft("abc", "problem") === 2987 && F.textLeft("abc", "idea") === 2990 && F.textLeft("abc", "other") === 2989, "characters left depend on the kind's tag");
F.feedbackStore.reset();
t(F.feedbackStore.send("problem", "ab", "", "2026-12-10") === "short", "a short message is refused");
t(F.feedbackStore.send("problem", "Calendar week starts on Sunday", "help", "2026-12-10") === "ok" && F.feedbackStore.version().length === 1, "a message is kept under Sent");
t(F.feedbackStore.send("problem", "  calendar WEEK starts on sunday ", "help", "2026-12-10") === "duplicate" && F.feedbackStore.version().length === 1, "the same text again (double tap) is not sent twice");
t(F.feedbackStore.send("idea", "Calendar week starts on Sunday", "", "2026-12-10") === "ok", "the same words as another kind are a different message");
t(new Set(F.feedbackStore.version().map(x => x.id)).size === 2, "every message has its own id");
const page = read("app/v2/(owner)/tools/help/page.tsx");
for (const f of ["lib/v2/feedback.ts", "app/v2/(owner)/tools/help/page.tsx"]) t(!/\bfetch\s*\(|"\/api\//.test(read(f).replace(/\/\/[^\n]*/g, "")), "nothing is sent from " + f);
t(/disabled=\{!ok\}/.test(page) && /href="\/v2\/tools\/help"/.test(read("app/v2/(owner)/more/page.tsx")), "Send is disabled until the message is long enough; More › Help & Support opens the page");
t(/Super Admin/.test(read("ROADMAP.md")) && /feedback/i.test(read("ROADMAP.md")), "the admin's list is recorded in ROADMAP for later");
console.log(`v2 feedback: ${n} checks passed (endpoint limits, payload unchanged, no double send, nothing sent)`);
