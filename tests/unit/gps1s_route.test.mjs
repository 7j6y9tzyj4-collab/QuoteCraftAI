// GPS-1s: runs the real worker-geo route against in-memory doubles (tests/route). Separate process: module doubles come from tests/route/tsconfig.json.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../..",import.meta.url));
const out=execFileSync(process.execPath,["--import","tsx","--test-reporter=dot","tests/route/worker_geo.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test"},encoding:"utf8"});
process.stdout.write(out);
