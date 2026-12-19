// Project cover: which picture a project shows, the fallback icon, the scope sent to the AI (no prices), and route guards.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const C=await import("../../lib/projectCover.ts");
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};const ok=(c,m)=>{assert.ok(c,m);n++};

const ph=(id,path,date="2026-12-01")=>({id,path,date});
eq(C.coverOf({}),null,"no photos, no cover → nothing");
eq(C.coverOf({photos:[]}),null);
const auto=C.coverOf({photos:[ph("a","u/s/a.jpg"),ph("b","u/s/b.jpg")]});
eq([auto.path,auto.auto,auto.kind,auto.photoId],["u/s/b.jpg",true,"photo","b"],"latest photo is the automatic cover");
const chosen={path:"u/s/cover-1.jpg",thumb:"u/s/cover-1-t.jpg",kind:"render",at:"2026-12-19T00:00:00Z"};
eq(C.coverOf({cover:chosen,photos:[ph("a","u/s/a.jpg")]}),chosen,"chosen cover wins over photos");
eq(C.coverOf({cover:{path:""},photos:[ph("a","x.jpg")]}).path,"x.jpg","empty cover path falls back");
eq(C.coverOf({photos:[ph("a","x.jpg"),{id:"z",path:"",date:""}]}).path,"x.jpg","photo without path skipped");

eq(C.workIcon({project:"Master bath remodel",labor:[]}),"🛁");
eq(C.workIcon({project:"Kitchen",labor:[]}),"🍳");
eq(C.workIcon({project:"Ремонт",labor:[{description:"Укладка плитки на підлогу",amount:1}]}),"🧱");
eq(C.workIcon({project:"",labor:[]}),"🏠");

const sc=C.scopeOf({project:"Master bath",labor:[{description:"Install 12x24 porcelain tile $1,250",amount:1250},{description:"Glass door 900",amount:900},{description:"Glass door 900",amount:900},{description:"$5",amount:5}]});
ok(!/\$|1,250|900/.test(sc),"no prices reach the AI: "+sc);
ok(sc.startsWith("Master bath; Install"),"project first");
eq(sc.split("; ").length,3,"duplicates and empty lines dropped");
ok(C.scopeOf({project:"x".repeat(3000),labor:[]}).length<=1500,"capped");

eq(C.coverPath("u1","s1",5),"u1/s1/cover-5.jpg","owner folder first (storage rule: own folder only)");
eq(C.coverPath("u1","s1",5,true),"u1/s1/cover-5-t.jpg");

const R=readFileSync("app/api/project-render/route.ts","utf8");
ok(/userFromReq\(req\);if\(!uid\)return NextResponse\.json\([^)]*\{status:401\}/.test(R),"owner sign-in required (no helper links)");
ok(/aiGuard\(req,"render",0\.12,uid\)/.test(R),"AI limits applied to the owner");
ok(/IMG\.test\(b\.photo\)&&b\.photo\.length<=2_000_000/.test(R),"before photo validated and size-capped");
ok(!/x-worker-token/.test(R),"no helper token path");
const UI=readFileSync("components/ProjectCover.tsx","utf8");
ok(/createSignedUrls\(need,3600\)/.test(UI),"private bucket via short signed links");
ok(/Візуалізація/.test(UI)&&/не точний проєкт/.test(UI),"render is labelled as a visualization");
const P=readFileSync("components/PaymentsScreen.tsx","utf8");
ok(/<CoverThumb s=\{s\}/.test(P)&&/<ProjectHero s=\{cur\}/.test(P),"wired into list and project page");
console.log(`project_cover: ${n} checks passed`);
