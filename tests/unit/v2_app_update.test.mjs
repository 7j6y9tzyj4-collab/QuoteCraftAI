// tsx tests/unit/v2_app_update.test.mjs — QuoteMaister 2.0 "new version" (S12): the current Update button's rule
// (first version seen = running; a later different answer = new version; offline changes nothing), the banner in every
// portal only when a new version is out, and no network call in the preview.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const V = await import("../../lib/v2/appVersion.ts");

const btn = read("components/UpdateButton.tsx");
t(btn.includes("if(first.current===null)first.current=v;") && btn.includes("else if(v!==first.current)setFresh(true);") && btn.includes("if(!on||!v)return;"), "the current button still has the rule the preview follows");
t(btn.includes("if(!fresh&&typeof window!==\"undefined\"&&(window as unknown as {ReactNativeWebView?:unknown}).ReactNativeWebView)return null;"), "the current button still hides in the iPhone app unless a new version is out");
let s = { first: null, latest: null };
s = V.nextVersionState(s, "a1"); t(s.first === "a1" && !V.isFresh(s), "the first answer is the running version");
s = V.nextVersionState(s, "a1"); t(!V.isFresh(s), "the same version again: nothing new");
s = V.nextVersionState(s, ""); t(!V.isFresh(s) && s.latest === "a1", "an empty answer (offline) changes nothing");
s = V.nextVersionState(s, null); t(s.latest === "a1", "no answer changes nothing");
s = V.nextVersionState(s, "b2"); t(V.isFresh(s) && s.first === "a1", "a different answer later: a new version is out");
s = V.nextVersionState(s, "a1"); t(!V.isFresh(s), "rolled back to the running version: no banner");
t(V.showUpdate(false, false) && V.showUpdate(true, false) && V.showUpdate(true, true) && !V.showUpdate(false, true), "browser: always; iPhone app: only when a new version is out");

V.versionStore.reset();
t(!V.isFresh(V.versionStore.version()) && V.versionStore.check() === false, "the preview starts on the running build; checking finds nothing new");
t(V.versionStore.release() === true && V.isFresh(V.versionStore.version()) && V.versionStore.version().latest === V.NEXT_RELEASE.build, "after the sample release, checking finds the new build");
t(V.versionStore.check() === true, "it stays new until the app reloads");
V.versionStore.reset(); t(!V.isFresh(V.versionStore.version()), "a reload starts again on the running build");

const shell = read("components/v2/Shell.tsx"), banner = read("components/v2/UpdateBanner.tsx"), about = read("components/v2/AboutCard.tsx");
t(/<UpdateBanner \/>/.test(shell), "the banner is in the shell of every portal");
t(/if \(!isFresh\(s\)\) return null;/.test(banner) && /window\.location\.reload\(\)/.test(banner), "the banner shows only for a new version and reloads the app");
for (const f of ["lib/v2/appVersion.ts", "components/v2/UpdateBanner.tsx", "components/v2/AboutCard.tsx"]) t(!/\bfetch\s*\(|"\/api\//.test(read(f).replace(/\/\/[^\n]*/g, "")), "no network call in " + f);
t(!/lib\/v2\/(demo|demo2|projectMoney|moneyStore)/.test(banner + about + read("lib/v2/appVersion.ts")), "the banner and About import no owner data (they run in every portal)");
t(/setSheet\("about"\)/.test(read("app/v2/(owner)/more/page.tsx")), "More has About QuoteMaister");

console.log(`v2 app update: ${n} checks passed (current button's rule, banner only for a new version, no network)`);
