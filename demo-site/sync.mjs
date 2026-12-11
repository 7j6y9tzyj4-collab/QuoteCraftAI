// Copies the preview routes (../app/v2) into this isolated project before the build.
// Components and data are imported from ../components/v2 and ../lib/v2 through the "@/…" alias.
import fs from "node:fs"; import path from "node:path";
const here = path.dirname(new URL(import.meta.url).pathname);
const src = path.join(here, "..", "app", "v2"), dst = path.join(here, "app", "v2");
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log("synced app/v2 →", path.relative(process.cwd(), dst));
