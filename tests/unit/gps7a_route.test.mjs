// GPS-7a: the owner's self link on the real routes against in-memory doubles (tests/route). Separate process (module doubles).
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../..",import.meta.url));
const out=execFileSync(process.execPath,["--import","tsx","tests/route/gps7a.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"});
process.stdout.write(out);
