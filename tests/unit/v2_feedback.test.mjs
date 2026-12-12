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
t(F.composeFeedback("other", "x".repeat(5000), "y".repeat(100)).text.length === 3000 && F.composeFeedback("other", "abc", "y".repeat(100)).screen.length === 30, "text and screen are cut to the endpoint's limits");
t(F.composeFeedback("problem", "Плитка не шукається", "").text === "[Problem] Плитка не шукається" && F.composeFeedback("idea", "Szukanie po polsku: łódź", "").text.includes("łódź"), "any language is kept as written");
t(F.textLeft("abc") === 2997 && F.textLeft("x".repeat(3001)) === -1, "characters left");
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
