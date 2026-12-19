// GPS-1: phone protocol ↔ real worker-geo route (tests/route/gps1_protocol.run.mjs). Separate process for the module doubles.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../..",import.meta.url));
const out=execFileSync(process.execPath,["--import","tsx","tests/route/gps1_protocol.run.mjs"],{cwd:root,env:{...process.env,TSX_TSCONFIG_PATH:"tests/route/tsconfig.json",NEXT_PUBLIC_SUPABASE_URL:"http://localhost",SUPABASE_SERVICE_ROLE_KEY:"test"},encoding:"utf8"});
process.stdout.write(out);
