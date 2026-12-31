// A departure without a position is told to the owner within minutes; the notification log (separate process with module doubles).
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../..",import.meta.url));
process.stdout.write(execFileSync(process.execPath,["--import","tsx","tests/route/exit_notice.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test",NODE_NO_WARNINGS:"1"},encoding:"utf8"}));
