// PR 2 (22.12.2026): breaks, active project — pure rules + route scenarios (separate process with module doubles).
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const root=fileURLToPath(new URL("../..",import.meta.url));
// pure rules run inside the route process too (lib/gpsGaps imports the admin client); here only the runner
process.stdout.write(execFileSync(process.execPath,["--import","tsx","tests/route/gps_gaps_pure.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"}));
process.stdout.write(execFileSync(process.execPath,["--import","tsx","tests/route/gps_gaps.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"}));
void eq;void n;
